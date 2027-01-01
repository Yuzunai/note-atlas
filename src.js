import './style.css';
import { $, closeUserMenu, esc, status, guardActionButtons } from './app/dom.js';
import { state, LEGACY_MAP_KEY } from './app/state.js';
import { map, createMap } from './app/amap.js';
import { initDrawer } from './app/drawer.js';
import { initTheme } from './app/theme.js';
import { initLocation } from './app/location.js';
import { initPalette } from './app/palette.js';
import { initEditor } from './app/editor.js';
import { initOverlays } from './app/overlays.js';
import { initNavigation } from './app/navigation.js';
import { initList } from './app/list.js';
import { initFileActions, migrateCoordinates } from './app/files.js';

import { notify } from './dialogs.js';
import { apiRequest, clearLegacyToken } from './app/api.js';
import { ensureItems, mergeAnnotations } from './app/annotations.js';

const app = document.querySelector('#app');
app.innerHTML = `<header><div class="brand"><img class="logo" src="/brand.png" alt=""><div><b>笔记地图</b><small>NoteAtlas</small></div></div><div class="header-actions"><button class="sync" id="sync" title="登录后可编辑和同步标注">● <span>登录同步</span></button><button class="default-color-button" id="edit-default-color" type="button" title="编辑默认颜色" aria-label="编辑默认颜色"><i></i>编辑</button><div class="user-center">
<button id="user-avatar" class="user-avatar" type="button" aria-label="用户中心" aria-expanded="false" aria-controls="user-menu"><svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2z"/></svg></button>
<div id="user-menu" class="user-menu hidden"><div class="user-menu-title" id="user-menu-title">用户中心</div>
<button id="user-login" type="button">登录账号</button>
<button id="avatar-change" class="hidden" type="button">更换头像</button>
<button id="avatar-reset" class="hidden" type="button">恢复默认头像</button>
<input id="avatar-file" type="file" accept="image/*" hidden>
<button class="hidden" id="change-password" type="button">修改密码</button>
<button class="hidden" id="main-logout" type="button">退出登录</button>
</div></div></div></header>
<main><section class="map-wrap"><div id="map"></div><div class="map-top"><div class="search">⌕ <input id="search" placeholder="搜索标注文字或备注" autocomplete="off"><button id="search-go">定位</button></div><button id="layers" class="round" title="切换地图样式">▤</button></div><div class="map-status" id="status"><i></i>地图加载中</div><div class="zoom-tools"><button id="locate" title="定位到我">◎</button></div><div id="drawbar" class="drawbar hidden"><span id="drawhint">点击地图添加顶点</span><button id="undo">撤销</button><button id="finish">完成</button><button id="cancel-draw">取消</button></div></section>
<section class="drawer"><button class="grab" type="button" aria-label="展开或收起地图标注抽屉" aria-expanded="true"><span></span></button><div class="drawer-head"><div><h1>地图标注</h1><p><span id="count">0</span> 条 · <span id="storage-mode">只读浏览</span></p></div><div><button class="export" id="export">导出</button><button class="export" id="import">导入</button><input id="file" type="file" accept=".json,.geojson,.kml,application/json,application/vnd.google-earth.kml+xml" hidden></div></div><div class="tools"><button data-mode="point" class="active"><span>●</span>标记地点</button><button data-mode="area"><span>⬡</span>标注区域</button><button data-mode="building"><span>▦</span>标注楼栋</button></div><div class="hint" id="hint">登录后可新建和编辑标注；当前为只读浏览。</div><div class="color-row"><span>默认颜色</span><div id="draw-palette"></div></div><div class="list-toolbar"><b>最近标注</b><div><button id="publish-map" hidden>广播</button><button id="batch-delete" hidden>批量删除</button><button id="confirm-delete" hidden>删除所选</button><button id="cancel-delete" hidden>取消</button><button id="submit-broadcast" hidden>提交</button><button id="cancel-broadcast" hidden>取消</button><button id="fit-all">显示全部</button></div></div><input id="list-search" class="list-search" placeholder="搜索标注文字或备注"><label id="select-all-label" hidden><input id="select-all" type="checkbox"> 全选当前结果</label><div id="list" class="list"></div><nav class="list-pages"><button id="page-prev">上一页</button><span id="page-info"></span><button id="page-next">下一页</button></nav><div class="foot"><span id="foot-help">拖动地图浏览 · 登录后可编辑标注</span><span>高德在线地图</span></div></section></main>
<div class="modal hidden" id="modal"><div class="sheet"><div class="sheet-title"><div><h2 id="modal-heading">标注内容</h2><p id="modal-subtitle">自定义文字、颜色和备注</p></div><button id="close" aria-label="关闭">×</button></div><label>地图上显示的文字<input id="title" placeholder="例如：小区东门、3号楼、好送" maxlength="48"></label><label>备注<textarea id="note" placeholder="门禁、楼层、电梯、送达经验等" rows="3" maxlength="400"></textarea></label><div class="colors"><span>标注颜色</span><div id="palette"></div></div><div class="modal-actions"><button class="delete hidden" id="delete">删除标注</button><button class="save" id="save">保存标注</button></div></div></div>
<div class="modal hidden" id="palette-editor-modal"><div class="sheet palette-editor-sheet"><div class="sheet-title"><div><h2>编辑常用颜色</h2><p>修改后会更新标注颜色选项</p></div><button id="palette-editor-close" aria-label="关闭">×</button></div><div class="palette-editor-grid" id="palette-editor-grid"></div><div class="modal-actions palette-editor-actions"><button class="delete" id="palette-reset">恢复初始色</button><button class="export" id="palette-cancel">取消</button><button class="save" id="palette-save">保存颜色</button></div></div></div>
<div class="modal hidden" id="help-modal"><div class="sheet"><div class="sheet-title"><h2>怎么用</h2><button id="help-close">×</button></div><p class="help-copy">地点：点地图放置文字标记，可拖动调整。区域和楼栋：逐点勾勒边界，点“完成”后填写文字、颜色和备注。点已有标记可以编辑或删除。</p><p class="help-copy">地图和地址搜索需要联网。标注保存在当前设备浏览器中；导入/导出支持 GeoJSON 与 KML 点和区域。</p></div></div>
<div class="modal hidden" id="crop-modal"><form class="sheet crop-sheet" id="crop-form">
<div class="sheet-title"><div><h2>裁剪头像</h2><p>拖动图片调整位置，使用滑块缩放</p></div><button type="button" id="crop-close" aria-label="关闭">×</button></div>
<canvas id="crop-canvas" width="256" height="256" aria-label="头像裁剪预览"></canvas>
<label>缩放<input id="crop-zoom" type="range" min="1" max="4" step="0.01" value="1"></label>
<div class="modal-actions"><button type="button" class="export" id="crop-cancel">取消</button><button class="save" type="submit">保存头像</button></div>
</form></div>
<div class="modal hidden" id="password-modal"><form class="sheet" id="password-form">
<div class="sheet-title"><div><h2>修改密码</h2><p>修改后所有设备需要重新登录</p></div><button type="button" id="password-close" aria-label="关闭">×</button></div>
<label>原密码<input name="currentPassword" type="password" autocomplete="current-password" maxlength="128" required></label>
<label>新密码<input name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
<label>确认新密码<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
<p id="password-message" role="alert"></p><div class="modal-actions"><button class="save" type="submit">保存密码</button></div>
</form></div>
<div class="auth-overlay hidden" id="auth-overlay">
<form class="auth-card" id="auth-form">
<button class="auth-dismiss" id="auth-dismiss" type="button" aria-label="关闭">×</button><div class="auth-mark">送</div>
<h2>登录笔记地图</h2><p>登录后，同一账号的标注可在多台设备间同步</p>
<label>账号<input id="auth-username" name="username" autocomplete="username" minlength="3" maxlength="32" required></label>
<label>密码<input id="auth-password" name="password" type="password" autocomplete="current-password" minlength="8" maxlength="128" required></label>
<div class="auth-message" id="auth-message"></div><button class="save auth-submit" type="submit">登录</button>
<button class="auth-switch" type="button" data-auth-mode="register">没有账号？使用邀请码注册</button>
</form>
<form class="auth-card hidden" id="register-form">
<button class="auth-dismiss" type="button" aria-label="关闭">×</button><div class="auth-mark">送</div>
<h2>创建账号</h2><p>使用邀请码注册笔记地图</p>
<label>账号<input name="username" autocomplete="username" minlength="3" maxlength="32" required></label>
<label>密码<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
<label>确认密码<input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>
<label>邀请码<input name="invitationCode" autocomplete="off" required></label>
<div class="auth-message" id="register-message"></div><button class="save auth-submit" type="submit">创建账号</button>
<button class="auth-switch" type="button" data-auth-mode="login">已有账号？返回登录</button>
</form></div>`;

