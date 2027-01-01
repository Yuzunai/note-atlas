const LEGACY_TAGS = {
  good: { label: '好送', color: '#25865b' },
  hard: { label: '不好送', color: '#d94f45' },
  stairs: { label: '要爬楼', color: '#d88a12' },
};

export function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();

  // 局域网 HTTP 环境可能没有 randomUUID，沿用旧版的标注 ID 格式。
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.random() * 256;
  }
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function ensureItems(items) {
  const now = Date.now();
  return items.map(item => ({
    ...item,
    id: item.id || newId(),
    updatedAt: Number(item.updatedAt) || now,
  }));
}

export function kindLabel(item) {
  if (item.type === 'area') return '区域';
  if (item.type === 'building') return '楼栋';
  return '地点';
}

// 旧版标注只有标签，缺少单独的标题和颜色。
export function itemTitle(item) {
  const title = (item.title || '').trim();
  if (title) return title;
  return item.tag && LEGACY_TAGS[item.tag] ? LEGACY_TAGS[item.tag].label : kindLabel(item);
}

export function itemColor(item, selectedColor) {
  return item.color || LEGACY_TAGS[item.tag]?.color || selectedColor;
}

// 地图定位和列表过滤都匹配标题、备注及类型。调用方已将输入转成小写。
export function matchesAnnotation(item, query) {
  return `${itemTitle(item)} ${item.note || ''} ${kindLabel(item)}`.toLowerCase().includes(query);
}

// 相同 ID 保留更新时间较新的标注，时间相同时远端优先。
export function mergeAnnotations(local, remote) {
  const merged = new Map();
  for (const item of [...local, ...remote]) {
    const previous = merged.get(item.id);
    if (!previous || (item.updatedAt || 0) >= (previous.updatedAt || 0)) merged.set(item.id, item);
  }
  return [...merged.values()];
}
