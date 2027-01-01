import assert from 'node:assert/strict';
import test from 'node:test';
import { readStorage } from '../app/storage.js';

test('旧账号标注和归属按需迁移，已有新值优先，写入失败时保留旧值', () => {
  const values = new Map([
    ['fieldmap-v3:user:alice', '[{"id":"p1"}]'],
    ['fieldmap-legacy-owner', 'alice'],
    ['fieldmap-colors:user:alice', 'old'],
    ['note-atlas-colors:user:alice', 'new'],
    ['fieldmap-v3:user:bob', 'pending'],
  ]);
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  try {
    assert.equal(readStorage('note-atlas-v3:user:alice'), '[{"id":"p1"}]');
    assert.equal(values.has('fieldmap-v3:user:alice'), false);
    assert.equal(readStorage('note-atlas-legacy-owner'), 'alice');
    assert.equal(readStorage('note-atlas-colors:user:alice'), 'new');
    assert.equal(values.has('note-atlas-v3:user:bob'), false);
    localStorage.setItem = () => { throw new Error('quota'); };
    assert.equal(readStorage('note-atlas-v3:user:bob'), 'pending');
    assert.equal(values.get('fieldmap-v3:user:bob'), 'pending');
  } finally {
    delete globalThis.localStorage;
  }
});
