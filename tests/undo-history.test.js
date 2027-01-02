import assert from 'node:assert/strict';
import test from 'node:test';
import { bindUndoShortcut, createUndoHistory } from '../app/undo-history.js';

test('按顺序撤销每次操作并支持清空历史', () => {
  let value = 0;
  const history = createUndoHistory();
  for (const next of [1, 2]) {
    const previous = value;
    history.record(() => { value = previous; });
    value = next;
  }
  assert.equal(history.undo(), true);
  assert.equal(value, 1);
  history.undo();
  assert.equal(value, 0);
  assert.equal(history.undo(), false);
  history.record(() => { value = 9; });
  history.clear();
  assert.equal(history.available, false);
  assert.equal(history.undo(), false);
});

test('Ctrl+Z 和 Command+Z 撤销，输入框与组合键保留原行为', () => {
  let listener;
  const target = {
    addEventListener: (_, fn) => { listener = fn; },
    removeEventListener: (_, fn) => { assert.equal(fn, listener); listener = null; },
  };
  let calls = 0, prevented = 0;
  const unbind = bindUndoShortcut(target, () => ++calls === 1);
  const event = { key: 'z', ctrlKey: true, preventDefault: () => prevented++ };
  listener(event);
  listener({ ...event, target: { closest: () => ({}) } });
  listener({ ...event, shiftKey: true });
  listener({ ...event, ctrlKey: false, metaKey: true });
  assert.equal(calls, 2);
  assert.equal(prevented, 1);
  unbind();
  assert.equal(listener, null);
});