function initAvatar() {
  let locationNode = null;

  function attachLocationAvatar(node) {
    locationNode = node;
    refreshLocationAvatar();
  }

  let avatarData = '';

  function applyAvatar(data) {
    avatarData = data || '';
    const button = $('#user-avatar');
    const old = button.querySelector('img');
    if (old) old.remove();
    button.classList.toggle('has-avatar', !!avatarData);
    if (avatarData) {
      const image = document.createElement('img');
      image.src = avatarData;
      image.alt = '';
      button.append(image);
    }
    $('#avatar-reset').classList.toggle('hidden', !state.user || !avatarData);
    refreshLocationAvatar();
  }

  function refreshLocationAvatar() {
    if (!locationNode) return;
    const dot = locationNode.querySelector('.user-dot');
    dot.replaceChildren();
    locationNode.classList.toggle('has-avatar', !!avatarData);
    if (avatarData) {
      const image = document.createElement('img');
      image.src = avatarData;
      image.alt = '';
      dot.append(image);
    }
  }

  // 头像请求可能在切换账号后返回，应用前核对账号 ID。
  async function loadAvatar() {
    const id = state.user?.id;
    if (!id) return;
    try {
      const result = await apiRequest('/api/avatar');
      if (state.user?.id === id) applyAvatar(result.avatar);
    } catch (error) {
      console.warn('头像读取失败', error.message);
    }
  }

  async function saveAvatar(data) {
    const id = state.user?.id;
    if (!id) return;
    const result = await apiRequest('/api/avatar', 'PUT', { avatar: data });
    if (state.user?.id === id) {
      applyAvatar(result.avatar);
      closeUserMenu();
    }
  }

  $('#avatar-change').onclick = () => $('#avatar-file').click();
  $('#avatar-reset').onclick = async () => {
    try {
      await saveAvatar('');
    } catch (error) {
      notify(error.message);
    }
  };

  let cropImage = null,
    cropZoom = 1,
    cropX = 0,
    cropY = 0,
    cropPointer = null;

  function drawCrop() {
    if (!cropImage) return;
    const canvas = $('#crop-canvas'),
      ctx = canvas.getContext('2d'),
      side = canvas.width;
    const scale = Math.max(side / cropImage.width, side / cropImage.height) * cropZoom;
    const width = cropImage.width * scale,
      height = cropImage.height * scale;
    const maxX = (width - side) / 2,
      maxY = (height - side) / 2;
    cropX = Math.max(-maxX, Math.min(maxX, cropX));
    cropY = Math.max(-maxY, Math.min(maxY, cropY));
    ctx.clearRect(0, 0, side, side);
    ctx.drawImage(cropImage, (side - width) / 2 + cropX, (side - height) / 2 + cropY, width, height);
  }

  function closeCrop() {
    $('#crop-modal').classList.add('hidden');
    cropImage?.close();
    cropImage = null;
    cropPointer = null;
  }

  $('#crop-close').onclick = $('#crop-cancel').onclick = closeCrop;
  $('#crop-zoom').oninput = event => {
    cropZoom = Number(event.target.value);
    drawCrop();
  };

  $('#crop-canvas').onpointerdown = event => {
    if (!cropImage || !event.isPrimary) return;
    cropPointer = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  $('#crop-canvas').onpointermove = event => {
    if (!cropPointer) return;
    const ratio = event.currentTarget.width / event.currentTarget.getBoundingClientRect().width;
    cropX += (event.clientX - cropPointer.x) * ratio;
    cropY += (event.clientY - cropPointer.y) * ratio;
    cropPointer = { x: event.clientX, y: event.clientY };
    drawCrop();
  };

  $('#crop-canvas').onpointerup = $('#crop-canvas').onpointercancel = () => {
    cropPointer = null;
  };

  $('#crop-form').onsubmit = async event => {
    event.preventDefault();
    if (!cropImage) return;
    const button = event.currentTarget.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const output = document.createElement('canvas');
      output.width = output.height = 128;
      output.getContext('2d').drawImage($('#crop-canvas'), 0, 0, 128, 128);
      await saveAvatar(output.toDataURL('image/png'));
      closeCrop();
    } catch (error) {
      notify(error.message || '头像保存失败');
    } finally {
      button.disabled = false;
    }
  };

  $('#avatar-file').onchange = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
        throw new Error('请选择不超过 10 MB 的图片');
      }
      const image = await createImageBitmap(file);
      closeCrop();
      cropImage = image;
      cropZoom = 1;
      cropX = 0;
      cropY = 0;
      $('#crop-zoom').value = '1';
      closeUserMenu();
      $('#crop-modal').classList.remove('hidden');
      drawCrop();
    } catch (error) {
      notify(error.message || '图片读取失败');
    }
  };

  return {
    applyAvatar,
    loadAvatar,
    attachLocationAvatar,
    get hasAvatar() {
      return Boolean(avatarData);
    },
  };
}

