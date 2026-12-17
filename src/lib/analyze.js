/* ============================================================
 * gui/lib/analyze.js
 * ------------------------------------------------------------
 * 在解好的节点树上做「提炼」，不挑文件、不写死页面名：
 *
 *   设计标准  命名色板 / 高频色 / 文字颜色 / 字体规格 / 圆角 / 阴影 / 描边 / 变量
 *   组件      SYMBOL 清单 + 被实例化次数 + 内含文案 + 文件夹分组 + 变体
 *   页面      每个页面下的画板/截图，按 桌面/移动/组件 分类
 *   资源      每张图片的尺寸、体积、被谁引用（原图/缩略图）
 *
 * 产出是纯 JSON，图形界面直接渲染；导出时再拼成 Markdown。
 * ============================================================ */
'use strict';

const core = require('./fig-core');
const gk = core.gk;

/* ---------- 小工具 ---------- */
function noName(name) {
  return !name || /^(Rectangle|Rounded Rectangle|Frame|Ellipse|Vector|Group|Line|Image|Union|Subtract|Component|Boolean|Ellipse|Oval)\b/i.test(name.trim());
}
function colorKey(c) {
  return core.hex(c) + (c && c.a != null && c.a < 1 ? '@' + Math.round(c.a * 100) / 100 : '');
}
function paintColor(p) {
  if (!p) return null;
  if (p.type === 'SOLID' && p.color) return p.color;
  if (p.type && p.type.indexOf('GRADIENT') === 0 && p.stops && p.stops[0] && p.stops[0].color) return p.stops[0].color;
  return null;
}
function numPrefix(name) {
  const m = /^\s*(\d+)([.\-_\s]|$)/.exec(name || '');
  return m ? m[1].padStart(2, '0') : null;
}
function guessGroup(size, embedded) {
  const w = size ? size.x : 0, h = size ? size.y : 0;
  if (embedded) return w >= 1000 ? 'desktop' : (h > w ? 'mobile' : 'desktop');
  if (w >= 768) return 'desktop';
  if (h > w * 1.2) return 'mobile';
  if (w <= 160 && h <= 160) return 'component';
  return 'desktop';
}

/* ---------- 原型交互（播放模式用） ---------- */
function extractPrototype(doc) {
  const interactions = {};
  let total = 0;
  const targets = new Set();
  for (const n of (doc.msg && doc.msg.nodeChanges) || []) {
    const list = [];
    for (const it of n.prototypeInteractions || []) {
      if (it.isDeleted) continue;
      const event = (it.event && it.event.interactionType) || 'ON_CLICK';
      for (const a of it.actions || []) {
        const t = a.transitionNodeID;
        if (!t || t.sessionID == null || t.localID == null) continue;
        const target = t.sessionID + ':' + t.localID;
        list.push({
          event: event,
          nav: a.navigationType || 'NAVIGATE',
          target: target,
          transition: a.transitionType || 'INSTANT',
          easing: a.easingType || '',
          duration: Number(a.transitionDuration) || 0
        });
        targets.add(target);
      }
    }
    if (list.length) {
      interactions[gk(n.guid)] = list;
      total += list.length;
    }
  }
  const changes = (doc.msg && doc.msg.nodeChanges) || [];
  const starts = changes.filter(n => n.prototypeStartingPoint).map(n => ({
    id: gk(n.guid),
    name: n.name,
    flow: (n.prototypeStartingPoint && n.prototypeStartingPoint.name) || ''
  }));
  const devNode = changes.find(n => n.prototypeDevice && n.prototypeDevice.type);
  return {
    interactions: interactions,
    total: total,
    targets: Array.from(targets),
    starts: starts,
    device: devNode ? devNode.prototypeDevice : null
  };
}

