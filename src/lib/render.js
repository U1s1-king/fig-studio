/* ============================================================
 * gui/lib/render.js
 * ------------------------------------------------------------
 * 把解出来的节点树「近似渲染」成 HTML + CSS（服务端生成，浏览器里看）。
 *
 * 为什么不用 Figma 官方渲染：.fig 本地文件没有渲染器，官方也不给离线导出。
 * 这里按节点自己的属性还原：
 *   坐标/旋转    transform 2×3 矩阵逐层嵌套
 *   填充        纯色 / 线性·径向·角度渐变 / 图片（含 scaleMode）
 *   描边        宽度 + 颜色 + 内外对齐（近似）
 *   圆角        cornerRadius / rectangleCornerRadii
 *   阴影        DROP_SHADOW / INNER_SHADOW / 图层模糊
 *   文字        字族/字重/字号/行高/字距/对齐/大小写/下划线
 *   图标        VECTOR / BOOLEAN_OPERATION 的 fillGeometry → SVG path
 *   组件        INSTANCE 按 symbolID 找到 SYMBOL 展开，并套用文字/图片覆盖
 *
 * 已知取舍：字体用系统字体近似、遮罩与混合模式不强求、描边对齐为近似。
 * ============================================================ */
'use strict';

const core = require('./fig-core');
const { vectorPaths } = require('./svg-path');

const IDENT = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };

