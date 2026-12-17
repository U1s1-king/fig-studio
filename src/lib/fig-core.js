#!/usr/bin/env node
/* ============================================================
 * src/lib/fig-core.js
 * ------------------------------------------------------------
 * 图形界面用的 .fig 解码层：在 fig-decode.js 的能力之上补三件事
 *
 *   1. 一次性读完整包（meta / 缩略图 / 全部图片 / 解码结果）
 *   2. 建好索引与节点树（byId / kids / pages / 根节点）
 *   3. 提供图片尺寸探测、颜色/哈希等小工具
 *
 * 纯内存操作，不写磁盘；命令行那套产物仍然走 fig-decode.js。
 * ============================================================ */
'use strict';

const path = require('path');
const fd = require('./fig-decode.js');

const { gk, kiwi } = fd;

/* ---------- 颜色 ---------- */
const to255 = v => Math.round(Math.min(1, Math.max(0, v == null ? 0 : v)) * 255);

function hex(c) {
  const h = v => to255(v).toString(16).padStart(2, '0');
  if (!c) return '#000000';
  return ('#' + h(c.r) + h(c.g) + h(c.b)).toUpperCase();
}
function cssColor(c, alpha) {
  if (!c) return 'rgba(0,0,0,1)';
  const a = alpha == null ? (c.a == null ? 1 : c.a) : alpha;
  return 'rgba(' + to255(c.r) + ',' + to255(c.g) + ',' + to255(c.b) + ',' + (Math.round(a * 1000) / 1000) + ')';
}
/* paint 里 image.hash 是 20 字节对象（键 "0".."19"），转 40 位十六进制文件名 */
function hashHex(h) {
  if (!h) return '';
  const keys = Object.keys(h).filter(k => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b);
  return keys.map(k => (h[k] & 255).toString(16).padStart(2, '0')).join('');
}

