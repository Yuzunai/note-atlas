import assert from 'node:assert/strict';
import test from 'node:test';
import { needsDarkLabelInk } from '../app/label-contrast.js';

test('仅 RGB 各通道均为 250 至 255 的近白色启用黑色文字和边框', () => {
  for (const color of ['#ffffff', '#fff', '#fafafa', '#fafffe']) {
    assert.equal(needsDarkLabelInk(color), true);
  }
  for (const color of ['#f9ffff', '#fff9ff', '#fffff9', '#ff0000', '#ffb800', '#eeeeee', '#999999', '#000000', null, 'invalid']) {
    assert.equal(needsDarkLabelInk(color), false);
  }
});
