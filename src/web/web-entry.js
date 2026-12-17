/* ============================================================
 * src/web/web-entry.js
 * ------------------------------------------------------------
 * 纯浏览器版入口：把 Node 版的解码 / 提炼 / 渲染原样跑在浏览器里。
 * 通过 window.FigStudioLocal 暴露给 src/public/app.js 里的 LOCAL 分支：
 *
 *   parse(file)             解析一个 .fig（File 或 {name, arrayBuffer}）
 *   imageUrl(hash)          图片 → blob URL
 *   previewUrl(frameId, zoom, hl)   画板预览 HTML → blob URL（给 iframe）
 *   symbolUrl(id, zoom)     组件预览 HTML → blob URL
 *   fileText(name)          原始数据文本（提炼.md / outline.txt / JSON…）
 *   fileDownloadUrl(name)   同上的下载地址
 *   exportZip()             打包下载（无服务端参与）
 *   reset()                 释放上一份结果占用的 blob URL
 * ============================================================ */
'use strict';

const core = require('../lib/fig-core.js');
const render = require('../lib/render.js');
const analyzeLib = require('../lib/analyze.js');
const fd = require('../lib/fig-decode.js');
const handoffLib = require('../lib/handoff.js');

const encoder = new TextEncoder();
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bin': 'application/octet-stream' };

let job = null;
let objectUrls = new Set();

/* ---------- 小工具 ---------- */
function safeName(name) {
  return String(name || 'fig').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+$/, '').slice(0, 80) || 'fig';
}
function newId() { return Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4); }
function blobUrl(data, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }));
  objectUrls.add(url);
  return url;
}
function textBlobUrl(text) { return blobUrl(text, 'text/plain;charset=utf-8'); }
function disposeUrls() {
  for (const u of objectUrls) { try { URL.revokeObjectURL(u); } catch (e) { } }
  objectUrls.clear();
}
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) { } }, 30000);
}

/* ---------- 节点树 / payload（和 server.js 保持同构） ---------- */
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

function buildPayload(j) {
  const doc = j.doc, a = j.analysis;
  if (!j.handoff) j.handoff = handoffLib.buildHandoff(doc, a);
  return {
    id: j.id,
    stage: 'done',
    local: true,
    info: a.info,
    tokens: a.tokens,
    components: a.components,
    componentFolders: a.componentFolders,
    pages: a.pages,
    assets: a.assets,
    prototype: a.prototype || null,
    handoff: j.handoff.meta,
    tree: compactTree(doc),
    thumbUrl: doc.thumbnail ? blobUrl(doc.thumbnail, 'image/png') : null,
    outputDir: '（在线版）结果只保存在浏览器内存，请用「导出全部」下载 zip',
    elapsedMs: j.elapsedMs
  };
}

