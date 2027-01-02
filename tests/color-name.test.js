import assert from 'node:assert/strict';
import test from 'node:test';
import { colorName, colorTitle } from '../app/color-name.js';
import { defaultDeliveryPalette } from '../app/delivery-colors.js';

test('默认色板显示颜色名称', () => {
  assert.deepEqual(defaultDeliveryPalette().map(colorName), [
    '金色', '绿色', '青色', '蓝色', '紫色', '粉色', '橙色', '红色',
  ]);
});

test('色名同时显示配送难度和效率，自定义保持简洁', () => {
  assert.equal(colorTitle('#ffb800'), '金色 · 非常容易 · 效率极高');
  assert.equal(colorTitle('#25865b'), '绿色 · 比较容易 · 效率高');
  assert.equal(colorTitle('#abcdef'), '自定义');
});

test('色板之外的颜色显示自定义', () => {
  for (const color of ['#FFFFFF', '#000000', '#888888', '#ff0000', '#0000ff', 'invalid']) {
    assert.equal(colorName(color), '自定义');
  }
  assert.equal(colorName('#FFB800'), '金色');
});
