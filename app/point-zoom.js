export const pointZoom = { maxSpanMeters: 600, label: 17, focus: 18 };

export function pointZoomForView(map) {
  const [minZoom, maxZoom] = map.getZooms();
  const { width, height } = map.getContainer().getBoundingClientRect();
  const span = Math.max(width, height) * map.getResolution();
  // 高德缩放每增加一级，地图上的距离约减半。宽屏需要进一步放大才能显示地点。
  const visibleZoom = span > 0 ? map.getZoom() + Math.log2(span / pointZoom.maxSpanMeters) : minZoom;
  return Math.min(maxZoom, Math.max(minZoom, pointZoom.focus, Math.ceil(visibleZoom)));
}
