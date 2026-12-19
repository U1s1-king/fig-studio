#!/usr/bin/env node
/* ============================================================
 * gui/server.js —— Handoff · UI 设计到前端交付工作台（本地 Web 界面）
 * ------------------------------------------------------------
 * 零第三方依赖：只用 Node 内置模块 + 项目里已有的 kiwi-schema。
 *
 *   node gui/server.js [--port 7788] [--out "输出目录"] [--no-open]
 *
 * 干的事：
 *   1. 起一个只监听 127.0.0.1 的小服务，浏览器里打开界面
 *   2. 拖入 .fig → 服务端解码 → 返回设计标准 / 组件 / 页面 / 资源
 *   3. 预览：按节点树近似渲染成 HTML（iframe 里看）
 *   4. 导出：写成和原命令行工具一样的一整套产物 + 一份可双击的预览页
 * ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');

/* ---------- 运行环境：普通 Node / 单文件 exe（SEA） ---------- */
const seaApi = (() => { try { return require('node:sea'); } catch (e) { return null; } })();
const IS_SEA = !!(seaApi && typeof seaApi.isSea === 'function' && seaApi.isSea());
/* 构建脚本会把 public/ 内联成 globalThis.__FIG_ASSETS（仅 exe 版存在） */
const BUNDLED_ASSETS = globalThis.__FIG_ASSETS ? globalThis.__FIG_ASSETS : null;

/* 打包版（app.cjs 被 node.exe 运行，前端资源已内联）：
   运行时目录是 app.cjs 所在目录（<exe目录>/.runtime），输出目录放在 exe 旁边 */
const ENTRY_DIR = BUNDLED_ASSETS ? path.dirname(process.argv[1] || process.execPath) : __dirname;
const RUN_DIR = ENTRY_DIR;
const APP_ROOT = BUNDLED_ASSETS ? path.dirname(ENTRY_DIR) : path.join(__dirname, '..');
const PUBLIC_DIR = BUNDLED_ASSETS ? null : path.join(__dirname, 'public');

const core = require('./lib/fig-core.js');
const render = require('./lib/render.js');
const analyzeLib = require('./lib/analyze.js');
const fd = require('./lib/fig-decode.js');
const handoffLib = require('./lib/handoff.js');

/* ---------- 用户配置 / 输出目录 ---------- */
const CONFIG_DIR = path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'Handoff');
const CONFIG_FILE = path.join(CONFIG_DIR, 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) || {}; } catch (e) { return {}; }
}
function saveSettings(s) {
  try { fs.mkdirSync(CONFIG_DIR, { recursive: true }); fs.writeFileSync(CONFIG_FILE, JSON.stringify(s, null, 2), 'utf8'); } catch (e) { /* 配置写不进去不影响本次使用 */ }
}
function userDocumentsDir() {
  const home = os.homedir();
  /* Windows 的「文档」可能被用户重定向到其它盘 / OneDrive，优先问系统真实路径 */
  if (process.platform === 'win32') {
    try {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Console]::Out.Write([Environment]::GetFolderPath('MyDocuments'))"], { encoding: 'utf8', timeout: 8000 });
      const p = String(r.stdout || '').trim();
      if (p && fs.existsSync(p)) return p;
    } catch (e) { /* 回退到常规候选路径 */ }
  }
  const cands = [];
  if (process.env.OneDrive) cands.push(path.join(process.env.OneDrive, 'Documents'));
  if (process.env.OneDriveCommercial) cands.push(path.join(process.env.OneDriveCommercial, 'Documents'));
  cands.push(path.join(home, 'Documents'), path.join(home, '文档'), home);
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch (e) { } }
  return home;
}
function defaultOutputDir() {
  /* 跟着用户设备走：默认放「文档\Handoff\解析结果」，不再写 exe 所在目录（Program Files 可能无权限） */
  return path.join(userDocumentsDir(), 'Handoff', '解析结果');
}
const DEFAULT_OUT_DIR = defaultOutputDir();

