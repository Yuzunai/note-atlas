import { readStorage } from './storage.js';
import { ensureItems } from './annotations.js';

// 兼容早期没有账号的版本。首次登录时由同步模块处理归属。
export function loadLegacyItems() {
  let data;
  try {
    data = JSON.parse(
      readStorage('note-atlas-v3') ||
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
export const state = { user: null, items: [], broadcasts: [] };
