import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const port = Number(process.env.PORT || 8080);
const key = process.env.AMAP_KEY || '';
const securityCode = process.env.AMAP_SECURITY_CODE || '';
const { store } = await import('./database.js');
const dist = path.join(root, 'dist');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;

function sendJson(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
async function readJson(req, limit = 5 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('Request is too large'), { status: 413 }); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}
function usernameParts(value) {
  const username = String(value || '').trim().normalize('NFKC');
  if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(username)) throw Object.assign(new Error('账号需为 3 到 32 位字母、数字、汉字或 . _ -'), { status: 400 });
  return { username, usernameKey: username.toLocaleLowerCase('und') };
}
function passwordValue(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) throw Object.assign(new Error('密码长度需为 8 到 128 位'), { status: 400 });
  return value;
}
function hashPassword(password, salt) { return crypto.scryptSync(password, salt, 64).toString('hex'); }
function issueSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now(); store.cleanExpiredSessions(now);
  store.createSession(crypto.createHash('sha256').update(token).digest('hex'), userId, now + SESSION_TTL, now);
  return token;
}
function currentUser(req) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{40,})$/i.exec(req.headers.authorization || '');
  if (!match) return null;
  const tokenHash = crypto.createHash('sha256').update(match[1]).digest('hex');
  const session = store.findSession(tokenHash);
  if (!session || session.expires_at <= Date.now()) { if (session) store.deleteSession(tokenHash); return null; }
  return { id: session.id, username: session.username, tokenHash };
}
async function handleApi(req, res, url) {
  if (url.pathname === '/api/amap-config' && req.method === 'GET') {
    sendJson(res, key ? 200 : 503, key ? { key } : { error: 'AMAP_KEY is not configured' }); return true;
  }
  if (url.pathname === '/api/auth/register' && req.method === 'POST') {
    try {
      const body = await readJson(req, 16 * 1024);
      const { username, usernameKey } = usernameParts(body.username);
      const password = passwordValue(body.password);
      if (store.findUser(usernameKey)) { sendJson(res, 409, { error: '这个账号已经注册' }); return true; }
      const salt = crypto.randomBytes(16).toString('hex');
      const userId = crypto.randomUUID();
      store.createUser({ id: userId, username, usernameKey, salt, passwordHash: hashPassword(password, salt), createdAt: Date.now() });
      sendJson(res, 201, { token: issueSession(userId), user: { id: userId, username } });
    } catch (error) { sendJson(res, error.status || 500, { error: error.status ? error.message : '注册失败，请稍后重试' }); }
    return true;
  }
  if (url.pathname === '/api/auth/login' && req.method === 'POST') {
    try {
      const body = await readJson(req, 16 * 1024);
      const { usernameKey } = usernameParts(body.username);
      const password = passwordValue(body.password);
      const user = store.findUser(usernameKey);
      if (!user || !crypto.timingSafeEqual(Buffer.from(user.password_hash, 'hex'), Buffer.from(hashPassword(password, user.password_salt), 'hex'))) { sendJson(res, 401, { error: '账号或密码不正确' }); return true; }
      sendJson(res, 200, { token: issueSession(user.id), user: { id: user.id, username: user.username } });
    } catch (error) { sendJson(res, error.status || 500, { error: error.status ? error.message : '登录失败，请稍后重试' }); }
    return true;
  }
  if (url.pathname.startsWith('/api/auth/') || url.pathname === '/api/sync') {
    const user = currentUser(req);
    if (!user) { sendJson(res, 401, { error: '登录已失效，请重新登录' }); return true; }
    if (url.pathname === '/api/auth/me' && req.method === 'GET') { sendJson(res, 200, { user: { id: user.id, username: user.username } }); return true; }
    if (url.pathname === '/api/auth/logout' && req.method === 'POST') { store.deleteSession(user.tokenHash); sendJson(res, 200, { ok: true }); return true; }
    if (url.pathname === '/api/sync' && req.method === 'GET') { sendJson(res, 200, store.readMap(user.id)); return true; }
    if (url.pathname === '/api/sync' && req.method === 'PUT') {
      try {
        const body = await readJson(req);
        if (!Array.isArray(body.annotations) || body.annotations.length > 10000) throw Object.assign(new Error('标注数据格式不正确'), { status: 400 });
        const old = store.readMap(user.id); const updatedAt = Math.max(Date.now(), old.updatedAt + 1);
        store.writeMap(user.id, body.annotations, updatedAt); sendJson(res, 200, { updatedAt });
      } catch (error) { sendJson(res, error.status || 500, { error: error.status ? error.message : '同步保存失败' }); }
      return true;
    }
    sendJson(res, 404, { error: '接口不存在' }); return true;
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) { await handleApi(req, res, url); return; }
  if (url.pathname.startsWith('/_AMapService/')) {
    if (!securityCode) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('AMAP_SECURITY_CODE is not configured'); return; }
    const tail = url.pathname.slice('/_AMapService/'.length);
    const base = tail === 'v4/map/styles' ? 'https://webapi.amap.com/v4/map/styles' : `https://restapi.amap.com/${tail}`;
    const target = new URL(base);
    url.searchParams.forEach((v, k) => target.searchParams.set(k, v)); target.searchParams.set('jscode', securityCode);
    try {
      const headers = {}; if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
      const body = ['GET', 'HEAD'].includes(req.method || 'GET') ? undefined : await new Promise((resolve, reject) => { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); });
      const upstream = await fetch(target, { method: req.method, headers, body, redirect: 'follow' });
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': upstream.headers.get('cache-control') || 'no-store' });
      if (req.method === 'HEAD') res.end(); else res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Map service proxy failed'); }
    return;
  }
  let rel; try { rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^\/+/, ''); } catch { res.writeHead(400); res.end(); return; }
  let file = path.resolve(dist, rel);
  if (!file.startsWith(dist + path.sep) && file !== path.join(dist, 'index.html')) { res.writeHead(403); res.end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
  fs.createReadStream(file).pipe(res);
});
server.listen(port, '0.0.0.0', () => console.log(`FieldMap listening on ${port}`));
