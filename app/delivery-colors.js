export const DELIVERY_LEVELS = [
  { label: '特别容易', color: '#ffb800' },
  { label: '普通', color: '#25865b' },
  { label: '稍难', color: '#14a6b8' },
  { label: '较难', color: '#3979d5' },
  { label: '困难', color: '#9252c7' },
  { label: '很难', color: '#d14f9b' },
  { label: '极难', color: '#ff6600' },
  { label: '最高难度', color: '#d94f45' },
];

const PREVIOUS_DEFAULTS = [
  '#25865b', '#d94f45', '#d88a12', '#6384bd',
  '#9a70ae', '#e56b4b', '#454d45', '#2589a8',
];
const PREVIOUS_DELIVERY_DEFAULTS = [
  '#ffb800', '#d88a12', '#a39b28', '#25865b',
  '#e56b4b', '#ff6600', '#d94f45', '#a52c36',
];

export function defaultDeliveryPalette() {
  return DELIVERY_LEVELS.map(level => level.color);
}

// 仅升级完全未改动的旧默认调色板，保留个人自定义颜色。
export function upgradeDeliveryPalette(settings) {
  const matches = defaults => Array.isArray(settings?.palette) &&
    settings.palette.length === defaults.length &&
    settings.palette.every((color, index) =>
      typeof color === 'string' && color.toLowerCase() === defaults[index]);
  if (!matches(PREVIOUS_DEFAULTS) && !matches(PREVIOUS_DELIVERY_DEFAULTS)) return settings;
  const palette = defaultDeliveryPalette();
  const previousDefault = settings.defaultColor?.toLowerCase();
  return {
    ...settings,
    palette,
    defaultColor: palette.includes(previousDefault) ? previousDefault : '#25865b',
  };
}
