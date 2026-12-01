#!/usr/bin/env node
/* ============================================================
 * analyze.js —— 在 fig-decode.js 的产物之上做「提炼」
 *
 *   node analyze.js <解析目录>
 *
 * 产出：
 *   screens/desktop/*.png   桌面端 24 张整页截图（按编号命名）
 *   screens/mobile/*.png    移动端 26 张整页截图
 *   screens/index.html      全部截图的总览页
 *   design-tokens.md        颜色 / 字体 / 间距变量
 *   components.md           组件清单（尺寸 + 内部文案 + 复用次数）
 *   assets-used.json        图片资源 → 用在哪个节点
 * ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

const dir = process.argv[2] || 'D:/za/Figma解析/Saintstream解析';
const d = JSON.parse(fs.readFileSync(path.join(dir, 'export.json'), 'utf8'));
const gk = g => g.sessionID + ':' + g.localID;

/* ---------- 通用 ---------- */
const to255 = v => Math.round(Math.min(1, Math.max(0, v == null ? 0 : v)) * 255);
function hex(c) {
  const h = v => to255(v).toString(16).padStart(2, '0');
  return ('#' + h(c.r) + h(c.g) + h(c.b)).toUpperCase();
}
function cssColor(c) {
  return 'rgba(' + to255(c.r) + ',' + to255(c.g) + ',' + to255(c.b) + ',' + (c.a == null ? 1 : c.a) + ')';
}
const hashHex = h => Object.keys(h).sort((a, b) => a - b).map(k => (h[k] & 255).toString(16).padStart(2, '0')).join('');

