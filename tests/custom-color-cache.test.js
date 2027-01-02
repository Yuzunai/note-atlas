import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomColorCache } from '../app/custom-color-cache.js';

test('自定义颜色按账号和调色板缓存，重新初始化后仍可恢复', () => {
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
  const cache = createCustomColorCache(() => storage);
  cache.set('alice:palette', '#123abc');
  cache.set('alice:draw-palette', '#456def');
  const restored = createCustomColorCache(() => storage);
  assert.equal(restored.get('alice:palette'), '#123abc');
  assert.equal(restored.get('alice:draw-palette'), '#456def');
  assert.equal(restored.get('bob:palette'), null);
  restored.set('alice:palette', 'invalid');
  assert.equal(restored.get('alice:palette'), '#123abc');
});

test('会话存储不可用时仍可在当前页面缓存', () => {
  const cache = createCustomColorCache(() => { throw new Error('unavailable'); });
  cache.set('palette', '#abcdef');
  assert.equal(cache.get('palette'), '#abcdef');
});
