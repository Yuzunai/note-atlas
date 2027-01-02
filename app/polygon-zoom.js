export const polygonFocusFraction = { area: 1 / 2, building: 1 / 3 };

export function polygonView(map, path, fraction, { width, height }, makePixel) {
  if (!width || !height || !path.length || !fraction) return null;
  const [minZoom, maxZoom] = map.getZooms();
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of path) {
    const pixel = map.lngLatToPixel(point, maxZoom);
    left = Math.min(left, pixel.getX());
    right = Math.max(right, pixel.getX());
    top = Math.min(top, pixel.getY());
    bottom = Math.max(bottom, pixel.getY());
  }
  const span = Math.max((right - left) / width, (bottom - top) / height);
  const zoom = Math.max(minZoom, Math.min(maxZoom, maxZoom + Math.log2(fraction / span)));
  const center = makePixel((left + right) / 2, (top + bottom) / 2);
  return { point: map.pixelToLngLat(center, maxZoom), zoom };
}
