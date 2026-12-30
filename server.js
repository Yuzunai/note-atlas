import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
const dist = path.join(root, 'dist');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/api/amap-config') {
    res.writeHead(key ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(key ? { key } : { error: 'AMAP_KEY is not configured' }));
    return;
  }
  if (url.pathname.startsWith('/_AMapService/')) {
    if (!securityCode) { res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('AMAP_SECURITY_CODE is not configured'); return; }
    const tail = url.pathname.slice('/_AMapService/'.length);
    const base = tail === 'v4/map/styles' ? 'https://webapi.amap.com/v4/map/styles' : `https://restapi.amap.com/${tail}`;
    const target = new URL(base);
    url.searchParams.forEach((v, k) => target.searchParams.set(k, v));
    target.searchParams.set('jscode', securityCode);
    try {
      const headers = {};
      if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
      const body = ['GET', 'HEAD'].includes(req.method || 'GET') ? undefined : await new Promise((resolve, reject) => { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); });
      const upstream = await fetch(target, { method: req.method, headers, body, redirect: 'follow' });
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream', 'Cache-Control': upstream.headers.get('cache-control') || 'no-store' });
      if (req.method === 'HEAD') res.end(); else res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Map service proxy failed'); }
    return;
  }
  let rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^\/+/, '');
  let file = path.resolve(dist, rel);
  if (!file.startsWith(dist + path.sep) && file !== path.join(dist, 'index.html')) { res.writeHead(403); res.end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  try {
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
    fs.createReadStream(file).pipe(res);
  } catch { res.writeHead(404); res.end('Not found'); }
});
server.listen(port, '0.0.0.0', () => console.log(`FieldMap listening on ${port}`));
