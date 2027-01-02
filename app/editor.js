import { $, status } from './dom.js';
import { map, AMap } from './amap.js';
import { state } from './state.js';
import { apiRequest } from './api.js';
import { ask } from '../dialogs.js';
import { newId, kindLabel } from './annotations.js';
import { selectedColor } from './palette.js';
import { hasNestedArea } from './geometry.js';

export function initEditor(render, setColor) {
  let mode = 'point',
    editing = -1,
    vertices = [],
    preview = null;
  // 个人标注使用数组下标，广播使用 ID。草稿只在保存后写回。
  let draft = {};
  let editingBroadcast = null;

  function showEditor() {
    if (!state.user) return;
    $('#title').value = draft.title || '';
    $('#note').value = draft.note || '';
    setColor(draft.color || selectedColor);
    $('#modal-heading').textContent =
      editing < 0 ? `新建${kindLabel(draft)}标注` : `编辑${kindLabel(draft)}标注`;
    $('#modal-subtitle').textContent = '地图上显示文字、颜色和备注均可自定义';
    $('#delete').classList.toggle('hidden', editing < 0);
    $('#modal').classList.remove('hidden');
    $('#title').focus();
  }

  function openEditor(index) {
    if (!state.user) return;
    editingBroadcast = null;
    editing = index;
    draft = { ...state.items[index] };
    showEditor();
  }

  function openBroadcastEditor(item) {
    if (state.user?.role !== 'admin') return;
    editingBroadcast = item.id;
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
    editingBroadcast = null;
    $('#modal').classList.add('hidden');
    render(false);
  }

  async function moveBroadcastPoint(item, event) {
    if (state.user?.role !== 'admin') return;
    editingBroadcast = item.id;
    try {
      await saveBroadcastEdit({
        ...item,
        latlng: [event.lnglat.getLat(), event.lnglat.getLng()],
        updatedAt: Date.now(),
      });
    } catch {
      editingBroadcast = null;
      status('广播更新失败');
      render(false);
    }
  }

  const handledMapClicks = new WeakSet();
  let lastDrawingClick = null;

  function addDrawingVertex(event) {
    if (!state.user || mode === 'point' || !event.lnglat || !$('#modal').classList.contains('hidden')) {
      return false;
    }
    const original = event.originEvent;
    if (original) {
      if (handledMapClicks.has(original)) return true;
      handledMapClicks.add(original);
    }
    const lat = event.lnglat.getLat(),
      lng = event.lnglat.getLng();
    // 同一点击可能同时触发覆盖物与地图回调，一个顶点只记录一次。
    if (lastDrawingClick && lastDrawingClick.lat === lat && lastDrawingClick.lng === lng) return true;
    const click = { lat, lng };
    lastDrawingClick = click;
    requestAnimationFrame(() => {
      if (lastDrawingClick === click) lastDrawingClick = null;
    });
    vertices.push([lat, lng]);
    updatePreview();
    return true;
  }

  function placePoint(event) {
    if (!state.user || !event.lnglat || !$('#modal').classList.contains('hidden')) return;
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

  function removePreview() {
    if (preview && map) map.remove(preview);
    preview = null;
  }

  function updatePreview() {
    removePreview();
    if (!vertices.length) {
      $('#drawhint').textContent = '点击地图添加顶点';
      return;
    }
    const path = vertices.map(p => [p[1], p[0]]);
    preview =
      vertices.length > 2
        ? new AMap.Polygon({
            path,
            clickable: false,
            strokeColor: selectedColor,
            strokeWeight: 2,
            strokeStyle: 'dashed',
            fillColor: selectedColor,
            fillOpacity: 0.13,
          })
        : new AMap.Polyline({
            path,
            clickable: false,
            strokeColor: selectedColor,
            strokeWeight: 2,
            strokeStyle: 'dashed',
          });
    map.add(preview);
    $('#drawhint').textContent = `已选 ${vertices.length} 个点`;
  }

  function finishDrawing() {
    if (!state.user) return;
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
    removePreview();
    $('#drawhint').textContent = '点击地图添加顶点';
    showEditor();
  }

  function setMode(newMode) {
    if (!state.user && newMode !== 'point') return;
    cancelMapClick();
    mode = newMode;
    vertices = [];
    removePreview();
    document
      .querySelectorAll('.tools button')
      .forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    const drawing = mode !== 'point';
    $('#drawbar').classList.toggle('hidden', !drawing);
    if (map) {
      map.setStatus({ doubleClickZoom: !drawing });
      render(false);
    }
    $('#hint').textContent = state.user
      ? mode === 'point'
        ? '点击地图放置点位；可自定义显示文字、颜色和备注。'
        : mode === 'area'
          ? '逐点勾勒区域边界，至少 3 个点，再点“完成”。'
          : '逐点勾勒楼栋外轮廓，至少 3 个点，再点“完成”。'
      : '登录后可新建和编辑标注；当前为只读浏览。';
  }

  document.querySelectorAll('.tools button').forEach(button => {
    button.onclick = () => setMode(button.dataset.mode);
  });

  $('#finish').onclick = finishDrawing;
  $('#undo').onclick = () => {
    vertices.pop();
    updatePreview();
  };

  $('#cancel-draw').onclick = () => setMode('point');
  $('#save').onclick = async () => {
    if (!state.user) return;
    const title = $('#title').value.trim() || kindLabel(draft);
    const next = {
      ...draft,
      id: draft.id || newId(),
      title,
      note: $('#note').value.trim(),
      color: selectedColor,
      coordSystem: 'GCJ02',
      updatedAt: Date.now(),
    };
    if (editingBroadcast) {
      try {
        await saveBroadcastEdit(next);
      } catch {
        status('广播更新失败');
      }
      return;
    }
    if (editing >= 0) state.items[editing] = next;
    else state.items.push(next);
    editing = -1;
    draft = {};
    $('#modal').classList.add('hidden');
    render();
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
    editing = -1;
    draft = {};
    $('#modal').classList.add('hidden');
    render();
  };

  function closeEditor() {
    editingBroadcast = null;
    editing = -1;
    draft = {};
    $('#title').value = '';
    $('#note').value = '';
    $('#modal').classList.add('hidden');
  }

  $('#close').onclick = closeEditor;

  function refreshPreviewColor() {
    if (mode !== 'point' && vertices.length) updatePreview();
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
    map.on('dblclick', cancelMapClick);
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
    openEditor,
    openBroadcastEditor,
    moveBroadcastPoint,
    overlayClick,
    polygonClick,
    setMode,
    refreshPreviewColor,
    bindMapClicks,
    setOverlayGesture,
    get mode() {
      return mode;
    },
  };
}
