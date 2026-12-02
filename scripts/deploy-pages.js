#!/usr/bin/env node
/* ============================================================
 * scripts/deploy-pages.js
 * ------------------------------------------------------------
 * 把 web-dist/ 直接部署到 Cloudflare Pages（不需要 wrangler）
 *
 * 官方直接上传分四步（2024+ 的 Pages 资产接口）：
 *   1. 拿 upload-token（JWT）
 *   2. 用 BLAKE3(base64(内容) + 扩展名) 前 32 位作为资产 hash
 *   3. check-missing → 上传缺失资产
 *   4. 创建 deployment：manifest（路径→hash）+ _headers 等特殊文件
 *
 * 需要环境变量：
 *   CLOUDFLARE_API_TOKEN   API Token（Pages:Edit 权限）
 *   CLOUDFLARE_ACCOUNT_ID  账号 ID
 * 可选：
 *   PAGES_PROJECT          项目名（默认 fig-studio）
 *   PAGES_BRANCH           分支（默认 main）
 *
 * 注意：中国大陆访问 api.cloudflare.com 需要代理。
 *       Node 24+ 可设置 NODE_USE_ENV_PROXY=1 让 fetch 走 HTTPS_PROXY。
 *
 * 如果脚本跑不通，最省事的替代方案：
 *   npx wrangler pages deploy web-dist --project-name fig-studio --branch main
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'web-dist');
const TOKEN = process.env.CLOUDFLARE_API_TOKEN || '';
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const PROJECT = process.env.PAGES_PROJECT || 'fig-studio';
const BRANCH = process.env.PAGES_BRANCH || 'main';
const API = 'https://api.cloudflare.com/client/v4';

if (!TOKEN || !ACCOUNT) {
  console.error('缺少环境变量 CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID');
  process.exit(1);
}
if (!fs.existsSync(path.join(WEB, 'index.html'))) {
  console.log('web-dist 不存在，先构建…');
  execFileSync(process.execPath, [path.join(__dirname, 'build-web.js')], { cwd: ROOT, stdio: 'inherit' });
}

let blake3;
try {
  blake3 = require(path.join(ROOT, 'vendor', 'blake3-wasm'));
} catch (e) {
  console.error('缺少 vendor/blake3-wasm（Cloudflare Pages 用 BLAKE3 做资产寻址）');
  process.exit(1);
}

async function cf(p, opts, token) {
  const res = await fetch(API + p, Object.assign({}, opts, {
    headers: Object.assign({ Authorization: 'Bearer ' + (token || TOKEN) }, (opts && opts.headers) || {})
  }));
  const json = await res.json();
  if (!json.success) {
    throw new Error('Cloudflare API 失败：' + JSON.stringify(json.errors && json.errors[0] || json).slice(0, 300));
  }
  return json.result;
}

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    if (fs.statSync(abs).isDirectory()) walk(abs, rel, out);
    else out.push({ rel, buf: fs.readFileSync(abs) });
  }
  return out;
}

const SPECIAL = new Set(['_headers', '_redirects', '_routes.json', '_worker.js']);
const CT = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', ico: 'image/x-icon',
  webp: 'image/webp', txt: 'text/plain; charset=utf-8', xml: 'application/xml'
};
function hashAsset(buf, rel) {
  const ext = path.extname(rel).slice(1).toLowerCase();
  const h = blake3.hash(Buffer.from(buf.toString('base64') + ext, 'utf8'));
  return Buffer.from(h).toString('hex').slice(0, 32);
}

(async () => {
  /* 项目（不存在就创建） */
  let projects;
  try { projects = await cf('/accounts/' + ACCOUNT + '/pages/projects'); }
  catch (e) { console.error('无法访问 Cloudflare API：' + e.message); process.exit(1); }
  if (!(projects || []).some(p => p.name === PROJECT)) {
    await cf('/accounts/' + ACCOUNT + '/pages/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: PROJECT, production_branch: BRANCH })
    });
    console.log('已创建 Pages 项目：' + PROJECT);
  }

  /* 1. 上传令牌 */
  const { jwt } = await cf('/accounts/' + ACCOUNT + '/pages/projects/' + PROJECT + '/upload-token');
  console.log('拿到 upload-token ✓');

  /* 2. 计算资产 hash */
  const all = walk(WEB, '', []);
  const assets = [];
  const specials = [];
  for (const f of all) {
    if (SPECIAL.has(f.rel)) { specials.push(f); continue; }
    assets.push({ rel: f.rel, buf: f.buf, hash: hashAsset(f.buf, f.rel), type: CT[path.extname(f.rel).slice(1).toLowerCase()] || 'application/octet-stream' });
  }
  console.log('资产 ' + assets.length + ' 个，特殊文件 ' + (specials.map(s => s.rel).join(', ') || '无'));

  /* 3. 只上传缺失的 */
  const missing = new Set(await cf('/pages/assets/check-missing', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hashes: assets.map(a => a.hash) })
  }, jwt));
  const upload = assets.filter(a => missing.has(a.hash));
  for (let i = 0; i < upload.length; i += 20) {
    const batch = upload.slice(i, i + 20).map(a => ({ key: a.hash, value: a.buf.toString('base64'), metadata: { contentType: a.type }, base64: true }));
    await cf('/pages/assets/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(batch) }, jwt);
    process.stdout.write('\r上传资产 ' + Math.min(i + 20, upload.length) + '/' + upload.length);
  }
  if (upload.length) console.log('');

  /* 4. 创建 deployment */
  const form = new FormData();
  const manifest = {};
  for (const a of assets) manifest['/' + a.rel] = a.hash;
  form.append('manifest', JSON.stringify(manifest));
  form.append('branch', BRANCH);
  for (const sf of specials) {
    form.append(sf.rel, new Blob([sf.buf], { type: CT[path.extname(sf.rel).slice(1)] || 'application/octet-stream' }), sf.rel);
  }
  const dep = await cf('/accounts/' + ACCOUNT + '/pages/projects/' + PROJECT + '/deployments', { method: 'POST', body: form });
  console.log('');
  console.log('✅ 部署成功');
  console.log('   生产地址：https://' + PROJECT + '.pages.dev');
  console.log('   本次版本：' + dep.url);
  console.log('   部署 ID ：' + dep.id);
})().catch(e => {
  console.error('部署失败：' + e.message);
  process.exit(1);
});
