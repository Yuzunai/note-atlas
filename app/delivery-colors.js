export const DELIVERY_LEVELS = [
  { label: '特别容易', color: '#ffb800' },
  { label: '容易', color: '#d88a12' },
  { label: '较容易', color: '#a39b28' },
  { label: '普通', color: '#25865b' },
  { label: '较难', color: '#e56b4b' },
  { label: '困难', color: '#ff6600' },
  { label: '很难', color: '#d94f45' },
  { label: '极难', color: '#a52c36' },
];

const PREVIOUS_DEFAULTS = [
  '#25865b', '#d94f45', '#d88a12', '#6384bd',
  '#9a70ae', '#e56b4b', '#454d45', '#2589a8',
];

export function defaultDeliveryPalette() {
  return DELIVERY_LEVELS.map(level => level.color);
}

// 仅升级完全未改动的旧默认调色板，保留个人自定义颜色。
export function upgradeDeliveryPalette(settings) {
  if (!Array.isArray(settings?.palette) ||
      settings.palette.length !== PREVIOUS_DEFAULTS.length ||
      !settings.palette.every((color, index) =>
        typeof color === 'string' && color.toLowerCase() === PREVIOUS_DEFAULTS[index])) return settings;
  const palette = defaultDeliveryPalette();
  const previousDefault = settings.defaultColor?.toLowerCase();
  return {
    ...settings,
    palette,
    defaultColor: palette.includes(previousDefault) ? previousDefault : '#25865b',
  };
}
