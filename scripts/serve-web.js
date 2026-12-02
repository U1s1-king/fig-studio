#!/usr/bin/env node
/* ============================================================
 * scripts/serve-web.js
 * ------------------------------------------------------------
 * 本地预览 web-dist（模拟 Cloudflare Pages 的静态环境）：
 *   node scripts/serve-web.js [--port 8080]
 *
 * 额外的调试接口（只在本地开发时存在）：
 *   /__test.fig  → 上层目录 设计稿/ 里的第一个 .fig（方便 ?testfig=/__test.fig 测试）
 * ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'web-dist');
const PORT = (() => {
  const i = process.argv.indexOf('--port');
  return i > 0 ? Number(process.argv[i + 1]) || 8080 : 8080;
})();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};

function findSample() {
  if (process.env.FIG_TEST_FILE && fs.existsSync(process.env.FIG_TEST_FILE)) return process.env.FIG_TEST_FILE;
  const parent = path.join(ROOT, '..');
  for (const dir of ['设计稿', 'UI设计']) {
    const d = path.join(parent, dir);
    if (!fs.existsSync(d)) continue;
    const f = fs.readdirSync(d).find(n => /\.fig$/i.test(n));
    if (f) return path.join(d, f);
  }
  return null;
}
const SAMPLE = findSample();

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/__test.fig') {
    if (!SAMPLE) { res.writeHead(404); return res.end('没有找到示例 .fig'); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    return fs.createReadStream(SAMPLE).pipe(res);
  }
  const file = path.join(DIR, p);
  if (!file.startsWith(DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log('本地预览：http://127.0.0.1:' + PORT + '/');
  if (SAMPLE) console.log('测试文件：http://127.0.0.1:' + PORT + '/?testfig=/__test.fig');
  console.log('（按 Ctrl+C 停止）');
});
