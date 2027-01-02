import { $, status } from './dom.js';
import { map } from './amap.js';
import { createDrawingPreview } from './drawing-preview.js';
import { createOutlineEditor } from './outline-editor.js';
import { state } from './state.js';
import { apiRequest } from './api.js';
import { ask } from '../dialogs.js';
import { newId, kindLabel } from './annotations.js';
import { selectedColor } from './palette.js';
import { hasNestedArea, pointInsideArea } from './geometry.js';
import { beginInteraction, whenInteractionIdle } from './interaction.js';
import { createUndoHistory, bindUndoShortcut } from './undo-history.js';
import { labelsVisible, labelFocusZoom } from './label-zoom.js';

export function initEditor(render, setColor, focusMap) {
  let mode = 'point',
    editing = -1,
    vertices = [];
  const drawingHistory = createUndoHistory();
  const moveHistory = createUndoHistory(updateUndoButton);
  const preview = createDrawingPreview({ onMove: rememberVertices });
  const outline = createOutlineEditor(undo => drawingHistory.record(undo));

  function updateUndoButton() {
    $('#undo-move').hidden = !moveHistory.available || mode !== 'point' || !state.user;
  }

  function rememberVertices(before = vertices.map(point => [...point])) {
    drawingHistory.record(() => {
      vertices.splice(0, vertices.length, ...before.map(point => [...point]));
      updatePreview();
    });
  }

  function recordMove(item, broadcast, field, before, after) {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const user = state.user;
    const saved = before && [...before];
    moveHistory.record(() => {
      if (!user || state.user !== user) return;
      if (broadcast) {
        const current = state.broadcasts.find(entry => entry.id === item.id);
        if (current) moveBroadcastAnnotation(current, { [field]: saved });
      } else {
        const current = state.items.find(entry => entry.id === item.id);
        if (!current) return;
        if (saved) current[field] = [...saved];
        else delete current[field];
        current.updatedAt = Date.now();
        render();
      }
    });
  }

  function undo() {
    if (!state.user || !$('#modal').classList.contains('hidden')) return false;
    return (mode === 'point' ? moveHistory : drawingHistory).undo();
  }

  $('#undo-move').onclick = undo;
  bindUndoShortcut(document, undo);
  // 个人标注通过列表下标打开，保存时按 ID 找回原标注。
  let draft = {};
  let editingBroadcast = null;
  let outlinePreview = false;
  let finishInteraction = null;
  let broadcastMoves = Promise.resolve();

  function holdEditing() {
    if (!finishInteraction) finishInteraction = beginInteraction();
  }

  function releaseEditing() {
    finishInteraction?.();
    finishInteraction = null;
  }

  function showEditor() {
    if (!state.user) return;
    holdEditing();
    $('#title').value = draft.title || '';
    $('#hide-label').checked = draft.hideLabel === true;
    $('#note').value = draft.note || '';
    setColor(draft.color || selectedColor);
    $('#modal-heading').textContent =
      editing < 0 ? `新建${kindLabel(draft)}标注` : `编辑${kindLabel(draft)}标注`;
    $('#modal-subtitle').textContent = '地图上显示文字、颜色和备注均可自定义';
    $('#delete').classList.toggle('hidden', editing < 0);
    const saved = editing >= 0 || Boolean(editingBroadcast);
    const polygon = ['area', 'building'].includes(draft.type) && draft.latlng?.length >= 3;
    $('#edit-outline').hidden = !saved || !polygon;
    $('#modal').classList.remove('hidden');
    $('#title').focus();
  }

  function openEditor(index) {
    if (!state.user || mode === 'outline') return;
    editingBroadcast = null;
    outlinePreview = false;
    editing = index;
    draft = { ...state.items[index] };
    showEditor();
  }

  function openBroadcastEditor(item) {
    if (state.user?.role !== 'admin' || mode === 'outline') return;
    editingBroadcast = item.id;
    outlinePreview = false;
    editing = -1;
    draft = { ...item };
    showEditor();
    $('#modal-heading').textContent = '编辑广播标注';
    $('#delete').classList.remove('hidden');
  }

  async function saveBroadcastEdit(replacement) {
    if (state.user?.role !== 'admin' || !editingBroadcast) return;
    const id = editingBroadcast;
    const annotations = replacement
      ? state.broadcasts.map(annotation => (annotation.id === id ? replacement : annotation))
      : state.broadcasts.filter(annotation => annotation.id !== id);
    await apiRequest('/api/broadcast', 'PUT', { annotations });
    state.broadcasts = annotations;
    outlinePreview = false;
    editingBroadcast = null;
    $('#modal').classList.add('hidden');
    render(false);
    releaseEditing();
  }

  function moveBroadcastAnnotation(item, changes) {
    if (state.user?.role !== 'admin') return;
    const user = state.user;
    const finish = beginInteraction();
    broadcastMoves = broadcastMoves.then(async () => {
      if (state.user !== user) return;
      const annotations = state.broadcasts.map(entry => entry.id === item.id
        ? { ...entry, ...changes, updatedAt: Date.now() }
        : entry);
      try {
        await apiRequest('/api/broadcast', 'PUT', { annotations });
        if (state.user === user) state.broadcasts = annotations;
      } catch {
        if (state.user === user) {
          status('广播更新失败');
          whenInteractionIdle(() => render(false));
        }
      }
    }).finally(finish);
    return broadcastMoves;
  }

  function moveBroadcastPoint(item, event) {
    return moveBroadcastAnnotation(item, { latlng: [event.lnglat.getLat(), event.lnglat.getLng()] });
  }

  const handledMapClicks = new WeakSet();
  let lastDrawingClick = null;

  function ensureLabelVisible(event) {
    if (labelsVisible(map, mode)) return true;
    focusMap([event.lnglat.getLng(), event.lnglat.getLat()], labelFocusZoom(map, mode));
    status('已放大地图，请再次点击进行标注');
    return false;
  }

  function addDrawingVertex(event) {
    if (mode === 'outline') return true;
    if (!state.user || mode === 'point' || !event.lnglat || !$('#modal').classList.contains('hidden')) {
      return false;
    }
    const original = event.originEvent;
    if (original) {
      if (handledMapClicks.has(original)) return true;
      handledMapClicks.add(original);
    }
    if (!ensureLabelVisible(event)) return true;
    const lat = event.lnglat.getLat(),
      lng = event.lnglat.getLng();
    // 同一点击可能同时触发覆盖物与地图回调，一个顶点只记录一次。
    if (lastDrawingClick && lastDrawingClick.lat === lat && lastDrawingClick.lng === lng) return true;
    const click = { lat, lng };
    lastDrawingClick = click;
    requestAnimationFrame(() => {
      if (lastDrawingClick === click) lastDrawingClick = null;
    });
    rememberVertices();
    vertices.push([lat, lng]);
    updatePreview();
    return true;
  }

  function placePoint(event) {
    if (!state.user || !event.lnglat || !$('#modal').classList.contains('hidden')) return;
    if (!ensureLabelVisible(event)) return;
    editingBroadcast = null;
    draft = {
      id: newId(),
      updatedAt: Date.now(),
      type: 'point',
      latlng: [event.lnglat.getLat(), event.lnglat.getLng()],
      color: selectedColor,
      coordSystem: 'GCJ02',
    };
    editing = -1;
    showEditor();
  }

  function polygonClick(event, type, open) {
    if ((mode === 'area' || mode === 'building') && mode === type) {
      if (state.user) open?.();
      return;
    }
    if (mode === 'point') placePoint(event);
    else addDrawingVertex(event);
  }

  function overlayClick(event, open) {
    if (addDrawingVertex(event)) return;
    if (mode === 'point') open?.();
  }

  function updatePreview() {
    preview.update(vertices);
    $('#drawhint').textContent = vertices.length ? `已选 ${vertices.length} 个点` : '点击地图添加顶点';
  }

  function finishDrawing() {
    if (!state.user) return;
    if (mode === 'outline') {
      const points = outline.vertices;
      const others = [...state.items, ...state.broadcasts].filter(item => item.id !== draft.id);
      if (draft.type === 'area' && hasNestedArea(points, others)) {
        $('#drawhint').textContent = '区域不能重叠';
        return;
      }
      draft.latlng = points;
      outlinePreview = true;
      returnToEditor();
      return;
    }
    if (vertices.length < 3) {
      $('#drawhint').textContent = '至少需要 3 个点';
      return;
    }
    if (mode === 'area' && hasNestedArea(vertices, [...state.items, ...state.broadcasts])) {
      return;
    }
    draft = {
      id: newId(),
      updatedAt: Date.now(),
      type: mode,
      latlng: [...vertices],
      color: selectedColor,
      coordSystem: 'GCJ02',
    };
    editing = -1;
    vertices = [];
    updatePreview();
    showEditor();
    setMode('point', true);
  }

  function setMode(newMode, keepInteraction = false) {
    if (!state.user && newMode !== 'point') return;
    if (newMode !== 'point') holdEditing();
    cancelMapClick();
    if (mode === 'outline') outline.stop();
    mode = newMode;
    drawingHistory.clear();
    vertices = [];
    updateUndoButton();
    updatePreview();
    document
      .querySelectorAll('.tools button')
      .forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    const drawing = mode !== 'point';
    $('#drawbar').classList.toggle('hidden', !drawing);
    $('#undo').hidden = false;
    $('#remove-vertex').hidden = mode !== 'outline';
    if (map) {
      map.setStatus({ doubleClickZoom: !drawing });
      render(false);
    }
    $('#hint').textContent = state.user
      ? mode === 'point'
        ? '点击地图放置点位；可自定义显示文字、颜色和备注。'
        : mode === 'outline'
          ? '拖动圆点调整轮廓，点加号插入顶点，选中圆点后可删除。'
          : '点击添加顶点，拖动圆点调整轮廓。至少选 3 个点，再点“完成”。'
      : '登录后可新建和编辑标注；当前为只读浏览。';
    if (newMode === 'point' && !keepInteraction) releaseEditing();
  }

  document.querySelectorAll('.tools button').forEach(button => {
    button.onclick = () => setMode(button.dataset.mode);
  });

  $('#finish').onclick = finishDrawing;
  $('#undo').onclick = undo;

  $('#edit-outline').onclick = () => {
    if (!state.user || !map || $('#edit-outline').hidden) return;
    $('#modal').classList.add('hidden');
    setMode('outline');
    outline.start(draft);
  };

  function returnToEditor() {
    setMode('point', true);
    $('#modal').classList.remove('hidden');
  }

  $('#cancel-draw').onclick = () => {
    if (mode === 'outline') returnToEditor();
    else setMode('point');
  };
  $('#save').onclick = async () => {
    if (!state.user) return;
    const title = $('#title').value.trim() || kindLabel(draft);
    const next = {
      ...draft,
      id: draft.id || newId(),
      title,
      hideLabel: $('#hide-label').checked,
      note: $('#note').value.trim(),
      color: selectedColor,
      coordSystem: 'GCJ02',
      updatedAt: Date.now(),
    };
    if (next.labelLatLng && !pointInsideArea(next.labelLatLng, next.latlng)) delete next.labelLatLng;
    if (editingBroadcast) {
      try {
        await saveBroadcastEdit(next);
      } catch {
        status('广播更新失败');
      }
      return;
    }
    if (editing >= 0) {
      const index = state.items.findIndex(item => item.id === draft.id);
      if (index < 0) return;
      state.items[index] = next;
    } else state.items.push(next);
    outlinePreview = false;
    editing = -1;
    draft = {};
    $('#modal').classList.add('hidden');
    render();
    releaseEditing();
  };

  $('#delete').onclick = async () => {
    if (editingBroadcast) {
      if (state.user?.role !== 'admin' || !(await ask('删除这条广播标注？'))) return;
      try {
        await saveBroadcastEdit(null);
      } catch {
        status('广播删除失败');
      }
      return;
    }
    if (!state.user || editing < 0) return;
    state.items.splice(editing, 1);
    outlinePreview = false;
    editing = -1;
    draft = {};
    $('#modal').classList.add('hidden');
    render();
    releaseEditing();
  };

  function closeEditor() {
    const restorePreview = outlinePreview;
    outlinePreview = false;
    if (mode === 'outline') setMode('point');
    else if (restorePreview) render(false);
    editingBroadcast = null;
    editing = -1;
    draft = {};
    $('#title').value = '';
    $('#note').value = '';
    $('#modal').classList.add('hidden');
    releaseEditing();
  }

  $('#close').onclick = closeEditor;

  function refreshPreviewColor() {
    if (mode !== 'point' && vertices.length) updatePreview();
    if (mode === 'outline') outline.refreshColor();
  }

  let mapClickTimer = null;
  let overlayGesture = false;

  function cancelMapClick() {
    clearTimeout(mapClickTimer);
    mapClickTimer = null;
  }

  function setOverlayGesture(active) {
    overlayGesture = active;
    if (active) cancelMapClick();
  }

  function bindMapClicks() {
    // 仅地点模式需要等待双击缩放，绘制时每次点击都立即落点。
    map.on('dblclick', event => {
      cancelMapClick();
      // 桌面端快速连点时，高德可能只为第二次点击发送 dblclick。
      if (!overlayGesture && mode !== 'point') addDrawingVertex(event);
    });
    map.on('zoomstart', cancelMapClick);
    map.on('click', e => {
      cancelMapClick();
      if (overlayGesture) return;
      if (!state.user || !$('#modal').classList.contains('hidden')) return;
      if (mode !== 'point') {
        addDrawingVertex(e);
        return;
      }
      mapClickTimer = setTimeout(() => {
        mapClickTimer = null;
        placePoint(e);
      }, 300);
    });
  }

  return {
    closeEditor,
    recordMove,
    clearUndo: () => { moveHistory.clear(); drawingHistory.clear(); },
    openEditor,
    openBroadcastEditor,
    moveBroadcastPoint,
    moveBroadcastAnnotation,
    overlayClick,
    polygonClick,
    setMode,
    refreshPreviewColor,
    bindMapClicks,
    setOverlayGesture,
    annotationPreview: (item, broadcast) =>
      outlinePreview && item.id === draft.id && broadcast === Boolean(editingBroadcast)
        ? { ...item, latlng: draft.latlng }
        : item,
    isEditingOutline: (item, broadcast) =>
      mode === 'outline' && item.id === draft.id && broadcast === Boolean(editingBroadcast),
    get mode() {
      return mode;
    },
  };
}