function initSync(render, palette) {
  let syncTimer = null,
    syncBusy = false,
    syncVersion = 0;
  let lastRemoteUpdate = 0,
    lastBroadcastUpdate = 0,
    applyingRemote = false;

  function accountDataKey(user = state.user) {
    return user ? `fieldmap-v3:user:${encodeURIComponent(user.username)}` : LEGACY_MAP_KEY;
  }

  function persist() {
    if (state.user) {
      localStorage.setItem(accountDataKey(), JSON.stringify(state.items));
    } else if (!localStorage.getItem('fieldmap-legacy-owner')) {
      localStorage.setItem(LEGACY_MAP_KEY, JSON.stringify(state.items));
    }
    $('#sync span').textContent = state.user ? '同步' : '登录同步';
    if (state.user && !applyingRemote) scheduleSync();
  }

  // 写入期间发生的新编辑需要下一次同步，不能被旧响应清掉。
  function scheduleSync() {
    syncVersion++;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 650);
  }

  async function syncNow() {
    if (!state.user || syncBusy) return;
    syncTimer = null;
    syncBusy = true;
    const sentVersion = syncVersion;
    $('#sync span').textContent = '正在同步';
    try {
      const result = await apiRequest('/api/sync', 'PUT', { annotations: state.items });
      lastRemoteUpdate = result.updatedAt;
      if (sentVersion !== syncVersion) scheduleSync();
      else $('#sync span').textContent = '已同步';
      const publicResult = await apiRequest('/api/public-map', 'GET', undefined, '');
      state.broadcasts = ensureItems(publicResult.broadcastAnnotations || []);
      lastBroadcastUpdate = publicResult.broadcastUpdatedAt || 0;
      renderRemote();
    } catch (error) {
      $('#sync span').textContent = '同步待重试';
      console.warn('Sync unavailable:', error.message);
    } finally {
      syncBusy = false;
    }
  }

  function cancelPendingSync() {
    clearTimeout(syncTimer);
    syncTimer = null;
  }

  async function restoreAccountData() {
    // 本机旧数据仅允许首个登录账号认领，之后按账号分别缓存。
    const storageKey = accountDataKey();
    const hadAccountData = localStorage.getItem(storageKey) !== null;
    if (hadAccountData) {
      try {
        state.items = ensureItems(JSON.parse(localStorage.getItem(storageKey)));
      } catch {
        state.items = [];
      }
    } else {
      const claimed = localStorage.getItem('fieldmap-legacy-owner');
      if (!claimed) {
        state.items = ensureItems(state.items);
        localStorage.setItem('fieldmap-legacy-owner', state.user.username);
      } else {
        state.items = [];
      }
    }
    try {
      const remote = await apiRequest('/api/sync');
      palette.restoreColorSettings(remote);
      lastRemoteUpdate = remote.updatedAt || 0;
      lastBroadcastUpdate = remote.broadcastUpdatedAt || 0;
      state.broadcasts = ensureItems(remote.broadcastAnnotations || []);
      if (lastRemoteUpdate && remote.annotations.length) {
        state.items = hadAccountData
          ? mergeAnnotations(state.items, ensureItems(remote.annotations))
          : ensureItems(remote.annotations);
      }
    } catch (error) {
      if (error.message.includes('登录已失效')) throw error;
    }
  }

  function finishInitialSync() {
    if (!lastRemoteUpdate && state.items.length) scheduleSync();
    else $('#sync span').textContent = '已同步';
  }

  async function loadPublicMap() {
    try {
      const result = await apiRequest('/api/public-map', 'GET', undefined, '');
      state.broadcasts = ensureItems(result.broadcastAnnotations || []);
      lastBroadcastUpdate = result.broadcastUpdatedAt || 0;
      render();
    } catch {}
  }

  // 拉取更新时跳过有待提交编辑的时段，避免覆盖本机修改。
  async function pollUpdates() {
    if (!state.user || syncBusy || syncTimer) return;
    palette.saveColorSettings();
    try {
      const remote = await apiRequest('/api/sync');
      palette.acceptRemoteColors(remote);
      const personalChanged = remote.updatedAt > lastRemoteUpdate;
      const broadcastChanged = (remote.broadcastUpdatedAt || 0) > lastBroadcastUpdate;
      if (personalChanged || broadcastChanged) {
        if (personalChanged) {
          state.items = ensureItems(remote.annotations);
          lastRemoteUpdate = remote.updatedAt;
        }
        if (broadcastChanged) {
          state.broadcasts = ensureItems(remote.broadcastAnnotations || []);
          lastBroadcastUpdate = remote.broadcastUpdatedAt;
        }
        renderRemote();
      }
    } catch {}
  }
  setInterval(pollUpdates, 15000);

  function renderRemote() {
    // 更新浏览器缓存时禁止回传，避免把刚拉取的数据再次写入服务器。
    applyingRemote = true;
    try {
      render();
    } finally {
      applyingRemote = false;
    }
  }

  return { persist, restoreAccountData, finishInitialSync, cancelPendingSync, loadPublicMap };
}

