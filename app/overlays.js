import { map, AMap } from './amap.js';
import { state } from './state.js';
import { itemTitle } from './annotations.js';
import { itemColor } from './palette.js';

// 标注保存为 [纬度, 经度]，只有传给高德时才交换顺序。
function toMapPoint([lat, lng]) {
  return [lng, lat];
}

export function initOverlays(editor, persist) {
  let personal = [];
  let broadcasts = [];

  function createMarker(item, index, broadcast, open) {
    const node = document.createElement('div');
    node.className = broadcast
      ? 'custom-pin broadcast-pin'
      : state.user
        ? 'custom-pin'
        : 'custom-pin readonly-pin';
    node.style.setProperty('--pin-color', itemColor(item));
    node.textContent = itemTitle(item);
    const canMove = broadcast ? state.user?.role === 'admin' : Boolean(state.user);
    const marker = new AMap.Marker({
      position: toMapPoint(item.latlng),
      content: node,
      offset: new AMap.Pixel(-12, -14),
      anchor: 'bottom-center',
      zIndex: broadcast ? 130 : 120,
      draggable: canMove && editor.mode === 'point',
    });
    marker.on('click', event => editor.overlayClick(event, open));
    marker.on('dragend', event => {
      if (broadcast) return editor.moveBroadcastPoint(item, event);
      if (!state.user) return;
      const target = state.items[index];
      target.latlng = [event.lnglat.getLat(), event.lnglat.getLng()];
      target.coordSystem = 'GCJ02';
      target.updatedAt = Date.now();
      persist();
    });
    return marker;
  }

  function createPolygon(item, broadcast, open) {
    const path = item.latlng.map(toMapPoint);
    const color = itemColor(item);
    const polygon = new AMap.Polygon({
      path,
      strokeColor: color,
      strokeWeight: 3,
      strokeOpacity: 0.95,
      ...(broadcast && { strokeStyle: 'dashed' }),
      fillColor: color,
      fillOpacity: broadcast ? 0.14 : 0.24,
      zIndex: broadcast ? 80 : 90,
    });
    const clickPolygon = event => editor.polygonClick(event, item.type, open);
    polygon.on('click', clickPolygon);

    // 文字沿用原来的顶点平均位置，与多边形一同挂载和移除。
    const center = [0, 1].map(axis => path.reduce((sum, point) => sum + point[axis], 0) / path.length);
    const text = new AMap.Text({
      text: itemTitle(item),
      position: center,
      anchor: 'center',
      style: {
        'background-color': color,
        color: '#fff',
        border: broadcast ? '2px dashed white' : '2px solid white',
        'border-radius': '12px',
        padding: '5px 9px',
        'font-size': '12px',
        'font-weight': '700',
        'box-shadow': '0 2px 7px #1a251d55',
      },
    });
    text.on('click', event => {
      if (editor.mode === item.type) clickPolygon(event);
      else editor.overlayClick(event, open);
    });
    return [polygon, text];
  }

  function buildLayer(items, broadcast) {
    const layer = [];
    items.forEach((item, index) => {
      if (broadcast && !Array.isArray(item.latlng)) return;
      const open = () => (broadcast ? editor.openBroadcastEditor(item) : editor.openEditor(index));
      if (item.type === 'area' || item.type === 'building') {
        if (!broadcast || item.latlng.length >= 3) layer.push(...createPolygon(item, broadcast, open));
      } else if (!broadcast || (item.type === 'point' && item.latlng.length >= 2)) {
        layer.push(createMarker(item, index, broadcast, open));
      }
    });
    return layer;
  }

  function renderOverlays() {
    if (personal.length) map.remove(personal);
    if (broadcasts.length) map.remove(broadcasts);
    broadcasts = buildLayer(state.broadcasts, true);
    personal = buildLayer(state.items, false);
    if (broadcasts.length) map.add(broadcasts);
    if (personal.length) map.add(personal);
  }

  return { renderOverlays, getOverlays: () => personal };
}
