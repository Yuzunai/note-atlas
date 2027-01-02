// 仅接近白色的背景使用黑色文字和边框，避免高亮彩色误触发。
export function needsDarkLabelInk(background) {
  const hex = typeof background === 'string' && background.match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (!hex) return false;
  const full = hex.length === 3 ? [...hex].map(char => char + char).join('') : hex;
  return [0, 2, 4].every(index => parseInt(full.slice(index, index + 2), 16) >= 250);
}
