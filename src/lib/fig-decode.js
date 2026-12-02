#!/usr/bin/env node
/* ============================================================
 * .fig 解析器  fig-decode.js
 * ------------------------------------------------------------
 * 把 Figma 本地文件（.fig）完整解出来：文档结构、节点树、文案、图片、JSON。
 *
 * 这里是解码核心库，命令行入口见 src/cli/fig-decode.js，图形界面见 src/server.js。
 *
 * 依赖：只用到 Node 内置模块 + kiwi-schema（vendor/ 里附带，离线可用）。
 * 需要 Node 22+（用到内置 zstd 解压；本机是 v26）。
 *
 * ------------------------------------------------------------
 * 【格式备忘】（这段是当初一步步试出来的，别删）
 *
 * .fig 外层是个 ZIP，里面有：
 *   canvas.fig      真正的文档载荷
 *   meta.json       文件名 / 缩略图尺寸 / 画布背景色
 *   thumbnail.png   缩略图
 *   images/<sha1>   图片资源（以 SHA-1 命名，通常不压缩存储）
 *
 * canvas.fig 是 Figma 自研的 fig-kiwi 格式：
 *
 *   偏移 0   8 字节   magic = "fig-kiwi"
 *   偏移 8   u32      version（本例 106）
 *   偏移 12  u32      schemaLength
 *   偏移 16  ...      DEFLATE 压缩的 Kiwi BinarySchema
 *   紧跟其后 u32      dataLength
 *   再其后   ...      **ZSTD** 压缩的数据块（magic 28 B5 2F FD）
 *
 * 两个坑：
 *   1. 第二段在较新版本里是 zstd，不是 deflate —— 一开始按 deflate 解一直报
 *      "invalid stored block lengths"，就是踩在这里。
 *   2. schema 与 data 的偏移必须按长度字段严格切片。若图省事把「剩下的全部」
 *      丢给 inflateRawSync，它会在第一个流结束处停下，看起来"成功"，
 *      但后面那段 zstd 就被悄悄跳过了。
 *
 * 数据块解出来是一条 Kiwi 编码的 Message（type = NODE_CHANGES），
 * 里面 nodeChanges 就是全部节点；每个节点的 guid / parentIndex 能拼出层级。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/* ---------- 依赖定位：打包版注入 → 项目 vendor/ → node_modules ---------- */
function loadKiwi() {
  if (globalThis.__FIG_KIWI__) return globalThis.__FIG_KIWI__;
  const root = path.join(__dirname, '..', '..');
  const candidates = [
    path.join(root, 'vendor', 'kiwi-schema'),
    path.join(root, 'node_modules', 'kiwi-schema'),
    path.join(__dirname, 'node_modules', 'kiwi-schema')
  ];
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* 继续找 */ }
  }
  console.error('找不到 kiwi-schema 依赖。请在项目目录执行：npm install');
  process.exit(2);
}
const kiwi = loadKiwi();

/* ---------- 小工具 ---------- */
const gk = g => `${g.sessionID}:${g.localID}`;
const hex = c => {
  const to = v => Math.round(Math.min(1, Math.max(0, v == null ? 0 : v)) * 255).toString(16).padStart(2, '0');
  return '#' + to(c.r) + to(c.g) + to(c.b) + (c.a !== undefined && c.a < 1 ? to(c.a) : '');
};
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

/* 防御：有些浏览器环境/第三方解压库会返回普通 Uint8Array，
 * 这里统一转成 Buffer，避免 buf.readUInt32LE is not a function 这类报错。 */
function asBufferView(v) {
  if (v && typeof v.readUInt32LE === 'function') return v;
  if (v instanceof Uint8Array) return Buffer.from(v);
  if (v && v.buffer instanceof ArrayBuffer) return Buffer.from(new Uint8Array(v.buffer, v.byteOffset || 0, v.byteLength));
  return Buffer.from(v);
}
function human(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }

