#!/usr/bin/env node
/* ============================================================
 * scripts/build-web.js
 * ------------------------------------------------------------
 * 生成可部署到 Cloudflare Pages / 任意静态服务器的 web-dist/：
 *   index.html / style.css / app.js / web-bundle.js
 *
 * 网页里所有解析都在浏览器完成，文件不会上传服务器。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'public');
const OUT = path.join(ROOT, 'web-dist');

fs.mkdirSync(OUT, { recursive: true });

/* 1. 浏览器包 */
execFileSync(process.execPath, [path.join(__dirname, 'bundle-web.js')], { cwd: ROOT, stdio: 'inherit' });

/* 2. 静态文件 */
for (const f of ['style.css', 'app.js']) {
  fs.copyFileSync(path.join(SRC, f), path.join(OUT, f));
}

/* 给静态资源加内容哈希查询串：这样即使浏览器/CF 缓存了旧文件，新版本一上线也会强制拉新 */
const hashOf = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, f))).digest('hex').slice(0, 8);
const vApp = hashOf('app.js');
const vBundle = hashOf('web-bundle.js');
const vCss = hashOf('style.css');

let html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const marker = '<script src="/app.js"></script>';
if (html.indexOf(marker) < 0) throw new Error('index.html 里找不到 app.js 的 script 标签');
html = html.replace(marker,
  '<script src="web-bundle.js?v=' + vBundle + '"></script>\n<script src="app.js?v=' + vApp + '"></script>');
html = html.replace('href="/style.css"', 'href="style.css?v=' + vCss + '"');
/* 页面内嵌构建号，出错时 toast 会带上它，方便确认用户拿到的确实是新版本 */
html = html.replace('<script src="web-bundle.js?v=' + vBundle + '">',
  '<script>window.__FIG_BUILD__=' + JSON.stringify(vBundle) + ';</script>\n<script src="web-bundle.js?v=' + vBundle + '">');
html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="description" content="Figma .fig 在线解析：设计标准、组件清单、页面预览、图片资源一键导出。纯浏览器解析，文件不会上传。">');
fs.writeFileSync(path.join(OUT, 'index.html'), html);

/* 3. 安全响应头（Cloudflare Pages 的 _headers 约定；本地静态服务器可忽略） */
fs.writeFileSync(path.join(OUT, '_headers'), [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  '  X-Frame-Options: SAMEORIGIN',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  '',
  '# HTML 不缓存，保证每次拿到最新版本号；静态资源靠 ?v=hash 长缓存',
  '/',
  '  Cache-Control: no-cache',
  '/index.html',
  '  Cache-Control: no-cache',
  '/*.html',
  '  Cache-Control: no-cache',
  '',
  '/web-bundle.js',
  '  Cache-Control: public, max-age=31536000, immutable',
  '/app.js',
  '  Cache-Control: public, max-age=31536000, immutable',
  '/style.css',
  '  Cache-Control: public, max-age=31536000, immutable',
  ''
].join('\n'));

/* 4. 说明 */
fs.writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nAllow: /\n');

let total = 0;
for (const f of fs.readdirSync(OUT)) {
  const size = fs.statSync(path.join(OUT, f)).size;
  total += size;
  console.log('  ' + f.padEnd(16) + (size / 1024).toFixed(0) + ' KB');
}
console.log('[build-web] -> web-dist/（合计 ' + (total / 1024).toFixed(0) + ' KB）');