/* ---------- 参数 ---------- */
function parseArgs(argv) {
  const saved = loadSettings();
  const out = { port: 7788, outDir: (saved && typeof saved.outDir === 'string' && saved.outDir.trim()) ? path.resolve(saved.outDir.trim()) : DEFAULT_OUT_DIR, open: true, fig: null, portFile: '' };
  const start = 2; /* node: [node, script, ...args]；SEA: [exe, exe, ...args] */
  for (let i = start; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' || a === '-p') out.port = Number(argv[++i]) || 7788;
    else if (a === '--out' || a === '-o') out.outDir = path.resolve(argv[++i]);
    else if (a === '--no-open') out.open = false;
    else if (a === '--port-file') out.portFile = path.resolve(argv[++i] || '');
    else if (!a.startsWith('-')) out.fig = path.resolve(a);
  }
  return out;
}
const ARGS = parseArgs(process.argv);
/* 由无边框启动器传入：不自己开浏览器，改为把监听地址写到文件里交给启动器 */
const SHELL_MODE = !!process.env.FIG_SHELL || !!ARGS.portFile;
const PORT_FILE = ARGS.portFile || process.env.FIG_PORT_FILE || '';

/* 更新输出目录：写用户配置、更新当前所有已解析任务的导出目录 */
function setOutputDir(dir) {
  const raw = String(dir == null ? '' : dir).trim().replace(/^"(.*)"$/, '$1');
  if (!raw) throw new Error('输出目录不能为空');
  const abs = path.resolve(raw);
  fs.mkdirSync(abs, { recursive: true });
  ARGS.outDir = abs;
  const s = loadSettings();
  s.outDir = abs;
  saveSettings(s);
  for (const job of jobs.values()) {
    if (job.doc && job.doc.fileName) job.exportDir = path.join(abs, safeName(job.doc.fileName) + '_解析');
  }
  return abs;
}

/* 桌面版：弹出系统文件夹选择框，返回选中的目录（取消返回空） */
function pickOutputDir() {
  if (process.platform !== 'win32') throw new Error('当前系统不支持文件夹选择框，请直接填写路径');
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.WindowState = "Minimized"',
    '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$dlg.Description = "选择 Handoff 输出目录"',
    '$dlg.ShowNewFolderButton = $true',
    'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.SelectedPath) }',
    '$owner.Dispose()'
  ].join('; ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], { encoding: 'utf8', timeout: 600000 });
  return String(r.stdout || '').trim();
}

/* ---------- OpenPencil 高保真渲染（桌面版运行时自带） ---------- */
const OP_DIR = path.join(RUN_DIR, 'op');
const OP_CLI = path.join(OP_DIR, 'op-cli.mjs');
const OP_NODE = path.join(RUN_DIR, 'node.exe');
function opAvailable() { return fs.existsSync(OP_CLI) && fs.existsSync(OP_NODE); }
function jobOpDir(job) { const d = path.join(RUN_DIR, 'op-cache', job.id); fs.mkdirSync(d, { recursive: true }); return d; }
function cleanupJobOp(job) { try { fs.rmSync(jobOpDir(job), { recursive: true, force: true }); } catch (e) { /* ignore */ } }
function ensureOpSource(job) {
  const dir = jobOpDir(job);
  const src = path.join(dir, 'source.fig');
  if (!fs.existsSync(src)) {
    if (!job.sourceBuffer) throw new Error('原始 .fig 数据已释放，请重新拖入文件');
    fs.writeFileSync(src, job.sourceBuffer);
  }
  return src;
}
function runOp(args, timeoutMs) {
  return spawnSync(OP_NODE, [OP_CLI].concat(args), {
    cwd: OP_DIR, encoding: 'utf8', timeout: timeoutMs || 180000, maxBuffer: 64 * 1024 * 1024,
    env: Object.assign({}, process.env, { NO_COLOR: '1' })
  });
}

