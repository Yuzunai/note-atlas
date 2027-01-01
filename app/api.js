import { readStorage } from './storage.js';
// 旧版 token 仅在恢复会话时可用，登录或退出后统一使用同源 Cookie。
let legacyAuthToken = readStorage('note-atlas-auth-token') || '';

export function clearLegacyToken() {
  legacyAuthToken = '';
  localStorage.removeItem('note-atlas-auth-token');
  localStorage.removeItem('fieldmap-auth-token');
}

export async function apiRequest(url, method = 'GET', body = undefined, token = legacyAuthToken) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  let payload = {};
  try {
    payload = await response.json();
  } catch {}
  if (!response.ok) throw new Error(payload.error || `请求失败 (${response.status})`);
  return payload;
}
