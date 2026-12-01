/* ============================================================
 * gui/lib/svg-path.js
 * ------------------------------------------------------------
 * 把 VECTOR / BOOLEAN_OPERATION 节点里的矢量几何解成 SVG path。
 *
 * 依据（openfig-core 的格式文档，已在本机两个 .fig 上验证）：
 *
 *   fillGeometry[] / strokeGeometry[]：
 *     { windingRule, commandsBlob, styleID }
 *     commandsBlob 是 msg.blobs 的下标，解出来是命令流：
 *       0x01 moveTo   x,y            (f32 LE ×2)
 *       0x02 lineTo   x,y
 *       0x04 cubicTo  c1x,c1y,c2x,c2y,x,y  (f32 LE ×6)
 *       0x00 closePath
 *     坐标已经是「节点本地尺寸空间」，不用再缩放。
 *
 *   vectorData.vectorNetworkBlob（fillGeometry 缺失时的兜底）：
 *     header 12B: 顶点数/线段数/区域数
 *     顶点 12B: styleID(u32) x(f32) y(f32)
 *     线段 28B: word0(u32) startVertex(u32) tanStartX/Y(f32) endVertex(u32) tanEndX/Y(f32)
 *     区域: packed(u32) numLoops(u32) + 每环 segCount(u32) segIndex[] 
 *     坐标在 normalizedSize 空间，需要按 size/normalizedSize 缩放。
 * ============================================================ */
'use strict';

function toBuffer(bytes) {
  if (!bytes) return null;
  if (Buffer.isBuffer(bytes)) return bytes;
  if (bytes instanceof Uint8Array) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (typeof bytes === 'object') {
    /* kiwi 有时把 byte[] 解成 { 0: 1, 1: 2, ... } */
    const keys = Object.keys(bytes).filter(k => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b);
    if (!keys.length) return null;
    return Buffer.from(keys.map(k => bytes[k] & 255));
  }
  return null;
}

function blobOf(doc, index) {
  if (index == null) return null;
  const blobs = (doc.msg && doc.msg.blobs) || [];
  const b = blobs[index];
  return b ? toBuffer(b.bytes) : null;
}

const f = (n) => Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;

/* 命令流 → SVG d */
function commandsToPath(buf) {
  if (!buf || !buf.length) return null;
  let i = 0;
  let d = '';
  let guard = 0;
  try {
    while (i < buf.length) {
      if (guard++ > 200000) break;
      const cmd = buf[i++];
      if (cmd === 0x00) { d += 'Z'; continue; }
      if (cmd === 0x01) {
        const x = buf.readFloatLE(i), y = buf.readFloatLE(i + 4); i += 8;
        d += 'M' + f(x) + ' ' + f(y);
      } else if (cmd === 0x02) {
        const x = buf.readFloatLE(i), y = buf.readFloatLE(i + 4); i += 8;
        d += 'L' + f(x) + ' ' + f(y);
      } else if (cmd === 0x04) {
        const c1x = buf.readFloatLE(i), c1y = buf.readFloatLE(i + 4);
        const c2x = buf.readFloatLE(i + 8), c2y = buf.readFloatLE(i + 12);
        const x = buf.readFloatLE(i + 16), y = buf.readFloatLE(i + 20); i += 24;
        d += 'C' + f(c1x) + ' ' + f(c1y) + ' ' + f(c2x) + ' ' + f(c2y) + ' ' + f(x) + ' ' + f(y);
      } else {
        return null; /* 未知命令，放弃这条路径，别画歪 */
      }
    }
  } catch (e) {
    return null;
  }
  return d || null;
}