/* ---------- 任务表 ---------- */
const jobs = new Map(); /* id → job */
function newJobId() { return crypto.randomBytes(6).toString('hex'); }
function safeName(name) {
  return String(name || 'fig').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+$/, '').slice(0, 80) || 'fig';
}
function json(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}
function text(res, code, body, type) {
  const b = Buffer.from(body, 'utf8');
  res.writeHead(code, { 'Content-Type': (type || 'text/plain') + '; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('文件太大（上限 ' + Math.round(limit / 1048576) + ' MB）')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/* ---------- 把解码结果整理成界面要的 JSON ---------- */
function compactTree(doc) {
  function mk(node) {
    const kids = core.childrenOf(doc, node).map(mk);
    const t = core.textOf(node);
    const item = {
      id: core.gk(node.guid),
      type: node.type,
      name: node.name || '',
      w: node.size ? Math.round(node.size.x) : 0,
      h: node.size ? Math.round(node.size.y) : 0,
      visible: node.visible !== false
    };
    if (t) item.text = t.replace(/\s+/g, ' ').slice(0, 80);
    if (kids.length) item.kids = kids;
    return item;
  }
  return (doc.documentNode ? [doc.documentNode] : []).map(mk)[0] || null;
}

function handoffOf(job) {
  if (!job.handoff) job.handoff = handoffLib.buildHandoff(job.doc, job.analysis);
  return job.handoff;
}

function buildPayload(job) {
  const doc = job.doc;
  const a = job.analysis;
  return {
    id: job.id,
    stage: 'done',
    info: a.info,
    tokens: a.tokens,
    components: a.components,
    componentFolders: a.componentFolders,
    pages: a.pages,
    assets: a.assets,
    prototype: a.prototype || null,
    handoff: handoffOf(job).meta,
    tree: compactTree(doc),
    thumbUrl: doc.thumbnail ? '/api/job/' + job.id + '/thumbnail' : null,
    outputDir: job.exportDir || path.join(ARGS.outDir, safeName(job.name) + '_解析'),
    elapsedMs: job.elapsedMs
  };
}

/* ---------- 解析 ---------- */
function parseJob(name, buffer) {
  const id = newJobId();
  const t0 = Date.now();
  const job = { id, name, stage: '解码中', createdAt: t0 };
  jobs.set(id, job);
  /* 只保留最近 3 个任务，避免大文件把内存吃满 */
  while (jobs.size > 3) {
    const oldest = jobs.keys().next().value;
    if (oldest === id) break;
    const oldJob = jobs.get(oldest);
    if (oldJob) cleanupJobOp(oldJob);
    jobs.delete(oldest);
  }
  try {
    const doc = core.decodeBuffer(buffer);
    doc.fileName = safeName(name.replace(/\.fig$/i, ''));
    doc.fileSize = buffer.length;
    job.stage = '提炼中';
    job.doc = doc;
    job.analysis = analyzeLib.analyze(doc);
    job.exportDir = path.join(ARGS.outDir, safeName(doc.fileName) + '_解析');
    /* 保留原始字节，供 OpenPencil 高保真渲染；桌面版直接落盘，避免把大文件常驻内存 */
    job.sourceBuffer = buffer;
    if (opAvailable()) {
      try {
        fs.writeFileSync(path.join(jobOpDir(job), 'source.fig'), buffer);
        job.sourceBuffer = null;
      } catch (e) { /* 落盘失败就保留内存副本 */ }
    }
    job.stage = 'done';
    job.elapsedMs = Date.now() - t0;
    /* 释放原始 buffer 引用，图片还在 doc.images 里 */
    job.bufferSize = buffer.length;
    return job;
  } catch (e) {
    job.stage = 'error';
    job.error = e.message;
    throw e;
  }
}

/* ---------- 渲染预览 ---------- */
function previewFramePage(job, frameId, zoom, bg, highlightId, editable) {
  const doc = job.doc;
  const node = doc.byId.get(frameId);
  if (!node) return null;
  const r = render.createRenderer(doc, { imgUrl: h => '/api/job/' + job.id + '/image/' + h });
  const art = r.renderArtboard(node);
  return render.artboardPageHTML(art, { zoom: zoom || 1, background: bg || '#101014', highlightId, editable: !!editable });
}
function previewSymbolPage(job, symbolId, zoom) {
  const doc = job.doc;
  const node = doc.byId.get(symbolId);
  if (!node) return null;
  const r = render.createRenderer(doc, { imgUrl: h => '/api/job/' + job.id + '/image/' + h });
  const art = r.renderSymbolAsArtboard(node);
  return render.artboardPageHTML(art, { zoom: zoom || 1, background: '#15151a' });
}

/* ---------- 导出 ---------- */
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }
function writeIf(job, dir, filename, content) {
  fs.writeFileSync(path.join(dir, filename), content);
}

function buildReportMarkdown(job) {
  const a = job.analysis, i = a.info;
  const L = [];
  L.push('# ' + i.fileName + ' —— 解析报告');
  L.push('');
  L.push('| 项 | 值 |');
  L.push('| --- | --- |');
  L.push(`| 源文件 | \`${i.fileName}.fig\` |`);
  L.push(`| 文件大小 | ${(i.fileSize / 1048576).toFixed(1)} MB |`);
  L.push(`| fig-kiwi 版本 | ${i.version} |`);
  L.push(`| 导出时间 | ${i.exportedAt || '-'} |`);
  L.push(`| 画布背景 | ${i.canvasBackground || '-'} |`);
  L.push(`| 节点数 | ${i.nodes} |`);
  L.push(`| 页面 | ${i.pages} |`);
  L.push(`| 画板/界面 | ${i.frames}（其中整页截图 ${i.screenshots}） |`);
  L.push(`| 组件 | ${i.components}（被实例化 ${i.componentInstances} 次） |`);
  L.push(`| 图片资源 | ${i.images} 张 |`);
  L.push(`| 颜色 | ${i.colors} 种 |`);
  L.push(`| 字体规格 | ${i.textStyles} 套 |`);
  L.push(`| 变量 | ${i.variables} 个 |`);
  L.push('');
  L.push('## 节点类型分布');
  L.push('');
  L.push('| 类型 | 数量 |');
  L.push('| --- | --- |');
  for (const [k, v] of Object.entries(i.counts).sort((x, y) => y[1] - x[1])) L.push(`| ${k} | ${v} |`);
  L.push('');
  L.push('## 产物');
  L.push('');
  L.push('| 文件 | 内容 |');
  L.push('| --- | --- |');
  L.push('| `提炼.md` | 设计标准 / 组件 / 页面 / 资源一页看完 |');
  L.push('| `设计标准.json` `组件.json` `页面.json` `资源.json` | 机器可读 |');
  L.push('| `outline.txt` | 完整节点树（类型/名称/尺寸/绝对坐标/文本） |');
  L.push('| `screens-text.md` | 按页面与画板分组的全部文案 |');
  L.push('| `交付模板/` | 每个页面的「页面标准 + 页面提示词」前端交付文档（内置模板） |');
  L.push('| `export.json` | 完整文档 JSON（去掉了二进制大字段） |');
  L.push('| `schema.txt` | Kiwi Schema 定义 |');
  L.push('| `images/` | 原样导出的全部图片 |');
  L.push('| `screens/` | 稿子里自带的整页截图，按编号命名 |');
  L.push('| `预览.html` | 双击用浏览器看所有画板的近似渲染 |');
  L.push('');
  return L.join('\n');
}

function exportJob(job) {
  const doc = job.doc;
  const a = job.analysis;
  const dir = job.exportDir;
  ensureDir(dir);

  /* 设计数据 */
  writeIf(job, dir, 'report.md', buildReportMarkdown(job));
  writeIf(job, dir, '提炼.md', analyzeLib.toMarkdown(doc, a));
  writeIf(job, dir, '设计标准.json', JSON.stringify(a.tokens, null, 2));
  writeIf(job, dir, '组件.json', JSON.stringify({ folders: a.componentFolders, components: a.components }, null, 2));
  writeIf(job, dir, '页面.json', JSON.stringify(a.pages, null, 2));
  writeIf(job, dir, '资源.json', JSON.stringify(a.assets, null, 2));
  writeIf(job, dir, 'outline.txt', fd.buildOutline(doc.msg));
  writeIf(job, dir, 'screens-text.md', fd.buildScreens(doc.msg));
  writeIf(job, dir, 'schema.txt', doc.schemaText);

  /* 前端交付模板：全局总览 + 每页标准 + 多套提示词 */
  const hf = handoffOf(job);
  const handoffDir = path.join(dir, '交付模板');
  fs.rmSync(handoffDir, { recursive: true, force: true });
  for (const f of hf.files) {
    const dest = path.join(dir, f.name);
    ensureDir(path.dirname(dest));
    fs.writeFileSync(dest, f.content);
  }

  /* 完整 JSON（丢掉二进制大字段，和命令行工具的口径一致） */
  const dropped = new Set(['blobs', 'derivedTextData', 'derivedSymbolData', 'sharedSymbolMappings', 'unflatteningMappings']);
  const json = JSON.stringify(doc.msg, (k, v) => {
    if (typeof v === 'bigint') return Number(v);
    if (dropped.has(k)) return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v) && v.bytes && typeof v.bytes === 'object') {
      return { byteLength: Object.keys(v.bytes).length };
    }
    return v;
  });
  fs.writeFileSync(path.join(dir, 'export.json'), json);

  /* 图片 */
  if (doc.images.size) {
    const imgDir = path.join(dir, 'images');
    ensureDir(imgDir);
    for (const [hash, im] of doc.images) fs.writeFileSync(path.join(imgDir, hash), im.buf);
  }

  /* 整页截图（稿子自带的图片型画板）按编号重命名 */
  const shots = [];
  for (const pg of a.pages) {
    for (const f of pg.frames) {
      if (f.kind !== 'image' || !f.image) continue;
      shots.push({ page: pg.name, ...f, group: f.group === 'mobile' ? 'mobile' : 'desktop' });
    }
  }
  if (shots.length) {
    for (const g of ['desktop', 'mobile']) {
      const list = shots.filter(s => s.group === g);
      if (!list.length) continue;
      ensureDir(path.join(dir, 'screens', g));
      for (const s of list) {
        const im = doc.images.get(s.image);
        if (!im) continue;
        const num = s.num || '00';
        const label = (s.name || 'screen').replace(/^\s*\d+[.\-_\s]+/, '').replace(/[\\/:*?"<>|]/g, '-').trim() || 'screen';
        fs.writeFileSync(path.join(dir, 'screens', g, num + '-' + label + im.ext), im.buf);
      }
    }
    /* 截图总览页 */
    let body = '';
    for (const g of ['desktop', 'mobile']) {
      const list = shots.filter(s => s.group === g);
      if (!list.length) continue;
      body += '<h2>' + g + ' · ' + list.length + ' 张</h2><div class="grid">';
      for (const s of list) {
        const num = s.num || '00';
        const label = (s.name || 'screen').replace(/^\s*\d+[.\-_\s]+/, '').replace(/[\\/:*?"<>|]/g, '-').trim() || 'screen';
        body += '<figure><figcaption><b>' + num + '</b> ' + label + '<br><span>' + s.w + '×' + s.h + '</span></figcaption>' +
          '<img loading="lazy" src="screens/' + g + '/' + encodeURIComponent(num + '-' + label + (doc.images.get(s.image) || { ext: '.png' }).ext) + '"></figure>';
      }
      body += '</div>';
    }
    fs.writeFileSync(path.join(dir, '截图.html'), '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>' + a.info.fileName + ' 截图</title><style>' +
      'body{margin:0;background:#141416;color:#e8e8ea;font:14px/1.5 system-ui;padding:24px}h1{font-size:22px}h2{margin:32px 0 12px;border-bottom:1px solid #333;padding-bottom:8px}' +
      '.grid{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}figure{margin:0;background:#1e1e22;border-radius:10px;padding:10px;max-width:440px}' +
      'figcaption{font-size:12px;color:#bbb;margin-bottom:8px}figcaption span{color:#777}img{display:block;max-width:100%;height:auto;border-radius:6px;background:#000}' +
      '</style></head><body><h1>' + a.info.fileName + ' · 截图</h1>' + body + '</body></html>');
  }

  /* 近似渲染总览（只放够大的画板，避免把组件库全塞进去） */
  const previewItems = [];
  const r = render.createRenderer(doc, { imgUrl: h => 'images/' + h });
  /* 成品页面排在设计系统页面前面 */
  const pageScore = pg => {
    const designLike = /internal|component|design|style|palette|icon|token|brand/i.test(pg.name);
    const shots = pg.frames.filter(f => f.kind === 'image').length;
    const big = pg.frames.filter(f => f.kind === 'render' && f.w >= 700).length;
    return (designLike ? -100 : 0) + shots * 2 + big;
  };
  const orderedPages = [...a.pages].sort((x, y) => pageScore(y) - pageScore(x));
  for (const pg of orderedPages) {
    for (const f of pg.frames) {
      if (previewItems.length >= 120) break;
      /* 稿子自带整页截图的直接放原图，最准 */
      if (f.kind === 'image' && f.image && doc.images.has(f.image)) {
        previewItems.push({ title: pg.name + ' / ' + f.name, width: f.w, height: f.h, img: 'images/' + f.image });
        continue;
      }
      if (f.kind !== 'render') continue;
      if (f.w < 200 || f.h < 120) continue;
      const node = doc.byId.get(f.id);
      if (!node) continue;
      try {
        const art = r.renderArtboard(node);
        previewItems.push({ title: pg.name + ' / ' + f.name, width: art.width, height: art.height, html: art.html });
      } catch (e) { /* 单个画板失败不影响整体 */ }
    }
    if (previewItems.length >= 120) break;
  }
  if (previewItems.length) {
    fs.writeFileSync(path.join(dir, '预览.html'), render.galleryPageHTML(previewItems, { title: a.info.fileName + ' 预览' }));
  }

  if (job.editOverrides && Object.keys(job.editOverrides).length) {
    fs.writeFileSync(path.join(dir, '编辑覆盖.json'), JSON.stringify({
      fileName: a.info.fileName,
      note: '编辑器里对文字/颜色/圆角/透明度/位移的修改（按节点 id）。在网页里可再次导入应用。',
      overrides: job.editOverrides
    }, null, 2));
  }

  const readme = [
    a.info.fileName + ' · 解析结果',
    '================================',
    '',
    '打开方式：',
    '  预览.html     —— 浏览器里看所有画板的近似渲染',
    '  截图.html     —— 稿子里自带的整页截图（如果有）',
    '  提炼.md       —— 设计标准 / 组件 / 页面 / 资源一页看完',
    '  report.md     —— 解析概览',
    '  交付模板/     —— 每个页面的前端交付标准 + AI/前端提示词（可直接复制）',
    '  设计标准.json / 组件.json / 页面.json / 资源.json —— 给程序用的结构化数据',
    '  outline.txt   —— 完整节点树（含绝对坐标，可照着还原布局）',
    '',
    '说明：',
    '  近似渲染用的是节点自身属性（坐标/填充/文字/矢量路径），',
    '  字体用系统字体代替，遮罩与混合模式为近似效果。',
    '  稿子自带整页截图的，直接看截图最准。',
    ''
  ].join('\n');
  writeIf(job, dir, '使用说明.txt', readme);

  return dir;
}

/* ---------- 打开文件夹 ---------- */
function openFolder(dir) {
  try {
    if (process.platform === 'win32') spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [dir], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch (e) { return false; }
}

/* ---------- 静态文件 ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon'
};
function serveStatic(req, res, rel) {
  /* exe 版：前端资源内联在可执行文件里 */
  if (BUNDLED_ASSETS) {
    const body = BUNDLED_ASSETS['public/' + rel];
    if (body == null) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    return res.end(body);
  }
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

/* ---------- 路由 ---------- */
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return serveStatic(req, res, 'index.html');
    if (req.method === 'GET' && /^\/(app\.js|style\.css|favicon\.ico)$/.test(p)) return serveStatic(req, res, p.slice(1));

    /* 上传并解析 */
    if (req.method === 'POST' && p === '/api/parse') {
      const rawName = decodeURIComponent(req.headers['x-file-name'] || 'file.fig');
      let buffer;
      try { buffer = await readBody(req, 512 * 1024 * 1024); } catch (e) { return json(res, 413, { error: e.message }); }
      if (buffer.length < 100) return json(res, 400, { error: '文件是空的' });
      try {
        const job = parseJob(rawName, buffer);
        return json(res, 200, buildPayload(job));
      } catch (e) {
        return json(res, 400, { error: '解析失败：' + e.message });
      }
    }

    /* 任务相关 */
    let m = /^\/api\/job\/([0-9a-f]+)(\/(.*))?$/.exec(p);
    if (m) {
      const job = jobs.get(m[1]);
      if (!job) return json(res, 404, { error: '任务不存在（服务重启后需要重新拖入文件）' });
      const sub = m[3] || '';

      if (req.method === 'GET' && sub === 'data') return json(res, 200, buildPayload(job));
      if (req.method === 'GET' && sub === 'status') {
        if (job.stage === 'error') return json(res, 500, { stage: job.stage, error: job.error });
        return json(res, 200, { stage: job.stage, id: job.id });
      }
      if (req.method === 'GET' && sub === 'thumbnail') {
        if (!job.doc.thumbnail) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' });
        return res.end(job.doc.thumbnail);
      }
      if (req.method === 'GET' && /^image\/[0-9a-f]{40}$/.test(sub)) {
        const hash = sub.slice(6);
        const im = job.doc.images.get(hash);
        if (!im) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': MIME[im.ext] || 'application/octet-stream', 'Cache-Control': 'max-age=86400', 'Content-Length': im.buf.length });
        return res.end(im.buf);
      }
      if (req.method === 'GET' && /^screenshot\/[0-9a-f]{40}$/.test(sub)) {
        const im = job.doc.images.get(sub.slice(11));
        if (!im) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': MIME[im.ext] || 'application/octet-stream', 'Cache-Control': 'max-age=3600' });
        return res.end(im.buf);
      }
      if (req.method === 'GET' && sub === 'op/status') {
        return json(res, 200, { available: opAvailable() });
      }
      if (req.method === 'GET' && sub === 'op/render') {
        if (!opAvailable()) return json(res, 501, { error: '高保真渲染仅桌面版可用（在线版/开发模式没有内置 OpenPencil 引擎）' });
        const nodeId = u.searchParams.get('node') || '';
        const scale = Math.min(4, Math.max(0.25, Number(u.searchParams.get('scale')) || 1));
        const format = (u.searchParams.get('format') || 'png').toLowerCase();
        if (!nodeId) return json(res, 400, { error: '缺少 node' });
        if (['png', 'jpg', 'webp', 'svg', 'pdf'].indexOf(format) < 0) return json(res, 400, { error: '不支持的格式：' + format });
        try {
          const dir = jobOpDir(job);
          const safeNode = nodeId.replace(/[^0-9a-zA-Z:_-]/g, '_');
          const cache = path.join(dir, 'r-' + safeNode + '-' + scale + '.' + format);
          if (!fs.existsSync(cache)) {
            const src = ensureOpSource(job);
            const r = runOp(['export', src, '--node', nodeId, '-f', format, '-s', String(scale), '-o', cache]);
            if (!fs.existsSync(cache)) {
              const tail = ((r.stderr || '') + ' ' + (r.stdout || '')).split(/\r?\n/).filter(function (x) { return x.trim(); }).slice(-2).join(' | ');
              return json(res, 500, { error: 'OpenPencil 渲染失败：' + (tail || ('exit ' + r.status)).slice(0, 300) });
            }
          }
          const buf = fs.readFileSync(cache);
          const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf' }[format];
          const headers = { 'Content-Type': mime, 'Content-Length': buf.length, 'Cache-Control': 'no-store' };
          if (u.searchParams.get('download') === '1') headers['Content-Disposition'] = 'attachment; filename="frame-' + safeNode + '.' + format + '"';
          res.writeHead(200, headers);
          return res.end(buf);
        } catch (e) {
          return json(res, 500, { error: '高保真渲染失败：' + e.message });
        }
      }
      if (req.method === 'GET' && sub === 'preview') {
        const html = previewFramePage(job, u.searchParams.get('frame'), Math.min(4, Math.max(0.05, Number(u.searchParams.get('zoom')) || 1)), u.searchParams.get('bg'), u.searchParams.get('hl'), u.searchParams.get('edit') === '1');
        if (html == null) { res.writeHead(404); return res.end('画板不存在'); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      }
      if (req.method === 'GET' && sub === 'symbol') {
        const html = previewSymbolPage(job, u.searchParams.get('id'), Math.min(6, Math.max(0.05, Number(u.searchParams.get('zoom')) || 1)));
        if (html == null) { res.writeHead(404); return res.end('组件不存在'); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      }
      if (req.method === 'GET' && sub === 'file') {
        const name = u.searchParams.get('name') || '';
        const allow = ['report.md', '提炼.md', 'outline.txt', 'screens-text.md', 'schema.txt', '设计标准.json', '组件.json', '页面.json', '资源.json'];
        const isHandoff = /^交付模板\/(?:[^/\\]+\/)*[^/\\]+\.md$/.test(name);
        if (allow.indexOf(name) < 0 && !isHandoff) { res.writeHead(403); return res.end(); }
        try {
          if (!job.exportDir || !fs.existsSync(path.join(job.exportDir, name))) exportJob(job);
          const filePath = path.join(job.exportDir, name);
          if (!filePath.startsWith(job.exportDir + path.sep)) { res.writeHead(403); return res.end(); }
          const buf = fs.readFileSync(filePath);
          res.writeHead(200, { 'Content-Type': name.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Content-Length': buf.length });
          return res.end(buf);
        } catch (e) { return json(res, 500, { error: e.message }); }
      }
      if (req.method === 'POST' && sub === 'export') {
        try {
          /* 前端编辑器里的修改（可选）：随导出一起写进「编辑覆盖.json」 */
          try {
            const raw = await readBody(req, 32 * 1024 * 1024);
            if (raw && raw.length) {
              const body = JSON.parse(raw.toString('utf8'));
              if (body && body.editOverrides && Object.keys(body.editOverrides).length) {
                job.editOverrides = body.editOverrides;
              }
            }
          } catch (e2) { /* 没有 body 或不是 JSON 都忽略 */ }
          const dir = exportJob(job);
          return json(res, 200, { ok: true, dir });
        } catch (e) {
          return json(res, 500, { error: '导出失败：' + e.message });
        }
      }
      if (req.method === 'POST' && sub === 'open') {
        const dir = job.exportDir || ARGS.outDir;
        try { if (!fs.existsSync(path.join(dir, '提炼.md'))) exportJob(job); } catch (e) { /* 打开目录优先 */ }
        ensureDir(dir);
        return json(res, 200, { ok: openFolder(dir), dir });
      }
      if (req.method === 'POST' && sub === 'close') {
        cleanupJobOp(job);
        jobs.delete(job.id);
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: '未知接口' });
    }

    if (req.method === 'GET' && p === '/api/config') {
      return json(res, 200, { outputDir: ARGS.outDir, defaultOutputDir: DEFAULT_OUT_DIR, configFile: CONFIG_FILE, appRoot: APP_ROOT, version: 2 });
    }
    if (req.method === 'GET' && p === '/api/jobs') {
      return json(res, 200, [...jobs.values()].map(j => ({ id: j.id, name: j.name, stage: j.stage, elapsedMs: j.elapsedMs })));
    }
    if (req.method === 'POST' && p === '/api/settings/output') {
      try {
        const raw = await readBody(req, 1024 * 1024);
        const body = raw && raw.length ? JSON.parse(raw.toString('utf8')) : {};
        const dir = setOutputDir(body.dir);
        return json(res, 200, { ok: true, dir });
      } catch (e) {
        return json(res, 400, { error: '设置输出目录失败：' + e.message });
      }
    }
    if (req.method === 'POST' && p === '/api/settings/pick-output') {
      try {
        const dir = pickOutputDir();
        return json(res, 200, { ok: !!dir, canceled: !dir, dir });
      } catch (e) {
        return json(res, 500, { error: '打开文件夹选择框失败：' + e.message });
      }
    }
    if (req.method === 'POST' && p === '/api/open-output') {
      ensureDir(ARGS.outDir);
      return json(res, 200, { ok: openFolder(ARGS.outDir), dir: ARGS.outDir });
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: e.message });
  }
});

/* ---------- 启动 ---------- */
function openBrowser(url) {
  try {
    const edge = [
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    ].find(f => fs.existsSync(f));
    if (edge && process.platform === 'win32') {
      /* --app 模式看起来就是一个独立窗口，没有地址栏 */
      spawn(edge, ['--app=' + url, '--window-size=1500,960'], { detached: true, stdio: 'ignore' }).unref();
      return;
    }
  } catch (e) { /* 忽略，退回到默认浏览器 */ }
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) { /* 忽略 */ }
}

function listenWithFallback(port, attempt) {
  const srv = http.createServer(server.listeners('request')[0]);
  srv.on('error', err => {
    if (err.code === 'EADDRINUSE' && attempt < 20) return listenWithFallback(port + 1, attempt + 1);
    console.error('启动失败：' + err.message);
    process.exit(1);
  });
  srv.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + port + '/';
    let openUrl = url;
    /* 启动时带了一个 .fig（比如把文件拖到 .cmd 上）就直接解析好再打开 */
    if (ARGS.fig) {
      try {
        console.log('  正在解析 ' + ARGS.fig);
        const job = parseJob(path.basename(ARGS.fig), fs.readFileSync(ARGS.fig));
        openUrl = url + '#job=' + job.id;
        console.log('  ✅ ' + job.analysis.info.fileName + '：' + job.analysis.info.nodes + ' 节点，' + job.elapsedMs + ' ms');
      } catch (e) {
        console.error('  ❌ 自动解析失败：' + e.message);
      }
    }
    console.log('');
    console.log('  🎨 Handoff');
    console.log('  ────────────────────────────────');
    console.log('  地址：' + openUrl);
    console.log('  输出：' + ARGS.outDir);
    console.log('');
    console.log('  把 .fig 文件拖进页面即可解析；关掉本窗口即停止服务。');
    console.log('');
    if (PORT_FILE) {
      try { fs.writeFileSync(PORT_FILE, JSON.stringify({ port: port, url: openUrl })); } catch (e) { console.error('写端口文件失败：' + e.message); }
    }
    if (ARGS.open && !SHELL_MODE) openBrowser(openUrl);
  });
}

console.log('  Node ' + process.version);
listenWithFallback(ARGS.port, 0);
