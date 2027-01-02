export function createCustomColorCache(getStorage) {
  const memory = new Map();
  const valid = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);

  function get(key) {
    if (memory.has(key)) return memory.get(key);
    try {
      const color = getStorage().getItem(key);
      if (valid(color)) {
        memory.set(key, color);
        return color;
      }
    } catch {}
    return null;
  }

  function set(key, color) {
    if (!valid(color)) return;
    memory.set(key, color);
    try {
      getStorage().setItem(key, color);
    } catch {}
  }

  return { get, set };
}