/* ============================================================
   1. 拆 ZIP 容器（自己扫中央目录，不引第三方库）
   ============================================================ */
function readZipEntries(input) {
  const buf = asBufferView(input);
  /* 从尾部找 End of Central Directory（0x06054b50） */
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP（找不到 EOCD）—— 这真的是 .fig 吗？');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    /* 本地头的名字/扩展区长度可能与中央目录不同，必须按本地头再算一次数据起点 */
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    entries.push({ name, method, compSize, dataStart });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}
function extractEntry(input, e) {
  const buf = asBufferView(input);
  const raw = buf.subarray(e.dataStart, e.dataStart + e.compSize);
  /* 统一返回 Buffer：解压库有时返回普通 Uint8Array，上层会用到 Buffer 的 read* 方法 */
  if (e.method === 0) return Buffer.from(raw);
  if (e.method === 8) return Buffer.from(zlib.inflateRawSync(raw));
  throw new Error('不支持的压缩方式 ' + e.method + '（' + e.name + '）');
}

/* ============================================================
   2. 解 fig-kiwi 载荷
   ============================================================ */
function decodeCanvas(input) {
  const canvasBuf = asBufferView(input);
  const magic = canvasBuf.toString('latin1', 0, 8);
  if (magic !== 'fig-kiwi') throw new Error('canvas.fig 的 magic 不是 fig-kiwi，实际是 "' + magic + '"');
  const version = canvasBuf.readUInt32LE(8);
  const schemaLen = canvasBuf.readUInt32LE(12);
  const schemaRaw = zlib.inflateRawSync(canvasBuf.subarray(16, 16 + schemaLen));

  const dataLenOff = 16 + schemaLen;
  const dataLen = canvasBuf.readUInt32LE(dataLenOff);
  const chunk = canvasBuf.subarray(dataLenOff + 4, dataLenOff + 4 + dataLen);

  let dataRaw;
  if (chunk[0] === 0x28 && chunk[1] === 0xB5 && chunk[2] === 0x2F && chunk[3] === 0xFD) {
    /* zstd */
    if (typeof zlib.zstdDecompressSync !== 'function') {
      throw new Error('这段数据是 zstd 压缩的，但当前 Node 没有内置 zstd。请升级到 Node 22+（本机是 ' + process.version + '）');
    }
    dataRaw = zlib.zstdDecompressSync(chunk);
  } else {
    dataRaw = zlib.inflateRawSync(chunk);
  }

  const schema = kiwi.decodeBinarySchema(schemaRaw);
  const api = kiwi.compileSchema(schema);
  const msg = api.decodeMessage(new kiwi.ByteBuffer(dataRaw));
  return { version, schema, api, msg, schemaRaw, dataRaw };
}

/* ============================================================
   3. 生成各种产物
   ============================================================ */
function buildOutline(msg) {
  const idOf = n => gk(n.guid);
  const children = new Map();
  for (const nc of msg.nodeChanges) {
    const p = nc.parentIndex && nc.parentIndex.guid;
    const pk = p ? gk(p) : null;
    if (!children.has(pk)) children.set(pk, []);
    children.get(pk).push(nc);
  }
  const texts = n =>
    (typeof n.characters === 'string' && n.characters) ||
    (n.textData && typeof n.textData.characters === 'string' && n.textData.characters) || null;

  const lines = [];
  const I = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
  const walk = function (node, depth, px) {
    const t = node.transform || I;
    const abs = {
      m00: px.m00 * t.m00 + px.m01 * t.m10, m01: px.m00 * t.m01 + px.m01 * t.m11,
      m02: px.m00 * t.m02 + px.m01 * t.m12 + px.m02,
      m10: px.m10 * t.m00 + px.m11 * t.m10, m11: px.m10 * t.m01 + px.m11 * t.m11,
      m12: px.m10 * t.m02 + px.m11 * t.m12 + px.m12
    };
    const size = node.size ? `${Math.round(node.size.x)}x${Math.round(node.size.y)}` : '';
    const txt = texts(node);
    lines.push(
      '  '.repeat(depth) + '- ' + node.type +
      (node.name ? ` "${node.name}"` : '') +
      (size ? ` [${size}]` : '') +
      ` @(${Math.round(abs.m02)},${Math.round(abs.m12)})` +
      (txt ? ` text: ${JSON.stringify(txt.slice(0, 120))}` : '')
    );
    for (const c of children.get(idOf(node)) || []) walk(c, depth + 1, abs);
  };
  for (const root of children.get(null) || []) walk(root, 0, I);
  return lines.join('\n');
}

