import { defineConfig } from 'vite';
export default defineConfig({ server: { host: '0.0.0.0', proxy: { '/api': process.env.API_UPSTREAM || 'http://127.0.0.1:3001', '/_AMapService': process.env.API_UPSTREAM || 'http://127.0.0.1:3001' } } });