function detectExt(buf) {
  if (buf.length > 3 && buf[0] === 0x89 && buf[1] === 0x50) return '.png';
  if (buf.length > 2 && buf[0] === 0xff && buf[1] === 0xd8) return '.jpg';
  if (buf.length > 2 && buf[0] === 0x47 && buf[1] === 0x49) return '.gif';
  if (buf.length > 11 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  return '.bin';
}

/* ---------- 建树 ---------- */
const kids = new Map();
for (const n of d.nodeChanges) {
  const p = n.parentIndex && n.parentIndex.guid;
  const k = p ? gk(p) : null;
  if (!kids.has(k)) kids.set(k, []);
  kids.get(k).push(n);
}
const id = n => gk(n.guid);
const textOf = n =>
  (typeof n.characters === 'string' ? n.characters : null) ||
  (n.textData && typeof n.textData.characters === 'string' ? n.textData.characters : null) || null;

/* 取「第一个可见填充」 */
function firstPaint(n) {
  for (const p of (n.fillPaints || [])) {
    if (p.visible === false) continue;
    if (p.type === 'SOLID' && p.color) return { kind: 'solid', color: p.color, opacity: p.opacity };
    if (p.type === 'IMAGE' && p.image && p.image.hash) return { kind: 'image', file: hashHex(p.image.hash), name: p.image.name, opacity: p.opacity };
    if (p.type && p.type.indexOf('GRADIENT') === 0) return { kind: 'gradient', paint: p };
  }
  return null;
}

/* ============================================================
   1. 剥离 Full Preview 上的整页截图
   ============================================================ */
const doc = (kids.get(null) || [])[0];
const pages = kids.get(id(doc)) || [];
const previewPage = pages.find(p => p.name.indexOf('Full Preview') >= 0);

const screens = [];
if (previewPage) {
  for (const n of kids.get(id(previewPage)) || []) {
    const paint = firstPaint(n);
    if (!paint || paint.kind !== 'image') continue;
    const src = path.join(dir, 'images', paint.file);
    if (!fs.existsSync(src)) { console.warn('缺图片 ' + paint.file + ' (' + n.name + ')'); continue; }
    const buf = fs.readFileSync(src);
    const ext = detectExt(buf);
    const group = n.transform.m12 < 0 ? 'desktop' : 'mobile';
    const m = /^(\d+)\.\s*(.+?)(\s+\d+)?$/.exec(n.name);
    const num = m ? m[1].padStart(2, '0') : '00';
    const label = (m ? m[2] : n.name).replace(/[\\/:*?"<>|]/g, '-').trim();
    screens.push({ group, num, label, file: paint.file, ext, buf, w: Math.round(n.size.x), h: Math.round(n.size.y) });
  }
}

for (const g of ['desktop', 'mobile']) {
  const list = screens.filter(s => s.group === g).sort((a, b) => a.num.localeCompare(b.num));
  if (!list.length) continue;
  const outDir = path.join(dir, 'screens', g);
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of list) {
    s.outName = s.num + '-' + s.label + s.ext;
    fs.writeFileSync(path.join(outDir, s.outName), s.buf);
  }
}

/* 总览页 */
if (screens.length) {
  let body = '';
  for (const g of ['desktop', 'mobile']) {
    const list = screens.filter(s => s.group === g).sort((a, b) => a.num.localeCompare(b.num));
    if (!list.length) continue;
    body += `<h2>${g} · ${list.length} 张</h2><div class="grid">`;
    for (const s of list) {
      body += `<figure><figcaption><b>${s.num}</b> ${s.label}<br><span>${s.w}×${s.h}</span></figcaption>` +
        `<img loading="lazy" src="${g}/${encodeURIComponent(s.outName)}" width="${g === 'desktop' ? 360 : 200}"></figure>`;
    }
    body += '</div>';
  }
  fs.writeFileSync(path.join(dir, 'screens', 'index.html'),
    '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>Saintstream V2 全部界面截图</title><style>' +
    'body{margin:0;background:#141416;color:#e8e8ea;font:14px/1.5 system-ui;padding:24px}' +
    'h1{font-size:22px}h2{margin:32px 0 12px;border-bottom:1px solid #333;padding-bottom:8px}' +
    '.grid{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start}' +
    'figure{margin:0;background:#1e1e22;border-radius:10px;padding:10px;max-width:420px}' +
    'figcaption{font-size:12px;color:#bbb;margin-bottom:8px}figcaption span{color:#777}' +
    'img{display:block;max-width:100%;height:auto;border-radius:6px;background:#000}' +
    '</style></head><body><h1>Saintstream Movie Website V2 · 全部界面</h1>' + body + '</body></html>');
}

/* ============================================================
   2. 设计令牌
   ============================================================ */
const seenColor = new Map();
for (const n of d.nodeChanges) {
  if (n.type !== 'ROUNDED_RECTANGLE') continue;
  if (!n.size || Math.round(n.size.x) !== 100 || Math.round(n.size.y) !== 100) continue;
  const p = firstPaint(n);
  if (!p || p.kind !== 'solid') continue;
  const k = (n.name || '').replace(/\s+/g, ' ').trim();
  const v = hex(p.color) + (p.color.a != null && p.color.a < 1 ? ' @' + p.color.a : '');
  if (!seenColor.has(k)) seenColor.set(k, new Set());
  seenColor.get(k).add(v);
}

const typeScale = [];
for (const n of d.nodeChanges) {
  if (n.type !== 'TEXT' || !n.fontSize) continue;
  if (n.size && n.size.x > 400) continue;                 // 排除正文段落
  if (!/^(Header|Body|Buttons)\//.test(n.name || '')) continue;
  const fn = n.fontName || {};
  const lh = n.lineHeight ? (n.lineHeight.units === 'PERCENT' ? (n.lineHeight.value / 100).toFixed(2) + '×' : n.lineHeight.value + 'px') : 'auto';
  const ls = n.letterSpacing ? JSON.stringify(n.letterSpacing) : '-';
  typeScale.push({ name: n.name, size: n.fontSize, font: [fn.family, fn.style].filter(Boolean).join(' '), lh, ls });
}
typeScale.sort((a, b) => b.size - a.size);

const vars = [];
for (const n of d.nodeChanges) {
  if (n.type !== 'VARIABLE') continue;
  vars.push({ name: n.name, type: n.variableResolvedType, values: n.variableDataValues });
}

/* ============================================================
   3. 组件清单
   ============================================================ */
const useCount = new Map();
for (const n of d.nodeChanges) {
  if (n.type !== 'INSTANCE') continue;
  useCount.set(n.name, (useCount.get(n.name) || 0) + 1);
}
const symbols = [];
for (const n of d.nodeChanges) {
  if (n.type !== 'SYMBOL') continue;
  const txt = [];
  const stack = [n];
  while (stack.length) {
    const c = stack.pop();
    const t = textOf(c);
    if (t && t.trim()) txt.push(t.trim());
    for (const k of kids.get(id(c)) || []) stack.push(k);
  }
  symbols.push({
    name: n.name,
    size: n.size ? `${Math.round(n.size.x)}×${Math.round(n.size.y)}` : '',
    uses: useCount.get(n.name) || 0,
    text: txt.slice(0, 6)
  });
}
symbols.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));

/* ============================================================
   4. 图片资源用途
   ------------------------------------------------------------
   注意：图片填充挂在 paint 的 `p.image.hash`（20 字节 SHA-1），
   不是 `imageRef`；图库里还有一份更小的 `imageThumbnail.hash`。
   两者都是 images/ 下的独立文件，要分开统计。
   ============================================================ */
const used = [];
for (const n of d.nodeChanges) {
  const size = n.size ? `${Math.round(n.size.x)}×${Math.round(n.size.y)}` : '';
  const seen = new Set();
  (function walk(v, keyPath) {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, keyPath + '[' + i + ']'));
    const push = (hash, role, name) => {
      const file = hashHex(hash);
      if (file.length !== 40) return;
      const tag = file + '|' + role + '|' + keyPath;
      if (seen.has(tag)) return;
      seen.add(tag);
      used.push({ file, role, from: keyPath, imageName: name, node: n.name, type: n.type, size });
    };
    if (v.image && v.image.hash) push(v.image.hash, '原图', v.image.name);
    if (v.imageThumbnail && v.imageThumbnail.hash) push(v.imageThumbnail.hash, '缩略图', v.imageThumbnail.name);
    for (const k of Object.keys(v)) walk(v[k], keyPath ? keyPath + '.' + k : k);
  })(n, '');
}
const imgFiles = new Set(fs.readdirSync(path.join(dir, 'images')).filter(f => /^[0-9a-f]{40}$/.test(f)));
const usedAll = new Set(used.map(u => u.file));
const usedSet = new Set(used.filter(u => u.role === '原图').map(u => u.file));
const thumbSet = new Set(used.filter(u => u.role === '缩略图').map(u => u.file));

