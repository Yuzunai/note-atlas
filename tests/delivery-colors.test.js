import assert from 'node:assert/strict';
import test from 'node:test';
import { DELIVERY_LEVELS, defaultDeliveryPalette, upgradeDeliveryPalette } from '../app/delivery-colors.js';

test('配送难度包含生产环境使用的金、绿、橙、红色', () => {
  const palette = defaultDeliveryPalette();
  assert.equal(palette.length, 8);
  assert.equal(new Set(palette).size, 8);
  for (const [label, color] of [
    ['特别容易', '#ffb800'], ['普通', '#25865b'],
    ['困难', '#ff6600'], ['很难', '#d94f45'],
  ]) assert.equal(DELIVERY_LEVELS.find(level => level.label === label).color, color);
});

test('仅升级旧默认色板，保留用户选择的常用颜色和自定义色板', () => {
  const old = ['#25865b', '#d94f45', '#d88a12', '#6384bd', '#9a70ae', '#e56b4b', '#454d45', '#2589a8'];
  const upgraded = upgradeDeliveryPalette({ palette: old, defaultColor: '#25865b' });
  assert.deepEqual(upgraded.palette, defaultDeliveryPalette());
  assert.equal(upgraded.defaultColor, '#25865b');
  const custom = { palette: ['#abcdef', ...old.slice(1)], defaultColor: '#abcdef' };
  assert.equal(upgradeDeliveryPalette(custom), custom);
  assert.deepEqual(old[0], '#25865b');
});
