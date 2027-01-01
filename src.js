import { ask, notify } from './dialogs.js';
import './style.css';
const BASE_COLORS = ['#25865b', '#d94f45', '#d88a12', '#6384bd', '#9a70ae', '#e56b4b', '#454d45', '#2589a8'];
function loadPalette() { try { const saved = JSON.parse(localStorage.getItem('fieldmap-color-palette') || 'null'); if (Array.isArray(saved) && saved.length === BASE_COLORS.length && saved.every(c => /^#[0-9a-f]{6}$/i.test(c))) return saved; } catch {} return [...BASE_COLORS]; }
let COLORS = loadPalette();
const TAGS = { good: { label: '好送', color: '#25865b' }, hard: { label: '不好送', color: '#d94f45' }, stairs: { label: '要爬楼', color: '#d88a12' } };
const KEY = 'fieldmap-v3';
const $ = s => document.querySelector(s);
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

const savedDefaultColor = localStorage.getItem('fieldmap-default-color');
let map, AMap, data, mode = 'point', selectedColor = /^#[0-9a-f]{6}$/i.test(savedDefaultColor || '') ? savedDefaultColor : COLORS[0], editing = -1, overlays = [], broadcastOverlays = [], broadcastData = [], preview = null, vertices = [];
let defaultColor = selectedColor, colorUpdatedAt = 0, colorDirty = false, colorSaving = false;
let currentUser = null, legacyAuthToken = localStorage.getItem('fieldmap-auth-token') || '', authMode = 'login', syncTimer = null, sessionRefreshTimer = null, syncBusy = false, syncVersion = 0, lastRemoteUpdate = 0, lastBroadcastUpdate = 0, applyingRemote = false;
const SESSION_REFRESH_INTERVAL = 12 * 60 * 60 * 1000;
try { data = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem('fieldmap-v2') || localStorage.getItem('fieldmap') || '[]'); } catch { data = []; }
if (!Array.isArray(data)) data = [];
function ensureItems(items) { const now = Date.now(); return items.map(x => ({ ...x, id: x.id || newId(), updatedAt: Number(x.updatedAt) || now })); }
data = ensureItems(data);
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function newId() { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); const bytes = new Uint8Array(16); if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes); else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.random() * 256; return [...bytes].map(x => x.toString(16).padStart(2, '0')).join(''); }
const kindLabel = x => x.type === 'area' ? '区域' : x.type === 'building' ? '楼栋' : '地点';
const itemColor = x => x.color || TAGS[x.tag]?.color || selectedColor;
const itemTitle = x => (x.title || '').trim() || (x.tag && TAGS[x.tag] ? TAGS[x.tag].label : kindLabel(x));
function accountDataKey(user = currentUser) { return user ? `fieldmap-v3:user:${encodeURIComponent(user.username)}` : KEY; }
function persist() { if (currentUser) localStorage.setItem(accountDataKey(), JSON.stringify(data)); else if (!localStorage.getItem('fieldmap-legacy-owner')) localStorage.setItem(KEY, JSON.stringify(data)); $('#sync span').textContent = currentUser ? '同步' : '登录同步'; if (currentUser && !applyingRemote) scheduleSync(); }
function updateAccessMode() { updatePublishAccess(); const readOnly = !currentUser; if (readOnly && mode !== 'point') setMode('point'); $('#auth-overlay').classList.add('hidden'); if (readOnly) { $('#modal').classList.add('hidden'); $('#palette-editor-modal').classList.add('hidden'); } $('#main-logout').classList.toggle('hidden', readOnly); $('#change-password').classList.toggle('hidden', readOnly); if (readOnly) closePasswordModal(); $('#sync span').textContent = readOnly ? '登录同步' : '同步'; $('#sync').title = readOnly ? '登录后可编辑和同步标注' : '查看使用说明'; $('#user-login').classList.toggle('hidden', !readOnly); $('#avatar-change').classList.toggle('hidden', readOnly); $('#avatar-reset').classList.toggle('hidden', readOnly || !avatarData); $('#user-menu-title').textContent = readOnly ? '用户中心' : currentUser.username; closeUserMenu(); $('#storage-mode').textContent = readOnly ? '只读浏览' : '账号同步'; $('#foot-help').textContent = readOnly ? '拖动地图浏览 · 登录后可编辑标注' : '拖动地图浏览，拖动点位可调整位置'; $('#edit-default-color').disabled = readOnly; $('#import').disabled = readOnly; document.querySelectorAll('.tools button, #draw-palette button, #palette button').forEach(button => { button.disabled = readOnly; }); $('#hint').textContent = readOnly ? '登录后可新建和编辑标注；当前为只读浏览。' : '点击地图添加标注，可自定义文字、颜色和备注。'; }
function scheduleSync() { syncVersion++; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 650); }
async function apiRequest(url, method = 'GET', body = undefined, token = legacyAuthToken) { const headers = {}; if (body !== undefined) headers['Content-Type'] = 'application/json'; if (token) headers.Authorization = `Bearer ${token}`; const response = await fetch(url, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) }); let payload = {}; try { payload = await response.json(); } catch {} if (!response.ok) throw new Error(payload.error || `请求失败 (${response.status})`); return payload; }
async function syncNow() { if (!currentUser || syncBusy) return; syncTimer = null; syncBusy = true; const sentVersion = syncVersion; $('#sync span').textContent = '正在同步'; try { const result = await apiRequest('/api/sync', 'PUT', { annotations: data }); lastRemoteUpdate = result.updatedAt; if (sentVersion !== syncVersion) scheduleSync(); else $('#sync span').textContent = '已同步'; const publicResult = await apiRequest('/api/public-map', 'GET', undefined, ''); broadcastData = ensureItems(publicResult.broadcastAnnotations || []); lastBroadcastUpdate = publicResult.broadcastUpdatedAt || 0; applyingRemote = true; render(); applyingRemote = false; } catch (error) { $('#sync span').textContent = '同步待重试'; console.warn('Sync unavailable:', error.message); } finally { syncBusy = false; } }
function mergeAnnotations(local, remote) { const merged = new Map(); for (const item of [...local, ...remote]) { const prev = merged.get(item.id); if (!prev || (item.updatedAt || 0) >= (prev.updatedAt || 0)) merged.set(item.id, item); } return [...merged.values()]; }
async function activateSession(result) { legacyAuthToken = ''; localStorage.removeItem('fieldmap-auth-token'); currentUser = result.user; applyAvatar(''); updateAccessMode(); loadAvatar(); localStorage.setItem('fieldmap-auth-user', JSON.stringify(currentUser)); const storageKey = accountDataKey(); const hadAccountData = localStorage.getItem(storageKey) !== null; if (hadAccountData) { try { data = ensureItems(JSON.parse(localStorage.getItem(storageKey))); } catch { data = []; } } else { const claimed = localStorage.getItem('fieldmap-legacy-owner'); if (!claimed) { data = ensureItems(data); localStorage.setItem('fieldmap-legacy-owner', currentUser.username); } else data = []; }
  try { const remote = await apiRequest('/api/sync'); restoreColorSettings(remote); lastRemoteUpdate = remote.updatedAt || 0; lastBroadcastUpdate = remote.broadcastUpdatedAt || 0; broadcastData = ensureItems(remote.broadcastAnnotations || []); if (lastRemoteUpdate && remote.annotations.length) data = hadAccountData ? mergeAnnotations(data, ensureItems(remote.annotations)) : ensureItems(remote.annotations); } catch (error) { if (error.message.includes('登录已失效')) throw error; }
  updateAccessMode(); $('#auth-message').textContent = ''; render(); scheduleSessionRefresh(); if (!lastRemoteUpdate && data.length) scheduleSync(); else $('#sync span').textContent = '已同步'; }
