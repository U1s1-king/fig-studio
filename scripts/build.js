#!/usr/bin/env node
/* ============================================================
 * scripts/build.js —— 一键打包成单文件 exe（Node SEA + C# 启动器）
 * ------------------------------------------------------------
 * 产物：dist/<产品名>.exe
 *
 * 流程：
 *   1. scripts/bundle.js 把应用和前端资源打成 build/app.cjs
 *   2. node --build-sea 生成 build/handoff.exe（控制台程序）
 *   3. 画一个图标（纯 JS 画 RGBA → ICO），生成 C# 启动器源码
 *   4. 用系统自带 csc.exe 把 handoff.exe 作为资源嵌进启动器，
 *      编译成 GUI 程序（无控制台窗口）
 *
 * 只依赖本机 Node 22+ 和 Windows 自带的 .NET Framework 4.x 编译器，
 * 不需要联网、不需要 npm install。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const WEBVIEW2 = path.join(ROOT, 'vendor', 'webview2');
const DIST = path.join(ROOT, 'dist');
const PRODUCT = 'Handoff';
const VERSION = require(path.join(ROOT, 'package.json')).version;
const ICON_FILE = path.join(ROOT, 'assets', 'app.ico');
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

function log(msg) { console.log('[build] ' + msg); }
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

/* ---------- 1. 打包 JS ---------- */
log('打包 JS…');
execFileSync(process.execPath, [path.join(__dirname, 'bundle.js')], { cwd: ROOT, stdio: 'inherit' });

/* ---------- 2. 桌面运行时：node.exe + app.cjs + OpenPencil 渲染引擎 ---------- */
log('准备桌面运行时（node.exe + 应用 + OpenPencil 引擎）…');
const fflate = require(path.join(ROOT, 'vendor', 'web-libs', 'fflate.js'));
const OP = path.join(ROOT, 'vendor', 'openpencil');
const zipEntries = {};
function addDir(rel, dir) {
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const r = rel + '/' + name;
    if (fs.statSync(abs).isDirectory()) addDir(r, abs);
    else zipEntries[r] = fs.readFileSync(abs);
  }
}
zipEntries['app.cjs'] = fs.readFileSync(path.join(BUILD, 'app.cjs'));
zipEntries['node.exe'] = fs.readFileSync(process.execPath);
const nodeLicense = path.join(ROOT, 'vendor', 'node-LICENSE.txt');
if (fs.existsSync(nodeLicense)) zipEntries['node-LICENSE.txt'] = fs.readFileSync(nodeLicense);
addDir('op', OP);
log('压缩运行时（' + (Object.values(zipEntries).reduce((a, b) => a + b.length, 0) / 1048576).toFixed(0) + ' MB）…');
const runtimeZip = fflate.zipSync(zipEntries, { level: 6 });
const runnerPath = path.join(BUILD, 'runtime.zip');
fs.writeFileSync(runnerPath, runtimeZip);
const runnerSize = runtimeZip.length;
const runnerHash = crypto.createHash('sha256').update(runtimeZip).digest('hex').slice(0, 16);
log('运行时包 ' + (runnerSize / 1048576).toFixed(1) + ' MB，版本指纹 ' + runnerHash);

