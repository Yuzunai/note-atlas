import assert from 'node:assert/strict';
import test from 'node:test';
import { pointInsideArea } from '../app/geometry.js';
import { polygonLabelPosition } from '../app/label-position.js';
import { exportFeature, importFeature } from '../app/formats.js';

const square = [[0, 0], [0, 4], [4, 4], [4, 0]];
const concave = [[0, 0], [0, 4], [4, 4], [4, 3], [1, 3], [1, 1], [4, 1], [4, 0]];

test('标签位置限制在轮廓内，边界可用', () => {
  assert.equal(pointInsideArea([2, 2], square), true);
  assert.equal(pointInsideArea([0, 2], square), true);
  assert.equal(pointInsideArea([5, 2], square), false);
  assert.equal(pointInsideArea([2, 2], concave), false);
  assert.equal(pointInsideArea(null, square), false);
});

test('优先使用有效标签位置，凹形轮廓内自动选择位置', () => {
  assert.deepEqual(polygonLabelPosition({ latlng: square, labelLatLng: [1, 2] }), [1, 2]);
  const position = polygonLabelPosition({ latlng: concave, labelLatLng: [2, 2] });
  assert.equal(pointInsideArea(position, concave), true);
});

test('导入导出保留轮廓内标签位置并忽略越界位置', async () => {
  const item = { type: 'building', latlng: square, labelLatLng: [1, 2] };
  const feature = exportFeature(item, '#123456');
  const converted = await importFeature(feature, () => { throw new Error('不应重复转换'); }, () => '#123456');
  assert.deepEqual(converted.labelLatLng, [1, 2]);
  feature.properties.labelLatLng = [8, 8];
  const invalid = await importFeature(feature, p => p, () => '#123456');
  assert.equal(invalid.labelLatLng, undefined);
});
