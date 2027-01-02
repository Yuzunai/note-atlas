import { readStorage } from './storage.js';
import { $ } from './dom.js';
import { apiRequest } from './api.js';
import { ensureItems, mergeAnnotations } from './annotations.js';
import { state, loadLegacyItems } from './state.js';
import { interactionState, onInteractionIdle } from './interaction.js';

export function initSync(render, palette, migrateCoordinates, refreshList = () => {}) {
  let syncTimer = null,
    syncBusy = false,
    syncVersion = 0,
    savedVersion = 0,
    polling = false,
    pollDeferred = false,
    publicDeferred = false,
    sessionVersion = 0;
  let lastRemoteUpdate = 0,
    lastBroadcastUpdate = 0,
    applyingRemote = false,
    initialSnapshot = null,
    restored = false;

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
    queueSync();
  }

  function queueSync(delay = 650) {
    clearTimeout(syncTimer);
    syncTimer = null;
    if (!state.user || syncBusy || interactionState().active || savedVersion === syncVersion) return;
    syncTimer = setTimeout(syncNow, delay);
  }

  async function syncNow() {
    syncTimer = null;
    if (!state.user || syncBusy || interactionState().active || savedVersion === syncVersion) return;
    syncBusy = true;
    const session = sessionVersion;
    const sentVersion = syncVersion;
    const interaction = interactionState().revision;
    let failed = false;
    $('#sync span').textContent = '正在同步';
    try {
      const result = await apiRequest('/api/sync', 'PUT', { annotations: state.items });
      if (session !== sessionVersion) return;
      lastRemoteUpdate = result.updatedAt;
      savedVersion = sentVersion;
      if (sentVersion === syncVersion) {
        $('#sync span').textContent = '已同步';
        restored = true;
        refreshList();
      }
      // 写入期间开始的拖动或后续编辑不能被广播重绘打断。
      if (interactionState().revision !== interaction || sentVersion !== syncVersion) return;
      const publicUrl = lastBroadcastUpdate
        ? `/api/public-map?broadcastUpdatedAt=${lastBroadcastUpdate}`
        : '/api/public-map';
      const publicResult = await apiRequest(publicUrl, 'GET', undefined, '');
      if (session !== sessionVersion) return;
      if (interactionState().revision !== interaction || sentVersion !== syncVersion) return;
      if ((publicResult.broadcastUpdatedAt || 0) > lastBroadcastUpdate) {
        state.broadcasts = ensureItems(publicResult.broadcastAnnotations || []);
        lastBroadcastUpdate = publicResult.broadcastUpdatedAt || 0;
        renderRemote();
      }
    } catch (error) {
      if (session !== sessionVersion) return;
      failed = savedVersion !== syncVersion;
      if (failed) $('#sync span').textContent = '同步待重试';
      console.warn('Sync unavailable:', error.message);
    } finally {
      if (session === sessionVersion) {
        syncBusy = false;
        if (savedVersion !== syncVersion) queueSync(failed ? 15000 : 650);
        resumePoll();
      }
    }
  }

  function resetSession() {
    sessionVersion++;
    clearTimeout(syncTimer);
    syncTimer = null;
    syncBusy = false;
    syncVersion = 0;
    savedVersion = 0;
    polling = false;
    pollDeferred = false;
    publicDeferred = false;
    lastRemoteUpdate = 0;
    restored = false;
    state.items = [];
  }

  async function restoreAccountData() {
    const session = sessionVersion;
    restored = false;
    initialSnapshot = null;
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
      initialSnapshot = JSON.stringify(remote.annotations);
      restored = true;
    } catch (error) {
      if (session !== sessionVersion) return;
      if (error.message.includes('登录已失效')) throw error;
    }
  }

  function finishInitialSync() {
    const snapshot = JSON.stringify(state.items);
    localStorage.setItem(accountDataKey(), snapshot);
    if (state.items.length && initialSnapshot !== snapshot) scheduleSync();
    else $('#sync span').textContent = '已同步';
    initialSnapshot = null;
  }

  async function loadPublicMap() {
    const session = sessionVersion;
    const interaction = interactionState().revision;
    if (interactionState().active) {
      publicDeferred = true;
      return;
    }
    try {
      const result = await apiRequest('/api/public-map', 'GET', undefined, '');
      if (session !== sessionVersion) return;
      if (interactionState().revision !== interaction) {
        publicDeferred = true;
        resumePoll();
        return;
      }
      state.broadcasts = ensureItems(result.broadcastAnnotations || []);
      lastBroadcastUpdate = result.broadcastUpdatedAt || 0;
      render(false);
    } catch {}
  }

  // 请求发出后也要检查编辑版本，避免迟到的响应覆盖拖动结果。
  async function pollUpdates() {
    if (!state.user) return;
    if (syncBusy || syncTimer || polling || savedVersion !== syncVersion || interactionState().active) {
      pollDeferred = true;
      return;
    }
    pollDeferred = false;
    polling = true;
    const session = sessionVersion;
    const interaction = interactionState().revision;
    const version = syncVersion;
    palette.saveColorSettings();
    try {
      const versions = new URLSearchParams({
        updatedAt: lastRemoteUpdate,
        broadcastUpdatedAt: lastBroadcastUpdate,
        colorUpdatedAt: palette.colorUpdatedAt ?? 0,
      });
      const remote = await apiRequest(`/api/sync?${versions}`);
      if (session !== sessionVersion) return;
      if (interactionState().revision !== interaction || version !== syncVersion || syncBusy) {
        pollDeferred = true;
        return;
      }
      palette.acceptRemoteColors(remote);
      restored = true;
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
    } catch {} finally {
      if (session === sessionVersion) {
        polling = false;
        resumePoll();
      }
    }
  }

  function resumePoll() {
    if (interactionState().active || syncBusy || syncTimer || savedVersion !== syncVersion) return;
    if (publicDeferred) {
      publicDeferred = false;
      setTimeout(loadPublicMap, 0);
    }
    if (pollDeferred && !polling) setTimeout(pollUpdates, 0);
  }

  onInteractionIdle(() => {
    if (savedVersion !== syncVersion) queueSync();
    resumePoll();
  });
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

  function listVersions() {
    if (!restored || savedVersion !== syncVersion) return null;
    const versions = { updatedAt: lastRemoteUpdate };
    if (state.user?.role === 'admin') versions.broadcastUpdatedAt = lastBroadcastUpdate;
    return versions;
  }

  return { persist, restoreAccountData, finishInitialSync, resetSession, loadPublicMap, listVersions };
}