/* ---------- 文本产物 ---------- */
function buildReportMarkdown(j) {
  const a = j.analysis, i = a.info;
  const L = [];
  L.push('# ' + i.fileName + ' —— 解析报告');
  L.push('');
  L.push('| 项 | 值 |');
  L.push('| --- | --- |');
  L.push('| 源文件 | `' + i.fileName + '.fig` |');
  L.push('| 文件大小 | ' + (i.fileSize / 1048576).toFixed(1) + ' MB |');
  L.push('| fig-kiwi 版本 | ' + i.version + ' |');
  L.push('| 导出时间 | ' + (i.exportedAt || '-') + ' |');
  L.push('| 画布背景 | ' + (i.canvasBackground || '-') + ' |');
  L.push('| 节点数 | ' + i.nodes + ' |');
  L.push('| 页面 | ' + i.pages + ' |');
  L.push('| 画板/界面 | ' + i.frames + '（其中整页截图 ' + i.screenshots + '） |');
  L.push('| 组件 | ' + i.components + '（被实例化 ' + i.componentInstances + ' 次） |');
  L.push('| 图片资源 | ' + i.images + ' 张 |');
  L.push('| 颜色 | ' + i.colors + ' 种 |');
  L.push('| 字体规格 | ' + i.textStyles + ' 套 |');
  L.push('| 变量 | ' + i.variables + ' 个 |');
  L.push('');
  L.push('## 节点类型分布');
  L.push('');
  L.push('| 类型 | 数量 |');
  L.push('| --- | --- |');
  for (const [k, v] of Object.entries(i.counts).sort((x, y) => y[1] - x[1])) L.push('| ' + k + ' | ' + v + ' |');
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

function textOf(name) {
  if (!job) throw new Error('还没有解析结果');
  const { doc, analysis } = job;
  if (!job.handoff) job.handoff = handoffLib.buildHandoff(doc, analysis);
  const hf = job.handoff.files.find(f => f.name === name);
  if (hf) return hf.content;
  switch (name) {
    case 'report.md': return buildReportMarkdown(job);
    case '提炼.md': return analyzeLib.toMarkdown(doc, analysis);
    case 'outline.txt': return fd.buildOutline(doc.msg);
    case 'screens-text.md': return fd.buildScreens(doc.msg);
    case 'schema.txt': return doc.schemaText;
    case '设计标准.json': return JSON.stringify(analysis.tokens, null, 2);
    case '组件.json': return JSON.stringify({ folders: analysis.componentFolders, components: analysis.components }, null, 2);
    case '页面.json': return JSON.stringify(analysis.pages, null, 2);
    case '资源.json': return JSON.stringify(analysis.assets, null, 2);
    default: throw new Error('未知文件：' + name);
  }
}

/* ---------- 预览 ---------- */
function imageUrl(hash) {
  if (!job) return '';
  let url = job.imageUrls.get(hash);
  if (url) return url;
  const im = job.doc.images.get(hash);
  if (!im) return '';
  url = blobUrl(im.buf, MIME[im.ext] || 'application/octet-stream');
  job.imageUrls.set(hash, url);
  return url;
}

function previewHtml(frameId, zoom, highlightId, editable) {
  if (!job) return '';
  const node = job.doc.byId.get(frameId);
  if (!node) return '';
  const r = render.createRenderer(job.doc, { imgUrl: imageUrl });
  const art = r.renderArtboard(node);
  return render.artboardPageHTML(art, {
    zoom: Math.min(4, Math.max(0.05, Number(zoom) || 1)),
    highlightId: highlightId || null,
    editable: !!editable
  });
}

function frameArt(frameId) {
  if (!job) return null;
  const node = job.doc.byId.get(frameId);
  if (!node) return null;
  const r = render.createRenderer(job.doc, { imgUrl: imageUrl });
  const art = r.renderArtboard(node);
  return { html: art.html, width: art.width, height: art.height };
}

function symbolArt(symbolId) {
  if (!job) return null;
  const node = job.doc.byId.get(symbolId);
  if (!node) return null;
  const r = render.createRenderer(job.doc, { imgUrl: imageUrl });
  const art = r.renderSymbolAsArtboard(node);
  return { html: art.html, width: art.width, height: art.height };
}

function symbolHtml(symbolId, zoom) {
  if (!job) return '';
  const node = job.doc.byId.get(symbolId);
  if (!node) return '';
  const r = render.createRenderer(job.doc, { imgUrl: imageUrl });
  const art = r.renderSymbolAsArtboard(node);
  return render.artboardPageHTML(art, { zoom: Math.min(6, Math.max(0.05, Number(zoom) || 1)) });
}

/* ---------- 导出 zip ---------- */
function buildGallery(j) {
  const { doc, analysis: a } = j;
  const items = [];
  const pageScore = pg => {
    const designLike = /internal|component|design|style|palette|icon|token|brand/i.test(pg.name);
    const shots = pg.frames.filter(f => f.kind === 'image').length;
    const big = pg.frames.filter(f => f.kind === 'render' && f.w >= 700).length;
    return (designLike ? -100 : 0) + shots * 2 + big;
  };
  const pages = [...a.pages].sort((x, y) => pageScore(y) - pageScore(x));
  const imgBase = h => 'images/' + h;
  const r = render.createRenderer(doc, { imgUrl: imgBase });
  for (const pg of pages) {
    for (const f of pg.frames) {
      if (items.length >= 120) break;
      if (f.kind === 'image' && f.image && doc.images.has(f.image)) {
        items.push({ title: pg.name + ' / ' + f.name, width: f.w, height: f.h, img: imgBase(f.image) });
        continue;
      }
      if (f.kind !== 'render' || f.w < 200 || f.h < 120) continue;
      const node = doc.byId.get(f.id);
      if (!node) continue;
      try {
        const art = r.renderArtboard(node);
        items.push({ title: pg.name + ' / ' + f.name, width: art.width, height: art.height, html: art.html });
      } catch (e) { /* 单个画板失败不影响整体 */ }
    }
    if (items.length >= 120) break;
  }
  return render.galleryPageHTML(items, { title: a.info.fileName + ' 预览' });
}

function buildShotsHtml(j) {
  const { doc, analysis: a } = j;
  const shots = [];
  for (const pg of a.pages) for (const f of pg.frames) if (f.kind === 'image' && f.image) shots.push({ page: pg.name, ...f, group: f.group === 'mobile' ? 'mobile' : 'desktop' });
  if (!shots.length) return null;
  let body = '';
  for (const g of ['desktop', 'mobile']) {
    const list = shots.filter(s => s.group === g);
    if (!list.length) continue;
    body += '<h2>' + g + ' · ' + list.length + ' 张</h2><div class="grid">';
    for (const s of list) {
      const num = s.num || '00';
      const label = (s.name || 'screen').replace(/^\s*\d+[.\-_\s]+/, '').replace(/[\\/:*?"<>|]/g, '-').trim() || 'screen';
      body += '<figure><figcaption><b>' + num + '</b> ' + label + '<br><span>' + s.w + '×' + s.h + '</span></figcaption>' +
        '<img loading="lazy" src="images/' + s.image + '"></figure>';
    }
    body += '</div>';
  }
  return '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>' + a.info.fileName + ' 截图</title><style>' +
    'body{margin:0;background:#141416;color:#e8e8ea;font:14px/1.5 system-ui;padding:24px}h1{font-size:22px}h2{margin:32px 0 12px;border-bottom:1px solid #333;padding-bottom:8px}' +
    '.grid{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}figure{margin:0;background:#1e1e22;border-radius:10px;padding:10px;max-width:440px}' +
    'figcaption{font-size:12px;color:#bbb;margin-bottom:8px}figcaption span{color:#777}img{display:block;max-width:100%;height:auto;border-radius:6px;background:#000}' +
    '</style></head><body><h1>' + a.info.fileName + ' · 截图</h1>' + body + '</body></html>';
}

let editOverrides = null;
function setEditOverrides(obj) {
  editOverrides = obj && typeof obj === 'object' ? obj : null;
  if (job && job.analysis && editOverrides) {
    job.analysis.info.editOverrides = Object.keys(editOverrides).length;
  }
}

function exportZip() {
  if (!job) throw new Error('还没有解析结果');
  const { doc, analysis: a } = job;
  const files = {};
  const put = (name, data) => { files[name] = typeof data === 'string' ? encoder.encode(data) : data; };

  put('report.md', buildReportMarkdown(job));
  put('提炼.md', analyzeLib.toMarkdown(doc, a));
  put('设计标准.json', JSON.stringify(a.tokens, null, 2));
  put('组件.json', JSON.stringify({ folders: a.componentFolders, components: a.components }, null, 2));
  put('页面.json', JSON.stringify(a.pages, null, 2));
  put('资源.json', JSON.stringify(a.assets, null, 2));
  put('outline.txt', fd.buildOutline(doc.msg));
  put('screens-text.md', fd.buildScreens(doc.msg));
  put('schema.txt', doc.schemaText);
  if (!job.handoff) job.handoff = handoffLib.buildHandoff(doc, a);
  for (const hf of job.handoff.files) put(hf.name, hf.content);
  if (editOverrides && Object.keys(editOverrides).length) {
    put('编辑覆盖.json', JSON.stringify({
      fileName: a.info.fileName,
      note: '编辑器里对文字/颜色/圆角/透明度/位移的修改（按节点 id）。',
      overrides: editOverrides
    }, null, 2));
  }

  const dropped = new Set(['blobs', 'derivedTextData', 'derivedSymbolData', 'sharedSymbolMappings', 'unflatteningMappings']);
  put('export.json', JSON.stringify(doc.msg, (k, v) => {
    if (typeof v === 'bigint') return Number(v);
    if (dropped.has(k)) return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v) && v.bytes && typeof v.bytes === 'object') {
      return { byteLength: Object.keys(v.bytes).length };
    }
    return v;
  }));

  for (const [hash, im] of doc.images) put('images/' + hash, im.buf);

  /* 截图总览页（图片直接引用 images/，不重复打包，省一半体积） */
  const shotsHtml = buildShotsHtml(job);
  if (shotsHtml) put('截图.html', shotsHtml);

  put('预览.html', buildGallery(job));

  put('使用说明.txt', [
    a.info.fileName + ' · 解析结果',
    '================================',
    '',
    '打开方式：',
    '  预览.html     —— 浏览器里看所有画板的近似渲染',
    '  截图.html     —— 稿子里自带的整页截图（如果有）',
    '  提炼.md       —— 设计标准 / 组件 / 页面 / 资源一页看完',
    '  report.md     —— 解析概览',
    '  交付模板/     —— 每个页面的前端交付标准 + AI/前端提示词（可直接复制）',
    '  设计标准.json / 组件.json / 页面.json / 资源.json —— 结构化数据',
    '  outline.txt   —— 完整节点树（含绝对坐标）',
    '',
    '说明：',
    '  本 zip 由「Figma 解析工作台 · 在线体验版」在浏览器里生成，',
    '  解析全程没有上传服务器。',
    ''
  ].join('\n'));

  const zipped = globalThis.fflate.zipSync(files, { level: 0 });
  const name = safeName(a.info.fileName) + '_解析.zip';
  download(name, new Blob([zipped], { type: 'application/zip' }));
  return { name: name, size: zipped.length };
}

/* ---------- 解析 ---------- */
function parseFile(file) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    let stage = 'read-file';
    setTimeout(async () => {
      try {
        disposeUrls();
        const buf = new Uint8Array(await file.arrayBuffer());
        stage = 'unzip-and-decode';
        const doc = core.decodeBuffer(Buffer.from(buf));
        doc.fileName = safeName((file.name || 'fig').replace(/\.fig$/i, ''));
        doc.fileSize = buf.length;
        stage = 'analyze';
        const analysis = analyzeLib.analyze(doc);
        const id = newId();
        job = {
          id: id,
          doc: doc,
          analysis: analysis,
          imageUrls: new Map(),
          elapsedMs: Date.now() - t0
        };
        resolve(buildPayload(job));
      } catch (e) {
        const info = {
          build: window.__FIG_BUILD__ || 'dev',
          stage: stage,
          message: (e && e.message) || String(e),
          stack: (e && e.stack) || '',
          file: { name: file && file.name, size: file && file.size },
          ua: navigator.userAgent,
          at: new Date().toISOString()
        };
        window.__FIG_LAST_ERROR__ = info;
        try { console.error('[fig-studio] parse failed', info); } catch (e2) { }
        const err = new Error(info.message);
        err.stage = stage;
        err.__figDiag = info;
        reject(err);
      }
    }, 20);
  });
}

