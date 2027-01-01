// 按需迁移当前账号的数据，避免一次性复制其他账号的标注。
export function readStorage(key) {
  const current = localStorage.getItem(key);
  if (current !== null) return current;

  const oldKey = key.replace(/^note-atlas-/, 'fieldmap-');
  const legacy = localStorage.getItem(oldKey);
  if (legacy === null) return null;
  try {
    localStorage.setItem(key, legacy);
    localStorage.removeItem(oldKey);
  } catch {
    // 配额不足时仍可读取原值，下次再尝试迁移。
  }
  return legacy;
}
