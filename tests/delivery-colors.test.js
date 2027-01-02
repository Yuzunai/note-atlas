import assert from 'node:assert/strict';
import test from 'node:test';
import { DELIVERY_LEVELS, defaultDeliveryPalette, upgradeDeliveryPalette } from '../app/delivery-colors.js';

test('配送难度包含生产环境使用的金、绿、橙、红色', () => {
  const palette = defaultDeliveryPalette();
  assert.equal(palette.length, 8);
  assert.equal(new Set(palette).size, 8);
  assert.deepEqual(palette.slice(0, 2), ['#ffb800', '#25865b']);
  for (const [label, color] of [
    ['非常容易', '#ffb800'], ['比较容易', '#25865b'],
    ['普通', '#3979d5'], ['很难', '#ff6600'], ['非常困难', '#d94f45'],
  ]) assert.equal(DELIVERY_LEVELS.find(level => level.label === label).color, color);
  assert.deepEqual(DELIVERY_LEVELS.map(level => level.label), [
    '非常容易', '比较容易', '容易', '普通', '稍难', '困难', '很难', '非常困难',
  ]);
  assert.deepEqual(DELIVERY_LEVELS.map(level => level.reference), [
    '极高', '高', '较高', '一般', '偏低', '低', '很低', '极低',
  ]);
});

test('上一版配送默认色板升级为装备品质配色', () => {
  const previous = {
    palette: ['#ffb800', '#d88a12', '#a39b28', '#25865b', '#e56b4b', '#ff6600', '#d94f45', '#a52c36'],
    defaultColor: '#25865b',
  };
  const upgraded = upgradeDeliveryPalette(previous);
  assert.deepEqual(upgraded.palette, defaultDeliveryPalette());
  assert.equal(upgraded.defaultColor, '#25865b');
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
