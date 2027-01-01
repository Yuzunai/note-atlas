import { readStorage } from './storage.js';
import { ensureItems } from './annotations.js';

export const LEGACY_MAP_KEY = 'note-atlas-v3';

// 兼容早期没有账号的版本。首次登录时由同步模块处理归属。
function loadLegacyItems() {
  let data;
  try {
    data = JSON.parse(
      readStorage(LEGACY_MAP_KEY) ||
        localStorage.getItem('fieldmap-v2') ||
        localStorage.getItem('fieldmap') ||
        '[]'
    );
  } catch {
    data = [];
  }
  if (!Array.isArray(data)) data = [];
  return ensureItems(data);
}

// 只共享会话和标注集合。表单草稿、定时器和选中项由各功能模块自己管理。
export const state = { user: null, items: loadLegacyItems(), broadcasts: [] };