function buildScreens(msg) {
  const idOf = n => gk(n.guid);
  const kids = new Map();
  for (const n of msg.nodeChanges) {
    const p = n.parentIndex && n.parentIndex.guid;
    const pk = p ? gk(p) : null;
    if (!kids.has(pk)) kids.set(pk, []);
    kids.get(pk).push(n);
  }
  const doc = (kids.get(null) || [])[0];
  if (!doc) return '（没有找到 DOCUMENT 节点）';
  const pages = kids.get(idOf(doc)) || [];
  const txt = n =>
    (typeof n.characters === 'string' && n.characters) ||
    (n.textData && n.textData.characters) || '';
  const out = [];
  for (const page of pages) {
    out.push(`# 页面：${page.name}`);
    for (const frame of kids.get(idOf(page)) || []) {
      out.push(`\n## ${frame.name}${frame.size ? `  (${Math.round(frame.size.x)}x${Math.round(frame.size.y)})` : ''}`);
      const stack = [frame], list = [];
      while (stack.length) {
        const n = stack.pop();
        if (n.type === 'TEXT') { const s = txt(n).trim(); if (s) list.push(s); }
        for (const c of kids.get(idOf(n)) || []) stack.push(c);
      }
      out.push(list.length ? list.map(t => '- ' + t.replace(/\n/g, ' / ')).join('\n') : '（无文本）');
    }
    out.push('');
  }
  return out.join('\n');
}

