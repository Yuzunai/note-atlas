import { pointZoom, pointZoomForView } from './point-zoom.js';

export const labelZoom = { point: pointZoom.label, area: 12, building: 15 };

export function labelsVisible(map, type) {
  const zoom = map.getZoom();
  const [, maxZoom] = map.getZooms();
  if (type !== 'point') return zoom >= Math.min(labelZoom[type], maxZoom);
  const { width, height } = map.getContainer().getBoundingClientRect();
  const span = Math.max(width, height) * map.getResolution();
  return zoom >= Math.min(labelZoom.point, maxZoom) &&
    (zoom >= maxZoom || span <= pointZoom.maxSpanMeters);
}

export function labelFocusZoom(map, type) {
  if (type === 'point') return pointZoomForView(map);
  const [minZoom, maxZoom] = map.getZooms();
  return Math.min(maxZoom, Math.max(minZoom, labelZoom[type]));
}
