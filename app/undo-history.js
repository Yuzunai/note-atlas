export function createUndoHistory(onChange = () => {}) {
  const entries = [];
  return {
    record(undo) {
      entries.push(undo);
      if (entries.length > 100) entries.shift();
      onChange();
    },
    undo() {
      const undo = entries.pop();
      if (!undo) return false;
      undo();
      onChange();
      return true;
    },
    clear() {
      entries.length = 0;
      onChange();
    },
    get available() { return entries.length > 0; },
  };
}

export function bindUndoShortcut(target, undo) {
  const onKeyDown = event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'z') return;
    if (event.target?.closest?.('input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    if (undo()) event.preventDefault();
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}
