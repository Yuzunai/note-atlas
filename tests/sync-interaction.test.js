import assert from 'node:assert/strict';
import test from 'node:test';
import { beginInteraction } from '../app/interaction.js';
import { state } from '../app/state.js';

test('拖动期间忽略迟到的拉取，松手后才同步本地修改', async t => {
  const original = {
    document: globalThis.document, localStorage: globalThis.localStorage, fetch: globalThis.fetch,
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
  };
  t.after(() => {
    Object.assign(globalThis, original);
    state.user = null;
    state.items = [];
    state.broadcasts = [];
  });
  const timers = new Map();
  let timerId = 0, poll;
  globalThis.setTimeout = (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; };
  globalThis.clearTimeout = id => timers.delete(id);
  globalThis.setInterval = fn => { poll = fn; };
  globalThis.document = { querySelector: () => ({ textContent: '' }) };
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  const requests = [];
  let publicRequested;
  const publicRequest = new Promise(resolve => { publicRequested = resolve; });
  globalThis.fetch = (url, options) => new Promise(resolve => {
    requests.push({ url, options, resolve });
    if (url === '/api/public-map') publicRequested();
  });
  const { initSync } = await import('../app/sync.js');
  let renders = 0;
  const sync = initSync(() => renders++, {
    saveColorSettings() {}, acceptRemoteColors() {},
  }, () => {});
  state.user = { username: 'alice' };
  state.items = [{ id: 'p', latlng: [1, 2] }];
  const pendingPoll = poll();
  const finish = beginInteraction();
  assert.equal(requests[0].url, '/api/sync?updatedAt=0&broadcastUpdatedAt=0&colorUpdatedAt=0');
  requests.shift().resolve(Response.json({ updatedAt: 10, annotations: [{ id: 'p', latlng: [8, 9] }] }));
  await pendingPoll;
  assert.equal(renders, 0);
  assert.deepEqual(state.items[0].latlng, [1, 2]);
  state.items[0].latlng = [3, 4];
  sync.persist();
  assert.equal(timers.size, 0);
  finish();
  const scheduled = [...timers.entries()].find(([, timer]) => timer.delay === 650);
  assert.ok(scheduled);
  timers.delete(scheduled[0]);
  const writing = scheduled[1].fn();
  const request = requests.shift();
  assert.equal(request.options.method, 'PUT');
  assert.deepEqual(JSON.parse(request.options.body).annotations[0].latlng, [3, 4]);
  request.resolve(Response.json({ updatedAt: 20 }));
  await publicRequest;
  requests.shift().resolve(Response.json({ broadcastUpdatedAt: 0 }));
  await writing;
  assert.deepEqual(state.items[0].latlng, [3, 4]);
  sync.persist();
  const nextTimer = [...timers.entries()].find(([, timer]) => timer.delay === 650);
  timers.delete(nextTimer[0]);
  const secondWrite = nextTimer[1].fn();
  const secondRequest = requests.shift();
  const finishSecondDrag = beginInteraction();
  state.items[0].latlng = [5, 6];
  sync.persist();
  secondRequest.resolve(Response.json({ updatedAt: 30 }));
  await secondWrite;
  assert.equal(requests.length, 0);
  assert.equal(renders, 0);
  finishSecondDrag();
  assert.ok([...timers.values()].some(timer => timer.delay === 650));
  sync.resetSession();
});
