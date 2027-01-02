// 从待测点向东作水平射线。穿过边界奇数次时，点在区域内。
export function pointInsideArea(point, ring) {
  if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || ring.length < 3) return false;
  const [lat, lng] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [aLat, aLng] = ring[i];
    const [bLat, bLng] = ring[j];
    const cross = (lat - aLat) * (bLng - aLng) - (lng - aLng) * (bLat - aLat);
    if (
      Math.abs(cross) <= 1e-12 &&
      lat >= Math.min(aLat, bLat) - 1e-10 && lat <= Math.max(aLat, bLat) + 1e-10 &&
      lng >= Math.min(aLng, bLng) - 1e-10 && lng <= Math.max(aLng, bLng) + 1e-10
    ) return true;
    const aAbove = aLat > lat;
    const bAbove = bLat > lat;
    if (aAbove === bAbove) continue;
    const crossingLng = ((bLng - aLng) * (lat - aLat)) / (bLat - aLat) + aLng;
    if (lng < crossingLng) inside = !inside;
  }
  return inside;
}

function areaEdgesIntersect(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  // 允许经纬度计算的浮点误差，端点落在另一条边上也算相交。
  const onSegment = (p, q, r) =>
    Math.abs(cross(p, q, r)) < 1e-12 &&
    r[0] >= Math.min(p[0], q[0]) - 1e-10 &&
    r[0] <= Math.max(p[0], q[0]) + 1e-10 &&
    r[1] >= Math.min(p[1], q[1]) - 1e-10 &&
    r[1] <= Math.max(p[1], q[1]) + 1e-10;
  return (
    (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
    onSegment(a, b, c) ||
    onSegment(a, b, d) ||
    onSegment(c, d, a) ||
    onSegment(c, d, b)
  );
}

// 区域边界相交和相互包含都属于重叠。楼栋允许绘制在区域内。
export function hasNestedArea(ring, items) {
  return items.some(item => {
    const other = item.latlng;
    if (item.type !== 'area' || !Array.isArray(other) || other.length < 3) return false;
    if (ring.some(p => pointInsideArea(p, other)) || other.some(p => pointInsideArea(p, ring))) {
      return true;
    }
    return ring.some((p, i) =>
      other.some((q, j) =>
        areaEdgesIntersect(p, ring[(i + 1) % ring.length], q, other[(j + 1) % other.length])
      )
    );
  });
}
