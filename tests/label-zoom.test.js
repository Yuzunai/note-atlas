import assert from 'node:assert/strict';
import test from 'node:test';
import { labelsVisible, labelFocusZoom } from '../app/label-zoom.js';

function view(zoom, resolution = 0.5, maxZoom = 20) {
  return {
    getZoom: () => zoom,
    getZooms: () => [3, maxZoom],
    getResolution: () => resolution,
    getContainer: () => ({ getBoundingClientRect: () => ({ width: 1200, height: 800 }) }),
  };
}

test('区域和楼栋在各自标签显示级别才允许标注', () => {
  for (const [type, minimum] of [['area', 12], ['building', 15]]) {
    assert.equal(labelsVisible(view(minimum - 1), type), false);
    assert.equal(labelsVisible(view(minimum), type), true);
    assert.equal(labelFocusZoom(view(8), type), minimum);
  }
});

test('地点同时满足标签级别和视野范围，最高级别可显示', () => {
  assert.equal(labelsVisible(view(16), 'point'), false);
  assert.equal(labelsVisible(view(17), 'point'), true);
  assert.equal(labelsVisible(view(17, 1), 'point'), false);
  assert.equal(labelsVisible(view(20, 10), 'point'), true);
  assert.ok(labelFocusZoom(view(17, 1), 'point') >= 18);
  assert.equal(labelFocusZoom(view(17, 1, 18), 'point'), 18);
});
