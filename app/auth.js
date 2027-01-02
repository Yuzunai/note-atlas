import { $, closeUserMenu, status } from './dom.js';
import { state } from './state.js';
import { apiRequest, clearLegacyToken } from './api.js';

const SESSION_REFRESH_INTERVAL = 12 * 60 * 60 * 1000;

export function initAuth({ render, sync, palette, avatar, editor, updatePublishAccess }) {
  let sessionRefreshTimer = null,
    authMode = 'login';

  function updateAccessMode() {
    updatePublishAccess();
    const readOnly = !state.user;
    if (readOnly && editor.mode !== 'point') editor.setMode('point');
    $('#auth-overlay').classList.add('hidden');
    if (readOnly) {
      $('#modal').classList.add('hidden');
      $('#palette-editor-modal').classList.add('hidden');
    }
    $('#main-logout').classList.toggle('hidden', readOnly);
    $('#change-password').classList.toggle('hidden', readOnly);
    if (readOnly) closePasswordModal();
    $('#sync span').textContent = readOnly ? '登录同步' : '同步';
    $('#sync').title = readOnly ? '登录后可编辑和同步标注' : '查看使用说明';
    $('#user-login').classList.toggle('hidden', !readOnly);
    $('#avatar-change').classList.toggle('hidden', readOnly);
    $('#avatar-reset').classList.toggle('hidden', readOnly || !avatar.hasAvatar);
    $('#user-menu-title').textContent = readOnly ? '用户中心' : state.user.username;
    closeUserMenu();
    $('#storage-mode').textContent = readOnly ? '只读浏览' : '账号同步';
    $('#foot-help').textContent = readOnly
      ? '拖动地图浏览 · 登录后可编辑标注'
      : '拖动地图浏览，拖动点位可调整位置';
    $('#edit-default-color').disabled = readOnly;
    $('#import').disabled = readOnly;
    document.querySelectorAll('.tools button, #draw-palette button, #palette button, .custom-color-picker input').forEach(button => {
      button.disabled = readOnly;
    });
    $('#hint').textContent = readOnly
      ? '登录后可新建和编辑标注；当前为只读浏览。'
      : '点击地图添加标注，可自定义文字、颜色和备注。';
  }

  async function activateSession(result) {
    clearLegacyToken();
    state.user = result.user;
    avatar.applyAvatar('');
    updateAccessMode();
    avatar.loadAvatar();
    localStorage.setItem('note-atlas-auth-user', JSON.stringify(state.user));
    await sync.restoreAccountData();
    if (state.user !== result.user) return;
    updateAccessMode();
    $('#auth-message').textContent = '';
    sync.finishInitialSync();
    render(false);
    scheduleSessionRefresh();
  }

  function forgetSession() {
    palette.resetColors();
    clearTimeout(sessionRefreshTimer);
    state.user = null;
    sync.resetSession();
    editor.clearUndo();
    editor.closeEditor();
    avatar.applyAvatar('');
    clearLegacyToken();
    localStorage.removeItem('note-atlas-auth-user');
    localStorage.removeItem('fieldmap-auth-user');
    updateAccessMode();
    render(false);
  }

  function scheduleSessionRefresh(delay = SESSION_REFRESH_INTERVAL) {
    clearTimeout(sessionRefreshTimer);
    sessionRefreshTimer = setTimeout(async () => {
      const user = state.user;
      if (!user) return;
      try {
        await apiRequest('/api/auth/refresh', 'POST');
        if (state.user === user) scheduleSessionRefresh();
      } catch (error) {
        if (state.user !== user) return;
        if (error.message.includes('登录已失效')) forgetSession();
        else scheduleSessionRefresh(5 * 60 * 1000);
      }
    }, delay);
  }

  async function restoreSession() {
    try {
      const result = await apiRequest('/api/auth/refresh', 'POST');
      await activateSession(result);
    } catch {
      forgetSession();
      await sync.loadPublicMap();
    }
  }

  function showAuthError(message) {
    $(authMode === 'register' ? '#register-message' : '#auth-message').textContent = message;
  }

  function setAuthMode(next) {
    authMode = next;
    $('#auth-form').classList.toggle('hidden', next !== 'login');
    $('#register-form').classList.toggle('hidden', next !== 'register');
    $('#auth-message').textContent = '';
    $('#register-message').textContent = '';
  }

  document.querySelectorAll('[data-auth-mode]').forEach(button => {
    button.onclick = () => setAuthMode(button.dataset.authMode);
  });

  document.querySelectorAll('.auth-dismiss').forEach(button => {
    button.onclick = () => $('#auth-overlay').classList.add('hidden');
  });

  async function submitAuth(event, mode) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const username = fields.get('username').trim(),
      password = fields.get('password');
    showAuthError('');
    if (mode === 'register' && password !== fields.get('confirmPassword')) {
      showAuthError('两次输入的密码不一致');
      return;
    }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const body = { username, password };
      if (mode === 'register') body.invitationCode = fields.get('invitationCode').trim();
      const result = await apiRequest(`/api/auth/${mode}`, 'POST', body, '');
      await activateSession(result);
      form.reset();
    } catch (error) {
      if (error.message.includes('登录已失效')) forgetSession();
      $('#auth-overlay').classList.remove('hidden');
      showAuthError(error.message);
    } finally {
      button.disabled = false;
    }
  }

  $('#auth-form').onsubmit = event => submitAuth(event, 'login');
  $('#register-form').onsubmit = event => submitAuth(event, 'register');

  function closePasswordModal() {
    $('#password-modal').classList.add('hidden');
    $('#password-form').reset();
    $('#password-message').textContent = '';
  }

  $('#user-avatar').onclick = () => {
    const open = $('#user-menu').classList.toggle('hidden') === false;
    $('#user-avatar').setAttribute('aria-expanded', String(open));
  };

  $('#user-login').onclick = () => {
    closeUserMenu();
    $('#sync').click();
  };

  document.addEventListener('click', event => {
    if (!event.target.closest('.user-center')) closeUserMenu();
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeUserMenu();
  });

  $('#change-password').onclick = () => {
    closeUserMenu();
    closePasswordModal();
    $('#password-modal').classList.remove('hidden');
    $('#password-form [name="currentPassword"]').focus();
  };

  $('#password-close').onclick = closePasswordModal;
  $('#password-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget,
      fields = new FormData(form);
    const currentPassword = fields.get('currentPassword'),
      newPassword = fields.get('newPassword');
    const message = $('#password-message'),
      button = form.querySelector('[type="submit"]');
    if (newPassword !== fields.get('confirmPassword')) {
      message.textContent = '两次输入的密码不一致';
      return;
    }
    button.disabled = true;
    message.textContent = '';
    try {
      await apiRequest('/api/auth/password', 'POST', { currentPassword, newPassword });
      closePasswordModal();
      forgetSession();
      setAuthMode('login');
      $('#auth-overlay').classList.remove('hidden');
      $('#auth-message').textContent = '密码已修改，请使用新密码登录';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };

  $('#main-logout').onclick = async () => {
    closeUserMenu();
    $('#main-logout').disabled = true;
    try {
      await apiRequest('/api/auth/logout', 'POST');
      forgetSession();
    } catch (error) {
      status(`退出失败：${error.message}`);
    } finally {
      $('#main-logout').disabled = false;
    }
  };

  $('#sync').onclick = () => {
    if (!state.user) {
      setAuthMode('login');
      $('#auth-overlay').classList.remove('hidden');
      $('#auth-username').focus();
    } else {
      $('#help-modal').classList.remove('hidden');
    }
  };

  $('#help-close').onclick = () => $('#help-modal').classList.add('hidden');

  return { restoreSession, updateAccessMode };
}
