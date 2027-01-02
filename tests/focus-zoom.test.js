import assert from 'node:assert/strict';
import test from 'node:test';
import { needsFocusZoom } from '../app/label-zoom.js';

test('目标级别高于或低于当前级别时均需调整缩放', () => {
  assert.equal(needsFocusZoom(12, 18), true);
  assert.equal(needsFocusZoom(20, 18), true);
  assert.equal(needsFocusZoom(18, 18), false);
  assert.equal(needsFocusZoom(18.005, 18), false);
});