function buildReport(file, decoded, entries, counts, meta) {
  const L = [];
  L.push('# ' + (meta && meta.file_name ? meta.file_name : path.basename(file, '.fig')) + ' —— 解析报告');
  L.push('');
  L.push('| 项 | 值 |');
  L.push('| --- | --- |');
  L.push(`| 源文件 | \`${file}\` |`);
  L.push(`| 文件大小 | ${human(fs.statSync(file).size)} |`);
  L.push(`| ZIP 条目 | ${entries.length}（其中图片 ${entries.filter(e => e.name.startsWith('images/')).length} 张） |`);
  L.push(`| fig-kiwi 版本 | ${decoded.version} |`);
  L.push(`| 根消息类型 | ${decoded.msg.type} |`);
  L.push(`| 节点数 | ${decoded.msg.nodeChanges.length} |`);
  L.push(`| 二进制 blob | ${(decoded.msg.blobs || []).length} |`);
  if (meta && meta.exported_at) L.push(`| 导出时间 | ${meta.exported_at} |`);
  if (meta && meta.client_meta) {
    const rc = meta.client_meta.render_coordinates;
    if (rc) L.push(`| 画布范围 | ${Math.round(rc.width)} × ${Math.round(rc.height)} @ (${Math.round(rc.x)}, ${Math.round(rc.y)}) |`);
    const bg = meta.client_meta.background_color;
    if (bg) L.push(`| 画布背景 | ${hex(bg)} |`);
  }
  L.push('');
  L.push('## 节点类型分布');
  L.push('');
  L.push('| 类型 | 数量 |');
  L.push('| --- | --- |');
  for (const [k, v] of Object.entries(counts).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${v} |`);
  L.push('');
  L.push('## 产物');
  L.push('');
  L.push('| 文件 | 内容 |');
  L.push('| --- | --- |');
  L.push('| `outline.txt` | 完整节点树（类型/名称/尺寸/绝对坐标/文本） |');
  L.push('| `screens-text.md` | 按页面与画板分组的全部文案 |');
  L.push('| `export.json` | 反序列化后的完整文档 JSON |');
  L.push('| `schema.txt` | 从文件里提取的 Kiwi Schema 定义 |');
  L.push('| `images/` | 原样导出的图片资源 |');
  L.push('| `canvas.fig` | 从 ZIP 中提取的原始文档载荷 |');
  L.push('');
  return L.join('\n');
}

/* ============================================================
   主流程：解一个 .fig 并写出所有产物
   ============================================================ */
function decodeToDir(file, outDir) {
  const t0 = Date.now();
  const buf = fs.readFileSync(file);
  const entries = readZipEntries(buf);

  /* meta.json */
  let meta = null;
  const metaE = entries.find(e => e.name === 'meta.json');
  if (metaE) {
    try { meta = JSON.parse(extractEntry(buf, metaE).toString('utf8')); } catch (e) { /* 忽略 */ }
    fs.writeFileSync(path.join(outDir, 'meta.json'), extractEntry(buf, metaE));
  }

  /* canvas.fig */
  const canvasE = entries.find(e => e.name === 'canvas.fig');
  if (!canvasE) throw new Error('ZIP 里没有 canvas.fig —— 不是预期的 .fig 结构');
  const canvasBuf = extractEntry(buf, canvasE);
  fs.writeFileSync(path.join(outDir, 'canvas.fig'), canvasBuf);

  const decoded = decodeCanvas(canvasBuf);
  const { msg, schema } = decoded;

  /* 产物 */
  fs.writeFileSync(path.join(outDir, 'schema.txt'), kiwi.prettyPrintSchema(schema));
  fs.writeFileSync(path.join(outDir, 'outline.txt'), buildOutline(msg));
  fs.writeFileSync(path.join(outDir, 'screens-text.md'), buildScreens(msg));

  const dropped = new Set(['blobs', 'derivedTextData', 'derivedSymbolData',
    'sharedSymbolMappings', 'unflatteningMappings']);
  const json = JSON.stringify(msg, (k, v) => {
    if (typeof v === 'bigint') return Number(v);
    if (dropped.has(k)) return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v) && v.bytes && typeof v.bytes === 'object') {
      return { byteLength: Object.keys(v.bytes).length };
    }
    return v;
  });
  fs.writeFileSync(path.join(outDir, 'export.json'), json);

  /* 图片原样导出（跳过 ZIP 里的目录条目 "images/"，否则会写出一个 0 字节的假文件） */
  const imgEntries = entries.filter(e => e.name.startsWith('images/') && !e.name.endsWith('/'));
  if (imgEntries.length) {
    const imgDir = path.join(outDir, 'images');
    ensureDir(imgDir);
    for (const e of imgEntries) {
      try { fs.writeFileSync(path.join(imgDir, path.basename(e.name)), extractEntry(buf, e)); }
      catch (err) { console.warn('  图片导出失败 ' + e.name + ': ' + err.message); }
    }
  }

  const counts = {};
  for (const n of msg.nodeChanges) counts[n.type] = (counts[n.type] || 0) + 1;
  fs.writeFileSync(path.join(outDir, 'report.md'), buildReport(file, decoded, entries, counts, meta));

  return {
    file,
    outDir,
    size: buf.length,
    zipEntries: entries.length,
    images: imgEntries.length,
    version: decoded.version,
    messageType: msg.type,
    nodes: msg.nodeChanges.length,
    blobs: (msg.blobs || []).length,
    counts,
    meta,
    elapsedMs: Date.now() - t0
  };
}

module.exports = {
  loadKiwi, kiwi, asBufferView,
  gk, hex, human, ensureDir,
  readZipEntries, extractEntry, decodeCanvas,
  buildOutline, buildScreens, buildReport,
  decodeToDir
};
