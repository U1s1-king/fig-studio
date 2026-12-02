#!/usr/bin/env node
/* ============================================================
 * scripts/deploy-pages.js
 * ------------------------------------------------------------
 * 把 web-dist/ 直接部署到 Cloudflare Pages（不需要 wrangler、不需要联网装包）
 *
 * 准备一个只有「Pages:Edit」权限的 API Token：
 *   https://dash.cloudflare.com/profile/api-tokens
 *
 * 用法（PowerShell）：
 *   $env:CLOUDFLARE_API_TOKEN = "你的令牌"
 *   $env:CLOUDFLARE_ACCOUNT_ID = "你的账号 ID"
 *   npm run web:deploy
 *
 * 可选环境变量：
 *   PAGES_PROJECT     项目名（默认 fig-studio，也是 <项目名>.pages.dev 的前缀）
 *   PAGES_BRANCH      分支（默认 main）
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'web-dist');
const TOKEN = process.env.CLOUDFLARE_API_TOKEN || '';
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const PROJECT = process.env.PAGES_PROJECT || 'fig-studio';
const BRANCH = process.env.PAGES_BRANCH || 'main';

if (!TOKEN || !ACCOUNT) {
  console.error('缺少环境变量 CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID');
  process.exit(1);
}

function api(method, apiPath, body, contentType) {
  return new Promise((resolve, reject) => {
    const data = body ? (Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))) : null;
    const headers = { Authorization: 'Bearer ' + TOKEN };
    if (data) {
      headers['Content-Type'] = contentType || 'application/json';
      headers['Content-Length'] = data.length;
    }
    const req = https.request({
      hostname: 'api.cloudflare.com',
      path: '/client/v4' + apiPath,
      method: method,
      headers: headers,
      timeout: 120000,
      family: 4
    }, res => {
      let text = '';
      res.on('data', c => text += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, json: JSON.parse(text) }); }
        catch (e) { resolve({ status: res.statusCode, raw: text.slice(0, 400) }); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const rel = base ? base + '/' + name : name;
    if (fs.statSync(abs).isDirectory()) walk(abs, rel, out);
    else out.push({ rel: rel, abs: abs, hash: crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex') });
  }
  return out;
}

function makeMultipart(files, manifest, branch) {
  const boundary = '----figstudio' + crypto.randomBytes(12).toString('hex');
  const parts = [];
  const push = (headers, body) => {
    parts.push(Buffer.from('--' + boundary + '\r\n' + headers + '\r\n\r\n'));
    parts.push(Buffer.isBuffer(body) ? body : Buffer.from(body));
    parts.push(Buffer.from('\r\n'));
  };
  push('Content-Disposition: form-data; name="manifest"', JSON.stringify(manifest));
  push('Content-Disposition: form-data; name="branch"', branch);
  for (const f of files) {
    const mime = f.rel.endsWith('.html') ? 'text/html; charset=utf-8'
      : f.rel.endsWith('.js') ? 'text/javascript; charset=utf-8'
        : f.rel.endsWith('.css') ? 'text/css; charset=utf-8'
          : 'application/octet-stream';
    push('Content-Disposition: form-data; name="' + f.hash + '"; filename="' + f.rel.replace(/"/g, '') + '"\r\nContent-Type: ' + mime, fs.readFileSync(f.abs));
  }
  parts.push(Buffer.from('--' + boundary + '--\r\n'));
  return { body: Buffer.concat(parts), boundary: boundary };
}

(async () => {
  if (!fs.existsSync(path.join(WEB, 'index.html'))) {
    console.log('web-dist 不存在，先构建…');
    execFileSync(process.execPath, [path.join(__dirname, 'build-web.js')], { cwd: ROOT, stdio: 'inherit' });
  }

  let project = null;
  const list = await api('GET', '/accounts/' + ACCOUNT + '/pages/projects');
  if (list.json && list.json.success) project = (list.json.result || []).find(p => p.name === PROJECT) || null;
  if (!project) {
    const created = await api('POST', '/accounts/' + ACCOUNT + '/pages/projects', { name: PROJECT, production_branch: BRANCH });
    if (!created.json || !created.json.success) {
      console.error('创建 Pages 项目失败：', JSON.stringify(created.json && created.json.errors || created.raw));
      process.exit(1);
    }
    project = created.json.result;
    console.log('已创建 Pages 项目：' + PROJECT);
  }

  const files = walk(WEB, '', []);
  const manifest = {};
  for (const f of files) manifest['/' + f.rel] = f.hash;
  const mp = makeMultipart(files, manifest, BRANCH);
  console.log('上传 ' + files.length + ' 个文件（' + (mp.body.length / 1024).toFixed(0) + ' KB）…');
  const dep = await api('POST', '/accounts/' + ACCOUNT + '/pages/projects/' + PROJECT + '/deployments', mp.body,
    'multipart/form-data; boundary=' + mp.boundary);
  if (!dep.json || !dep.json.success) {
    console.error('部署失败：', JSON.stringify(dep.json && dep.json.errors || dep.raw));
    process.exit(1);
  }
  const r = dep.json.result || {};
  console.log('');
  console.log('✅ 部署成功');
  console.log('   生产地址：https://' + PROJECT + '.pages.dev');
  console.log('   本次版本：' + (r.url || ''));
  console.log('   部署 ID ：' + (r.id || ''));
})().catch(e => {
  console.error('部署失败：' + e.message);
  process.exit(1);
});