/* ---------- 3. 画图标（纯 JS 栅格化 → ICO/BMP） ---------- */
function buildIcon(file) {
  /* 优先使用 assets/app.ico（由 assets/icon.svg 渲染的多尺寸图标） */
  if (fs.existsSync(ICON_FILE)) { fs.copyFileSync(ICON_FILE, file); return; }
  const S = 256;
  const px = new Uint8Array(S * S * 4); /* RGBA，用于判断，最后写 BGRA */
  function set(x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = (y * S + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
  }
  /* 圆角方块 + 对角渐变 */
  const radius = 56;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = Math.max(radius - x, x - (S - 1 - radius), 0);
      const dy = Math.max(radius - y, y - (S - 1 - radius), 0);
      if (dx * dx + dy * dy > radius * radius) { set(x, y, 0, 0, 0, 0); continue; }
      const t = (x + y) / (2 * S);
      set(x, y, Math.round(139 - t * 55), Math.round(92 - t * 20), Math.round(246 + t * 9), 255);
    }
  }
  /* 白色大写 H */
  const H = { x1: 78, x2: 152, y: 60, w: 26, h: 136, barY: 115, barH: 26 };
  for (let y = H.y; y < H.y + H.h; y++) {
    for (let x = H.x1; x < H.x1 + H.w; x++) set(x, y, 255, 255, 255, 255);
    for (let x = H.x2; x < H.x2 + H.w; x++) set(x, y, 255, 255, 255, 255);
  }
  for (let y = H.barY; y < H.barY + H.barH; y++) for (let x = H.x1; x < H.x2 + H.w; x++) set(x, y, 255, 255, 255, 255);

  /* BMP 格式 ICO（csc 对带 PNG 的 ico 支持不稳，BMP 最保险） */
  const xorSize = S * S * 4;
  const andRow = Math.ceil(S / 32) * 4;
  const andSize = andRow * S;
  const imgSize = 40 + xorSize + andSize;
  const ico = Buffer.alloc(6 + 16 + imgSize);
  ico.writeUInt16LE(0, 0);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(1, 4);
  ico.writeUInt8(0, 6);  /* 256 → 0 */
  ico.writeUInt8(0, 7);
  ico.writeUInt8(0, 8);
  ico.writeUInt8(0, 9);
  ico.writeUInt16LE(1, 10);
  ico.writeUInt16LE(32, 12);
  ico.writeUInt32LE(imgSize, 14);
  ico.writeUInt32LE(22, 18);

  let o = 22;
  ico.writeUInt32LE(40, o); o += 4;
  ico.writeInt32LE(S, o); o += 4;
  ico.writeInt32LE(S * 2, o); o += 4; /* XOR + AND 的总高度 */
  ico.writeUInt16LE(1, o); o += 2;
  ico.writeUInt16LE(32, o); o += 2;
  ico.writeUInt32LE(0, o); o += 4;
  ico.writeUInt32LE(xorSize, o); o += 4;
  ico.writeInt32LE(0, o); o += 4;
  ico.writeInt32LE(0, o); o += 4;
  ico.writeUInt32LE(0, o); o += 4;
  ico.writeUInt32LE(0, o); o += 4;
  /* XOR 位图：自下而上，BGRA */
  for (let y = S - 1; y >= 0; y--) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      ico[o++] = px[i + 2];
      ico[o++] = px[i + 1];
      ico[o++] = px[i];
      ico[o++] = px[i + 3];
    }
  }
  /* AND 掩码：全 0（不透明由 alpha 决定） */
  ico.fill(0, o, o + andSize);
  fs.writeFileSync(file, ico);
  log('图标 ' + path.relative(ROOT, file) + '（' + S + '×' + S + '）');
}
const iconPath = path.join(BUILD, 'app.ico');
buildIcon(iconPath);

/* ---------- 4. C# 启动器 ---------- */
log('生成启动器并编译成 GUI exe…');
const csPath = path.join(BUILD, 'Launcher.cs');
const launcherTemplate = fs.readFileSync(path.join(__dirname, 'launcher-template.cs'), 'utf8');
const cs = launcherTemplate
  .replace(/@@PRODUCT@@/g, PRODUCT)
  .replace(/@@VERSION@@/g, VERSION)
  .replace(/@@RUNNER_HASH@@/g, runnerHash);

fs.writeFileSync(csPath, cs, 'utf8');

ensureDir(DIST);
const outExe = process.env.OUT_EXE ? path.resolve(process.env.OUT_EXE) : path.join(DIST, PRODUCT + '.exe');
for (const f of [outExe]) { try { fs.unlinkSync(f); } catch (e) { } }
execFileSync(CSC, [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  '/platform:anycpu',
  '/out:' + outExe,
  '/win32icon:' + iconPath,
  '/resource:' + runnerPath + ',runtime.zip',
  '/resource:' + path.join(WEBVIEW2, 'Microsoft.Web.WebView2.Core.dll') + ',webview2/Microsoft.Web.WebView2.Core.dll',
  '/resource:' + path.join(WEBVIEW2, 'Microsoft.Web.WebView2.WinForms.dll') + ',webview2/Microsoft.Web.WebView2.WinForms.dll',
  '/resource:' + path.join(WEBVIEW2, 'WebView2Loader.x64.dll') + ',webview2/WebView2Loader.x64.dll',
  '/resource:' + path.join(WEBVIEW2, 'WebView2Loader.x86.dll') + ',webview2/WebView2Loader.x86.dll',
  '/reference:System.dll',
  '/reference:System.Drawing.dll',
  '/reference:System.Windows.Forms.dll',
  '/reference:System.IO.Compression.dll',
  '/reference:System.IO.Compression.FileSystem.dll',
  '/reference:' + path.join(WEBVIEW2, 'Microsoft.Web.WebView2.Core.dll'),
  '/reference:' + path.join(WEBVIEW2, 'Microsoft.Web.WebView2.WinForms.dll'),
  csPath
], { cwd: ROOT, stdio: 'inherit' });

/* 构建信息 */
const info = [
  PRODUCT + ' ' + VERSION,
  '构建时间：' + new Date().toISOString(),
  '运行时指纹：' + runnerHash,
  '运行时包大小：' + (runnerSize / 1048576).toFixed(1) + ' MB',
  'exe 大小：' + (fs.statSync(outExe).size / 1048576).toFixed(1) + ' MB',
  '',
  '首次启动会把内部运行时解压到本目录 .runtime\\，之后直接复用。',
  '删除 .runtime\\ 不影响使用，下次启动会重新解压。',
  ''
].join('\r\n');
fs.writeFileSync(path.join(DIST, '构建信息.txt'), info, 'utf8');

log('✅ 完成：' + path.relative(ROOT, outExe) + '（' + (fs.statSync(outExe).size / 1048576).toFixed(1) + ' MB）');