/* 矢量网络 → SVG d（多区域时拼多条子路径；坐标会按 sx/sy 缩放） */
function networkToPath(buf, sx, sy) {
  if (!buf || buf.length < 12) return null;
  sx = sx || 1; sy = sy || 1;
  try {
    let o = 0;
    const vertexCount = buf.readUInt32LE(o); o += 4;
    const segmentCount = buf.readUInt32LE(o); o += 4;
    const regionCount = buf.readUInt32LE(o); o += 4;
    if (vertexCount > 500000 || segmentCount > 1000000) return null;
    const vertices = [];
    for (let i = 0; i < vertexCount; i++) {
      o += 4; /* styleID */
      vertices.push({ x: buf.readFloatLE(o) * sx, y: buf.readFloatLE(o + 4) * sy }); o += 8;
    }
    const segments = [];
    for (let i = 0; i < segmentCount; i++) {
      o += 4; /* word0 */
      const startVertex = buf.readUInt32LE(o); o += 4;
      const tsx = buf.readFloatLE(o) * sx, tsy = buf.readFloatLE(o + 4) * sy; o += 8;
      const endVertex = buf.readUInt32LE(o); o += 4;
      const tex = buf.readFloatLE(o) * sx, tey = buf.readFloatLE(o + 4) * sy; o += 8;
      segments.push({ startVertex, endVertex, tsx, tsy, tex, tey });
    }
    const loops = [];
    for (let r = 0; r < regionCount; r++) {
      o += 4; /* packed: windingRule + styleID */
      const numLoops = buf.readUInt32LE(o); o += 4;
      for (let l = 0; l < numLoops; l++) {
        const n = buf.readUInt32LE(o); o += 4;
        const loop = [];
        for (let k = 0; k < n; k++) { loop.push(buf.readUInt32LE(o)); o += 4; }
        loops.push(loop);
      }
    }
    let d = '';
    for (const loop of loops) {
      if (!loop.length) continue;
      const first = segments[loop[0]];
      if (!first) continue;
      const v0 = vertices[first.startVertex];
      if (!v0) continue;
      d += 'M' + f(v0.x) + ' ' + f(v0.y);
      for (const si of loop) {
        const seg = segments[si];
        if (!seg) continue;
        const a = vertices[seg.startVertex], b = vertices[seg.endVertex];
        if (!a || !b) continue;
        const straight = seg.tsx === 0 && seg.tsy === 0 && seg.tex === 0 && seg.tey === 0;
        if (straight) d += 'L' + f(b.x) + ' ' + f(b.y);
        else d += 'C' + f(a.x + seg.tsx) + ' ' + f(a.y + seg.tsy) + ' ' + f(b.x + seg.tex) + ' ' + f(b.y + seg.tey) + ' ' + f(b.x) + ' ' + f(b.y);
      }
      d += 'Z';
    }
    return d || null;
  } catch (e) {
    return null;
  }
}

/* 取 blob 并缓存（同一 blob 可能被多个节点引用） */
function cachedPath(doc, index, kind, sx, sy) {
  if (!doc.__pathCache) doc.__pathCache = new Map();
  const key = kind + ':' + index + ':' + (sx || 1) + ':' + (sy || 1);
  if (doc.__pathCache.has(key)) return doc.__pathCache.get(key);
  const buf = blobOf(doc, index);
  const d = kind === 'network' ? networkToPath(buf, sx, sy) : commandsToPath(buf);
  doc.__pathCache.set(key, d);
  return d;
}

/* 解析样式覆盖表里某条路径的填充 */
function paintsForStyle(node, styleID) {
  if (!styleID) return node.fillPaints || [];
  const table = (node.vectorData && node.vectorData.styleOverrideTable) || [];
  const entry = table[styleID - 1];
  if (entry && entry.fillPaints) return entry.fillPaints;
  return node.fillPaints || [];
}
function strokePaintsForStyle(node, styleID) {
  if (!styleID) return node.strokePaints || [];
  const table = (node.vectorData && node.vectorData.styleOverrideTable) || [];
  const entry = table[styleID - 1];
  if (entry && entry.strokePaints) return entry.strokePaints;
  return node.strokePaints || [];
}

/**
 * 解出一个矢量节点可渲染的路径。
 * 返回 { fill: [{d, fillRule, paints}], stroke: [{d, paints}] }
 */
function vectorPaths(doc, node) {
  const out = { fill: [], stroke: [] };
  const scaleX = (node.vectorData && node.vectorData.normalizedSize && node.vectorData.normalizedSize.x > 0 && node.size)
    ? node.size.x / node.vectorData.normalizedSize.x : 1;
  const scaleY = (node.vectorData && node.vectorData.normalizedSize && node.vectorData.normalizedSize.y > 0 && node.size)
    ? node.size.y / node.vectorData.normalizedSize.y : 1;

  const addGeometry = (list, target, paintFn) => {
    for (const g of (list || [])) {
      let d = cachedPath(doc, g.commandsBlob, 'commands');
      if (!d && node.vectorData && node.vectorData.vectorNetworkBlob != null) {
        d = cachedPath(doc, node.vectorData.vectorNetworkBlob, 'network', scaleX, scaleY);
      }
      if (!d) continue;
      target.push({
        d,
        fillRule: g.windingRule === 'ODD' ? 'evenodd' : 'nonzero',
        paints: paintFn(node, g.styleID),
        styleID: g.styleID || 0
      });
    }
  };

  addGeometry(node.fillGeometry, out.fill, paintsForStyle);
  addGeometry(node.strokeGeometry, out.stroke, strokePaintsForStyle);

  /* 只有 vectorNetworkBlob 的节点（没有现成几何）也尽量画出来 */
  if (!out.fill.length && !out.stroke.length && node.vectorData && node.vectorData.vectorNetworkBlob != null) {
    const d = cachedPath(doc, node.vectorData.vectorNetworkBlob, 'network', scaleX, scaleY);
    if (d) out.fill.push({ d, fillRule: 'nonzero', paints: node.fillPaints || [], styleID: 0 });
  }
  return out;
}

module.exports = { vectorPaths, commandsToPath, networkToPath, blobOf, toBuffer };
