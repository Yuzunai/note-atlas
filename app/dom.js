export const $ = s => document.querySelector(s);
export const esc = s =>
  String(s || '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

export function status(text, good = false) {
  $('#status').innerHTML = `<i class="${good ? 'green' : ''}"></i>${text}`;
}

export function closeUserMenu() {
  $('#user-menu').classList.add('hidden');
  $('#user-avatar').setAttribute('aria-expanded', 'false');
}

// 异步操作执行期间保持锁定，快速连点也只触发一次。
function guardRepeatedClicks(button, interval = 700) {
  const action = button.onclick;
  if (!action) return;
  let lastClick = -Infinity,
    pending = false;
  button.onclick = async function (event) {
    const now = performance.now();
    if (pending || now - lastClick < interval) return;
    lastClick = now;
    pending = true;
    try {
      await action.call(this, event);
    } finally {
      pending = false;
    }
  };
}

export function guardActionButtons() {
  [
    '#locate',
    '#layers',
    '#search-go',
    '#save',
    '#delete',
    '#confirm-delete',
    '#submit-broadcast',
    '#main-logout',
    '#avatar-reset',
  ].forEach(selector => guardRepeatedClicks($(selector)));
}
