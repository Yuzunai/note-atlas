import { map, AMap } from './amap.js';
import { state } from './state.js';
import { itemTitle } from './annotations.js';
import { itemColor } from './palette.js';
import { pointZoom, pointZoomForView } from './point-zoom.js';
import { pointInsideArea } from './geometry.js';
import { polygonLabelPosition } from './label-position.js';
import { trackOverlayDrag } from './interaction.js';
import { labelsVisible, labelZoom, needsFocusZoom } from './label-zoom.js';
import { needsDarkLabelInk } from './label-contrast.js';
import { polygonFocusFraction } from './polygon-zoom.js';

const zoomLevels = {
  area: { label: labelZoom.area },
  building: { label: labelZoom.building },
  point: pointZoom,
};

// 标注保存为 [纬度, 经度]，只有传给高德时才交换顺序。
function toMapPoint([lat, lng]) {
  return [lng, lat];
}

export function initOverlays(editor, persist, { focusMap, getPolygonFocus }) {
  let personal = [];
  let broadcasts = [];
  const labels = { area: [], building: [], point: [] };
  const labelVisibility = {};
  let pointsVisible;
  let pressTimer;
  let editedByGesture = false;
  let focusedByGesture = false;

  function cancelPress() {
    clearTimeout(pressTimer);
    pressTimer = undefined;
  }

  function bindGestures() {
    const container = map.getContainer();
    const startGesture = () => {
      cancelPress();
      editedByGesture = false;
      focusedByGesture = false;
      editor.setOverlayGesture(false);
    };
    container.addEventListener('pointerdown', startGesture, true);
    container.addEventListener('touchstart', startGesture, true);
    container.addEventListener('touchend', cancelPress, true);
    container.addEventListener('touchcancel', cancelPress, true);
    container.addEventListener('contextmenu', event => {
      if (pressTimer || editedByGesture) event.preventDefault();
    });
    map.on('dragstart', cancelPress);
    map.on('zoomstart', cancelPress);
    window.addEventListener('blur', cancelPress);
  }

  function bindOverlay(overlay, getFocus, open, click, ignoreClick = () => false) {
    const edit = event => {
      if (!open || editedByGesture || !getFocus()) return;
      cancelPress();
      event?.originEvent?.preventDefault?.();
      editedByGesture = true;
      open();
    };
    overlay.on('touchstart', event => {
      editor.setOverlayGesture(true);
      const touches = event.originEvent?.touches;
      if (touches && touches.length !== 1) return;
      if (open && editor.mode === 'point') {
        pressTimer = setTimeout(() => {
          pressTimer = undefined;
          edit();
        }, 500);
      }
    });
    overlay.on('touchmove', cancelPress);
    overlay.on('touchend', cancelPress);
    overlay.on('mousedown', event => {
      editor.setOverlayGesture(true);
      // 高德文字标签通过 mousedown 提供鼠标右键。
      if (event.originEvent?.button === 2) edit(event);
    });
    overlay.on('rightclick', edit);
    overlay.on('click', event => {
      // 移动端同一次触摸可能先后触发覆盖物和底图单击，放大后还可能补发一次点击。
      editor.setOverlayGesture(true);
      if (editedByGesture || focusedByGesture || ignoreClick()) return;
      const focus = getFocus();
      if (focus) {
        focusedByGesture = true;
        focus();
      } else click(event);
    });
  }

  function updateLabels() {
    const zoom = map.getZoom();
    if (labels.point.length) {
      const { width, height } = map.getContainer().getBoundingClientRect();
      const span = Math.max(width, height) * map.getResolution();
      // 大屏在最高级别仍可能覆盖较大范围，此时也要能查看地点。
      const visible = zoom >= map.getZooms()[1] || span <= zoomLevels.point.maxSpanMeters;
      if (pointsVisible !== visible) {
        for (const { marker } of labels.point) {
          if (visible) marker.show();
          else marker.hide();
        }
        pointsVisible = visible;
      }
    }
    for (const type of Object.keys(zoomLevels)) {
      const visible = labelsVisible(map, type);
      if (labelVisibility[type] === visible) continue;
      for (const label of labels[type]) {
        if (type === 'point') label.node.classList.toggle('pin-dot', !visible || label.hideLabel);
        else if (visible) label.show();
        else label.hide();
      }
      labelVisibility[type] = visible;
    }
  }

  function createMarker(item, index, broadcast, open) {
    const node = document.createElement('div');
    node.className = broadcast
      ? 'custom-pin broadcast-pin'
      : state.user
        ? 'custom-pin'
        : 'custom-pin readonly-pin';
    const color = itemColor(item);
    node.style.setProperty('--pin-color', color);
    node.classList.toggle('light-label', needsDarkLabelInk(color));
    node.textContent = itemTitle(item);
    node.title = node.textContent;
    const canMove = Boolean(open);
    const marker = new AMap.Marker({
      position: toMapPoint(item.latlng),
      content: node,
      offset: new AMap.Pixel(-12, -14),
      anchor: 'bottom-center',
      zIndex: broadcast ? 130 : 120,
      draggable: canMove && editor.mode === 'point',
    });
    labels.point.push({ marker, node, hideLabel: item.hideLabel === true });
    const getFocus = () => {
      const target = pointZoomForView(map);
      if (editor.mode === 'point' && needsFocusZoom(map.getZoom(), target)) {
        return () => focusMap(toMapPoint(item.latlng), target);
      }
    };
    bindOverlay(marker, getFocus, open, event => editor.overlayClick(event, open));
    marker.on('dragstart', cancelPress);
    marker.on('dragend', event => {
      if (canMove && (broadcast || state.user)) {
        editor.recordMove(item, broadcast, 'latlng', item.latlng, [event.lnglat.getLat(), event.lnglat.getLng()]);
      }
      if (broadcast) return editor.moveBroadcastPoint(item, event);
      if (!state.user) return;
      const target = state.items[index];
      target.latlng = [event.lnglat.getLat(), event.lnglat.getLng()];
      target.coordSystem = 'GCJ02';
      target.updatedAt = Date.now();
      persist();
    });
    if (canMove && editor.mode === 'point') trackOverlayDrag(marker);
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
    const getFocus = () => editor.mode === 'point' && getPolygonFocus(path, polygonFocusFraction[item.type]);
    bindOverlay(polygon, getFocus, open, event => editor.polygonClick(event, item.type, open));
    if (item.hideLabel === true) return [polygon];
    const position = polygonLabelPosition(item);
    const canDrag = Boolean(open) && editor.mode === 'point';
    const node = document.createElement('div');
    node.className = 'polygon-label';
    node.textContent = itemTitle(item);
    node.style.setProperty('--label-color', color);
    node.classList.toggle('light-label', needsDarkLabelInk(color));
    if (broadcast) node.classList.add('broadcast-label');
    if (canDrag) node.classList.add('draggable-label');
    const text = new AMap.Marker({
      content: node,
      position: toMapPoint(position),
      anchor: 'center',
      offset: new AMap.Pixel(0, 0),
      draggable: canDrag,
      zIndex: item.type === 'area' ? 150 : 140,
      bubble: false,
    });
    let lastValid = position;
    let draggedAt = 0;
    if (canDrag) {
      const constrain = () => {
        const p = text.getPosition();
        const candidate = [p.getLat(), p.getLng()];
        if (pointInsideArea(candidate, item.latlng)) lastValid = candidate;
        else text.setPosition(toMapPoint(lastValid));
      };
      text.on('dragstart', () => { draggedAt = Date.now(); });
      text.on('dragging', constrain);
      text.on('dragend', () => {
        constrain();
        editor.recordMove(item, broadcast, 'labelLatLng', item.labelLatLng || position, lastValid);
        draggedAt = Date.now();
        if (broadcast) editor.moveBroadcastAnnotation(item, { labelLatLng: lastValid });
        else if (state.user) {
          const target = state.items.find(entry => entry.id === item.id);
          if (target) {
            target.labelLatLng = [...lastValid];
            target.updatedAt = Date.now();
            persist();
          }
        }
      });
      trackOverlayDrag(text);
    }
    bindOverlay(text, getFocus, open, event => {
      if (editor.mode === item.type) editor.polygonClick(event, item.type, open);
      else editor.overlayClick(event, open);
    }, () => draggedAt > 0 && Date.now() - draggedAt < 300);
    labels[item.type].push(text);
    return [polygon, text];
  }

  function buildLayer(items, broadcast) {
    const layer = [];
    items.forEach((storedItem, index) => {
      if (editor.isEditingOutline(storedItem, broadcast)) return;
      const item = editor.annotationPreview(storedItem, broadcast);
      if (broadcast && !Array.isArray(item.latlng)) return;
      const canEdit = broadcast ? state.user?.role === 'admin' : Boolean(state.user);
      const open = canEdit
        ? () => (broadcast ? editor.openBroadcastEditor(item) : editor.openEditor(index))
        : null;
      if (item.type === 'area' || item.type === 'building') {
        if (!broadcast || item.latlng.length >= 3) layer.push(...createPolygon(item, broadcast, open));
      } else if (!broadcast || (item.type === 'point' && item.latlng.length >= 2)) {
        layer.push(createMarker(item, index, broadcast, open));
      }
    });
    return layer;
  }

  function renderOverlays() {
    cancelPress();
    if (personal.length) map.remove(personal);
    if (broadcasts.length) map.remove(broadcasts);
    for (const group of Object.values(labels)) group.length = 0;
    broadcasts = buildLayer(state.broadcasts, true);
    personal = buildLayer(state.items, false);
    if (broadcasts.length) map.add(broadcasts);
    if (personal.length) map.add(personal);
    for (const type of Object.keys(labelVisibility)) delete labelVisibility[type];
    pointsVisible = undefined;
    updateLabels();
  }

  return { renderOverlays, getOverlays: () => personal, updateLabels, bindGestures };
}