/* ---------- 图片魔数与尺寸 ---------- */
function detectImage(buf) {
  if (!buf || !buf.length) return { ext: '.bin', w: 0, h: 0 };
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { ext: '.jpg', w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      }
      i += 2 + len;
    }
    return { ext: '.jpg', w: 0, h: 0 };
  }
  if (buf.length > 10 && buf.toString('latin1', 0, 4) === 'GIF8') {
    return { ext: '.gif', w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  }
  if (buf.length > 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buf.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { ext: '.webp', w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (kind === 'VP8 ') return { ext: '.webp', w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    return { ext: '.webp', w: 0, h: 0 };
  }
  return { ext: '.bin', w: 0, h: 0 };
}

/* ---------- 解一个 .fig（或单独一个 canvas.fig） ---------- */
function decodeBuffer(buffer) {
  let entries = [];
  let canvasBuf = null;
  let metaBuf = null;
  let thumbnail = null;
  const rawImages = new Map();

  const isCanvas = buffer.toString('latin1', 0, 8) === 'fig-kiwi';
  if (!isCanvas) {
    entries = fd.readZipEntries(buffer);
    const find = name => entries.find(e => e.name === name);
    const cE = find('canvas.fig');
    if (!cE) throw new Error('ZIP 里没有 canvas.fig —— 不是预期的 .fig 结构');
    canvasBuf = fd.extractEntry(buffer, cE);
    const mE = find('meta.json');
    if (mE) metaBuf = fd.extractEntry(buffer, mE);
    const tE = find('thumbnail.png');
    if (tE) thumbnail = fd.extractEntry(buffer, tE);
    for (const e of entries) {
      if (!e.name.startsWith('images/') || e.name.endsWith('/')) continue;
      rawImages.set(path.basename(e.name), fd.extractEntry(buffer, e));
    }
  } else {
    canvasBuf = buffer;
  }

  const decoded = fd.decodeCanvas(canvasBuf);
  const msg = decoded.msg;

  let meta = null;
  if (metaBuf) { try { meta = JSON.parse(metaBuf.toString('utf8')); } catch (e) { /* 忽略 */ } }

  /* 图片信息表 */
  const images = new Map();
  for (const [hash, buf] of rawImages) {
    const info = detectImage(buf);
    images.set(hash, { hash, buf, ext: info.ext, w: info.w, h: info.h, bytes: buf.length });
  }

  /* 节点索引（防御性去重：同一 guid 只保留最后一条 CREATED） */
  const allNodes = msg.nodeChanges || [];
  const byId = new Map();
  const ordered = [];
  for (const n of allNodes) {
    if (n.phase === 'REMOVED') continue;
    const id = gk(n.guid);
    if (byId.has(id)) continue;
    byId.set(id, n);
    ordered.push(n);
  }
  const kids = new Map();
  for (const n of ordered) {
    const p = n.parentIndex && n.parentIndex.guid;
    const pk = p ? gk(p) : null;
    if (!kids.has(pk)) kids.set(pk, []);
    kids.get(pk).push(n);
  }
  const roots = kids.get(null) || [];
  const documentNode = roots[0] || null;
  const pages = documentNode ? (kids.get(gk(documentNode.guid)) || []) : [];

  const counts = {};
  for (const n of ordered) counts[n.type] = (counts[n.type] || 0) + 1;

  return {
    version: decoded.version,
    msg,
    schema: decoded.schema,
    schemaText: kiwi.prettyPrintSchema(decoded.schema),
    meta,
    thumbnail,
    images,
    entries: entries.length,
    byId,
    ordered,
    kids,
    roots,
    documentNode,
    pages,
    counts,
    decoded
  };
}

/* 从磁盘读 .fig */
function decodeFile(file) {
  const buffer = require('fs').readFileSync(file);
  const doc = decodeBuffer(buffer);
  doc.filePath = file;
  doc.fileName = path.basename(file, path.extname(file));
  doc.fileSize = buffer.length;
  return doc;
}

/* 取 node 的子节点 */
function childrenOf(doc, node) {
  return node ? (doc.kids.get(gk(node.guid)) || []) : [];
}

/* 取文本（两处字段名都兼容） */
function textOf(node) {
  if (!node) return '';
  if (typeof node.characters === 'string') return node.characters;
  if (node.textData && typeof node.textData.characters === 'string') return node.textData.characters;
  return '';
}

/* 取第一个可见填充 */
function firstVisiblePaint(paints) {
  for (const p of (paints || [])) if (p.visible !== false) return p;
  return null;
}

/* 判断节点是否直接铺了图片（整页截图类节点） */
function imagePaintOf(node) {
  const p = firstVisiblePaint(node.fillPaints) || firstVisiblePaint(node.backgroundPaints);
  if (p && p.type === 'IMAGE' && p.image && p.image.hash) {
    return { paint: p, hash: hashHex(p.image.hash), name: p.image.name || '' };
  }
  return null;
}

/* 节点绝对坐标（逐层累乘，只在需要出报表/大纲时用） */
const IDENTITY = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
function absoluteOf(doc, node) {
  const chain = [];
  let cur = node;
  let guard = 0;
  while (cur && guard++ < 200) {
    chain.unshift(cur.transform || IDENTITY);
    const p = cur.parentIndex && cur.parentIndex.guid;
    cur = p ? doc.byId.get(gk(p)) : null;
  }
  let m = IDENTITY;
  for (const t of chain) {
    m = {
      m00: m.m00 * t.m00 + m.m01 * t.m10,
      m01: m.m00 * t.m01 + m.m01 * t.m11,
      m02: m.m00 * t.m02 + m.m01 * t.m12 + m.m02,
      m10: m.m10 * t.m00 + m.m11 * t.m10,
      m11: m.m10 * t.m01 + m.m11 * t.m11,
      m12: m.m10 * t.m02 + m.m11 * t.m12 + m.m12
    };
  }
  return m;
}

/* 共享样式节点：nodeChange 里 styleType=FILL/STROKE/TEXT 且带 key 的节点，
   其它节点/覆盖项通过 styleIdForFill.assetRef.key 引用它 */
function styleNodeOf(doc, ref) {
  const key = ref && (ref.key || (ref.assetRef && ref.assetRef.key));
  if (!key) return null;
  if (!doc._styleMap) {
    const map = new Map();
    for (const n of (doc.msg && doc.msg.nodeChanges) || []) {
      if (n.key && n.styleType) map.set(n.key, n);
    }
    doc._styleMap = map;
  }
  return doc._styleMap.get(key) || null;
}

module.exports = {
  decodeBuffer,
  decodeFile,
  childrenOf,
  textOf,
  firstVisiblePaint,
  imagePaintOf,
  absoluteOf,
  styleNodeOf,
  detectImage,
  hashHex,
  hex,
  cssColor,
  to255,
  gk,
  IDENTITY
};
