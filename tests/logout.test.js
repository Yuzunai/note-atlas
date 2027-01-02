import assert from 'node:assert/strict';
import test from 'node:test';
import { state } from '../app/state.js';

test('退出后只保留广播，迟到的同步响应不能恢复个人标注或覆盖访客缓存', async t => {
  const storage = new Map([['note-atlas-v3', '[{"id":"legacy"}]']]);
  const elements = new Map();
  const noop = () => {};
  let poll;
  let resolvePoll;
  const pending = new Promise(resolve => { resolvePoll = resolve; });
  const original = {
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    setInterval: globalThis.setInterval,
  };
  t.after(() => Object.assign(globalThis, original));
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  globalThis.document = {
    addEventListener: noop,
    querySelectorAll: () => [],
    querySelector(selector) {
      if (!elements.has(selector)) {
        elements.set(selector, {
          classList: { add: noop, toggle: noop },
          setAttribute: noop,
          reset: noop,
        });
      }
      return elements.get(selector);
    },
  };
  globalThis.setInterval = callback => { poll = callback; };
  globalThis.fetch = async url => {
    if (url.startsWith('/api/sync?')) return pending;
    assert.equal(url, '/api/auth/logout');
    return Response.json({ ok: true });
  };
  const { initAuth } = await import('../app/auth.js');
  const { initSync } = await import('../app/sync.js');
  const palette = { resetColors: noop, saveColorSettings: noop, acceptRemoteColors: noop };
  let displayed;
  const render = save => {
    displayed = [...state.items, ...state.broadcasts];
    if (save) sync.persist();
  };
  const sync = initSync(render, palette, noop);
  initAuth({
    render, sync, palette,
    avatar: { applyAvatar: noop },
    editor: { mode: 'point', closeEditor: noop, clearUndo: noop },
    updatePublishAccess: noop,
  });
  assert.deepEqual(state.items, []);
  state.user = { username: 'alice' };
  state.items = [{ id: 'private' }];
  state.broadcasts = [{ id: 'public' }];
  const request = poll();
  sync.persist();
  await elements.get('#main-logout').onclick();
  assert.equal(state.user, null);
  assert.deepEqual(state.items, []);
  assert.deepEqual(state.broadcasts, [{ id: 'public' }]);
  assert.deepEqual(displayed, [{ id: 'public' }]);
  resolvePoll(Response.json({ updatedAt: 1, annotations: [{ id: 'late' }] }));
  await request;
  assert.deepEqual(state.items, []);
  assert.deepEqual(displayed, [{ id: 'public' }]);
  assert.equal(storage.get('note-atlas-v3'), '[{"id":"legacy"}]');
  assert.equal(storage.get('note-atlas-v3:user:alice'), '[{"id":"private"}]');
});