function forgetSession() { colorDirty = false; colorUpdatedAt = 0; applyColorSettings({ palette: BASE_COLORS, defaultColor: BASE_COLORS[0] }); clearTimeout(sessionRefreshTimer); currentUser = null; applyAvatar(''); legacyAuthToken = ''; localStorage.removeItem('fieldmap-auth-token'); localStorage.removeItem('fieldmap-auth-user'); updateAccessMode(); render(); }
function scheduleSessionRefresh(delay = SESSION_REFRESH_INTERVAL) { clearTimeout(sessionRefreshTimer); sessionRefreshTimer = setTimeout(async () => { if (!currentUser) return; try { await apiRequest('/api/auth/refresh', 'POST'); scheduleSessionRefresh(); } catch (error) { if (error.message.includes('登录已失效')) forgetSession(); else scheduleSessionRefresh(5 * 60 * 1000); } }, delay); }
async function restoreSession() { try { const result = await apiRequest('/api/auth/refresh', 'POST'); await activateSession(result); } catch { forgetSession(); await loadPublicMap(); } }
async function loadPublicMap() { try { const result = await apiRequest('/api/public-map', 'GET', undefined, ''); broadcastData = ensureItems(result.broadcastAnnotations || []); lastBroadcastUpdate = result.broadcastUpdatedAt || 0; render(); } catch {} }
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
  const username = fields.get('username').trim(), password = fields.get('password');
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
  } finally { button.disabled = false; }
}
$('#auth-form').onsubmit = event => submitAuth(event, 'login');
$('#register-form').onsubmit = event => submitAuth(event, 'register');

