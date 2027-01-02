import { pointInsideArea } from './geometry.js';

export function polygonLabelPosition(item) {
  const ring = item.latlng;
  if (pointInsideArea(item.labelLatLng, ring)) return item.labelLatLng;
  const average = [0, 1].map(axis => ring.reduce((sum, p) => sum + p[axis], 0) / ring.length);
  if (pointInsideArea(average, ring)) return average;

  // 凹多边形的顶点平均值可能落在外部，选取内部水平线段的中点。
  const latitudes = [...new Set(ring.map(p => p[0]))].sort((a, b) => a - b);
  for (let i = 1; i < latitudes.length; i++) {
    const lat = (latitudes[i - 1] + latitudes[i]) / 2;
    const crossings = [];
    for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) {
      const [aLat, aLng] = ring[j];
      const [bLat, bLng] = ring[k];
      if ((aLat > lat) !== (bLat > lat)) crossings.push(aLng + (bLng - aLng) * (lat - aLat) / (bLat - aLat));
    }
    crossings.sort((a, b) => a - b);
    if (crossings.length >= 2) return [lat, (crossings[0] + crossings[1]) / 2];
  }
  return ring[0];
}
