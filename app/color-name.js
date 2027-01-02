import { DELIVERY_LEVELS } from './delivery-colors.js';

const defaultNames = ['金色', '绿色', '青色', '蓝色', '紫色', '粉色', '橙色', '红色'];

export function colorName(color) {
  if (typeof color !== 'string') return '自定义';
  const index = DELIVERY_LEVELS.findIndex(level => level.color.toLowerCase() === color.toLowerCase());
  return defaultNames[index] || '自定义';
}

export function colorTitle(color) {
  const name = colorName(color);
  if (name === '自定义') return name;
  const level = DELIVERY_LEVELS.find(entry => entry.color.toLowerCase() === color.toLowerCase());
  return `${name} · ${level.label} · 效率${level.reference}`;
}