function closePasswordModal() {
  $('#password-modal').classList.add('hidden');
  $('#password-form').reset();
  $('#password-message').textContent = '';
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
  $('#avatar-reset').classList.toggle('hidden', !currentUser || !avatarData);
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
async function loadAvatar() {
  const id = currentUser?.id;
  if (!id) return;
  try {
    const result = await apiRequest('/api/avatar');
    if (currentUser?.id === id) applyAvatar(result.avatar);
  } catch (error) { console.warn('头像读取失败', error.message); }
}
async function saveAvatar(data) {
  const id = currentUser?.id;
  if (!id) return;
  const result = await apiRequest('/api/avatar', 'PUT', { avatar: data });
  if (currentUser?.id === id) { applyAvatar(result.avatar); closeUserMenu(); }
}
$('#avatar-change').onclick = () => $('#avatar-file').click();
$('#avatar-reset').onclick = async () => {
  try { await saveAvatar(''); } catch (error) { notify(error.message); }
};
let cropImage = null, cropZoom = 1, cropX = 0, cropY = 0, cropPointer = null;
function drawCrop() {
  if (!cropImage) return;
  const canvas = $('#crop-canvas'), ctx = canvas.getContext('2d'), side = canvas.width;
  const scale = Math.max(side / cropImage.width, side / cropImage.height) * cropZoom;
  const width = cropImage.width * scale, height = cropImage.height * scale;
  const maxX = (width - side) / 2, maxY = (height - side) / 2;
  cropX = Math.max(-maxX, Math.min(maxX, cropX));
  cropY = Math.max(-maxY, Math.min(maxY, cropY));
  ctx.clearRect(0, 0, side, side);
  ctx.drawImage(cropImage, (side-width)/2 + cropX, (side-height)/2 + cropY, width, height);
}
function closeCrop() {
  $('#crop-modal').classList.add('hidden');
  cropImage?.close();
  cropImage = null;
  cropPointer = null;
}
$('#crop-close').onclick = $('#crop-cancel').onclick = closeCrop;
$('#crop-zoom').oninput = event => { cropZoom = Number(event.target.value); drawCrop(); };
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
$('#crop-canvas').onpointerup = $('#crop-canvas').onpointercancel = () => { cropPointer = null; };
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
  } catch (error) { notify(error.message || '头像保存失败'); }
  finally { button.disabled = false; }
};
$('#avatar-file').onchange = async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) throw new Error('请选择不超过 10 MB 的图片');
    const image = await createImageBitmap(file);
    closeCrop();
    cropImage = image;
    cropZoom = 1; cropX = 0; cropY = 0;
    $('#crop-zoom').value = '1';
    closeUserMenu();
    $('#crop-modal').classList.remove('hidden');
    drawCrop();
  } catch (error) { notify(error.message || '图片读取失败'); }
};
function closeUserMenu() {
  $('#user-menu').classList.add('hidden');
  $('#user-avatar').setAttribute('aria-expanded', 'false');
}
$('#user-avatar').onclick = () => {
  const open = $('#user-menu').classList.toggle('hidden') === false;
  $('#user-avatar').setAttribute('aria-expanded', String(open));
};
$('#user-login').onclick = () => { closeUserMenu(); $('#sync').click(); };
document.addEventListener('click', event => { if (!event.target.closest('.user-center')) closeUserMenu(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeUserMenu(); });
$('#change-password').onclick = () => {
  closeUserMenu();
  closePasswordModal();
  $('#password-modal').classList.remove('hidden');
  $('#password-form [name="currentPassword"]').focus();
};
$('#password-close').onclick = closePasswordModal;
$('#password-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget, fields = new FormData(form);
  const currentPassword = fields.get('currentPassword'), newPassword = fields.get('newPassword');
  const message = $('#password-message'), button = form.querySelector('[type="submit"]');
  if (newPassword !== fields.get('confirmPassword')) {
    message.textContent = '两次输入的密码不一致';
    return;
  }
  button.disabled = true;
  message.textContent = '';
  try {
    await apiRequest('/api/auth/password', 'POST', { currentPassword, newPassword });
    clearTimeout(syncTimer);
    syncTimer = null;
    closePasswordModal();
    forgetSession();
    setAuthMode('login');
    $('#auth-overlay').classList.remove('hidden');
    $('#auth-message').textContent = '密码已修改，请使用新密码登录';
  } catch (error) {
    message.textContent = error.message;
  } finally { button.disabled = false; }
};

$('#main-logout').onclick = async () => { closeUserMenu(); $('#main-logout').disabled = true; try { await apiRequest('/api/auth/logout', 'POST'); clearTimeout(syncTimer); syncTimer = null; forgetSession(); } catch (error) { status(`退出失败：${error.message}`); } finally { $('#main-logout').disabled = false; } };
function status(text, good = false) { $('#status').innerHTML = `<i class="${good ? 'green' : ''}"></i>${text}`; }
function loadAMap(key) { return new Promise((resolve, reject) => { window._AMapSecurityConfig = { serviceHost: `${location.origin}/_AMapService` }; const script = document.createElement('script'); script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}`; script.onload = () => resolve(window.AMap); script.onerror = () => reject(new Error('高德地图加载失败，请检查网络、Key 和平台设置')); document.head.append(script); }); }
function convertGps(latlng) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('坐标转换超时')), 10000);
    try {
      // 使用高德支持的经纬度字符串，避免单点数组解析差异。
      AMap.convertFrom(`${latlng[1]},${latlng[0]}`, 'gps', (state, result) => {
        clearTimeout(timer);
        const loc = result?.locations?.[0];
        if (state === 'complete' && loc) resolve([loc.getLat(), loc.getLng()]);
        else reject(new Error('坐标转换失败'));
      });
    } catch (error) { clearTimeout(timer); reject(error); }
  });
}
async function convertLocationGps(latlng, isCurrent) {
  try { return await convertGps(latlng); }
  catch (error) {
    await new Promise(resolve => setTimeout(resolve, 700));
    if (!isCurrent()) throw error;
    return convertGps(latlng);
  }
}
function openBroadcastEditor(item) {
  if (currentUser?.role !== 'admin') return;
  editingBroadcast = item.id;
  editing = -1;
  draft = { ...item };
  showEditor();
  $('#modal-heading').textContent = '编辑广播标注';
  $('#delete').classList.remove('hidden');
}
async function saveBroadcastEdit(replacement) {
  if (currentUser?.role !== 'admin' || !editingBroadcast) return;
  const id = editingBroadcast;
  const annotations = replacement ? broadcastData.map(x => x.id === id ? replacement : x) : broadcastData.filter(x => x.id !== id);
  await apiRequest('/api/broadcast', 'PUT', { annotations });
  broadcastData = annotations;
  editingBroadcast = null;
  $('#modal').classList.add('hidden');
  render(false);
}
const handledMapClicks = new WeakSet();
let lastDrawingClick = null;
function addDrawingVertex(event) {
  if (!currentUser || mode === 'point' || !event.lnglat || !$('#modal').classList.contains('hidden')) return false;
  const original = event.originEvent;
  if (original) {
    if (handledMapClicks.has(original)) return true;
    handledMapClicks.add(original);
  }
  const lat = event.lnglat.getLat(), lng = event.lnglat.getLng();
  // Overlay and map callbacks may report the same click.
  if (lastDrawingClick && lastDrawingClick.lat === lat && lastDrawingClick.lng === lng) return true;
  const click = { lat, lng };
  lastDrawingClick = click;
  requestAnimationFrame(() => { if (lastDrawingClick === click) lastDrawingClick = null; });
  vertices.push([lat, lng]);
  updatePreview();
  return true;
}
function placePoint(event) {
  if (!currentUser || !event.lnglat || !$('#modal').classList.contains('hidden')) return;
  editingBroadcast = null;
  draft = { id: newId(), updatedAt: Date.now(), type: 'point', latlng: [event.lnglat.getLat(), event.lnglat.getLng()], color: selectedColor, coordSystem: 'GCJ02' };
  editing = -1;
  showEditor();
}
function polygonClick(event, type, open) {
  if ((mode === 'area' || mode === 'building') && mode === type) {
    if (currentUser) open();
    return;
  }
  if (mode === 'point') placePoint(event);
  else addDrawingVertex(event);
}
function overlayClick(event, open) {
  if (addDrawingVertex(event)) return;
  if (mode === 'point') open();
}
function addBroadcastPoint(x) { const node = document.createElement('div'); node.className = 'custom-pin broadcast-pin'; node.style.setProperty('--pin-color', itemColor(x)); node.textContent = itemTitle(x); const marker = new AMap.Marker({ position: [x.latlng[1], x.latlng[0]], content: node, offset: new AMap.Pixel(-12, -14), anchor: 'bottom-center', zIndex: 130, draggable: currentUser?.role === 'admin' && mode === 'point' });
  marker.on('click', e => overlayClick(e, () => openBroadcastEditor(x)));
  marker.on('dragend', async e => {
    if (currentUser?.role !== 'admin') return;
    editingBroadcast = x.id;
    try { await saveBroadcastEdit({ ...x, latlng: [e.lnglat.getLat(), e.lnglat.getLng()], updatedAt: Date.now() }); }
    catch { editingBroadcast = null; status('广播更新失败'); render(false); }
  });
  broadcastOverlays.push(marker); }
function addBroadcastPolygon(x) { const path = x.latlng.map(p => [p[1], p[0]]); const polygon = new AMap.Polygon({ path, strokeColor: itemColor(x), strokeWeight: 3, strokeOpacity: .95, strokeStyle: 'dashed', fillColor: itemColor(x), fillOpacity: .14, zIndex: 80 }); polygon.on('click', e => polygonClick(e, x.type, () => openBroadcastEditor(x))); broadcastOverlays.push(polygon); const center = [x.latlng.reduce((a, p) => a + p[1], 0) / x.latlng.length, x.latlng.reduce((a, p) => a + p[0], 0) / x.latlng.length]; const text = new AMap.Text({ text: itemTitle(x), position: center, anchor: 'center', style: { 'background-color': itemColor(x), color: '#fff', border: '2px dashed white', 'border-radius': '12px', padding: '5px 9px', 'font-size': '12px', 'font-weight': '700', 'box-shadow': '0 2px 7px #1a251d55' } }); text.on('click', e => { if (mode === x.type) polygonClick(e, x.type, () => openBroadcastEditor(x)); else overlayClick(e, () => openBroadcastEditor(x)); }); broadcastOverlays.push(text); }
function addBroadcastOverlay(x) { if (!Array.isArray(x.latlng)) return; if ((x.type === 'area' || x.type === 'building') && x.latlng.length >= 3) addBroadcastPolygon(x); else if (x.type === 'point' && x.latlng.length >= 2) addBroadcastPoint(x); }
function addPointMarker(x, i) { const node = document.createElement('div'); node.className = currentUser ? 'custom-pin' : 'custom-pin readonly-pin'; node.style.setProperty('--pin-color', itemColor(x)); node.textContent = itemTitle(x); const marker = new AMap.Marker({ position: [x.latlng[1], x.latlng[0]], content: node, offset: new AMap.Pixel(-12, -14), anchor: 'bottom-center', zIndex: 120, draggable: Boolean(currentUser) && mode === 'point' }); marker.on('click', e => overlayClick(e, () => { if (currentUser) openEditor(i); })); marker.on('dragend', e => { if (!currentUser) return; data[i].latlng = [e.lnglat.getLat(), e.lnglat.getLng()]; data[i].coordSystem = 'GCJ02'; data[i].updatedAt = Date.now(); persist(); }); overlays.push(marker); return marker; }
function addPolygon(x, i) { const path = x.latlng.map(p => [p[1], p[0]]); const polygon = new AMap.Polygon({ path, strokeColor: itemColor(x), strokeWeight: 3, strokeOpacity: .95, fillColor: itemColor(x), fillOpacity: .24, zIndex: 90 }); polygon.on('click', e => polygonClick(e, x.type, () => openEditor(i))); overlays.push(polygon); const center = [x.latlng.reduce((a, p) => a + p[1], 0) / x.latlng.length, x.latlng.reduce((a, p) => a + p[0], 0) / x.latlng.length]; const text = new AMap.Text({ text: itemTitle(x), position: center, anchor: 'center', style: { 'background-color': itemColor(x), color: '#fff', border: '2px solid white', 'border-radius': '12px', padding: '5px 9px', 'font-size': '12px', 'font-weight': '700', 'box-shadow': '0 2px 7px #1a251d55' } }); text.on('click', e => { if (mode === x.type) polygonClick(e, x.type, () => openEditor(i)); else overlayClick(e, () => { if (currentUser) openEditor(i); }); }); overlays.push(text); }
function render(save = true) { if (!map) return; if (overlays.length) map.remove(overlays); if (broadcastOverlays.length) map.remove(broadcastOverlays); overlays = []; broadcastOverlays = []; broadcastData.forEach(addBroadcastOverlay); data.forEach((x, i) => { if (x.type === 'area' || x.type === 'building') addPolygon(x, i); else addPointMarker(x, i); }); if (broadcastOverlays.length) map.add(broadcastOverlays); if (overlays.length) map.add(overlays); $('#count').textContent = data.length; const rows = filteredRows();
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  listPage = Math.min(listPage, pages);
  $('#page-info').textContent = `${listPage} / ${pages}`;
  $('#page-prev').disabled = listPage <= 1;
  $('#page-next').disabled = listPage >= pages;
  $('#list').innerHTML = rows.slice((listPage - 1) * PAGE_SIZE, listPage * PAGE_SIZE).map(({item: x, index}) =>
    `<article data-i="${index}">${(deleteSelecting || broadcastSelecting) ? '<input class="broadcast-select" type="checkbox" aria-label="选择标注">' : ''}<i class="row-dot" style="background:${esc(itemColor(x))}"></i><div><b>${esc(itemTitle(x))}</b><small>${kindLabel(x)}${x.note ? ` · ${esc(x.note)}` : ''}</small></div>${currentUser && !deleteSelecting && (index >= 0 || currentUser.role === 'admin') ? '<button class="row-edit">编辑</button>' : ''}</article>`
  ).join('') || '<div class="empty">没有匹配的标注。</div>';
  document.querySelectorAll('#list article').forEach(el => {
    const i = +el.dataset.i;
    const item = i >= 0 ? data[i] : broadcastData[-i - 1];
    const check = el.querySelector('.broadcast-select');
    if (check) {
      const selection = deleteSelecting ? selectedDelete : selectedBroadcast;
      check.checked = selection.has(item.id);
      check.onchange = () => { if (check.checked) selection.add(item.id); else selection.delete(item.id); updateSelectAll(); };
      check.onclick = e => e.stopPropagation();
    }
    el.onclick = e => {
      if (e.target.closest('.row-edit')) { if (i >= 0) openEditor(i); else openBroadcastEditor(item); }
      else focusAnnotation(item);
    };
  });
  updateSelectAll(); if (save) persist(); }
const drawer = $('.drawer'), drawerHandle = $('.grab');
let drawerState = 'half', drawerPointer = null, drawerDragged = false;
function setDrawerState(state) {
  drawerState = state;
  drawer.dataset.state = state;
  $('main').dataset.drawer = state;
  drawerHandle.setAttribute('aria-expanded', String(state !== 'collapsed'));
  if (state === 'collapsed') drawer.scrollTop = 0;
}
function moveDrawer(delta) {
  setDrawerState(delta > 0
    ? (drawerState === 'expanded' ? 'half' : 'collapsed')
    : (drawerState === 'collapsed' ? 'half' : 'expanded'));
}
setDrawerState('half');
drawerHandle.addEventListener('pointerdown', event => {
  if (!event.isPrimary) return;
  drawerPointer = event.clientY;
  drawerDragged = false;
  drawerHandle.setPointerCapture(event.pointerId);
});
drawerHandle.addEventListener('pointerup', event => {
  if (drawerPointer === null) return;
  const delta = event.clientY - drawerPointer;
  drawerPointer = null;
  if (Math.abs(delta) < 25) return;
  drawerDragged = true;
  moveDrawer(delta);
});
drawerHandle.addEventListener('pointercancel', () => { drawerPointer = null; });
drawerHandle.addEventListener('click', () => {
  if (drawerDragged) { drawerDragged = false; return; }
  setDrawerState(drawerState === 'collapsed' ? 'half' : 'collapsed');
});
// 内容区域在滚动到顶部后可使用与把手相同的手势。
let drawerTouchStart = null;
drawer.addEventListener('touchstart', event => {
  drawerTouchStart = null;
  if (innerWidth > 700 || event.touches.length !== 1 || event.target.closest('.grab, input, textarea, select')) return;
  drawerTouchStart = { y: event.touches[0].clientY, top: drawer.scrollTop <= 1 };
}, { passive: true });
drawer.addEventListener('touchmove', event => {
  if (!drawerTouchStart || event.touches.length !== 1) return;
  const y = event.touches[0].clientY;
  if (drawer.scrollTop > 1) {
    drawerTouchStart.top = false;
    drawerTouchStart.y = y;
    return;
  }
  if (!drawerTouchStart.top) {
    drawerTouchStart = { y, top: true };
    return;
  }
  const delta = y - drawerTouchStart.y;
  if (Math.abs(delta) < 25) return;
  if (event.cancelable) event.preventDefault();
  moveDrawer(delta);
  drawerTouchStart = null;
}, { passive: false });
drawer.addEventListener('touchend', () => { drawerTouchStart = null; });
drawer.addEventListener('touchcancel', () => { drawerTouchStart = null; });
function focusItem(i) { focusAnnotation(data[i]); }
function focusAnnotation(x) { if (!x || !map) return; if (x.type === 'point') map.setZoomAndCenter(17, [x.latlng[1], x.latlng[0]]); else { const path = x.latlng.map(p => [p[1], p[0]]); map.setFitView([new AMap.Polygon({ path })], false, [70, 50, 70, 50], 17); } if (innerWidth <= 700) setDrawerState('collapsed'); }
function colorKey() { return currentUser ? `fieldmap-colors:user:${encodeURIComponent(currentUser.username)}` : null; }
function validColorSettings(value) {
  const hex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
  return value && Array.isArray(value.palette) && value.palette.length === BASE_COLORS.length && value.palette.every(hex) && hex(value.defaultColor);
}
function applyColorSettings(value) {
  COLORS = [...value.palette];
  defaultColor = value.defaultColor;
  selectedColor = defaultColor;
  refreshPalettes();
}
function queueColorSettings() {
  const key = colorKey();
  if (!key) return;
  colorDirty = true;
  localStorage.setItem(key, JSON.stringify({ palette: COLORS, defaultColor, dirty: true }));
  saveColorSettings();
}
async function saveColorSettings() {
  if (!currentUser || !colorDirty || colorSaving) return;
  const key = colorKey(), snapshot = localStorage.getItem(key);
  if (!snapshot) return;
  const settings = JSON.parse(snapshot);
  colorSaving = true;
  try {
    const result = await apiRequest('/api/color-settings', 'PUT', { palette: settings.palette, defaultColor: settings.defaultColor });
    if (colorKey() === key && localStorage.getItem(key) === snapshot) {
      colorUpdatedAt = result.colorUpdatedAt;
      colorDirty = false;
      localStorage.setItem(key, JSON.stringify({ ...settings, dirty: false }));
    }
  } catch (error) { console.warn('颜色同步失败', error.message); }
  finally {
    colorSaving = false;
    if (colorDirty && colorKey() === key && localStorage.getItem(key) !== snapshot) saveColorSettings();
  }
}
function restoreColorSettings(remote) {
  const key = colorKey();
  let local;
  try { local = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
  colorUpdatedAt = remote.colorUpdatedAt || 0;
  colorDirty = false;
  if (validColorSettings(local) && local.dirty) {
    applyColorSettings(local);
    colorDirty = true;
    saveColorSettings();
  } else if (validColorSettings(remote.colorSettings)) {
    applyColorSettings(remote.colorSettings);
    localStorage.setItem(key, JSON.stringify({ ...remote.colorSettings, dirty: false }));
  } else if (validColorSettings(local)) {
    applyColorSettings(local);
    queueColorSettings();
  } else {
    // 将旧版浏览器颜色迁移到首次登录的账号。
    let palette;
    try { palette = JSON.parse(localStorage.getItem('fieldmap-color-palette') || 'null'); } catch {}
    const legacy = { palette: palette || [...BASE_COLORS], defaultColor: localStorage.getItem('fieldmap-default-color') || BASE_COLORS[0] };
    const claimed = localStorage.getItem('fieldmap-colors-legacy-owner');
    if (!claimed && validColorSettings(legacy)) {
      applyColorSettings(legacy);
      localStorage.setItem('fieldmap-colors-legacy-owner', currentUser.username);
      queueColorSettings();
    } else applyColorSettings({ palette: BASE_COLORS, defaultColor: BASE_COLORS[0] });
  }
}
function setColor(c, makeDefault = false) { selectedColor = c; if (makeDefault) { defaultColor = c; queueColorSettings(); } $('#edit-default-color').style.setProperty('--default-color', c); document.querySelectorAll('#draw-palette button[data-color], #palette button[data-color]').forEach(b => b.classList.toggle('sel', b.dataset.color === c)); if (mode !== 'point' && vertices.length) updatePreview(); }
function renderPalette(el) { el.innerHTML = ''; COLORS.forEach(c => { const b = document.createElement('button'); b.dataset.color = c; b.style.background = c; b.title = c; b.onclick = () => setColor(c, el.id === 'draw-palette'); el.append(b); }); }
function refreshPalettes() { renderPalette($('#palette')); renderPalette($('#draw-palette')); setColor(selectedColor); }
refreshPalettes();
let pendingPalette = [...COLORS];
function openPaletteEditor() { if (!currentUser) return; pendingPalette = [...COLORS]; const grid = $('#palette-editor-grid'); grid.innerHTML = ''; pendingPalette.forEach((c, i) => { const row = document.createElement('label'); row.className = 'palette-edit-item'; const name = document.createElement('span'); name.textContent = `颜色 ${i + 1}`; const input = document.createElement('input'); input.type = 'color'; input.value = c; input.setAttribute('aria-label', `编辑颜色 ${i + 1}`); input.oninput = () => { pendingPalette[i] = input.value; row.style.setProperty('--sample-color', input.value); }; row.style.setProperty('--sample-color', c); row.append(name, input); grid.append(row); }); $('#palette-editor-modal').classList.remove('hidden'); }
$('#edit-default-color').onclick = openPaletteEditor;
$('#palette-editor-close').onclick = $('#palette-cancel').onclick = () => $('#palette-editor-modal').classList.add('hidden');
$('#palette-reset').onclick = () => { pendingPalette = [...BASE_COLORS]; $('#palette-editor-modal').classList.add('hidden'); COLORS = [...BASE_COLORS]; if (!COLORS.includes(defaultColor)) defaultColor = COLORS[0]; selectedColor = defaultColor; refreshPalettes(); queueColorSettings(); };
$('#palette-save').onclick = () => { const selectedIndex = COLORS.indexOf(defaultColor); COLORS = [...pendingPalette]; if (selectedIndex >= 0) defaultColor = COLORS[selectedIndex]; else if (!COLORS.includes(defaultColor)) defaultColor = COLORS[0]; selectedColor = defaultColor; $('#palette-editor-modal').classList.add('hidden'); refreshPalettes(); queueColorSettings(); };
function showEditor() { if (!currentUser) return; $('#title').value = draft.title || ''; $('#note').value = draft.note || ''; setColor(draft.color || selectedColor); $('#modal-heading').textContent = editing < 0 ? `新建${kindLabel(draft)}标注` : `编辑${kindLabel(draft)}标注`; $('#modal-subtitle').textContent = '地图上显示文字、颜色和备注均可自定义'; $('#delete').classList.toggle('hidden', editing < 0); $('#modal').classList.remove('hidden'); $('#title').focus(); }
let draft = {};
let editingBroadcast = null;
function openEditor(i) { if (!currentUser) return; editingBroadcast = null; editing = i; draft = { ...data[i] }; showEditor(); }
function removePreview() { if (preview && map) map.remove(preview); preview = null; }
function updatePreview() { removePreview(); if (!vertices.length) { $('#drawhint').textContent = '点击地图添加顶点'; return; } const path = vertices.map(p => [p[1], p[0]]); preview = vertices.length > 2 ? new AMap.Polygon({ path, clickable: false, strokeColor: selectedColor, strokeWeight: 2, strokeStyle: 'dashed', fillColor: selectedColor, fillOpacity: .13 }) : new AMap.Polyline({ path, clickable: false, strokeColor: selectedColor, strokeWeight: 2, strokeStyle: 'dashed' }); map.add(preview); $('#drawhint').textContent = `已选 ${vertices.length} 个点`; }
function pointInsideArea(point, ring) {
  const [lat, lng] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [aLat, aLng] = ring[i], [bLat, bLng] = ring[j];
    if ((aLat > lat) !== (bLat > lat) && lng < (bLng - aLng) * (lat - aLat) / (bLat - aLat) + aLng) inside = !inside;
  }
  return inside;
}
function areaEdgesIntersect(a, b, c, d) {
  const cross = (p, q, r) => (q[0]-p[0])*(r[1]-p[1]) - (q[1]-p[1])*(r[0]-p[0]);
  const on = (p, q, r) => Math.abs(cross(p,q,r)) < 1e-12 &&
    r[0] >= Math.min(p[0],q[0])-1e-10 && r[0] <= Math.max(p[0],q[0])+1e-10 &&
    r[1] >= Math.min(p[1],q[1])-1e-10 && r[1] <= Math.max(p[1],q[1])+1e-10;
  return (cross(a,b,c)*cross(a,b,d) < 0 && cross(c,d,a)*cross(c,d,b) < 0) ||
    on(a,b,c) || on(a,b,d) || on(c,d,a) || on(c,d,b);
}
function hasNestedArea(ring) {
  return [...data, ...broadcastData].some(item => {
    const other = item.latlng;
    if (item.type !== 'area' || !Array.isArray(other) || other.length < 3) return false;
    if (ring.some(p => pointInsideArea(p, other)) || other.some(p => pointInsideArea(p, ring))) return true;
    return ring.some((p, i) => other.some((q, j) =>
      areaEdgesIntersect(p, ring[(i+1)%ring.length], q, other[(j+1)%other.length])));
  });
}
function finishDrawing() { if (!currentUser) return; if (vertices.length < 3) { $('#drawhint').textContent = '至少需要 3 个点'; return; } if (mode === 'area' && hasNestedArea(vertices)) { return; } draft = { id: newId(), updatedAt: Date.now(), type: mode, latlng: [...vertices], color: selectedColor, coordSystem: 'GCJ02' }; editing = -1; vertices = []; removePreview(); $('#drawhint').textContent = '点击地图添加顶点'; showEditor(); }
function setMode(newMode) { if (!currentUser && newMode !== 'point') return; mode = newMode; vertices = []; removePreview(); document.querySelectorAll('.tools button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode)); const drawing = mode !== 'point'; $('#drawbar').classList.toggle('hidden', !drawing); if (map) render(false); $('#hint').textContent = currentUser ? (mode === 'point' ? '点击地图放置点位；可自定义显示文字、颜色和备注。' : mode === 'area' ? '逐点勾勒区域边界，至少 3 个点，再点“完成”。' : '逐点勾勒楼栋外轮廓，至少 3 个点，再点“完成”。') : '登录后可新建和编辑标注；当前为只读浏览。'; }
document.querySelectorAll('.tools button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('#finish').onclick = finishDrawing; $('#undo').onclick = () => { vertices.pop(); updatePreview(); }; $('#cancel-draw').onclick = () => setMode('point');
$('#save').onclick = async () => { if (!currentUser) return; const title = $('#title').value.trim() || kindLabel(draft); const next = { ...draft, id: draft.id || newId(), title, note: $('#note').value.trim(), color: selectedColor, coordSystem: 'GCJ02', updatedAt: Date.now() }; if (editingBroadcast) {
    try { await saveBroadcastEdit(next); } catch { status('广播更新失败'); }
    return;
  }
  if (editing >= 0) data[editing] = next; else data.push(next); editing = -1; draft = {}; $('#modal').classList.add('hidden'); render(); };
$('#delete').onclick = async () => {
  if (editingBroadcast) {
    if (currentUser?.role !== 'admin' || !await ask('删除这条广播标注？')) return;
    try { await saveBroadcastEdit(null); } catch { status('广播删除失败'); }
    return;
  }
  if (!currentUser || editing < 0) return; data.splice(editing, 1); editing = -1; draft = {}; $('#modal').classList.add('hidden'); render(); };
$('#close').onclick = () => { editingBroadcast = null; editing = -1; draft = {}; $('#modal').classList.add('hidden'); };
$('#fit-all').onclick = () => { if (overlays.length) map.setFitView(overlays, false, [70, 50, 70, 50], 16); else map.setZoomAndCenter(14, [104, 35]); };
$('#search-go').onclick = () => {
  const q = $('#search').value.trim().toLowerCase();
  if (!q) return;
  const match = x => `${itemTitle(x)} ${x.note || ''} ${kindLabel(x)}`.toLowerCase().includes(q);
  const found = [...data, ...broadcastData].find(match);
  if (found) focusAnnotation(found);
  else notify('没有找到这条标注');
}; $('#search').onkeydown = e => { if (e.key === 'Enter') $('#search-go').click(); };
let locationWatch = null, locationMarker = null, locationNode = null, lastUserLocation = null;
let locationRequest = 0, locationWatchGeneration = 0, userHeading = null, orientationListening = false;
function updateLocationHeading(heading) {
  if (!Number.isFinite(heading)) return;
  userHeading = (heading + 360) % 360;
  if (locationNode) {
    locationNode.style.setProperty('--heading', `${userHeading}deg`);
    locationNode.classList.add('has-heading');
  }
}
function onLocationOrientation(event) {
  if (Number.isFinite(event.webkitCompassHeading)) updateLocationHeading(event.webkitCompassHeading);
  else if (event.absolute && Number.isFinite(event.alpha)) updateLocationHeading(360 - event.alpha);
}
function enableLocationOrientation() {
  if (orientationListening) return;
  const listen = () => {
    if (orientationListening) return;
    window.addEventListener('deviceorientationabsolute', onLocationOrientation);
    window.addEventListener('deviceorientation', onLocationOrientation);
    orientationListening = true;
  };
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then(permission => { if (permission === 'granted') listen(); }).catch(() => {});
  } else listen();
}
function centerOnUserRadius(point) {
  const [lng, lat] = point;
  const angularRadius = 2500 / 6378137;
  const latitude = lat * Math.PI / 180;
  const latitudeDelta = angularRadius * 180 / Math.PI;
  const longitudeDelta = angularRadius / Math.max(Math.cos(latitude), 0.01) * 180 / Math.PI;
  const bounds = new AMap.Bounds(
    new AMap.LngLat(lng - longitudeDelta, lat - latitudeDelta),
    new AMap.LngLat(lng + longitudeDelta, lat + latitudeDelta)
  );
  // 将半径 2.5 公里的范围完整放入当前地图视口。
  map.setBounds(bounds, true, [0, 0, 0, 0]);
  map.setCenter(point, true);
}
function showUserLocation(point, heading) {
  if (Number.isFinite(heading)) updateLocationHeading(heading);
  if (!locationMarker) {
    locationNode = document.createElement('div');
    locationNode.className = 'user-location';
    locationNode.innerHTML = '<span class="user-heading"></span><span class="user-dot"></span>';
    refreshLocationAvatar();
    if (userHeading !== null) updateLocationHeading(userHeading);
    locationMarker = new AMap.Marker({ position: point, content: locationNode, anchor: 'center', zIndex: 200 });
    map.add(locationMarker);
  } else locationMarker.setPosition(point);
}
function focusUserFromLocateButton(point) {
  if (innerWidth > 700) { map.setZoomAndCenter(17, point); return; }
  map.setZoomAndCenter(17, point, true);
  const mapRect = map.getContainer().getBoundingClientRect();
  const drawerRect = drawer.getBoundingClientRect();
  const visibleHeight = Math.max(0, Math.min(mapRect.height, drawerRect.top - mapRect.top));
  if (!visibleHeight) return;
  const target = map.lngLatToContainer(point);
  const center = map.lngLatToContainer(map.getCenter());
  const desiredX = mapRect.width / 2, desiredY = visibleHeight / 2;
  const adjustedCenter = map.containerToLngLat(new AMap.Pixel(
    center.getX() + target.getX() - desiredX,
    center.getY() + target.getY() - desiredY
  ));
  map.setCenter(adjustedCenter, true);
}
$('#locate').onclick = () => {
  initialCenterPending = false;
  if (!map || !AMap) { notify('地图尚未加载'); return; }
  if (!navigator.geolocation) { notify('当前浏览器不支持定位'); return; }
  if (!window.isSecureContext) { notify('定位需要 HTTPS 或 localhost'); return; }
  enableLocationOrientation();
  if (locationWatch !== null) { if (lastUserLocation) focusUserFromLocateButton(lastUserLocation); return; }
  locationRequest++;
  const generation = ++locationWatchGeneration;
  const isCurrent = () => generation === locationWatchGeneration;
  let centerNext = true, converting = false;
  const stopWithNotice = message => {
    if (!isCurrent()) return;
    locationWatchGeneration++;
    if (locationWatch !== null) navigator.geolocation.clearWatch(locationWatch);
    locationWatch = null;
    notify(message);
  };
  locationWatch = navigator.geolocation.watchPosition(async position => {
    if (!isCurrent() || converting) return;
    converting = true;
    const { latitude, longitude, heading } = position.coords;
    if (Number.isFinite(heading)) updateLocationHeading(heading);
    let coordinates;
    try {
      coordinates = await convertLocationGps([latitude, longitude], isCurrent);
    } catch {
      stopWithNotice('定位坐标转换失败，请重试');
      return;
    } finally { converting = false; }
    if (!isCurrent()) return;
    const [lat, lng] = coordinates;
    const point = [lng, lat];
    lastUserLocation = point;
    showUserLocation(point, heading);
    if (centerNext) {
      try { focusUserFromLocateButton(point); }
      catch (error) { console.warn('定位视图调整失败', error); map.setZoomAndCenter(17, point); }
      centerNext = false;
    }
  }, error => {
    stopWithNotice(error.code === 1 ? '请允许浏览器访问位置' : '定位失败，请检查定位权限和网络');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
};
window.addEventListener('pagehide', () => {
  locationWatchGeneration++;
  if (locationWatch !== null) navigator.geolocation.clearWatch(locationWatch);
  locationWatch = null;
  lastUserLocation = null;
  locationRequest++;
  window.removeEventListener('deviceorientationabsolute', onLocationOrientation);
  window.removeEventListener('deviceorientation', onLocationOrientation);
  orientationListening = false;
});
let mapStyle = 'normal';
try { if (localStorage.getItem('note-atlas-theme') === 'dark') mapStyle = 'dark'; } catch {}
function applyMapTheme() {
  document.documentElement.dataset.theme = mapStyle;
  const button = $('#layers');
  button.setAttribute('aria-pressed', String(mapStyle === 'dark'));
  button.title = mapStyle === 'dark' ? '切换浅色地图和界面' : '切换深色地图和界面';
}
applyMapTheme();
$('#layers').onclick = () => {
  if (!map) { notify('地图尚未加载'); return; }
  const nextStyle = mapStyle === 'normal' ? 'dark' : 'normal';
  map.setMapStyle(`amap://styles/${nextStyle}`);
  mapStyle = nextStyle;
  applyMapTheme();
  try { localStorage.setItem('note-atlas-theme', mapStyle); } catch {}
};
$('#sync').onclick = () => { if (!currentUser) { setAuthMode('login'); $('#auth-overlay').classList.remove('hidden'); $('#auth-username').focus(); } else $('#help-modal').classList.remove('hidden'); }; $('#help-close').onclick = () => $('#help-modal').classList.add('hidden');
function download(text, name, type) { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type })); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
$('#export').onclick = () => { const fc = { type: 'FeatureCollection', name: '浦江地图标注', features: data.map(x => ({ type: 'Feature', properties: { title: x.title || '', note: x.note || '', color: itemColor(x), kind: x.type || 'point', coordSystem: 'GCJ02' }, geometry: x.type === 'area' || x.type === 'building' ? { type: 'Polygon', coordinates: [[...x.latlng.map(p => [p[1], p[0]]), [x.latlng[0][1], x.latlng[0][0]]]] } : { type: 'Point', coordinates: [x.latlng[1], x.latlng[0]] } })) }; download(JSON.stringify(fc, null, 2), 'pujiang-map-notes.geojson', 'application/geo+json'); };
$('#import').onclick = () => { if (currentUser) $('#file').click(); };
async function convertImportedCoordinates(coords, gcj) { const pairs = gcj ? coords : await Promise.all(coords.map(p => convertGps(p))); return pairs; }
$('#file').onchange = async e => { if (!currentUser) { e.target.value = ''; return; } const f = e.target.files?.[0]; if (!f) return; try { const text = await f.text(); let features; if (f.name.toLowerCase().endsWith('.kml') || text.trimStart().startsWith('<?xml')) { const xml = new DOMParser().parseFromString(text, 'application/xml'); if (xml.querySelector('parsererror')) throw new Error('KML 格式错误'); features = [...xml.querySelectorAll('Placemark')].flatMap(pm => { const title = pm.querySelector('name')?.textContent?.trim() || ''; const note = pm.querySelector('description')?.textContent?.trim() || ''; const point = pm.querySelector('Point coordinates'); const polygon = pm.querySelector('Polygon outerBoundaryIs LinearRing coordinates'); const coordNode = point || polygon; if (!coordNode) return []; const coords = coordNode.textContent.trim().split(/\s+/).map(x => x.split(',').slice(0, 2).map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite)).map(([lon, lat]) => [lat, lon]); return coords.length ? [{ properties: { title, note }, geometry: { type: point ? 'Point' : 'Polygon', coordinates: point ? [coords[0][1], coords[0][0]] : [coords.map(p => [p[1], p[0]])] } }] : []; }); } else { const json = JSON.parse(text); features = json.type === 'FeatureCollection' ? json.features : json.type === 'Feature' ? [json] : []; }
    const incoming = []; for (const f of features) { const p = f.properties || {}, g = f.geometry, gcj = p.coordSystem === 'GCJ02', kind = p.kind === 'building' ? 'building' : 'area'; if (g?.type === 'Point') { const coords = await convertImportedCoordinates([[g.coordinates[1], g.coordinates[0]]], gcj); incoming.push({ id: newId(), updatedAt: Date.now(), type: 'point', title: p.title || p.name || '', note: p.note || p.description || '', color: p.color || selectedColor, latlng: coords[0], coordSystem: 'GCJ02' }); } else if (g?.type === 'Polygon') { let ring = g.coordinates[0].map(c => [c[1], c[0]]); if (ring.length > 3 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]) ring.pop(); let coords = await convertImportedCoordinates(ring, gcj); incoming.push({ id: newId(), updatedAt: Date.now(), type: kind, title: p.title || p.name || '', note: p.note || p.description || '', color: p.color || selectedColor, latlng: coords, coordSystem: 'GCJ02' }); } }
    if (!incoming.length) throw new Error('文件里没有可识别的点或区域'); data.push(...incoming); render(); map.setFitView(overlays, false, [60, 40, 60, 40], 16); notify(`导入 ${incoming.length} 条`);
  } catch (err) { notify(`导入失败：${err.message}`); } e.target.value = ''; };