/* ---------- 主体 ---------- */
function analyze(doc) {
  const nodes = doc.ordered;
  const childrenOf = n => core.childrenOf(doc, n);
  const prototype = extractPrototype(doc);

  /* ===== 1. 设计标准 ===== */
  const namedColors = new Map();   /* 名称 → Set(色值) */
  const colorUse = new Map();      /* 色值 → 次数 */
  const textColorUse = new Map();
  const radiusUse = new Map();
  const shadowUse = new Map();
  const strokeUse = new Map();
  const typeMap = new Map();
  const fontFamilies = new Map();

  for (const n of nodes) {
    const paints = (n.fillPaints || []).filter(p => p.visible !== false);
    /* 命名色板：100×100 左右的方块，名字像样，有纯色填充 */
    if ((n.type === 'ROUNDED_RECTANGLE' || n.type === 'ELLIPSE' || n.type === 'FRAME') && n.size) {
      const w = Math.round(n.size.x), h = Math.round(n.size.y);
      if (w >= 40 && w <= 160 && Math.abs(w - h) <= 2 && !noName(n.name)) {
        const solid = paints.find(p => p.type === 'SOLID' && p.color);
        if (solid) {
          if (!namedColors.has(n.name)) namedColors.set(n.name, new Set());
          namedColors.get(n.name).add(colorKey(solid.color));
        }
      }
    }
    /* 颜色使用频次 */
    for (const p of paints) {
      if (p.type === 'SOLID' && p.color) {
        const k = colorKey(p.color);
        colorUse.set(k, (colorUse.get(k) || 0) + 1);
      }
    }
    /* 文字颜色 */
    if (n.type === 'TEXT') {
      const p = paints.find(x => x.type === 'SOLID' && x.color);
      if (p) {
        const k = colorKey(p.color);
        textColorUse.set(k, (textColorUse.get(k) || 0) + 1);
      }
    }
    /* 圆角 */
    if (n.rectangleCornerRadii) {
      for (const r of n.rectangleCornerRadii) {
        if (r > 0) { const k = Math.round(r * 10) / 10; radiusUse.set(k, (radiusUse.get(k) || 0) + 1); }
      }
    } else if (n.cornerRadius > 0) {
      const k = Math.round(n.cornerRadius * 10) / 10;
      radiusUse.set(k, (radiusUse.get(k) || 0) + 1);
    }
    /* 阴影 */
    for (const e of (n.effects || [])) {
      if (e.visible === false) continue;
      if (e.type !== 'DROP_SHADOW' && e.type !== 'INNER_SHADOW') continue;
      const c = e.color || { r: 0, g: 0, b: 0, a: 0.25 };
      const k = e.type + '|' + Math.round(e.offset ? e.offset.x : 0) + ',' + Math.round(e.offset ? e.offset.y : 0) + '|' +
        Math.round(e.radius || 0) + '|' + Math.round(e.spread || 0) + '|' + colorKey(c);
      const cur = shadowUse.get(k) || { type: e.type, x: Math.round(e.offset ? e.offset.x : 0), y: Math.round(e.offset ? e.offset.y : 0), radius: Math.round(e.radius || 0), spread: Math.round(e.spread || 0), color: colorKey(c), count: 0 };
      cur.count++;
      shadowUse.set(k, cur);
    }
    /* 描边 */
    if (n.strokeWeight > 0) {
      const k = Math.round(n.strokeWeight * 10) / 10;
      strokeUse.set(k, (strokeUse.get(k) || 0) + 1);
    }
    /* 字体规格 */
    if (n.type === 'TEXT' && n.fontSize) {
      const fn = n.fontName || {};
      const lh = n.lineHeight || {};
      const ls = n.letterSpacing || {};
      const size = Math.round(n.fontSize * 10) / 10;
      let lineHeight = 'auto';
      if (lh.units === 'PERCENT') lineHeight = Math.round(lh.value) + '%';
      else if (lh.units === 'PIXELS') lineHeight = Math.round(lh.value * 10) / 10 + 'px';
      else if (lh.units === 'RAW') lineHeight = Math.round(lh.value * 100) + '%';
      let letterSpacing = '0';
      if (ls.value) letterSpacing = (Math.round(ls.value * 100) / 100) + (ls.units === 'PERCENT' ? '%' : 'px');
      const key = [fn.family || '?', fn.style || '?', size, lineHeight, letterSpacing].join('|');
      let item = typeMap.get(key);
      if (!item) {
        item = {
          family: fn.family || '(未知)',
          style: fn.style || 'Regular',
          size,
          lineHeight,
          letterSpacing,
          count: 0,
          sample: '',
          styleName: ''
        };
        typeMap.set(key, item);
      }
      item.count++;
      const txt = core.textOf(n).replace(/\s+/g, ' ').trim();
      if (!item.sample && txt) item.sample = txt.slice(0, 40);
      if (!item.styleName && n.name && n.name.indexOf('/') >= 0 && n.name.length < 40) item.styleName = n.name;
      fontFamilies.set(fn.family || '(未知)', (fontFamilies.get(fn.family || '(未知)') || 0) + 1);
    }
  }

  /* 变量 */
  const varSetNames = new Map();
  for (const n of nodes) {
    if (n.type === 'VARIABLE_SET') varSetNames.set(n.key || gk(n.guid), n.name);
  }
  const variables = [];
  for (const n of nodes) {
    if (n.type !== 'VARIABLE') continue;
    const entries = (n.variableDataValues && n.variableDataValues.entries) || [];
    const values = [];
    for (const e of entries) {
      const v = e.variableData && e.variableData.value;
      if (!v) continue;
      if (v.floatValue != null) values.push(v.floatValue);
      else if (v.stringValue != null) values.push(v.stringValue);
      else if (v.boolValue != null) values.push(v.boolValue);
      else if (v.colorValue) values.push(colorKey(v.colorValue));
      else values.push(JSON.stringify(v).slice(0, 60));
    }
    const setId = n.variableSetID && n.variableSetID.assetRef && n.variableSetID.assetRef.key;
    variables.push({
      name: n.name,
      type: n.variableResolvedType || '',
      set: varSetNames.get(setId) || '',
      values
    });
  }

  const tokens = {
    namedColors: [...namedColors.entries()].map(([name, set]) => ({ name, colors: [...set] })).sort((a, b) => a.name.localeCompare(b.name)),
    topColors: [...colorUse.entries()].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count).slice(0, 60),
    textColors: [...textColorUse.entries()].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count).slice(0, 30),
    typography: [...typeMap.values()].sort((a, b) => b.size - a.size || b.count - a.count),
    fontFamilies: [...fontFamilies.entries()].map(([family, count]) => ({ family, count })).sort((a, b) => b.count - a.count),
    radii: [...radiusUse.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count),
    shadows: [...shadowUse.values()].sort((a, b) => b.count - a.count),
    strokeWeights: [...strokeUse.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count),
    variables
  };

  /* ===== 2. 组件 ===== */
  const instancesOf = new Map(); /* symbolID → count */
  for (const n of nodes) {
    if (n.type === 'INSTANCE' && n.symbolData && n.symbolData.symbolID) {
      const k = gk(n.symbolData.symbolID);
      instancesOf.set(k, (instancesOf.get(k) || 0) + 1);
    }
  }
  const components = [];
  for (const n of nodes) {
    if (n.type !== 'SYMBOL' && n.type !== 'COMPONENT') continue;
    const texts = [];
    const stack = [n];
    let guard = 0;
    while (stack.length && guard++ < 3000) {
      const cur = stack.pop();
      const t = core.textOf(cur).trim();
      if (t) texts.push(t);
      for (const c of childrenOf(cur)) stack.push(c);
    }
    const nm = n.name || '';
    const folder = nm.indexOf('/') >= 0 ? nm.split('/')[0] : '(未分组)';
    components.push({
      id: gk(n.guid),
      name: nm,
      folder,
      size: n.size ? { w: Math.round(n.size.x), h: Math.round(n.size.y) } : null,
      uses: instancesOf.get(gk(n.guid)) || 0,
      texts: [...new Set(texts)].slice(0, 8),
      variant: nm.indexOf('=') >= 0,
      publishable: !!n.isSymbolPublishable
    });
  }
  components.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
  const componentFolders = [];
  const folderMap = new Map();
  for (const c of components) {
    const cur = folderMap.get(c.folder) || { name: c.folder, count: 0, uses: 0 };
    cur.count++; cur.uses += c.uses;
    folderMap.set(c.folder, cur);
  }
  for (const v of folderMap.values()) componentFolders.push(v);
  componentFolders.sort((a, b) => b.count - a.count);

  /* ===== 3. 页面 / 界面 ===== */
  const pages = [];
  for (const pg of doc.pages) {
    const frames = [];
    for (const c of childrenOf(pg)) {
      if (c.visible === false) continue;
      if (c.type === 'VARIABLE' || c.type === 'VARIABLE_SET' || c.type === 'TEXT') continue;
      const ip = core.imagePaintOf(c);
      const w = c.size ? c.size.x : 0, h = c.size ? c.size.y : 0;
      if (!w && !h) continue;
      frames.push({
        id: gk(c.guid),
        name: c.name || '',
        type: c.type,
        w: Math.round(w),
        h: Math.round(h),
        group: guessGroup(c.size, !!ip),
        kind: ip ? 'image' : 'render',
        image: ip ? ip.hash : null,
        num: numPrefix(c.name)
      });
    }
    frames.sort((a, b) => (a.num || '99').localeCompare(b.num || '99') || a.name.localeCompare(b.name));
    pages.push({ id: gk(pg.guid), name: pg.name || '(未命名页面)', frames });
  }

  /* ===== 4. 图片资源 ===== */
  const refs = new Map(); /* hash → [{nodeId,nodeName,nodeType,role}] */
  const addRef = (hash, ref) => {
    if (!hash) return;
    if (!refs.has(hash)) refs.set(hash, []);
    refs.get(hash).push(ref);
  };
  for (const n of nodes) {
    const pushPaint = (p, role, extra) => {
      if (!p || p.type !== 'IMAGE') return;
      if (p.image && p.image.hash) addRef(core.hashHex(p.image.hash), Object.assign({ nodeId: gk(n.guid), nodeName: n.name || '', nodeType: n.type, role: '原图' }, extra || {}));
      if (p.imageThumbnail && p.imageThumbnail.hash) addRef(core.hashHex(p.imageThumbnail.hash), Object.assign({ nodeId: gk(n.guid), nodeName: n.name || '', nodeType: n.type, role: '缩略图' }, extra || {}));
    };
    for (const p of (n.fillPaints || [])) pushPaint(p);
    for (const p of (n.strokePaints || [])) pushPaint(p);
    if (n.symbolData) {
      for (const ov of (n.symbolData.symbolOverrides || [])) {
        for (const p of (ov.fillPaints || [])) pushPaint(p, '覆盖', { instanceName: n.name || '' });
      }
    }
  }
  const assets = [];
  for (const [hash, info] of doc.images) {
    const r = refs.get(hash) || [];
    assets.push({
      hash,
      ext: info.ext,
      w: info.w,
      h: info.h,
      bytes: info.bytes,
      uses: r.length,
      refs: r.slice(0, 20)
    });
  }
  assets.sort((a, b) => b.bytes - a.bytes);

  /* ===== 5. 概览 ===== */
  const thumbSize = doc.meta && doc.meta.client_meta && doc.meta.client_meta.thumbnail_size;
  const bg = doc.meta && doc.meta.client_meta && doc.meta.client_meta.background_color;
  const info = {
    fileName: doc.fileName,
    fileSize: doc.fileSize,
    version: doc.version,
    exportedAt: (doc.meta && doc.meta.exported_at) || '',
    canvasBackground: bg ? colorKey(bg) : '',
    thumbnailSize: thumbSize || null,
    nodes: nodes.length,
    counts: doc.counts,
    pages: pages.length,
    frames: pages.reduce((s, p) => s + p.frames.length, 0),
    screenshots: pages.reduce((s, p) => s + p.frames.filter(f => f.kind === 'image').length, 0),
    components: components.length,
    componentInstances: [...instancesOf.values()].reduce((a, b) => a + b, 0),
    images: doc.images.size,
    colors: colorUse.size,
    textStyles: typeMap.size,
    variables: variables.length,
    prototypeInteractions: prototype.total,
    prototypeFlows: prototype.starts.length,
    hasThumbnail: !!doc.thumbnail
  };

  return { info, tokens, components, componentFolders, pages, assets, prototype };
}

