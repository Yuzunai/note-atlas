import { readStorage } from './storage.js';
import { $ } from './dom.js';
import { apiRequest } from './api.js';
import { ensureItems, mergeAnnotations } from './annotations.js';
import { state, loadLegacyItems } from './state.js';

export function initSync(render, palette, migrateCoordinates) {
  let syncTimer = null,
    syncBusy = false,
    syncVersion = 0,
    sessionVersion = 0;
  let lastRemoteUpdate = 0,
    lastBroadcastUpdate = 0,
    applyingRemote = false;

  function accountDataKey() {
    return `note-atlas-v3:user:${encodeURIComponent(state.user.username)}`;
  }

  function persist() {
    if (state.user) {
      localStorage.setItem(accountDataKey(), JSON.stringify(state.items));
    }
    $('#sync span').textContent = state.user ? '同步' : '登录同步';
    if (state.user && !applyingRemote) scheduleSync();
  }

  // 写入期间发生的新编辑需要下一次同步，不能被旧响应清掉。
  function scheduleSync() {
    syncVersion++;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, 650);
  }

  async function syncNow() {
    syncTimer = null;
    if (!state.user || syncBusy) return;
    syncBusy = true;
    const session = sessionVersion;
    const sentVersion = syncVersion;
    $('#sync span').textContent = '正在同步';
    try {
      const result = await apiRequest('/api/sync', 'PUT', { annotations: state.items });
      if (session !== sessionVersion) return;
      lastRemoteUpdate = result.updatedAt;
      if (sentVersion !== syncVersion) scheduleSync();
      else $('#sync span').textContent = '已同步';
      const publicResult = await apiRequest('/api/public-map', 'GET', undefined, '');
      if (session !== sessionVersion) return;
      state.broadcasts = ensureItems(publicResult.broadcastAnnotations || []);
      lastBroadcastUpdate = publicResult.broadcastUpdatedAt || 0;
      renderRemote();
    } catch (error) {
      if (session !== sessionVersion) return;
      $('#sync span').textContent = '同步待重试';
      console.warn('Sync unavailable:', error.message);
    } finally {
      if (session === sessionVersion) syncBusy = false;
    }
  }

  function resetSession() {
    sessionVersion++;
    clearTimeout(syncTimer);
    syncTimer = null;
    syncBusy = false;
    lastRemoteUpdate = 0;
    state.items = [];
  }

  async function restoreAccountData() {
    const session = sessionVersion;
    // 本机旧数据仅允许首个登录账号认领，之后按账号分别缓存。
    const storageKey = accountDataKey();
    const cached = readStorage(storageKey);
    const hadAccountData = cached !== null;
    if (hadAccountData) {
      try {
        state.items = ensureItems(JSON.parse(cached));
      } catch {
        state.items = [];
      }
    } else {
      const claimed = readStorage('note-atlas-legacy-owner');
      if (!claimed) {
        const legacy = loadLegacyItems();
        await migrateCoordinates(legacy);
        if (session !== sessionVersion) return;
        state.items = legacy;
        localStorage.setItem('note-atlas-legacy-owner', state.user.username);
      } else {
        state.items = [];
      }
    }
    try {
      const remote = await apiRequest('/api/sync');
      if (session !== sessionVersion) return;
      palette.restoreColorSettings(remote);
      lastRemoteUpdate = remote.updatedAt || 0;
      lastBroadcastUpdate = remote.broadcastUpdatedAt || 0;
      state.broadcasts = ensureItems(remote.broadcastAnnotations || []);
      if (lastRemoteUpdate && remote.annotations.length) {
        state.items = hadAccountData
          ? mergeAnnotations(state.items, ensureItems(remote.annotations))
          : ensureItems(remote.annotations);
      }
    } catch (error) {
      if (session !== sessionVersion) return;
      if (error.message.includes('登录已失效')) throw error;
    }
  }

  function finishInitialSync() {
    if (!lastRemoteUpdate && state.items.length) scheduleSync();
    else $('#sync span').textContent = '已同步';
  }

  async function loadPublicMap() {
    const session = sessionVersion;
    try {
      const result = await apiRequest('/api/public-map', 'GET', undefined, '');
      if (session !== sessionVersion) return;
      state.broadcasts = ensureItems(result.broadcastAnnotations || []);
      lastBroadcastUpdate = result.broadcastUpdatedAt || 0;
      render(false);
    } catch {}
  }

  // 拉取更新时跳过有待提交编辑的时段，避免覆盖本机修改。
  async function pollUpdates() {
    if (!state.user || syncBusy || syncTimer) return;
    const session = sessionVersion;
    palette.saveColorSettings();
    try {
      const remote = await apiRequest('/api/sync');
      if (session !== sessionVersion) return;
      palette.acceptRemoteColors(remote);
      const personalChanged = remote.updatedAt > lastRemoteUpdate;
      const broadcastChanged = (remote.broadcastUpdatedAt || 0) > lastBroadcastUpdate;
      if (personalChanged || broadcastChanged) {
        if (personalChanged) {
          state.items = ensureItems(remote.annotations);
          lastRemoteUpdate = remote.updatedAt;
        }
        if (broadcastChanged) {
          state.broadcasts = ensureItems(remote.broadcastAnnotations || []);
          lastBroadcastUpdate = remote.broadcastUpdatedAt;
        }
        renderRemote();
      }
    } catch {}
  }
  setInterval(pollUpdates, 15000);

  function renderRemote() {
    // 更新浏览器缓存时禁止回传，避免把刚拉取的数据再次写入服务器。
    applyingRemote = true;
    try {
      render();
    } finally {
      applyingRemote = false;
    }
  }

  return { persist, restoreAccountData, finishInitialSync, resetSession, loadPublicMap };
}