/* 常见设计字体 → 系统字体栈（用户机器上不一定有原字体） */
const FONT_MAP = {
  'SF Pro Text': '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'SF Pro Display': '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'SF Pro': '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'Inter': 'Inter, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'Avenir Next': '"Avenir Next", Avenir, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'Rubik': 'Rubik, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'Roboto': 'Roboto, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  'Helvetica Neue': '"Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif',
  'Helvetica': 'Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif',
  'Arial': 'Arial, "PingFang SC", "Microsoft YaHei", sans-serif'
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function n3(v) { return Math.round((v == null ? 0 : v) * 1000) / 1000; }
function cssColor(c, a) { return core.cssColor(c, a); }

function fontStack(fontName) {
  const family = (fontName && fontName.family) || '';
  if (!family) return "'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
  const safe = family.replace(/['"]/g, '');
  const mapped = FONT_MAP[family];
  /* 注意：结果会写进 style="..." 属性里，必须用单引号，否则双引号会提前闭合属性、丢掉后面所有文字样式 */
  const stack = mapped ? "'" + safe + "', " + mapped : "'" + safe + "', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
  return stack.replace(/"/g, "'");
}
const WEIGHTS = [
  [/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300],
  [/medium/i, 500], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|ultra ?bold/i, 800],
  [/black|heavy/i, 900], [/bold/i, 700]
];
function fontWeight(node) {
  const style = (node.fontName && node.fontName.style) || '';
  if (/italic|oblique/i.test(style) === false) { /* 仅用于权重 */ }
  for (const [re, w] of WEIGHTS) if (re.test(style)) return w;
  return 400;
}
function isItalic(node) {
  const style = (node.fontName && node.fontName.style) || '';
  return /italic|oblique/i.test(style) ? 'italic' : 'normal';
}

function lineHeightPx(node, fontSize) {
  const lh = node.lineHeight;
  if (!lh) return Math.round(fontSize * 1.25 * 100) / 100;
  if (lh.units === 'PERCENT') return Math.round(fontSize * (lh.value / 100) * 100) / 100;
  if (lh.units === 'PIXELS') return lh.value;
  if (lh.units === 'RAW') return Math.round(fontSize * lh.value * 100) / 100;
  return Math.round(fontSize * 1.25 * 100) / 100;
}
function letterSpacingPx(node, fontSize) {
  const ls = node.letterSpacing;
  if (!ls) return 0;
  if (ls.units === 'PERCENT') return Math.round(fontSize * (ls.value / 100) * 100) / 100;
  return ls.value || 0;
}

/* 渐变 → CSS */
function gradientCss(p) {
  const paintAlpha = p.opacity == null ? 1 : p.opacity;
  const stops = (p.stops || []).map(s => cssColor(s.color, (s.color.a == null ? 1 : s.color.a) * paintAlpha) + ' ' + n3((s.position == null ? 0 : s.position) * 100) + '%');
  if (!stops.length) return 'transparent';
  const t = p.transform || IDENT;
  if (p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_ANGULAR' || p.type === 'GRADIENT_RADIAL') {
    const dx = t.m00, dy = t.m10;
    const cssAngle = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
    if (p.type === 'GRADIENT_ANGULAR') {
      const cx = ((t.m01 * 0.5 + t.m02) * 100), cy = ((t.m11 * 0.5 + t.m12) * 100);
      return 'conic-gradient(from ' + n3(cssAngle) + 'deg at ' + n3(cx) + '% ' + n3(cy) + '%, ' + stops.join(',') + ')';
    }
    if (p.type === 'GRADIENT_RADIAL') {
      const cx = ((t.m00 * 0.5 + t.m01 * 0.5 + t.m02) * 100);
      const cy = ((t.m10 * 0.5 + t.m11 * 0.5 + t.m12) * 100);
      return 'radial-gradient(circle at ' + n3(cx) + '% ' + n3(cy) + '%, ' + stops.join(',') + ')';
    }
    return 'linear-gradient(' + n3(cssAngle) + 'deg, ' + stops.join(',') + ')';
  }
  const first = (p.stops && p.stops[0] && p.stops[0].color);
  return first ? cssColor(first) : 'transparent';
}

/* 图层填充 → background 简写（CSS 里先写的叠在上面） */
function backgroundCss(node, imgUrl) {
  const paints = (node.fillPaints && node.fillPaints.length ? node.fillPaints : node.backgroundPaints) || [];
  const layers = [];
  for (const p of paints) {
    if (p.visible === false) continue;
    const op = p.opacity == null ? 1 : p.opacity;
    if (p.type === 'SOLID' && p.color) {
      const c = cssColor(p.color, (p.color.a == null ? 1 : p.color.a) * op);
      layers.push('linear-gradient(' + c + ',' + c + ')');
    } else if (p.type === 'IMAGE' && p.image && p.image.hash) {
      const hash = core.hashHex(p.image.hash);
      if (!hash) continue;
      const scaleMode = p.imageScaleMode || 'FILL';
      let size = 'auto', repeat = 'no-repeat';
      if (scaleMode === 'STRETCH') size = '100% 100%';
      else if (scaleMode === 'FILL' || scaleMode === 'CROP') size = 'cover';
      else if (scaleMode === 'FIT') size = 'contain';
      else if (scaleMode === 'TILE') { size = 'auto'; repeat = 'repeat'; }
      layers.push('url(\'' + imgUrl(hash) + '\') center/' + size + ' ' + repeat);
    } else if (p.type && p.type.indexOf('GRADIENT') === 0) {
      layers.push(gradientCss(p));
    }
  }
  return layers.length ? layers.join(',') : null;
}

function cornerRadiusCss(node) {
  if (node.rectangleCornerRadii && node.rectangleCornerRadii.length === 4) {
    const r = node.rectangleCornerRadii.map(v => n3(v) + 'px');
    return r.join(' ');
  }
  if (node.cornerRadius != null) return n3(node.cornerRadius) + 'px';
  return null;
}

function strokeCss(node) {
  const w = node.strokeWeight || 0;
  if (!w) return null;
  const p = core.firstVisiblePaint(node.strokePaints);
  if (!p) return null;
  let color = null;
  if (p.type === 'SOLID' && p.color) color = cssColor(p.color, ((p.color.a == null ? 1 : p.color.a)) * (p.opacity == null ? 1 : p.opacity));
  else if (p.type && p.type.indexOf('GRADIENT') === 0) color = (p.stops && p.stops[0] && p.stops[0].color ? cssColor(p.stops[0].color) : '#888');
  if (!color) return null;
  return { width: w, color, align: node.strokeAlign || 'INSIDE' };
}

function shadowCss(node) {
  const out = [];
  let filter = null;
  for (const e of (node.effects || [])) {
    if (e.visible === false) continue;
    if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW') {
      const c = e.color || { r: 0, g: 0, b: 0, a: 0.25 };
      const x = e.offset ? e.offset.x : 0, y = e.offset ? e.offset.y : 0;
      const blur = (e.radius || 0) / 2;
      const spread = e.spread || 0;
      out.push((e.type === 'INNER_SHADOW' ? 'inset ' : '') + n3(x) + 'px ' + n3(y) + 'px ' + n3(blur) + 'px ' + n3(spread) + 'px ' + cssColor(c));
    } else if (e.type === 'LAYER_BLUR' || e.type === 'BACKGROUND_BLUR') {
      filter = filter || [];
      filter.push('blur(' + n3((e.radius || 0) / 2) + 'px)');
    }
  }
  return { shadows: out.length ? out.join(',') : null, filter: filter ? filter.join(' ') : null };
}

/* ---------- 节点绘制 ---------- */
function nodeStyle(node, ctx, isText, opt) {
  opt = opt || {};
  const st = [];
  st.push('position:absolute');
  st.push('left:0');
  st.push('top:0');
  const w = node.size ? Math.max(0, node.size.x) : 0;
  const h = node.size ? Math.max(0, node.size.y) : 0;
  /* 文本自动尺寸：WIDTH_AND_HEIGHT 不约束宽高；HEIGHT 只约束宽度、高度随内容 */
  const textAuto = isText ? node.textAutoResize : null;
  const skipW = textAuto === 'WIDTH_AND_HEIGHT';
  const skipH = textAuto === 'WIDTH_AND_HEIGHT' || textAuto === 'HEIGHT';
  if (!skipW && (!isText || w)) st.push('width:' + n3(w) + 'px');
  if (!skipH && (!isText || h)) st.push('height:' + n3(h) + 'px');
  const t = node.transform || IDENT;
  if (t.m00 !== 1 || t.m01 !== 0 || t.m02 !== 0 || t.m10 !== 0 || t.m11 !== 1 || t.m12 !== 0) {
    st.push('transform:matrix(' + [t.m00, t.m10, t.m01, t.m11, t.m02, t.m12].map(n3).join(',') + ')');
    st.push('transform-origin:0 0');
  }
  const op = node.opacity == null ? 1 : node.opacity;
  if (op < 1) st.push('opacity:' + n3(op));
  const radius = cornerRadiusCss(node);
  if (radius) st.push('border-radius:' + radius);
  if (!isText && !opt.skipBg) {
    const bg = backgroundCss(node, ctx.imgUrl);
    if (bg) st.push('background:' + bg);
  }
  const stroke = opt.skipStroke ? null : strokeCss(node);
  if (stroke) {
    if (stroke.align === 'OUTSIDE') st.push('outline:' + n3(stroke.width) + 'px solid ' + stroke.color);
    else st.push('border:' + n3(stroke.width) + 'px solid ' + stroke.color);
    st.push('box-sizing:border-box');
  }
  const sh = shadowCss(node);
  if (sh.shadows) st.push('box-shadow:' + sh.shadows);
  if (sh.filter) st.push('filter:' + sh.filter);
  if (node.blendMode && node.blendMode !== 'NORMAL' && node.blendMode !== 'PASS_THROUGH') {
    st.push('mix-blend-mode:' + node.blendMode.toLowerCase());
  }
  return st.join(';');
}

function clipFor(node, ctx) {
  /* Figma 的 Frame 默认裁剪内容；GROUP/矢量等不裁剪 */
  if (ctx.noClip) return false;
  return node.type === 'FRAME' || node.type === 'SYMBOL' || node.type === 'COMPONENT_SET';
}

function renderText(node, ctx) {
  const chars = core.textOf(node);
  if (!chars) return '';
  const fontSize = node.fontSize || 14;
  const lh = lineHeightPx(node, fontSize);
  const st = [nodeStyle(node, ctx, true)];
  st.push('font-family:' + fontStack(node.fontName));
  st.push('font-size:' + n3(fontSize) + 'px');
  st.push('line-height:' + n3(lh) + 'px');
  st.push('font-weight:' + fontWeight(node));
  const fsStyle = isItalic(node);
  if (fsStyle !== 'normal') st.push('font-style:' + fsStyle);
  const ls = letterSpacingPx(node, fontSize);
  if (ls) st.push('letter-spacing:' + n3(ls) + 'px');
  const paint = core.firstVisiblePaint(node.fillPaints);
  let color = '#111111';
  if (paint) {
    if (paint.type === 'SOLID' && paint.color) color = cssColor(paint.color, ((paint.color.a == null ? 1 : paint.color.a)) * (paint.opacity == null ? 1 : paint.opacity));
    else if (paint.stops && paint.stops[0] && paint.stops[0].color) color = cssColor(paint.stops[0].color);
  }
  st.push('color:' + color);
  const align = node.textAlignHorizontal;
  st.push('text-align:' + (align === 'CENTER' ? 'center' : align === 'RIGHT' ? 'right' : align === 'JUSTIFIED' ? 'justify' : 'left'));
  const valign = node.textAlignVertical;
  if (valign === 'CENTER') { st.push('display:flex'); st.push('flex-direction:column'); st.push('justify-content:center'); }
  else if (valign === 'BOTTOM') { st.push('display:flex'); st.push('flex-direction:column'); st.push('justify-content:flex-end'); }
  if (node.textCase === 'UPPER') st.push('text-transform:uppercase');
  else if (node.textCase === 'LOWER') st.push('text-transform:lowercase');
  else if (node.textCase === 'TITLE') st.push('text-transform:capitalize');
  if (node.textDecoration === 'UNDERLINE') st.push('text-decoration:underline');
  else if (node.textDecoration === 'STRIKETHROUGH') st.push('text-decoration:line-through');
  /* 文本换行策略：
     - WIDTH_AND_HEIGHT：宽度自适应，不折行
     - 单行文本（没有显式换行、盒子高度约一行）：不折行，避免后备字体略宽导致意外折行 + 行高重叠
     - 其余：按固定宽度折行（保留显式换行） */
  const explicitLines = (node.textData && Array.isArray(node.textData.lines) && node.textData.lines.length) || (chars.split('\n').length);
  const boxH = node.size ? node.size.y : 0;
  const singleLine = explicitLines <= 1 && (!boxH || boxH <= lh * 1.6 + 2);
  if (node.textAutoResize === 'WIDTH_AND_HEIGHT' || singleLine) {
    st.push('white-space:pre');
  } else {
    st.push('white-space:pre-wrap');
    st.push('overflow-wrap:break-word');
  }
  st.push('overflow:visible');
  const html = esc(chars);
  return '<div class="fn" data-id="' + ctx.id + '" style="' + st.join(';') + '">' + html + '</div>';
}

function svgPaths(node, ctx) {
  const paths = vectorPaths(ctx.doc, node);
  if (!paths.fill.length && !paths.stroke.length) return '';
  const w = node.size ? node.size.x : 0;
  const h = node.size ? node.size.y : 0;
  /* 矢量图标允许用渐变的第一个颜色兜底；矩形/画板类节点不行——
     它们的渐变已经画在 CSS background 上，再画一条实色 path 会把下面的内容盖住
     （比如首页大图上盖一层深色渐变遮罩，实色 path 会让整块变成纯黑）。 */
  const allowGradientFallback = node.type === 'VECTOR' || node.type === 'BOOLEAN_OPERATION';
  let inner = '';
  for (const p of paths.fill) {
    const paint = core.firstVisiblePaint(p.paints);
    /* 图片填充交给 CSS 的 background-image，这里不要再盖一层 */
    if (!paint || paint.type === 'IMAGE') continue;
    let fill = null;
    if (paint.type === 'SOLID' && paint.color) fill = cssColor(paint.color, ((paint.color.a == null ? 1 : paint.color.a)) * (paint.opacity == null ? 1 : paint.opacity));
    else if (allowGradientFallback && paint.stops && paint.stops[0] && paint.stops[0].color) fill = cssColor(paint.stops[0].color);
    if (!fill) continue;
    inner += '<path d="' + p.d + '" fill="' + fill + '" fill-rule="' + p.fillRule + '"></path>';
  }
  for (const p of paths.stroke) {
    const paint = core.firstVisiblePaint(p.paints);
    if (!paint || paint.type === 'IMAGE') continue;
    const color = paint.color ? cssColor(paint.color) : (paint.stops && paint.stops[0] && paint.stops[0].color ? cssColor(paint.stops[0].color) : null);
    if (!color) continue;
    inner += '<path d="' + p.d + '" fill="' + color + '" fill-rule="' + p.fillRule + '"></path>';
  }
  if (!inner) return '';
  return '<svg class="fn-vec" width="' + n3(w) + '" height="' + n3(h) + '" viewBox="0 0 ' + n3(w) + ' ' + n3(h) +
    '" style="position:absolute;left:0;top:0;overflow:visible;pointer-events:none" xmlns="http://www.w3.org/2000/svg">' + inner + '</svg>';
}

function renderLine(node, ctx) {
  const w = node.size ? node.size.x : 0;
  const h = node.size ? node.size.y : 0;
  const paint = core.firstVisiblePaint(node.strokePaints);
  const color = paint && paint.color ? cssColor(paint.color) : '#888888';
  const sw = node.strokeWeight || 1;
  return '<svg width="' + n3(w || 1) + '" height="' + n3(h || 1) + '" style="position:absolute;left:0;top:0;overflow:visible" xmlns="http://www.w3.org/2000/svg">' +
    '<line x1="0" y1="0" x2="' + n3(w) + '" y2="' + n3(h) + '" stroke="' + color + '" stroke-width="' + n3(sw) + '"/></svg>';
}

function applyOverride(node, ov) {
  if (!ov) return node;
  const merged = Object.assign({}, node);
  const fields = ['fillPaints', 'strokePaints', 'strokeWeight', 'strokeAlign', 'strokeJoin', 'size', 'transform',
    'visible', 'opacity', 'cornerRadius', 'rectangleCornerRadii', 'effects', 'fontSize', 'fontName', 'lineHeight',
    'letterSpacing', 'textAlignHorizontal', 'textAlignVertical', 'textCase', 'textDecoration', 'imageScaleMode',
    'characters', 'textData', 'blendMode', 'textAutoResize', 'styleIdForFill', 'styleIdForStroke', 'styleIdForText'];
  for (const k of fields) if (ov[k] !== undefined) merged[k] = ov[k];
  if (ov.textData && ov.textData.characters != null) {
    merged.textData = ov.textData;
    if (ov.characters === undefined) merged.characters = undefined;
  }
  return merged;
}

function createRenderer(doc, opts) {
  opts = opts || {};
  const imgUrl = opts.imgUrl || (hash => 'images/' + hash);
  const nodeById = doc.byId;
  const stats = { elements: 0 };

  /* 解析共享样式引用（styleIdForFill / Stroke / Text）：
     .fig 里颜色样式是 styleType=FILL 的节点，节点/实例覆盖用 assetRef.key 引用它们 */
  function withStyles(node) {
    if (!node) return node;
    const needFill = node.styleIdForFill, needStroke = node.styleIdForStroke, needText = node.styleIdForText;
    if (!needFill && !needStroke && !needText) return node;
    const out = Object.assign({}, node);
    if (needFill) {
      const st = core.styleNodeOf(doc, needFill);
      if (st && st.fillPaints && st.fillPaints.length) out.fillPaints = st.fillPaints;
    }
    if (needStroke) {
      const st = core.styleNodeOf(doc, needStroke);
      if (st) {
        if (st.strokePaints && st.strokePaints.length) out.strokePaints = st.strokePaints;
        if (st.strokeWeight != null) out.strokeWeight = st.strokeWeight;
        if (st.strokeAlign != null) out.strokeAlign = st.strokeAlign;
      }
    }
    if (needText) {
      const st = core.styleNodeOf(doc, needText);
      if (st) {
        for (const k of ['fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration', 'textAlignHorizontal', 'textAlignVertical']) {
          if (st[k] !== undefined && out[k] === undefined) out[k] = st[k];
        }
      }
    }
    return out;
  }

  function keyOf(node) {
    return node.overrideKey ? core.gk(node.overrideKey) : core.gk(node.guid);
  }

  /* 覆盖层查找：layers 从外到内，外层实例的覆盖优先于内层组件默认值 */
  function lookupOverride(layers, path) {
    /* 同一路径可能有多层覆盖（外层实例 + 内层实例），逐层合并、内层优先 */
    let merged = null;
    for (const layer of layers) {
      const rel = path.slice(layer.base.length);
      if (rel.length < 1) continue;
      const ov = layer.map.get(rel.join('>'));
      if (ov) merged = merged ? Object.assign({}, merged, ov) : Object.assign({}, ov);
    }
    return merged;
  }

  function childCtx(ctx, node) {
    const inInstance = !!ctx.inInstance;
    const path = inInstance ? ctx.path.concat([keyOf(node)]) : [];
    const ov = inInstance ? lookupOverride(ctx.layers, path) : null;
    const merged = applyOverride(node, ov);
    return Object.assign({}, ctx, {
      path,
      inInstance,
      depth: ctx.depth + 1,
      id: core.gk(node.guid),
      safe: merged
    });
  }

  function nodeCtx(ctx, node) {
    return {
      doc,
      imgUrl,
      inInstance: !!ctx.inInstance,
      path: ctx.path,
      layers: ctx.layers || [],
      symbolStack: ctx.symbolStack || [],
      depth: ctx.depth || 0,
      id: core.gk(node.guid),
      safe: node
    };
  }

  function renderInstance(inst, ctx) {
    const sd = inst.symbolData;
    if (!sd || !sd.symbolID) return '';
    const sym = withStyles(nodeById.get(core.gk(sd.symbolID)));
    if (!sym) return '';
    const symId = core.gk(sym.guid);
    if (ctx.symbolStack.indexOf(symId) >= 0) return '';

    /* 当前实例自带的覆盖（相对本组件根） */
    const ownMap = new Map();
    for (const ov of (sd.symbolOverrides || [])) {
      const guids = ov.guidPath && ov.guidPath.guids;
      if (!guids || !guids.length) continue;
      ownMap.set(guids.map(g => core.gk(g)).join('>'), ov);
    }
    const base = ctx.inInstance ? ctx.path : [];
    const layers = (ctx.layers || []).concat([{ map: ownMap, base }]);

    const iw = inst.size ? inst.size.x : (sym.size ? sym.size.x : 0);
    const ih = inst.size ? inst.size.y : (sym.size ? sym.size.y : 0);
    const sw = sym.size ? sym.size.x : iw, sh = sym.size ? sym.size.y : ih;
    const sx = sw ? iw / sw : 1;
    const sy = sh ? ih / sh : 1;

    const st = nodeStyle(inst, ctx, false);
    const symCtx = Object.assign({}, ctx, {
      inInstance: true,
      path: base,
      layers,
      symbolStack: ctx.symbolStack.concat([symId]),
      depth: ctx.depth + 1
    });

    let body = '';
    const symGeom = (sym.fillGeometry && sym.fillGeometry.length) || (sym.strokeGeometry && sym.strokeGeometry.length) ||
      (sym.vectorData && sym.vectorData.vectorNetworkBlob != null);
    /* 组件根自身的背景/几何按实例尺寸缩放 */
    const symStyle = nodeStyle(Object.assign({}, sym, { transform: IDENT }), symCtx, false)
      .replace(/^position:absolute;left:0;top:0;/, '');
    const scaled = Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6;
    body += '<div class="fn" style="position:absolute;left:0;top:0;width:' + n3(sw) + 'px;height:' + n3(sh) + 'px;' +
      (scaled ? 'transform:scale(' + n3(sx) + ',' + n3(sy) + ');transform-origin:0 0;' : '') + symStyle +
      (symGeom && clipFor(sym, symCtx) ? ';overflow:hidden' : '') + '">' + (symGeom ? svgPaths(sym, symCtx) : '') + '</div>';
    for (const child of core.childrenOf(doc, sym)) {
      /* 实例被改过尺寸时，子节点按 constraints 调整（STRETCH 拉伸、CENTER 居中、SCALE 缩放）；
         文字不会被整体横向拉长 */
      const adjusted = adjustChild(child, iw, ih, sw, sh);
      const cctx = childCtx(symCtx, adjusted);
      body += renderNode(cctx.safe, cctx);
    }

    return '<div class="fn" data-id="' + ctx.id + '" style="' + st + ';overflow:hidden">' + body + '</div>';
  }

  function adjustChild(child, iw, ih, sw, sh) {
    const tx = child.transform || IDENT;
    const sx = sw ? iw / sw : 1, sy = sh ? ih / sh : 1;
    const dx = iw - sw, dy = ih - sh;
    const w = child.size ? child.size.x : 0, h = child.size ? child.size.y : 0;
    const hc = child.horizontalConstraint || 'LEFT';
    const vc = child.verticalConstraint || 'TOP';
    let x = tx.m02, y = tx.m12, nw = w, nh = h;
    let m00 = tx.m00, m01 = tx.m01, m10 = tx.m10, m11 = tx.m11;
    if (hc === 'STRETCH' || hc === 'LEFT_RIGHT') nw = Math.max(0, w + dx);
    else if (hc === 'RIGHT') x += dx;
    else if (hc === 'CENTER') x += dx / 2;
    else if (hc === 'SCALE') { x *= sx; nw = Math.max(0, w * sx); m00 *= sx; m01 *= sx; }
    if (vc === 'STRETCH' || vc === 'TOP_BOTTOM') nh = Math.max(0, h + dy);
    else if (vc === 'BOTTOM') y += dy;
    else if (vc === 'CENTER') y += dy / 2;
    else if (vc === 'SCALE') { y *= sy; nh = Math.max(0, h * sy); m10 *= sy; m11 *= sy; }
    if (x === tx.m02 && y === tx.m12 && nw === w && nh === h && m00 === tx.m00 && m01 === tx.m01 && m10 === tx.m10 && m11 === tx.m11) return child;
    return Object.assign({}, child, { size: { x: nw, y: nh }, transform: { m00, m01, m02: x, m10, m11, m12: y } });
  }

  function renderNode(node, ctx) {
    if (!node) return '';
    if (ctx.depth > 26) return '';
    const merged = withStyles(ctx.safe || node);
    if (merged.visible === false) return '';
    if (merged.opacity === 0) return '';
    const type = merged.type;
    if (type === 'VARIABLE' || type === 'VARIABLE_SET') return '';
    stats.elements++;

    if (type === 'INSTANCE') return renderInstance(merged, ctx);

    const size = merged.size || { x: 0, y: 0 };
    const w = size.x || 0, h = size.y || 0;

    if (type === 'TEXT') return renderText(merged, ctx);

    /* 矢量节点的颜色属于 path，不属于外层盒子的背景/描边 */
    const isVector = type === 'VECTOR' || type === 'BOOLEAN_OPERATION';
    const geomPaintIsImage = isVector && (merged.fillPaints || []).some(p => p.visible !== false && p.type === 'IMAGE');
    const st = nodeStyle(merged, ctx, false, { skipBg: isVector && !geomPaintIsImage, skipStroke: isVector });
    const clip = clipFor(merged, ctx);
    const open = '<div class="fn" data-id="' + ctx.id + '" style="' + st + (clip ? ';overflow:hidden' : '') + '">';
    const close = '</div>';

    const hasGeom = (merged.fillGeometry && merged.fillGeometry.length) || (merged.strokeGeometry && merged.strokeGeometry.length) ||
      (merged.vectorData && merged.vectorData.vectorNetworkBlob != null);
    if (type === 'VECTOR' || type === 'BOOLEAN_OPERATION' || (hasGeom && type !== 'FRAME' && type !== 'SYMBOL')) {
      const svg = svgPaths(merged, ctx);
      if (svg) return '<div class="fn" data-id="' + ctx.id + '" style="' + st + '">' + svg + '</div>';
    }

    if (type === 'LINE') {
      return '<div class="fn" data-id="' + ctx.id + '" style="' + st + '">' + renderLine(merged, ctx) + '</div>';
    }

    let inner = '';
    if ((type === 'SYMBOL' || type === 'FRAME') && hasGeom) inner += svgPaths(merged, ctx);

    for (const child of core.childrenOf(doc, merged)) {
      const cctx = childCtx(ctx, child);
      inner += renderNode(cctx.safe, cctx);
    }

    if (type === 'ELLIPSE') {
      return '<div class="fn" data-id="' + ctx.id + '" style="' + st + ';border-radius:50%">' + inner + '</div>';
    }
    return open + inner + close;
  }

  return {
    stats,
    /** 渲染一个画板/顶层节点，返回 artboard 内部 HTML */
    renderArtboard(node) {
      const root = Object.assign({}, node, { transform: IDENT });
      const ctx = nodeCtx({ imgUrl }, root);
      const body = renderNode(root, ctx);
      return { html: body, width: node.size ? node.size.x : 0, height: node.size ? node.size.y : 0 };
    },
    /** 组件定义单独渲染（组件库预览用） */
    renderSymbolAsArtboard(symIn) {
      const sym = withStyles(symIn);
      const w = sym.size ? sym.size.x : 0, h = sym.size ? sym.size.y : 0;
      const ctx = nodeCtx({ imgUrl }, Object.assign({}, sym, { transform: IDENT }));
      let body = '';
      const geom = (sym.fillGeometry && sym.fillGeometry.length) || (sym.strokeGeometry && sym.strokeGeometry.length) ||
        (sym.vectorData && sym.vectorData.vectorNetworkBlob != null);
      if (geom) body += svgPaths(sym, ctx);
      for (const child of core.childrenOf(doc, sym)) {
        const cctx = childCtx(ctx, child);
        body += renderNode(cctx.safe, cctx);
      }
      return { html: body, width: w, height: h };
    }
  };
}

/* ---------- 页面装配 ---------- */
const PAGE_CSS = `
  html{color-scheme:dark}
  ::-webkit-scrollbar{width:10px;height:10px}
  ::-webkit-scrollbar-track{background:#101014}
  ::-webkit-scrollbar-thumb{background:#3a3a44;border-radius:6px;border:2px solid #101014}
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{background:#0f0f12;font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
  .stage{display:inline-block;padding:0;margin:0;line-height:0}
  .art{position:relative;overflow:hidden;background:transparent}
  .fn{pointer-events:none}
  .fn.hl{outline:2px solid #ff3b81;outline-offset:0;box-shadow:0 0 0 4px rgba(255,59,129,.35)!important;z-index:99999}
  /* 编辑模式：允许点击元素；选中元素高亮 */
  body.fig-editing .fn{pointer-events:auto;cursor:crosshair}
  .fn.fig-sel{outline:2px solid #6ea8ff!important;outline-offset:0;box-shadow:0 0 0 4px rgba(110,168,255,.35)!important;z-index:99998}
  body.fig-editing .fn:hover{outline:1px dashed rgba(110,168,255,.7);outline-offset:0}
  /* 播放模式：只有原型热区可点、悬停高亮 */
  body.fig-playing .fn{cursor:default}
  body.fig-playing .fn:hover{outline:none!important;box-shadow:none!important}
  body.fig-playing .fn.hot{cursor:pointer}
  body.fig-playing .fn.hot:hover{outline:2px solid #6ea8ff!important;outline-offset:0;box-shadow:0 0 0 4px rgba(110,168,255,.35)!important;z-index:99998}
  body.fig-playing .fn.fig-sel{outline:none!important;box-shadow:none!important}
`;

const IFRAME_SCRIPT = `
  function highlight(id) {
    document.querySelectorAll('.fn.hl').forEach(function (el) { el.classList.remove('hl'); });
    if (!id) return;
    var el = document.querySelector('.fn[data-id="' + id + '"]');
    if (!el) return;
    el.classList.add('hl');
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    parent.postMessage({ type: 'highlighted', id: id }, '*');
  }
  window.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'highlight') highlight(d.id);
  });
`;

/* 编辑模式脚本：元素选中 → 通知父页面；父页面把「修改覆盖」传回来实时应用。
   所有修改都只改 DOM 的 style / textContent，不改原始解析数据，随时可重置。 */
const EDIT_SCRIPT = `
  (function () {
    var ORIG = new WeakMap();
    function save(el, prop) {
      var o = ORIG.get(el);
      if (!o) { o = {}; ORIG.set(el, o); }
      if (!(prop in o)) o[prop] = el.style.getPropertyValue(prop);
      return o[prop];
    }
    function setP(el, prop, val) {
      save(el, prop);
      if (val == null || val === '') el.style.removeProperty(prop);
      else el.style.setProperty(prop, String(val));
    }
    function restore(el) {
      var o = ORIG.get(el);
      if (o) {
        Object.keys(o).forEach(function (p) {
          el.style.removeProperty(p);
          if (o[p]) el.style.setProperty(p, o[p]);
        });
      }
      if (el.__figOrigText != null) { el.textContent = el.__figOrigText; el.__figOrigText = null; }
      el.classList.remove('fig-sel');
    }
    function elMap() {
      var m = {};
      document.querySelectorAll('.fn[data-id]').forEach(function (el) {
        if (!(el.dataset.id in m)) m[el.dataset.id] = el;
      });
      return m;
    }
    window.__figApplyOverrides = function (overrides, selectedId) {
      var all = document.querySelectorAll('.fn');
      for (var i = 0; i < all.length; i++) restore(all[i]);
      var map = elMap();
      var ids = Object.keys(overrides || {});
      for (var j = 0; j < ids.length; j++) {
        var el = map[ids[j]];
        if (!el) continue;
        var o = overrides[ids[j]] || {};
        if (o.hidden) setP(el, 'display', 'none');
        if (o.bg) setP(el, 'background', o.bg);
        if (o.color) setP(el, 'color', o.color);
        if (o.radius != null && o.radius !== '') setP(el, 'border-radius', Number(o.radius) + 'px');
        if (o.opacity != null && o.opacity !== '') setP(el, 'opacity', o.opacity);
        if (o.fontSize != null && o.fontSize !== '') setP(el, 'font-size', Number(o.fontSize) + 'px');
        if (o.fontWeight != null && o.fontWeight !== '') setP(el, 'font-weight', o.fontWeight);
        if (o.letterSpacing != null && o.letterSpacing !== '') setP(el, 'letter-spacing', Number(o.letterSpacing) + 'px');
        if (o.dx || o.dy) setP(el, 'translate', (Number(o.dx) || 0) + 'px ' + (Number(o.dy) || 0) + 'px');
        if (o.text != null && o.text !== '') {
          if (el.__figOrigText == null) el.__figOrigText = el.textContent;
          if (el.textContent !== o.text) el.textContent = o.text;
        }
      }
      if (selectedId && map[selectedId]) map[selectedId].classList.add('fig-sel');
    };
    window.__figGetLive = function (id) {
      var map = elMap();
      var el = map[id];
      if (!el) return null;
      var cs = getComputedStyle(el);
      return {
        text: el.textContent,
        color: el.style.color || cs.color,
        bg: el.style.background || cs.backgroundColor,
        radius: el.style.borderRadius || cs.borderRadius,
        opacity: el.style.opacity || cs.opacity,
        fontSize: el.style.fontSize || cs.fontSize,
        fontWeight: el.style.fontWeight || cs.fontWeight,
        width: cs.width, height: cs.height
      };
    };
    document.addEventListener('click', function (e) {
      if (suppressClick) { suppressClick = false; return; }
      var el = e.target && e.target.closest ? e.target.closest('.fn[data-id]') : null;
      if (!el) {
        /* 点在空白处：播放模式下可用于翻页 */
        parent.postMessage({ type: 'fig-play:bg' }, '*');
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      parent.postMessage({ type: 'fig-edit:select', id: el.dataset.id }, '*');
    }, true);
    window.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type === 'fig-edit:apply') window.__figApplyOverrides(d.overrides, d.selected);
      if (d.type === 'fig-play:hotspots') {
        document.body.classList.add('fig-playing');
        document.querySelectorAll('.fn.hot').forEach(function (x) { x.classList.remove('hot'); });
        var set = {};
        (d.ids || []).forEach(function (id) { set[id] = 1; });
        document.querySelectorAll('.fn[data-id]').forEach(function (x) {
          if (set[x.dataset.id]) x.classList.add('hot');
        });
      }
      if (d.type === 'fig-play:stop') document.body.classList.remove('fig-playing');
    });

    /* ---------- 播放模式：热区指针/键盘事件回传父页面 ---------- */
    var pressHot = null;
    var dragState = null;
    var suppressClick = false;
    function hotAt(t) {
      return (document.body.classList.contains('fig-playing') && t && t.closest) ? t.closest('.fn.hot[data-id]') : null;
    }
    document.addEventListener('pointerover', function (e) {
      if (!document.body.classList.contains('fig-playing')) return;
      var hot = hotAt(e.target);
      var from = hotAt(e.relatedTarget);
      if (hot && hot !== from) parent.postMessage({ type: 'fig-play:pointer', phase: 'enter', id: hot.dataset.id }, '*');
    }, true);
    document.addEventListener('pointerout', function (e) {
      if (!document.body.classList.contains('fig-playing')) return;
      var hot = hotAt(e.target);
      var to = hotAt(e.relatedTarget);
      if (hot && hot !== to) parent.postMessage({ type: 'fig-play:pointer', phase: 'leave', id: hot.dataset.id }, '*');
    }, true);
    document.addEventListener('pointerdown', function (e) {
      if (!document.body.classList.contains('fig-playing')) return;
      var hot = hotAt(e.target);
      if (!hot) return;
      pressHot = hot.dataset.id;
      dragState = { id: pressHot, x: e.clientX, y: e.clientY, fired: false };
      parent.postMessage({ type: 'fig-play:pointer', phase: 'down', id: pressHot }, '*');
    }, true);
    document.addEventListener('pointermove', function (e) {
      if (!document.body.classList.contains('fig-playing') || !dragState || dragState.fired) return;
      if (Math.abs(e.clientX - dragState.x) + Math.abs(e.clientY - dragState.y) > 14) {
        dragState.fired = true;
        parent.postMessage({ type: 'fig-play:pointer', phase: 'dragstart', id: dragState.id }, '*');
      }
    }, true);
    document.addEventListener('pointerup', function (e) {
      if (!document.body.classList.contains('fig-playing')) return;
      var hot = hotAt(e.target);
      parent.postMessage({ type: 'fig-play:pointer', phase: 'up', id: hot ? hot.dataset.id : '', pressedId: pressHot || '', hadHot: !!hot }, '*');
      if (dragState && dragState.fired) {
        parent.postMessage({ type: 'fig-play:pointer', phase: 'dragend', id: dragState.id }, '*');
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 400);
      }
      pressHot = null;
      dragState = null;
    }, true);
    document.addEventListener('pointercancel', function () {
      if (!document.body.classList.contains('fig-playing')) return;
      parent.postMessage({ type: 'fig-play:pointer', phase: 'cancel', id: '', pressedId: pressHot || '', hadHot: false }, '*');
      pressHot = null;
      dragState = null;
    }, true);
    window.addEventListener('mouseout', function (e) {
      if (e.relatedTarget || !document.body.classList.contains('fig-playing')) return;
      parent.postMessage({ type: 'fig-play:pointer', phase: 'leaveall' }, '*');
    }, true);
    document.addEventListener('keydown', function (e) {
      if (!document.body.classList.contains('fig-playing')) return;
      parent.postMessage({
        type: 'fig-play:key', key: e.key, code: e.code, keyCode: e.keyCode,
        shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey
      }, '*');
      if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === ' ' ||
          e.key === 'Backspace' || e.key === 'PageUp' || e.key === 'PageDown') e.preventDefault();
    }, true);

    /* ---------- 播放模式：滚动画板（滚轮 + SCROLL_TO） ---------- */
    var scrollCtx = [];
    function scrollClamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function directKids(root) {
      var out = [];
      var all = root.querySelectorAll('.fn[data-id]');
      for (var i = 0; i < all.length; i++) {
        var el = all[i], p = el.parentElement;
        while (p && p.classList && !p.classList.contains('fn')) p = p.parentElement;
        if (p === root) out.push(el);
      }
      return out;
    }
    function applyScroll(ctx) {
      if (!ctx.setup) return;
      ctx.kids.forEach(function (k) {
        if (k.behavior === 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME') { k.el.style.translate = ''; return; }
        var ty = -ctx.y, tx = -ctx.x;
        if (k.behavior === 'STICKY_SCROLLS') {
          if (ctx.dir !== 'HORIZONTAL') ty = -Math.min(ctx.y, Math.max(0, k.base.y));
          if (ctx.dir !== 'VERTICAL') tx = -Math.min(ctx.x, Math.max(0, k.base.x));
        }
        k.el.style.translate = (tx || 0) + 'px ' + (ty || 0) + 'px';
      });
    }
    function initScroll(frameId, direction, behavior) {
      var root = document.querySelector('.fn[data-id="' + frameId + '"]');
      if (!root) return;
      var ctx = { root: root, dir: direction || 'VERTICAL', kids: [], x: 0, y: 0, maxX: 0, maxY: 0, setup: false };
      ctx.kids = directKids(root).map(function (el) {
        var id = el.getAttribute('data-id');
        return { el: el, behavior: (behavior && behavior[id]) || '', base: null };
      });
      ctx.measure = function () {
        var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
        var rr = root.getBoundingClientRect();
        var maxX = 0, maxY = 0;
        ctx.kids.forEach(function (k) {
          k.el.style.translate = '';
          var r = k.el.getBoundingClientRect();
          k.base = { x: (r.left - rr.left) / z, y: (r.top - rr.top) / z, w: r.width / z, h: r.height / z };
          if (k.behavior !== 'FIXED_WHEN_CHILD_OF_SCROLLING_FRAME') {
            if (k.base.x + k.base.w > maxX) maxX = k.base.x + k.base.w;
            if (k.base.y + k.base.h > maxY) maxY = k.base.y + k.base.h;
          }
        });
        ctx.maxX = Math.max(0, maxX - rr.width / z);
        ctx.maxY = Math.max(0, maxY - rr.height / z);
        ctx.zoom = z;
        ctx.setup = true;
        applyScroll(ctx);
      };
      root.addEventListener('wheel', function (e) {
        if (!document.body.classList.contains('fig-playing')) return;
        var z = ctx.zoom || 1;
        if (ctx.dir === 'VERTICAL') ctx.y = scrollClamp(ctx.y + e.deltaY / z, 0, ctx.maxY);
        else if (ctx.dir === 'HORIZONTAL') ctx.x = scrollClamp(ctx.x + e.deltaX / z, 0, ctx.maxX);
        else {
          ctx.y = scrollClamp(ctx.y + e.deltaY / z, 0, ctx.maxY);
          ctx.x = scrollClamp(ctx.x + e.deltaX / z, 0, ctx.maxX);
        }
        applyScroll(ctx);
        e.preventDefault();
      }, { passive: false });
      ctx.measure();
      scrollCtx.push(ctx);
    }
    function scrollToNode(targetId, offset) {
      for (var i = 0; i < scrollCtx.length; i++) {
        var ctx = scrollCtx[i];
        var el = ctx.root.querySelector('.fn[data-id="' + targetId + '"]');
        if (!el) continue;
        ctx.measure();
        var rr = ctx.root.getBoundingClientRect();
        var tr = el.getBoundingClientRect();
        var z = ctx.zoom || parseFloat(getComputedStyle(document.body).zoom) || 1;
        var naturalY = (tr.top - rr.top) / z + ctx.y;
        var naturalX = (tr.left - rr.left) / z + ctx.x;
        var ox = (offset && offset.x) ? Number(offset.x) : 0;
        var oy = (offset && offset.y) ? Number(offset.y) : 0;
        ctx.y = scrollClamp(naturalY - oy, 0, ctx.maxY);
        ctx.x = scrollClamp(naturalX - ox, 0, ctx.maxX);
        applyScroll(ctx);
        return true;
      }
      return false;
    }
    window.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type === 'fig-play:scrollcfg') initScroll(d.frameId, d.direction, d.behavior || {});
      if (d.type === 'fig-play:scrollto') scrollToNode(d.target, d.offset || null);
    });
    /* 没有内部滚动的画板：把滚轮交给父页面，用来上下滚动播放视口 */
    document.addEventListener('wheel', function (e) {
      if (!document.body.classList.contains('fig-playing')) return;
      if (e.defaultPrevented) return;
      parent.postMessage({ type: 'fig-play:wheel', dx: e.deltaX, dy: e.deltaY }, '*');
      e.preventDefault();
    }, { passive: false });

    document.body.classList.add('fig-editing');
  })();
`;

function artboardPageHTML(art, opts) {
  opts = opts || {};
  const zoom = opts.zoom || 1;
  const bg = opts.background || '#15151a';
  const w = Math.round(art.width), h = Math.round(art.height);
  return '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>' + PAGE_CSS + 'body{background:' + bg + '}' +
    (zoom !== 1 ? 'body{zoom:' + zoom + '}' : '') +
    '</style></head><body>' +
    '<div class="stage"><div class="art" style="width:' + w + 'px;height:' + h + 'px">' + art.html + '</div></div>' +
    '<script>' + IFRAME_SCRIPT +
    (opts.highlightId ? 'setTimeout(function(){highlight(' + JSON.stringify(opts.highlightId) + ')},80);' : '') +
    '<\/script>' +
    (opts.editable ? '<script>' + EDIT_SCRIPT + '<\/script>' : '') +
    '</body></html>';
}

/* 多个画板排一页（后端导出 HTML 总览用） */
function galleryPageHTML(items, opts) {
  opts = opts || {};
  let body = '';
  for (const it of items) {
    const w = Math.round(it.width), h = Math.round(it.height);
    const content = it.img
      ? '<img src="' + it.img + '" style="display:block;width:' + Math.min(w, opts.maxImgWidth || 720) + 'px;height:auto;border-radius:4px">'
      : '<div class="art" style="width:' + w + 'px;height:' + h + 'px">' + it.html + '</div>';
    body += '<section class="card"><h2>' + esc(it.title || '') + ' <span>' + w + '×' + h + '</span></h2>' + content + '</section>';
  }
  return '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>' + esc(opts.title || 'Figma 预览') + '</title>' +
    '<style>' + PAGE_CSS + 'body{background:' + (opts.background || '#15151a') + ';color:#ddd;padding:24px}' +
    '.card{margin-bottom:40px}.card h2{font:600 15px/1.4 "Segoe UI","PingFang SC",sans-serif;margin:0 0 10px;color:#e8e8ea}' +
    '.card h2 span{font-weight:400;color:#777;font-size:12px;margin-left:8px}' +
    '.card .art{box-shadow:0 10px 40px rgba(0,0,0,.5);border-radius:4px}' +
    '</style></head><body>' + body + '</body></html>';
}

module.exports = {
  createRenderer,
  artboardPageHTML,
  galleryPageHTML,
  fontStack,
  PAGE_CSS
};
