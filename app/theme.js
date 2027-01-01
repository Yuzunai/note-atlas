import { notify } from '../dialogs.js';
import { $ } from './dom.js';
import { map } from './amap.js';

export function initTheme() {
  let mapStyle = 'normal';
  try {
    if (localStorage.getItem('note-atlas-theme') === 'dark') mapStyle = 'dark';
  } catch {}

  function applyMapTheme() {
    document.documentElement.dataset.theme = mapStyle;
    const button = $('#layers');
    button.setAttribute('aria-pressed', String(mapStyle === 'dark'));
    button.title = mapStyle === 'dark' ? '切换浅色地图和界面' : '切换深色地图和界面';
  }
  applyMapTheme();
  $('#layers').onclick = () => {
    if (!map) {
      notify('地图尚未加载');
      return;
    }
    const nextStyle = mapStyle === 'normal' ? 'dark' : 'normal';
    map.setMapStyle(`amap://styles/${nextStyle}`);
    mapStyle = nextStyle;
    applyMapTheme();
    try {
      localStorage.setItem('note-atlas-theme', mapStyle);
    } catch {}
  };
  return mapStyle;
}
