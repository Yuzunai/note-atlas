import { api } from './api.js';
import { tell } from './ui.js';

export function initPagination(id, path, render) {
  const nav = document.querySelector(id);
  const [previous, next] = nav.querySelectorAll('button');
  const info = nav.querySelector('span');
  const pageSize = 20;
  let page = 1;
  let requestId = 0;

  async function load(target = page) {
    const request = ++requestId;
    const result = await api(`${path}?page=${target}&pageSize=${pageSize}`);
    if (request !== requestId) return;
    render(result);
    page = result.page;
    const pages = Math.max(1, Math.ceil(result.total / pageSize));
    info.textContent = `${page} / ${pages} · 共 ${result.total} 条`;
    previous.disabled = page <= 1;
    next.disabled = page >= pages;
    nav.hidden = pages <= 1;
  }

  const turn = delta => load(page + delta).catch(error => tell(error.message, true));
  previous.onclick = () => turn(-1);
  next.onclick = () => turn(1);
  return load;
}
