import { $, esc, status } from './dom.js';
import { apiRequest } from './api.js';
import { ask } from '../dialogs.js';
import { state } from './state.js';
import { itemTitle, kindLabel, matchesAnnotation } from './annotations.js';
import { itemColor } from './palette.js';

export function initList({ render, editor, focusAnnotation, loadPublicMap, listVersions }) {
  let deleteSelecting = false;
  const selectedDelete = new Set();
  let listQuery = '';
  const PAGE_SIZE = 10;
  let listPage = 1;
  let requestId = 0;
  let searchTimer;
  let visibleRows = [];
  let selectionIds = [];
  let broadcastSelecting = false;
  const selectedBroadcast = new Set();

  // 个人标注使用原数组下标，广播用 -i-1 编码，避免与个人标注的 0 冲突。
  function filteredRows() {
    const rows = state.items.map((item, index) => ({ item, index }));
    if (state.user?.role === 'admin') {
      const ids = new Set(state.items.map(item => item.id));
      state.broadcasts.forEach((item, i) => {
        if (!ids.has(item.id)) rows.push({ item, index: -i - 1 });
      });
    }
    return rows.filter(row => matchesAnnotation(row.item, listQuery));
  }

  $('#page-prev').onclick = () => {
    listPage--;
    renderList();
  };

  $('#page-next').onclick = () => {
    listPage++;
    renderList();
  };

  function updateSelectAll() {
    const ids = selectionIds;
    const selection = deleteSelecting ? selectedDelete : selectedBroadcast;
    const count = ids.filter(id => selection.has(id)).length;
    $('#select-all-label').hidden = !(deleteSelecting || broadcastSelecting);
    $('#select-all').checked = ids.length > 0 && count === ids.length;
    $('#select-all').indeterminate = count > 0 && count < ids.length;
    $('#select-all').disabled = !ids.length;
  }

  $('#list-search').oninput = event => {
    listQuery = event.target.value.trim().toLowerCase();
    listPage = 1;
    requestId++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderList, 200);
  };

  $('#select-all').onchange = event => {
    const selection = deleteSelecting ? selectedDelete : selectedBroadcast;
    for (const id of selectionIds) {
      if (event.target.checked) selection.add(id);
      else selection.delete(id);
    }
    drawRows();
  };

  function renderRow({ item, index }) {
    const selection =
      deleteSelecting || broadcastSelecting
        ? '<input class="broadcast-select" type="checkbox" aria-label="选择标注">'
        : '';
    const canEdit = state.user && !deleteSelecting && (index >= 0 || state.user.role === 'admin');
    const editButton = canEdit ? '<button class="row-edit">编辑</button>' : '';
    const note = item.note ? ` · ${esc(item.note)}` : '';
    return `<article data-i="${index}">
      ${selection}<i class="row-dot" style="background:${esc(itemColor(item))}"></i>
      <div><b>${esc(itemTitle(item))}</b><small>${kindLabel(item)}${note}</small></div>
      ${editButton}
    </article>`;
  }

  function showLocalPage() {
    const rows = filteredRows();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    listPage = Math.min(listPage, pages);
    visibleRows = rows.slice((listPage - 1) * PAGE_SIZE, listPage * PAGE_SIZE);
    showPage(pages);
  }

  async function renderList() {
    clearTimeout(searchTimer);
    const request = ++requestId;
    const user = state.user;
    $('#count').textContent = state.items.length;
    const versions = user && listVersions();
    if (!versions) {
      showLocalPage();
      return;
    }
    const params = new URLSearchParams({ page: listPage, pageSize: PAGE_SIZE, q: listQuery, ...versions });
    try {
      const result = await apiRequest(`/api/annotations?${params}`);
      if (request !== requestId || state.user !== user) return;
      // 摘要用于展示，定位和编辑通过 ID 找回地图中的完整标注。
      const rows = result.items.map(item => {
        const source = item.broadcast ? state.broadcasts : state.items;
        const index = source.findIndex(entry => entry.id === item.id);
        if (index < 0) return null;
        return { item, index: item.broadcast ? -index - 1 : index };
      });
      if (rows.includes(null)) {
        showLocalPage();
        return;
      }
      listPage = result.page;
      visibleRows = rows;
      showPage(Math.max(1, Math.ceil(result.total / PAGE_SIZE)));
    } catch {
      // 离线或其他设备刚更新时，继续显示与当前地图一致的本地结果。
      if (request === requestId && state.user === user) showLocalPage();
    }
  }

  function showPage(pages) {
    selectionIds = deleteSelecting || broadcastSelecting
      ? filteredRows().map(row => row.item.id)
      : [];

    $('#page-info').textContent = `${listPage} / ${pages}`;
    $('#page-prev').disabled = listPage <= 1;
    $('#page-next').disabled = listPage >= pages;
    drawRows();
  }

  function drawRows() {
    $('#list').innerHTML =
      visibleRows.map(renderRow).join('') || '<div class="empty">没有匹配的标注。</div>';
    document.querySelectorAll('#list article').forEach(el => {
      const i = +el.dataset.i;
      const item = i >= 0 ? state.items[i] : state.broadcasts[-i - 1];
      const check = el.querySelector('.broadcast-select');
      if (check) {
        const selection = deleteSelecting ? selectedDelete : selectedBroadcast;
        check.checked = selection.has(item.id);
        check.onchange = () => {
          if (check.checked) selection.add(item.id);
          else selection.delete(item.id);
          updateSelectAll();
        };
        check.onclick = e => e.stopPropagation();
      }
      el.onclick = e => {
        // 等待新页时，其他设备可能已调整原列表的顺序。
        if (item !== (i >= 0 ? state.items[i] : state.broadcasts[-i - 1])) return;
        if (e.target.closest('.row-edit')) {
          if (i >= 0) editor.openEditor(i);
          else editor.openBroadcastEditor(item);
        } else {
          focusAnnotation(item);
        }
      };
    });
    updateSelectAll();
  }

  function endDeleteSelection() {
    deleteSelecting = false;
    selectedDelete.clear();
    updatePublishAccess();
  }

  $('#batch-delete').onclick = () => {
    if (!state.user) return;
    deleteSelecting = true;
    selectedDelete.clear();
    updatePublishAccess();
    renderList();
  };

  $('#cancel-delete').onclick = () => {
    endDeleteSelection();
    renderList();
  };
  $('#confirm-delete').onclick = async () => {
    if (!state.user || !deleteSelecting || !selectedDelete.size) return;
    if (!(await ask(`删除所选 ${selectedDelete.size} 条标注？已广播的标注也会移除。`))) return;
    try {
      if (state.user.role === 'admin' && state.broadcasts.some(item => selectedDelete.has(item.id))) {
        await apiRequest('/api/broadcast', 'PUT', {
          annotations: state.broadcasts.filter(item => !selectedDelete.has(item.id)),
        });
        state.broadcasts = state.broadcasts.filter(item => !selectedDelete.has(item.id));
      }
      state.items = state.items.filter(item => !selectedDelete.has(item.id));
      endDeleteSelection();
      render();
    } catch {
      status('删除广播失败，请重试');
    }
  };

  function updatePublishAccess() {
    if (!state.user) {
      deleteSelecting = false;
      selectedDelete.clear();
    }
    $('#batch-delete').hidden = !state.user || deleteSelecting || broadcastSelecting;
    $('#confirm-delete').hidden = !deleteSelecting;
    $('#cancel-delete').hidden = !deleteSelecting;
    const allowed = state.user?.role === 'admin';
    if (!allowed) {
      broadcastSelecting = false;
      selectedBroadcast.clear();
    }
    $('#publish-map').hidden = !allowed || broadcastSelecting || deleteSelecting;
    $('#submit-broadcast').hidden = !allowed || !broadcastSelecting;
    $('#cancel-broadcast').hidden = !allowed || !broadcastSelecting;
  }

  function endBroadcastSelection() {
    broadcastSelecting = false;
    selectedBroadcast.clear();
    updatePublishAccess();
    renderList();
  }

  $('#publish-map').onclick = () => {
    if (state.user?.role !== 'admin') return;
    broadcastSelecting = true;
    selectedBroadcast.clear();
    state.broadcasts.forEach(item => selectedBroadcast.add(item.id));
    updatePublishAccess();
    renderList();
  };

  $('#cancel-broadcast').onclick = endBroadcastSelection;
  $('#submit-broadcast').onclick = async () => {
    if (state.user?.role !== 'admin' || !broadcastSelecting) return;
    const available = new Map([...state.broadcasts, ...state.items].map(item => [item.id, item]));
    const annotations = [...available.values()].filter(item => selectedBroadcast.has(item.id));
    if (!annotations.length) {
      status('请先选择要广播的标注');
      return;
    }
    if (!(await ask(`发布所选 ${annotations.length} 条标注并替换现有广播？`))) return;
    try {
      await apiRequest('/api/broadcast', 'PUT', { annotations });
      endBroadcastSelection();
      await loadPublicMap();
      status('广播已更新', true);
    } catch {
      status('广播失败');
    }
  };

  return { renderList, updatePublishAccess };
}