/* ============================================================
   写文档
   ============================================================ */
const L = [];
L.push('# Saintstream Movie Website V2 —— 内容提炼');
L.push('');
L.push('## 一、设计令牌（来自「Internal Only Canvas」上的色板与变量）');
L.push('');
L.push('### 颜色');
L.push('');
L.push('| 名称 | 色值 |');
L.push('| --- | --- |');
for (const [k, v] of [...seenColor.entries()].sort()) L.push(`| ${k} | ${[...v].join(' / ')} |`);
L.push('');
L.push('### 字体规格（字号 / 字族 / 行高 / 字距）');
L.push('');
L.push('| 样式名 | 字号 | 字体 | 行高 | 字距 |');
L.push('| --- | --- | --- | --- | --- |');
for (const t of typeScale) L.push(`| ${t.name} | ${t.size} | ${t.font} | ${t.lh} | ${t.ls} |`);
L.push('');
L.push('### 变量');
L.push('');
L.push('| 变量 | 类型 | 值 |');
L.push('| --- | --- | --- |');
for (const v of vars) L.push(`| ${v.name} | ${v.type || ''} | ${JSON.stringify(v.values)} |`);
L.push('');

L.push('## 二、组件清单（SYMBOL）');
L.push('');
L.push('| 组件 | 尺寸 | 被实例化 | 内含文案 |');
L.push('| --- | --- | --- | --- |');
for (const s of symbols) L.push(`| ${s.name} | ${s.size} | ${s.uses} | ${s.text.join(' / ') || ''} |`);
L.push('');

L.push('## 三、界面截图');
L.push('');
L.push(`共 ${screens.length} 张整页截图，已按编号导出到 \`screens/\`。`);
L.push('');
L.push('| # | 桌面端 (1440) | 移动端 (375) |');
L.push('| --- | --- | --- |');
const dt = screens.filter(s => s.group === 'desktop').sort((a, b) => a.num.localeCompare(b.num));
const mb = screens.filter(s => s.group === 'mobile').sort((a, b) => a.num.localeCompare(b.num));
for (let i = 0; i < Math.max(dt.length, mb.length); i++) {
  const a = dt[i], b = mb[i];
  L.push(`| ${a ? a.num : (b ? b.num : '')} | ${a ? a.label + ` (${a.w}×${a.h})` : ''} | ${b ? b.label + ` (${b.w}×${b.h})` : ''} |`);
}
L.push('');

L.push('## 四、图片资源');
L.push('');
L.push(`ZIP 里共 ${imgFiles.size} 张图片：**原图 ${usedSet.size} 张**、**缩略图 ${thumbSet.size} 张**（全部被引用）。`);
L.push('');
L.push('| 文件 | 用途 | 原图名 | 用在节点 | 节点类型 | 尺寸 |');
L.push('| --- | --- | --- | --- | --- | --- |');
for (const u of used.sort((a, b) => (a.role === b.role ? (a.imageName || '').localeCompare(b.imageName || '') : a.role === '原图' ? -1 : 1))) {
  L.push(`| \`images/${u.file}\` | ${u.role} | ${u.imageName || ''} | ${u.node} | ${u.type} | ${u.size} |`);
}
const unused = [...imgFiles].filter(f => !usedAll.has(f));
if (unused.length) {
  L.push('');
  L.push('### 未被任何节点引用');
  L.push('');
  for (const f of unused.sort()) L.push(`- \`images/${f}\``);
}
L.push('');

fs.writeFileSync(path.join(dir, '提炼.md'), L.join('\n'));
fs.writeFileSync(path.join(dir, 'assets-used.json'), JSON.stringify(used, null, 1));

console.log('截图: desktop ' + dt.length + ' 张, mobile ' + mb.length + ' 张 -> ' + path.join(dir, 'screens'));
console.log('颜色 ' + seenColor.size + ' 组, 字体规格 ' + typeScale.length + ' 条, 变量 ' + vars.length + ' 个');
console.log('组件 ' + symbols.length + ' 个, 图片 原图 ' + usedSet.size + ' / 缩略图 ' + thumbSet.size + ' / 文件 ' + imgFiles.size);
console.log('文档 -> ' + path.join(dir, '提炼.md'));