const SESSION_REFRESH_INTERVAL = 12 * 60 * 60 * 1000;

function initAuth({ render, sync, palette, avatar, editor, updatePublishAccess }) {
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
    document.querySelectorAll('.tools button, #draw-palette button, #palette button').forEach(button => {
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
    localStorage.setItem('fieldmap-auth-user', JSON.stringify(state.user));
    await sync.restoreAccountData();
    updateAccessMode();
    $('#auth-message').textContent = '';
    render();
    scheduleSessionRefresh();
    sync.finishInitialSync();
  }

  function forgetSession() {
    palette.resetColors();
    clearTimeout(sessionRefreshTimer);
    state.user = null;
    avatar.applyAvatar('');
    clearLegacyToken();
    localStorage.removeItem('fieldmap-auth-user');
    updateAccessMode();
    render();
  }

  function scheduleSessionRefresh(delay = SESSION_REFRESH_INTERVAL) {
    clearTimeout(sessionRefreshTimer);
    sessionRefreshTimer = setTimeout(async () => {
      if (!state.user) return;
      try {
        await apiRequest('/api/auth/refresh', 'POST');
        scheduleSessionRefresh();
      } catch (error) {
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
      sync.cancelPendingSync();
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
      sync.cancelPendingSync();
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


// 各模块在这里连接。事件触发时才需要访问其他模块的最新状态。
const avatar = initAvatar();
const { drawer, setDrawerState } = initDrawer();
const editor = initEditor(render, color => palette.setColor(color));
const palette = initPalette(editor.refreshPreviewColor);
const sync = initSync(render, palette);
const { renderOverlays, getOverlays } = initOverlays(editor, sync.persist);
const { focusAnnotation } = initNavigation(setDrawerState, getOverlays);
const { renderList, updatePublishAccess } = initList({
  render,
  editor,
  focusAnnotation,
  loadPublicMap: sync.loadPublicMap,
});
const auth = initAuth({ render, sync, palette, avatar, editor, updatePublishAccess });
const { centerOnInitialLocation } = initLocation(drawer, avatar.attachLocationAvatar);
const mapStyle = initTheme();
initFileActions(render, getOverlays);

// 搜索、分页和切换工具只改变视图，调用 render(false) 跳过持久化。
function render(save = true) {
  if (!map) return;
  renderOverlays();
  renderList();
  if (save) sync.persist();
}

async function start() {
  try {
    await createMap(mapStyle);
    centerOnInitialLocation();
    editor.bindMapClicks();
    await migrateCoordinates();
    render();
    await auth.restoreSession();
    status(state.user ? '高德在线地图 · 账号标注同步已就绪' : '高德在线地图 · 只读浏览', true);
  } catch (error) {
    status('地图未连接');
    $('#list').innerHTML =
      `<div class="empty">${esc(error.message)}<br>检查 .env 配置和网络后刷新页面。</div>`;
    console.error(error);
  }
}

window.addEventListener('offline', () => status('离线 · 高德底图需要网络'));
// 先绑定所有按钮，再为需要防重复提交的操作添加保护。
guardActionButtons();
auth.updateAccessMode();
start();
