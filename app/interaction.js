let active = 0;
let revision = 0;
const idleListeners = new Set();

export function beginInteraction() {
  active++;
  revision++;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    active--;
    revision++;
    if (!active) for (const listener of idleListeners) listener();
  };
}

export function interactionState() {
  return { active: active > 0, revision };
}

export function onInteractionIdle(listener) {
  idleListeners.add(listener);
  return () => idleListeners.delete(listener);
}

export function whenInteractionIdle(callback) {
  if (!active) return callback();
  const unsubscribe = onInteractionIdle(() => {
    unsubscribe();
    callback();
  });
}

// 拖动结束的业务处理先执行，再解除同步保护。
export function trackOverlayDrag(overlay) {
  let finish = null;
  let releaseTimer = null;
  function end() {
    if (!finish) return;
    clearTimeout(releaseTimer);
    window.removeEventListener('blur', end);
    window.removeEventListener('mouseup', releaseAfterPointer);
    window.removeEventListener('touchend', releaseAfterPointer);
    window.removeEventListener('touchcancel', releaseAfterPointer);
    finish();
    finish = null;
  }
  function releaseAfterPointer() {
    // 让高德先处理 dragend 和本地保存。
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(end, 0);
  }
  function start() {
    if (finish) return;
    finish = beginInteraction();
    window.addEventListener('blur', end);
    window.addEventListener('mouseup', releaseAfterPointer);
    window.addEventListener('touchend', releaseAfterPointer);
    window.addEventListener('touchcancel', releaseAfterPointer);
  }
  overlay.on('mousedown', start);
  overlay.on('touchstart', start);
  overlay.on('dragstart', start);
  overlay.on('mouseup', releaseAfterPointer);
  overlay.on('touchend', releaseAfterPointer);
  overlay.on('dragend', end);
}
