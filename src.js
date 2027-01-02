import './style.css';
import layout from './app/layout.html?raw';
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

$('#app').innerHTML = layout;

// 各模块在这里连接。事件触发时才需要访问其他模块的最新状态。
const avatar = initAvatar();
const { drawer, setDrawerState } = initDrawer();
const editor = initEditor(render, color => palette.setColor(color), (point, zoom) => mapLocation.focusMap(point, zoom));
const palette = initPalette(editor.refreshPreviewColor);
const sync = initSync(render, palette, migrateCoordinates, () => renderList());
const mapLocation = initLocation(drawer, avatar.attachLocationAvatar);
const { renderOverlays, getOverlays, updateLabels, bindGestures } = initOverlays(editor, sync.persist, mapLocation);
const { focusAnnotation } = initNavigation(setDrawerState, getOverlays, mapLocation);
const { renderList, updatePublishAccess } = initList({
  render,
  editor,
  focusAnnotation,
  loadPublicMap: sync.loadPublicMap,
  listVersions: sync.listVersions,
});
const auth = initAuth({ render, sync, palette, avatar, editor, updatePublishAccess });
const mapStyle = initTheme();
initFileActions(render, getOverlays);

// 先标记待同步的本地修改，列表才能立即显示最新内容。
function render(save = true) {
  if (!map) return;
  renderOverlays();
  if (save) sync.persist();
  renderList();
}

async function start() {
  try {
    await createMap(mapStyle);
    map.on('zoomchange', updateLabels);
    map.on('zoomend', updateLabels);
    map.on('moveend', updateLabels);
    const viewportObserver = new ResizeObserver(updateLabels);
    viewportObserver.observe(map.getContainer());
    bindGestures();
    mapLocation.centerOnInitialLocation();
    editor.bindMapClicks();
    render(false);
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
