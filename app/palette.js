import { readStorage } from './storage.js';
import { $ } from './dom.js';
import { apiRequest } from './api.js';
import { state } from './state.js';
import { itemColor as resolveColor } from './annotations.js';
import { DELIVERY_LEVELS, defaultDeliveryPalette, upgradeDeliveryPalette } from './delivery-colors.js';
import { createCustomColorCache } from './custom-color-cache.js';

const BASE_COLORS = defaultDeliveryPalette();
const NORMAL_COLOR = DELIVERY_LEVELS.find(level => level.label === '普通').color;

function loadPalette() {
  try {
    const saved = JSON.parse(readStorage('note-atlas-color-palette') || 'null');
    if (
      Array.isArray(saved) &&
      saved.length === BASE_COLORS.length &&
      saved.every(c => /^#[0-9a-f]{6}$/i.test(c))
    ) {
      return upgradeDeliveryPalette({ palette: saved, defaultColor: NORMAL_COLOR }).palette;
    }
  } catch {}
  return [...BASE_COLORS];
}

let colors = loadPalette();
const savedDefaultColor = readStorage('note-atlas-default-color');
let selectedColor = /^#[0-9a-f]{6}$/i.test(savedDefaultColor || '') ? savedDefaultColor : NORMAL_COLOR;

export function itemColor(item) {
  return resolveColor(item, selectedColor);
}

export { selectedColor };

export function initPalette(onColorChange) {
  const customColors = createCustomColorCache(() => sessionStorage);
  function colorLevelText(color) {
    const level = DELIVERY_LEVELS[colors.findIndex(entry => entry.toLowerCase() === color.toLowerCase())];
    return level ? `${level.label} · 效率${level.reference}` : '自定义';
  }
  let defaultColor = selectedColor;
  let colorUpdatedAt = 0;
  let colorDirty = false;
  let colorSaving = false;

  function customColorKey(id) {
    return `note-atlas-custom-color:${encodeURIComponent(state.user?.username || 'guest')}:${id}`;
  }

  function colorKey() {
    return state.user ? `note-atlas-colors:user:${encodeURIComponent(state.user.username)}` : null;
  }

  function validColorSettings(value) {
    const hex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    return (
      value &&
      Array.isArray(value.palette) &&
      value.palette.length === BASE_COLORS.length &&
      value.palette.every(hex) &&
      hex(value.defaultColor)
    );
  }

  function applyColorSettings(value) {
    colors = [...value.palette];
    defaultColor = value.defaultColor;
    selectedColor = defaultColor;
    refreshPalettes();
  }

  function queueColorSettings() {
    const key = colorKey();
    if (!key) return;
    colorDirty = true;
    localStorage.setItem(key, JSON.stringify({ palette: colors, defaultColor, dirty: true }));
    saveColorSettings();
  }

  async function saveColorSettings() {
    if (!state.user || !colorDirty || colorSaving) return;
    const key = colorKey(),
      snapshot = localStorage.getItem(key);
    if (!snapshot) return;
    const settings = JSON.parse(snapshot);
    colorSaving = true;
    try {
      const result = await apiRequest('/api/color-settings', 'PUT', {
        palette: settings.palette,
        defaultColor: settings.defaultColor,
      });
      // 请求期间可能又调了颜色，旧响应只能确认自己发送的快照。
      if (colorKey() === key && localStorage.getItem(key) === snapshot) {
        colorUpdatedAt = result.colorUpdatedAt;
        colorDirty = false;
        localStorage.setItem(key, JSON.stringify({ ...settings, dirty: false }));
      }
    } catch (error) {
      console.warn('颜色同步失败', error.message);
    } finally {
      colorSaving = false;
      if (colorDirty && colorKey() === key && localStorage.getItem(key) !== snapshot) {
        saveColorSettings();
      }
    }
  }

  function restoreColorSettings(remote) {
    const key = colorKey();
    let local;
    try {
      local = JSON.parse(readStorage(key) || 'null');
    } catch {}
    colorUpdatedAt = remote.colorUpdatedAt || 0;
    colorDirty = false;
    if (validColorSettings(local) && local.dirty) {
      const settings = upgradeDeliveryPalette(local);
      applyColorSettings(settings);
      if (settings !== local) localStorage.setItem(key, JSON.stringify(settings));
      colorDirty = true;
      saveColorSettings();
    } else if (validColorSettings(remote.colorSettings)) {
      const settings = upgradeDeliveryPalette(remote.colorSettings);
      applyColorSettings(settings);
      localStorage.setItem(key, JSON.stringify({ ...settings, dirty: false }));
      if (settings !== remote.colorSettings) queueColorSettings();
    } else if (validColorSettings(local)) {
      applyColorSettings(local);
      queueColorSettings();
    } else {
      // 将旧版浏览器颜色迁移到首次登录的账号。
      let palette;
      try {
        palette = JSON.parse(readStorage('note-atlas-color-palette') || 'null');
      } catch {}
      const legacy = {
        palette: palette || [...BASE_COLORS],
        defaultColor: readStorage('note-atlas-default-color') || NORMAL_COLOR,
      };
      const claimed = readStorage('note-atlas-colors-legacy-owner');
      if (!claimed && validColorSettings(legacy)) {
        applyColorSettings(upgradeDeliveryPalette(legacy));
        localStorage.setItem('note-atlas-colors-legacy-owner', state.user.username);
        queueColorSettings();
      } else {
        applyColorSettings({ palette: BASE_COLORS, defaultColor: NORMAL_COLOR });
      }
    }
  }

  function resetColors() {
    colorDirty = false;
    colorUpdatedAt = 0;
    applyColorSettings({ palette: BASE_COLORS, defaultColor: NORMAL_COLOR });
  }

  function acceptRemoteColors(remote) {
    if (
      !colorDirty &&
      remote.colorUpdatedAt > colorUpdatedAt &&
      validColorSettings(remote.colorSettings)
    ) {
      colorUpdatedAt = remote.colorUpdatedAt;
      const settings = upgradeDeliveryPalette(remote.colorSettings);
      applyColorSettings(settings);
      localStorage.setItem(colorKey(), JSON.stringify({ ...settings, dirty: false }));
      if (settings !== remote.colorSettings) queueColorSettings();
    }
  }

  function setColor(c, makeDefault = false) {
    selectedColor = c;
    if (makeDefault) {
      defaultColor = c;
      queueColorSettings();
    }
    $('#color-level').textContent = colorLevelText(c);
    $('#draw-color-level').textContent = colorLevelText(defaultColor);
    $('#edit-default-color').style.setProperty('--default-color', c);
    document
      .querySelectorAll('#draw-palette button[data-color], #palette button[data-color]')
      .forEach(b => b.classList.toggle('sel', b.dataset.color === c));
    for (const [id, value] of [['draw-palette', defaultColor], ['palette', c]]) {
      const picker = document.querySelector(`#${id} .custom-color-picker`);
      if (!picker) continue;
      const custom = !colors.some(color => color.toLowerCase() === value.toLowerCase());
      const key = customColorKey(id);
      if (state.user && custom) customColors.set(key, value);
      const cached = customColors.get(key);
      const inputColor = cached || value;
      picker.classList.toggle('sel', custom && inputColor.toLowerCase() === value.toLowerCase());
      picker.classList.toggle('has-custom', Boolean(cached));
      picker.style.setProperty('--custom-color', inputColor);
      picker.querySelector('input').value = inputColor;
    }
    onColorChange();
  }

  function renderPalette(el) {
    el.innerHTML = '';
    colors.forEach((c, index) => {
      const b = document.createElement('button');
      b.disabled = !state.user;
      b.dataset.color = c;
      b.style.background = c;
      b.title = `${DELIVERY_LEVELS[index].label} · ${c}`;
      b.setAttribute('aria-label', b.title);
      b.onclick = () => setColor(c, el.id === 'draw-palette');
      el.append(b);
    });
    const picker = document.createElement('label');
    picker.className = 'custom-color-picker';
    picker.title = '自定义颜色';
    const input = document.createElement('input');
    input.type = 'color';
    input.disabled = !state.user;
    input.setAttribute('aria-label', '自定义颜色');
    input.onclick = event => {
      const cached = customColors.get(customColorKey(el.id));
      const current = el.id === 'draw-palette' ? defaultColor : selectedColor;
      // 再次选择已缓存的颜色时直接使用，已选中时打开取色器调整。
      if (cached && cached.toLowerCase() !== current.toLowerCase()) {
        event.preventDefault();
        setColor(cached, el.id === 'draw-palette');
      }
    };
    input.onchange = () => {
      customColors.set(customColorKey(el.id), input.value);
      setColor(input.value, el.id === 'draw-palette');
    };
    picker.append(input);
    el.append(picker);
  }

  function refreshPalettes() {
    renderPalette($('#palette'));
    renderPalette($('#draw-palette'));
    setColor(selectedColor);
  }
  refreshPalettes();
  let pendingPalette = [...colors];

  function openPaletteEditor() {
    if (!state.user) return;
    pendingPalette = [...colors];
    const grid = $('#palette-editor-grid');
    grid.innerHTML = '';
    pendingPalette.forEach((c, i) => {
      const row = document.createElement('label');
      row.className = 'palette-edit-item';
      const name = document.createElement('span');
      name.textContent = DELIVERY_LEVELS[i].label;
      const input = document.createElement('input');
      input.type = 'color';
      input.value = c;
      input.setAttribute('aria-label', `编辑${DELIVERY_LEVELS[i].label}颜色`);
      input.oninput = () => {
        pendingPalette[i] = input.value;
        row.style.setProperty('--sample-color', input.value);
      };
      row.style.setProperty('--sample-color', c);
      row.append(name, input);
      grid.append(row);
    });
    $('#palette-editor-modal').classList.remove('hidden');
  }

  $('#edit-default-color').onclick = openPaletteEditor;
  $('#palette-editor-close').onclick = $('#palette-cancel').onclick = () =>
    $('#palette-editor-modal').classList.add('hidden');
  $('#palette-reset').onclick = () => {
    pendingPalette = [...BASE_COLORS];
    $('#palette-editor-modal').classList.add('hidden');
    colors = [...BASE_COLORS];
    if (!colors.includes(defaultColor)) defaultColor = NORMAL_COLOR;
    selectedColor = defaultColor;
    refreshPalettes();
    queueColorSettings();
  };

  $('#palette-save').onclick = () => {
    const selectedIndex = colors.indexOf(defaultColor);
    colors = [...pendingPalette];
    if (selectedIndex >= 0) defaultColor = colors[selectedIndex];
    selectedColor = defaultColor;
    $('#palette-editor-modal').classList.add('hidden');
    refreshPalettes();
    queueColorSettings();
  };

  return {
    setColor, resetColors, restoreColorSettings, acceptRemoteColors, saveColorSettings,
    get colorUpdatedAt() { return colorUpdatedAt; },
  };
}