/* ---------- 导出 Markdown ---------- */
function toMarkdown(doc, a) {
  const L = [];
  const i = a.info;
  L.push('# ' + i.fileName + ' —— 内容提炼');
  L.push('');
  L.push('| 项 | 值 |');
  L.push('| --- | --- |');
  L.push(`| 源文件 | \`${i.fileName}.fig\` |`);
  L.push(`| 文件大小 | ${(i.fileSize / 1048576).toFixed(1)} MB |`);
  L.push(`| fig-kiwi 版本 | ${i.version} |`);
  L.push(`| 节点数 | ${i.nodes} |`);
  L.push(`| 页面 | ${i.pages} |`);
  L.push(`| 画板/界面 | ${i.frames}（其中整页截图 ${i.screenshots}） |`);
  L.push(`| 组件 | ${i.components}（被实例化 ${i.componentInstances} 次） |`);
  L.push(`| 图片资源 | ${i.images} 张 |`);
  L.push(`| 颜色 | ${i.colors} 种 |`);
  L.push(`| 字体规格 | ${i.textStyles} 套 |`);
  L.push(`| 变量 | ${i.variables} 个 |`);
  L.push('');

  L.push('## 一、设计标准');
  L.push('');
  if (a.tokens.namedColors.length) {
    L.push('### 命名色板');
    L.push('');
    L.push('| 名称 | 色值 |');
    L.push('| --- | --- |');
    for (const c of a.tokens.namedColors) L.push(`| ${c.name} | ${c.colors.join(' / ')} |`);
    L.push('');
  }
  if (a.tokens.topColors.length) {
    L.push('### 高频颜色（按出现次数）');
    L.push('');
    L.push('| 颜色 | 出现次数 |');
    L.push('| --- | --- |');
    for (const c of a.tokens.topColors.slice(0, 30)) L.push(`| \`${c.color}\` | ${c.count} |`);
    L.push('');
  }
  if (a.tokens.typography.length) {
    L.push('### 字体规格');
    L.push('');
    L.push('| 字族 | 字重 | 字号 | 行高 | 字距 | 出现次数 | 示例 |');
    L.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const t of a.tokens.typography) L.push(`| ${t.family} | ${t.style} | ${t.size} | ${t.lineHeight} | ${t.letterSpacing} | ${t.count} | ${t.sample.replace(/\|/g, '\\|')} |`);
    L.push('');
  }
  if (a.tokens.radii.length) {
    L.push('### 圆角');
    L.push('');
    L.push('| 半径 | 出现次数 |');
    L.push('| --- | --- |');
    for (const r of a.tokens.radii) L.push(`| ${r.value}px | ${r.count} |`);
    L.push('');
  }
  if (a.tokens.shadows.length) {
    L.push('### 阴影');
    L.push('');
    L.push('| 类型 | 偏移 | 模糊 | 扩散 | 颜色 | 出现次数 |');
    L.push('| --- | --- | --- | --- | --- | --- |');
    for (const s of a.tokens.shadows) L.push(`| ${s.type === 'DROP_SHADOW' ? '外阴影' : '内阴影'} | ${s.x},${s.y} | ${s.radius} | ${s.spread} | ${s.color} | ${s.count} |`);
    L.push('');
  }
  if (a.tokens.variables.length) {
    L.push('### 变量');
    L.push('');
    L.push('| 名称 | 类型 | 集合 | 值 |');
    L.push('| --- | --- | --- | --- |');
    for (const v of a.tokens.variables) L.push(`| ${v.name} | ${v.type} | ${v.set} | ${v.values.join(' / ')} |`);
    L.push('');
  }

  L.push('## 二、组件清单');
  L.push('');
  L.push('| 组件 | 尺寸 | 被实例化 | 内含文案 |');
  L.push('| --- | --- | --- | --- |');
  for (const c of a.components) L.push(`| ${c.name} | ${c.size ? c.size.w + '×' + c.size.h : ''} | ${c.uses} | ${c.texts.join(' / ').replace(/\|/g, '\\|')} |`);
  L.push('');

  L.push('## 三、页面与界面');
  L.push('');
  for (const p of a.pages) {
    L.push(`### ${p.name}（${p.frames.length}）`);
    L.push('');
    L.push('| 名称 | 尺寸 | 类型 |');
    L.push('| --- | --- | --- |');
    for (const f of p.frames) L.push(`| ${f.name} | ${f.w}×${f.h} | ${f.kind === 'image' ? '整页截图' : '可渲染画板'} |`);
    L.push('');
  }

  L.push('## 四、图片资源');
  L.push('');
  L.push(`共 ${a.assets.length} 张，按体积排序。\`images/\` 下文件名为图片 SHA-1。`);
  L.push('');
  L.push('| 文件 | 尺寸 | 体积 | 被引用 | 使用节点 |');
  L.push('| --- | --- | --- | --- | --- |');
  for (const s of a.assets) {
    L.push(`| \`images/${s.hash}\` | ${s.w}×${s.h} | ${(s.bytes / 1024).toFixed(0)} KB | ${s.uses} | ${s.refs.slice(0, 3).map(r => r.nodeName || r.instanceName || '').join(' / ')} |`);
  }
  L.push('');
  return L.join('\n');
}

module.exports = { analyze, toMarkdown };
