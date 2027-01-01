import { $, closeUserMenu } from './dom.js';
import { state } from './state.js';
import { apiRequest } from './api.js';
import { notify } from '../dialogs.js';

export function initAvatar() {
  let locationNode = null;

  function attachLocationAvatar(node) {
    locationNode = node;
    refreshLocationAvatar();
  }

  let avatarData = '';

  function applyAvatar(data) {
    avatarData = data || '';
    const button = $('#user-avatar');
    const old = button.querySelector('img');
    if (old) old.remove();
    button.classList.toggle('has-avatar', !!avatarData);
    if (avatarData) {
      const image = document.createElement('img');
      image.src = avatarData;
      image.alt = '';
      button.append(image);
    }
    $('#avatar-reset').classList.toggle('hidden', !state.user || !avatarData);
    refreshLocationAvatar();
  }

  function refreshLocationAvatar() {
    if (!locationNode) return;
    const dot = locationNode.querySelector('.user-dot');
    dot.replaceChildren();
    locationNode.classList.toggle('has-avatar', !!avatarData);
    if (avatarData) {
      const image = document.createElement('img');
      image.src = avatarData;
      image.alt = '';
      dot.append(image);
    }
  }

  // 头像请求可能在切换账号后返回，应用前核对账号 ID。
  async function loadAvatar() {
    const id = state.user?.id;
    if (!id) return;
    try {
      const result = await apiRequest('/api/avatar');
      if (state.user?.id === id) applyAvatar(result.avatar);
    } catch (error) {
      console.warn('头像读取失败', error.message);
    }
  }

  async function saveAvatar(data) {
    const id = state.user?.id;
    if (!id) return;
    const result = await apiRequest('/api/avatar', 'PUT', { avatar: data });
    if (state.user?.id === id) {
      applyAvatar(result.avatar);
      closeUserMenu();
    }
  }

  $('#avatar-change').onclick = () => $('#avatar-file').click();
  $('#avatar-reset').onclick = async () => {
    try {
      await saveAvatar('');
    } catch (error) {
      notify(error.message);
    }
  };

  let cropImage = null,
    cropZoom = 1,
    cropX = 0,
    cropY = 0,
    cropPointer = null;

  function drawCrop() {
    if (!cropImage) return;
    const canvas = $('#crop-canvas'),
      ctx = canvas.getContext('2d'),
      side = canvas.width;
    const scale = Math.max(side / cropImage.width, side / cropImage.height) * cropZoom;
    const width = cropImage.width * scale,
      height = cropImage.height * scale;
    const maxX = (width - side) / 2,
      maxY = (height - side) / 2;
    cropX = Math.max(-maxX, Math.min(maxX, cropX));
    cropY = Math.max(-maxY, Math.min(maxY, cropY));
    ctx.clearRect(0, 0, side, side);
    ctx.drawImage(cropImage, (side - width) / 2 + cropX, (side - height) / 2 + cropY, width, height);
  }

  function closeCrop() {
    $('#crop-modal').classList.add('hidden');
    cropImage?.close();
    cropImage = null;
    cropPointer = null;
  }

  $('#crop-close').onclick = $('#crop-cancel').onclick = closeCrop;
  $('#crop-zoom').oninput = event => {
    cropZoom = Number(event.target.value);
    drawCrop();
  };

  $('#crop-canvas').onpointerdown = event => {
    if (!cropImage || !event.isPrimary) return;
    cropPointer = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  $('#crop-canvas').onpointermove = event => {
    if (!cropPointer) return;
    const ratio = event.currentTarget.width / event.currentTarget.getBoundingClientRect().width;
    cropX += (event.clientX - cropPointer.x) * ratio;
    cropY += (event.clientY - cropPointer.y) * ratio;
    cropPointer = { x: event.clientX, y: event.clientY };
    drawCrop();
  };

  $('#crop-canvas').onpointerup = $('#crop-canvas').onpointercancel = () => {
    cropPointer = null;
  };

  $('#crop-form').onsubmit = async event => {
    event.preventDefault();
    if (!cropImage) return;
    const button = event.currentTarget.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const output = document.createElement('canvas');
      output.width = output.height = 128;
      output.getContext('2d').drawImage($('#crop-canvas'), 0, 0, 128, 128);
      await saveAvatar(output.toDataURL('image/png'));
      closeCrop();
    } catch (error) {
      notify(error.message || '头像保存失败');
    } finally {
      button.disabled = false;
    }
  };

  $('#avatar-file').onchange = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
        throw new Error('请选择不超过 10 MB 的图片');
      }
      const image = await createImageBitmap(file);
      closeCrop();
      cropImage = image;
      cropZoom = 1;
      cropX = 0;
      cropY = 0;
      $('#crop-zoom').value = '1';
      closeUserMenu();
      $('#crop-modal').classList.remove('hidden');
      drawCrop();
    } catch (error) {
      notify(error.message || '图片读取失败');
    }
  };

  return {
    applyAvatar,
    loadAvatar,
    attachLocationAvatar,
    get hasAvatar() {
      return Boolean(avatarData);
    },
  };
}
