import { $ } from './dom.js';
import { createDrawingPreview } from './drawing-preview.js';

export function createOutlineEditor(record) {
  let vertices = null;
  let selected = -1;
  const remove = $('#remove-vertex');
  const preview = createDrawingPreview({ select, insert, onMove: remember });

  function select(index) {
    selected = index;
    preview.select(index);
    remove.disabled = index < 0 || vertices.length <= 3;
    $('#drawhint').textContent = vertices.length <= 3 ? '至少保留 3 个点' : `已选 ${vertices.length} 个点`;
  }

  function remember(before = vertices.map(point => [...point])) {
    record(() => {
      if (!vertices) return;
      vertices.splice(0, vertices.length, ...before.map(point => [...point]));
      preview.update(vertices);
      select(-1);
    });
  }

  function insert(index, point) {
    remember();
    vertices.splice(index + 1, 0, point);
    preview.update(vertices);
    select(index + 1);
  }

  remove.onclick = () => {
    if (!vertices || selected < 0 || vertices.length <= 3) return;
    remember();
    vertices.splice(selected, 1);
    preview.update(vertices);
    select(-1);
  };

  function start(item) {
    vertices = item.latlng.map(point => [...point]);
    preview.update(vertices);
    select(-1);
  }

  function stop() {
    preview.update([]);
    vertices = null;
    selected = -1;
  }

  return {
    start,
    stop,
    refreshColor: () => preview.update(vertices),
    get vertices() {
      return vertices;
    },
  };
}