/* ---------- 诊断（F12 Console 里执行 __FIG_DIAG__()） ---------- */
window.__FIG_DIAG__ = function () {
  const out = {
    build: window.__FIG_BUILD__ || 'dev',
    ua: navigator.userAgent,
    lastError: window.__FIG_LAST_ERROR__ || null,
    bufferShim: typeof Buffer,
    byteRead: null,
    fflate: typeof globalThis.fflate,
    fzstd: typeof globalThis.fzstd,
    figStudioLocal: typeof window.FigStudioLocal
  };
  try {
    const b = Buffer.from(new Uint8Array([1, 2, 3, 4]));
    out.byteRead = 'readUInt16LE=' + b.readUInt16LE(0) + ', readUInt32LE=' + b.readUInt32LE(0) + ', isBuffer=' + Buffer.isBuffer(b);
  } catch (e) {
    out.byteRead = 'ERROR: ' + e.message;
  }

  /* ---- 扩展诊断：排查浏览器环境是否篡改了 Uint8Array / Buffer ---- */
  try {
    out.globalBufferEqU8 = globalThis.Buffer === globalThis.Uint8Array;
    out.privateBufferEqU8 = globalThis.__FIG_BUFFER__ === globalThis.Uint8Array;
    out.privateBufferName = globalThis.__FIG_BUFFER__ && globalThis.__FIG_BUFFER__.name;
    out.privateBufferHasRead = !!(globalThis.__FIG_BUFFER__ && globalThis.__FIG_BUFFER__.prototype &&
      typeof globalThis.__FIG_BUFFER__.prototype.readUInt16LE === 'function');
    out.localBufferHasRead = !!(Buffer && Buffer.prototype && typeof Buffer.prototype.readUInt16LE === 'function');
    out.localBufferIsPrivate = Buffer === globalThis.__FIG_BUFFER__;
    const d = Object.getOwnPropertyDescriptor(globalThis, 'Buffer');
    out.bufferDescriptor = d ? { valueName: d.value && d.value.name, writable: d.writable, configurable: d.configurable } : null;
    const u = new Uint8Array([1, 2, 3, 4]);
    out.nativeUint8 = {
      isInstance: u instanceof Uint8Array,
      ctorName: Uint8Array.name,
      looksNative: /\[native code\]/.test(Function.prototype.toString.call(Uint8Array)),
      toStringHead: String(Uint8Array).slice(0, 120)
    };
    out.privateBufferFromWorks = null;
    if (globalThis.__FIG_BUFFER__) {
      try {
        const b2 = globalThis.__FIG_BUFFER__.from(u);
        out.privateBufferFromWorks = 'readUInt16LE=' + b2.readUInt16LE(0) + ', isBuffer=' + globalThis.__FIG_BUFFER__.isBuffer(b2);
      } catch (e2) { out.privateBufferFromWorks = 'ERROR: ' + e2.message; }
    }
  } catch (e3) {
    out.envProbeError = e3.message;
  }
  return out;
};

/* ---------- 对外接口 ---------- */
window.FigStudioLocal = {
  parse(file) { return parseFile(file); },
  reset() { disposeUrls(); job = null; },
  imageUrl: imageUrl,
  frameArt: frameArt,
  symbolArt: symbolArt,
  previewHtml: previewHtml,
  setEditOverrides: setEditOverrides,
  symbolHtml: symbolHtml,
  fileText(name) { return textOf(name); },
  fileDownloadUrl(name) { return textBlobUrl(textOf(name)); },
  exportZip: exportZip,
  outputDir: '（在线版）结果只保存在浏览器内存'
};
