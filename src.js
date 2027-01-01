import './style.css';
import { $, esc, status, guardActionButtons } from './app/dom.js';
import { state } from './app/state.js';
import { map, createMap } from './app/amap.js';
import { initAvatar } from './app/avatar.js';
import { initDrawer } from './app/drawer.js';
import { initTheme } from './app/theme.js';
import { initLocation } from './app/location.js';
import { initPalette } from './app/palette.js';
import { initEditor } from './app/editor.js';
import { initOverlays } from './app/overlays.js';
import { initNavigation } from './app/navigation.js';
import { initList } from './app/list.js';
import { initFileActions, migrateCoordinates } from './app/files.js';
import { initSync } from './app/sync.js';
import { initAuth } from './app/auth.js';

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
