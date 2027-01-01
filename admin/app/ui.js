export const esc = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

export function tell(message, isError = false) {
  const node = document.querySelector('#notice');
  node.textContent = message;
  node.classList.toggle('error', isError);
  node.classList.remove('hidden');
  clearTimeout(tell.timer);
  tell.timer = setTimeout(() => node.classList.add('hidden'), 4500);
}

export function date(value) {
  return value ? new Date(value).toLocaleString() : '不过期';
}
