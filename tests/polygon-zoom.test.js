import assert from 'node:assert/strict';
import test from 'node:test';
import { polygonFocusFraction, polygonView } from '../app/polygon-zoom.js';

const pixel = (x, y) => ({ getX: () => x, getY: () => y });
const map = {
  getZooms: () => [3, 20],
  lngLatToPixel: ([x, y]) => pixel(x, y),
  pixelToLngLat: p => [p.getX(), p.getY()],
};

test('区域和楼栋使用地图标签定位的缩放比例', () => {
  const path = [[0, 0], [100, 50]];
  const size = { width: 100, height: 100 };
  const area = polygonView(map, path, polygonFocusFraction.area, size, pixel);
  const building = polygonView(map, path, polygonFocusFraction.building, size, pixel);
  assert.deepEqual(area.point, [50, 25]);
  assert.equal(area.zoom, 19);
  assert.equal(building.zoom, 20 + Math.log2(1 / 3));
  assert.equal(polygonView(map, path, 0.5, { width: 0, height: 100 }, pixel), null);
});

test('按传入的屏幕尺寸计算缩放', () => {
  const path = [[0, 0], [100, 100]];
  const small = polygonView(map, path, 0.5, { width: 100, height: 100 }, pixel);
  const large = polygonView(map, path, 0.5, { width: 200, height: 200 }, pixel);
  assert.equal(large.zoom, small.zoom + 1);
  assert.deepEqual(large.point, small.point);
});
