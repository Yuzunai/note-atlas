import { $ } from './dom.js';
import { map } from './amap.js';
import { notify } from '../dialogs.js';
import { state } from './state.js';
import { matchesAnnotation } from './annotations.js';
import { pointZoomForView } from './point-zoom.js';
import { polygonFocusFraction } from './polygon-zoom.js';

export function initNavigation(setDrawerState, getOverlays, { getPolygonView }) {
  function focusAnnotation(item) {
    if (!item || !map) return;
    if (item.type === 'point') {
      map.setZoomAndCenter(pointZoomForView(map), [item.latlng[1], item.latlng[0]]);
    } else {
      const path = item.latlng.map(p => [p[1], p[0]]);
      // 列表定位按完整地图屏幕计算，不受抽屉展开高度影响。
      const size = map.getContainer().getBoundingClientRect();
      const view = getPolygonView(path, polygonFocusFraction[item.type], size);
      if (view) map.setZoomAndCenter(view.zoom, view.point);
    }
    if (innerWidth <= 700) setDrawerState('collapsed');
  }

  $('#fit-all').onclick = () => {
    const overlays = getOverlays();
    if (overlays.length) map.setFitView(overlays, false, [70, 50, 70, 50], 16);
    else map.setZoomAndCenter(14, [104, 35]);
  };

  $('#search-go').onclick = () => {
    const query = $('#search').value.trim().toLowerCase();
    if (!query) return;
    const found = [...state.items, ...state.broadcasts].find(item => matchesAnnotation(item, query));
    if (found) focusAnnotation(found);
    else notify('没有找到这条标注');
  };

  $('#search').onkeydown = e => {
    if (e.key === 'Enter') $('#search-go').click();
  };

  return { focusAnnotation };
}