async function migrateCoordinates() { for (const x of data) { if (x.coordSystem === 'GCJ02' || !x.latlng) continue; if (x.type === 'point') x.latlng = await convertGps(x.latlng); else x.latlng = await Promise.all(x.latlng.map(convertGps)); x.coordSystem = 'GCJ02'; } }
const SHANGHAI_CENTER = [121.47, 31.23];
let initialCenterPending = false;
function centerOnInitialLocation() {
  if (!window.isSecureContext || !navigator.geolocation) return;
  initialCenterPending = true;
  const cancel = () => { initialCenterPending = false; };
  map.on('dragstart', cancel);
  map.on('zoomstart', cancel);
  const request = locationRequest;
  navigator.geolocation.getCurrentPosition(async position => {
    try {
      if (request !== locationRequest) return;
      const [lat, lng] = await convertGps([position.coords.latitude, position.coords.longitude]);
      if (request !== locationRequest) return;
      showUserLocation([lng, lat], position.coords.heading);
      if (!initialCenterPending) return;
      initialCenterPending = false;
      centerOnUserRadius([lng, lat]);
    } catch { cancel(); }
  }, cancel, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function') enableLocationOrientation();
}
async function start() { try { const r = await fetch('/api/amap-config'); if (!r.ok) throw new Error('服务端未读到 AMAP_KEY，请检查项目根目录 .env'); const { key } = await r.json(); AMap = await loadAMap(key); map = new AMap.Map('map', { zoom: 11, center: SHANGHAI_CENTER, viewMode: '2D', mapStyle: `amap://styles/${mapStyle}`, resizeEnable: true, doubleClickZoom: true }); centerOnInitialLocation();
  let mapClickTimer = null;
  const cancelMapClick = () => { clearTimeout(mapClickTimer); mapClickTimer = null; };
  map.on('dblclick', cancelMapClick);
  map.on('zoomstart', cancelMapClick);
  map.on('click', e => {
    cancelMapClick();
    if (!currentUser || !$('#modal').classList.contains('hidden')) return;
    mapClickTimer = setTimeout(() => {
      mapClickTimer = null;
      if (!currentUser || !$('#modal').classList.contains('hidden')) return;
      if (mode === 'point') placePoint(e); else addDrawingVertex(e);
    }, 300);
  }); await migrateCoordinates(); render(); await restoreSession(); status(currentUser ? '高德在线地图 · 账号标注同步已就绪' : '高德在线地图 · 只读浏览', true); } catch (err) { status('地图未连接'); $('#list').innerHTML = `<div class="empty">${esc(err.message)}<br>检查 .env 配置和网络后刷新页面。</div>`; console.error(err); } }

window.addEventListener('offline', () => status('离线 · 高德底图需要网络'));
setInterval(async () => { if (!currentUser || syncBusy || syncTimer) return; if (colorDirty) saveColorSettings(); try { const remote = await apiRequest('/api/sync'); if (!colorDirty && remote.colorUpdatedAt > colorUpdatedAt && validColorSettings(remote.colorSettings)) { colorUpdatedAt = remote.colorUpdatedAt; applyColorSettings(remote.colorSettings); localStorage.setItem(colorKey(), JSON.stringify({ ...remote.colorSettings, dirty: false })); } const personalChanged = remote.updatedAt > lastRemoteUpdate; const broadcastChanged = (remote.broadcastUpdatedAt || 0) > lastBroadcastUpdate; if (personalChanged || broadcastChanged) { if (personalChanged) { data = ensureItems(remote.annotations); lastRemoteUpdate = remote.updatedAt; } if (broadcastChanged) { broadcastData = ensureItems(remote.broadcastAnnotations || []); lastBroadcastUpdate = remote.broadcastUpdatedAt; } applyingRemote = true; render(); applyingRemote = false; } } catch {} }, 15000);

let deleteSelecting = false;
const selectedDelete = new Set();
let listQuery = '';
const PAGE_SIZE = 10;
let listPage = 1;
function filteredRows() {
  const rows = data.map((item, index) => ({ item, index }));
  if (currentUser?.role === 'admin') {
    const ids = new Set(data.map(item => item.id));
    broadcastData.forEach((item, i) => { if (!ids.has(item.id)) rows.push({ item, index: -i - 1 }); });
  }
  return rows.filter(row => matchesList(row.item));
}
$('#page-prev').onclick = () => { listPage--; render(false); };
$('#page-next').onclick = () => { listPage++; render(false); };
function matchesList(x) {
  return `${itemTitle(x)} ${x.note || ''} ${kindLabel(x)}`.toLowerCase().includes(listQuery);
}
function updateSelectAll() {
  const ids = filteredRows().map(row => row.item.id);
  const selection = deleteSelecting ? selectedDelete : selectedBroadcast;
  const count = ids.filter(id => selection.has(id)).length;
  $('#select-all-label').hidden = !(deleteSelecting || broadcastSelecting);
  $('#select-all').checked = ids.length > 0 && count === ids.length;
  $('#select-all').indeterminate = count > 0 && count < ids.length;
  $('#select-all').disabled = !ids.length;
}
$('#list-search').oninput = event => { listQuery = event.target.value.trim().toLowerCase(); listPage = 1; render(false); };
$('#select-all').onchange = event => {
  const selection = deleteSelecting ? selectedDelete : selectedBroadcast;
  filteredRows().forEach(({item}) => event.target.checked ? selection.add(item.id) : selection.delete(item.id));
  render(false);
};
function endDeleteSelection() {
  deleteSelecting = false;
  selectedDelete.clear();
  updatePublishAccess();
  render(false);
}
$('#batch-delete').onclick = () => {
  if (!currentUser) return;
  deleteSelecting = true;
  selectedDelete.clear();
  updatePublishAccess();
  render(false);
};
$('#cancel-delete').onclick = endDeleteSelection;
$('#confirm-delete').onclick = async () => {
  if (!currentUser || !deleteSelecting || !selectedDelete.size) return;
  if (!await ask(`删除所选 ${selectedDelete.size} 条标注？已广播的标注也会移除。`)) return;
  try {
    if (currentUser.role === 'admin' && broadcastData.some(x => selectedDelete.has(x.id))) {
      await apiRequest('/api/broadcast', 'PUT', { annotations: broadcastData.filter(x => !selectedDelete.has(x.id)) });
      broadcastData = broadcastData.filter(x => !selectedDelete.has(x.id));
    }
    data = data.filter(x => !selectedDelete.has(x.id));
    endDeleteSelection();
    render();
  } catch { status('删除广播失败，请重试'); }
};
let broadcastSelecting = false;
const selectedBroadcast = new Set();
function updatePublishAccess() {
  if (!currentUser) { deleteSelecting = false; selectedDelete.clear(); }
  $('#batch-delete').hidden = !currentUser || deleteSelecting || broadcastSelecting;
  $('#confirm-delete').hidden = !deleteSelecting;
  $('#cancel-delete').hidden = !deleteSelecting;
  const allowed = currentUser?.role === 'admin';
  if (!allowed) { broadcastSelecting = false; selectedBroadcast.clear(); }
  $('#publish-map').hidden = !allowed || broadcastSelecting || deleteSelecting;
  $('#submit-broadcast').hidden = !allowed || !broadcastSelecting;
  $('#cancel-broadcast').hidden = !allowed || !broadcastSelecting;
}
function endBroadcastSelection() {
  broadcastSelecting = false;
  selectedBroadcast.clear();
  updatePublishAccess();
  render();
}
$('#publish-map').onclick = () => {
  if (currentUser?.role !== 'admin') return;
  broadcastSelecting = true;
  selectedBroadcast.clear();
  broadcastData.forEach(item => selectedBroadcast.add(item.id));
  updatePublishAccess();
  render();
};
$('#cancel-broadcast').onclick = endBroadcastSelection;
$('#submit-broadcast').onclick = async () => {
  if (currentUser?.role !== 'admin' || !broadcastSelecting) return;
  const available = new Map([...broadcastData, ...data].map(item => [item.id, item]));
  const annotations = [...available.values()].filter(item => selectedBroadcast.has(item.id));
  if (!annotations.length) { status('请先选择要广播的标注'); return; }
  if (!await ask(`发布所选 ${annotations.length} 条标注并替换现有广播？`)) return;
  try {
    await apiRequest('/api/broadcast', 'PUT', { annotations });
    endBroadcastSelection();
    await loadPublicMap();
    status('广播已更新', true);
  } catch { status('广播失败'); }
};

// Ignore rapid repeats and keep asynchronous actions locked until completion.
function guardRepeatedClicks(button, interval = 700) {
  const action = button.onclick;
  if (!action) return;
  let lastClick = -Infinity, pending = false;
  button.onclick = async function(event) {
    const now = performance.now();
    if (pending || now - lastClick < interval) return;
    lastClick = now;
    pending = true;
    try { await action.call(this, event); }
    finally { pending = false; }
  };
}
['#locate', '#layers', '#search-go', '#save', '#delete', '#confirm-delete',
 '#submit-broadcast', '#main-logout', '#avatar-reset'].forEach(selector => guardRepeatedClicks($(selector)));

updateAccessMode();
start();
