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
const PROTO_NO_GUID = 4294967295;

function protoGuid(g) {
  if (!g || g.sessionID == null || g.localID == null) return null;
  if (g.sessionID === PROTO_NO_GUID || g.localID === PROTO_NO_GUID) return null;
  if (g.sessionID < 0 || g.localID < 0) return null;
  return g.sessionID + ':' + g.localID;
}

/* .fig 里 prototype 时长/超时是“秒”，兼容已经存成毫秒的值 */
function protoMs(v, fallback) {
  const n = Number(v);
  if (v == null || !isFinite(n)) return fallback;
  return n <= 60 ? Math.round(n * 1000) : Math.round(n);
}

function protoEasing(a) {
  const aliases = {
    EASE_IN: 'IN_CUBIC', EASE_OUT: 'OUT_CUBIC', EASE_IN_AND_OUT: 'INOUT_CUBIC', EASE_IN_OUT: 'INOUT_CUBIC',
    EASE_IN_BACK: 'IN_BACK_CUBIC', EASE_OUT_BACK: 'OUT_BACK_CUBIC',
    EASE_IN_AND_OUT_BACK: 'INOUT_BACK_CUBIC', EASE_IN_OUT_BACK: 'INOUT_BACK_CUBIC',
    CUSTOM_CUBIC_BEZIER: 'CUSTOM_CUBIC',
    GENTLE: 'GENTLE_SPRING', QUICK: 'QUICK_SPRING', BOUNCY: 'BOUNCY_SPRING', SLOW: 'SLOW_SPRING'
  };
  let type = a.easingType || 'OUT_CUBIC';
  type = aliases[type] || type;
  const out = { type: type };
  if (Array.isArray(a.easingFunction) && a.easingFunction.length >= 4) {
    out.cubic = a.easingFunction.slice(0, 4).map(Number);
  }
  return out;
}

/* 归一化转场：type + direction（IN/PUSH 的 direction 是“从哪边进来”，OUT 是“往哪边出去”） */
function protoTransition(a) {
  let raw = a.transitionType;
  if (raw == null) raw = a.transitionShouldSmartAnimate ? 'SMART_ANIMATE' : 'INSTANT_TRANSITION';
  raw = String(raw);
  if (raw === 'INSTANT' || raw === 'NONE') raw = 'INSTANT_TRANSITION';
  let kind = null, dir = null, m;
  if (raw === 'INSTANT_TRANSITION') kind = 'INSTANT';
  else if (raw === 'DISSOLVE') kind = 'DISSOLVE';
  else if (raw === 'FADE') kind = 'FADE';
  else if (raw === 'SMART_ANIMATE' || raw === 'MAGIC_MOVE' || raw === 'SCROLL_ANIMATE') kind = 'SMART_ANIMATE';
  else if ((m = /^SLIDE_FROM_(LEFT|RIGHT|TOP|BOTTOM)$/.exec(raw))) { kind = 'SLIDE_IN'; dir = m[1].toLowerCase(); }
  else if ((m = /^SLIDE_OUT_TO_(LEFT|RIGHT|TOP|BOTTOM)$/.exec(raw))) { kind = 'SLIDE_OUT'; dir = m[1].toLowerCase(); }
  else if ((m = /^PUSH_FROM_(LEFT|RIGHT|TOP|BOTTOM)$/.exec(raw))) { kind = 'PUSH'; dir = m[1].toLowerCase(); }
  else if ((m = /^MOVE_FROM_(LEFT|RIGHT|TOP|BOTTOM)$/.exec(raw))) { kind = 'MOVE_IN'; dir = m[1].toLowerCase(); }
  else if ((m = /^MOVE_OUT_TO_(LEFT|RIGHT|TOP|BOTTOM)$/.exec(raw))) { kind = 'MOVE_OUT'; dir = m[1].toLowerCase(); }
  else if (raw === 'SLIDE_IN' || raw === 'SLIDE_OUT' || raw === 'MOVE_IN' || raw === 'MOVE_OUT' || raw === 'PUSH') {
    kind = raw;
    const d = a.transitionDirection || a.direction;
    if (d) {
      const dd = String(d).toLowerCase().replace(/^from_|^to_/, '');
      if (['left', 'right', 'top', 'bottom'].indexOf(dd) >= 0) dir = dd;
    }
  } else {
    kind = 'DISSOLVE';
  }
  if ((kind === 'SLIDE_IN' || kind === 'MOVE_IN' || kind === 'PUSH') && !dir) dir = 'right';
  if ((kind === 'SLIDE_OUT' || kind === 'MOVE_OUT') && !dir) dir = 'left';
  const duration = kind === 'INSTANT' ? 0 : Math.max(0, protoMs(a.transitionDuration, 300));
  return { type: kind, direction: dir, duration: duration, easing: protoEasing(a) };
}

function protoAction(a) {
  if (!a) return null;
  const conn = a.connectionType || (a.navigationType ? 'INTERNAL_NODE' : (a.connectionURL ? 'URL' : 'NONE'));
  if (conn === 'NONE') return null;
  if (conn === 'BACK') return { type: 'BACK' };
  if (conn === 'CLOSE') return { type: 'CLOSE' };
  if (conn === 'URL' || conn === 'EXTERNAL_URL') {
    return { type: 'URL', url: a.connectionURL || a.url || '', newTab: a.openUrlInNewTab !== false };
  }
  if (conn === 'INTERNAL_NODE') {
    const target = protoGuid(a.transitionNodeID);
    if (!target) return null;
    let nav = a.navigationType || 'NAVIGATE';
    if (nav === 'BACK') return { type: 'BACK' };
    if (nav === 'CLOSE') return { type: 'CLOSE' };
    if (nav === 'SWAP_STATE' || nav === 'CHANGE_TO') nav = 'SWAP_STATE';
    else if (nav !== 'NAVIGATE' && nav !== 'OVERLAY' && nav !== 'SWAP' && nav !== 'SCROLL_TO') nav = 'NAVIGATE';
    const out = { type: 'NODE', nav: nav, target: target };
    out.transition = protoTransition(a);
    if (nav === 'OVERLAY' && a.overlayRelativePosition) out.relative = a.overlayRelativePosition;
    if (nav === 'SCROLL_TO') out.offset = a.extraScrollOffset || a.scrollOffset || null;
    if (a.transitionPreserveScroll) out.preserveScroll = true;
    return out;
  }
  /* SET_VARIABLE / CONDITIONAL / 媒体控制等暂不支持 */
  return null;
}

function protoOverlay(n) {
  const bg = n.overlayBackgroundAppearance || n.overlayBackground;
  if (!n.overlayPositionType && !n.overlayBackgroundInteraction && !bg && !n.overlayRelativePosition) return null;
  let background = null;
  if (bg) {
    if (bg.backgroundType) {
      background = { type: bg.backgroundType, color: bg.backgroundColor || null };
    } else if (bg.type) {
      /* REST 风格：overlayBackground: { type: 'COLOR', color } */
      background = { type: bg.type === 'COLOR' ? 'SOLID_COLOR' : bg.type, color: bg.color || null };
    }
  }
  return {
    position: n.overlayPositionType || 'CENTER',
    relative: n.overlayRelativePosition || null,
    backgroundInteraction: n.overlayBackgroundInteraction || 'NONE',
    background: background
  };
}

function protoEvent(ev) {
  const event = { trigger: 'ON_CLICK', maintained: false, delay: 0, keyCodes: [], device: '' };
  if (ev) {
    if (ev.interactionType && ev.interactionType !== 'NONE') event.trigger = ev.interactionType;
    event.maintained = !!ev.interactionMaintained;
    if (ev.transitionTimeout != null) event.delay = Math.max(0, protoMs(ev.transitionTimeout, 0));
    const kt = ev.keyTrigger;
    if (kt) {
      if (Array.isArray(kt.keyCodes)) event.keyCodes = kt.keyCodes.map(Number).filter(x => isFinite(x));
      event.device = (kt.triggerDevice || kt.device || 'KEYBOARD') + '';
    }
  }
  return event;
}

function protoInteractionList(node) {
  const out = [];
  const raw = node.prototypeInteractions;
  if (Array.isArray(raw) && raw.length) {
    for (const it of raw) {
      if (!it || it.isDeleted) continue;
      const event = protoEvent(it.event);
      const actions = (it.actions || []).map(protoAction).filter(Boolean);
      if (actions.length) out.push({ event: event, actions: actions });
    }
    return out;
  }
  /* 旧版单链接字段（迁移过的文件通常已有 prototypeInteractions，这里兜底） */
  if (node.connectionType && node.connectionType !== 'NONE') {
    const event = protoEvent(node);
    if (node.interactionType === 'NONE' || !node.interactionType) event.trigger = 'ON_CLICK';
    const actions = [protoAction(node)].filter(Boolean);
    if (actions.length) out.push({ event: event, actions: actions });
  }
  return out;
}

function pMatrixMul(a, b) {
  return {
    m00: a.m00 * b.m00 + a.m01 * b.m10, m01: a.m00 * b.m01 + a.m01 * b.m11,
    m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02,
    m10: a.m10 * b.m00 + a.m11 * b.m10, m11: a.m10 * b.m01 + a.m11 * b.m11,
    m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12
  };
}

function pMatrixInv(m) {
  const det = m.m00 * m.m11 - m.m01 * m.m10 || 1e-9;
  return {
    m00: m.m11 / det, m01: -m.m01 / det,
    m02: (m.m01 * m.m12 - m.m02 * m.m11) / det,
    m10: -m.m10 / det, m11: m.m00 / det,
    m12: (m.m02 * m.m10 - m.m00 * m.m12) / det
  };
}

/* 计算 node 在所属顶层画板坐标系里的包围盒（热区几何，供播放器直接叠加在高保真画面上） */
function pRectInFrame(doc, node, frame) {
  const a = core.absoluteOf(doc, node);
  const f = core.absoluteOf(doc, frame);
  const rel = pMatrixMul(pMatrixInv(f), a);
  const w = node.size ? node.size.x : 0, h = node.size ? node.size.y : 0;
  const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(function (p) {
    return { x: rel.m00 * p[0] + rel.m01 * p[1] + rel.m02, y: rel.m10 * p[0] + rel.m11 * p[1] + rel.m12 };
  });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: Math.round(minX * 100) / 100, y: Math.round(minY * 100) / 100, w: Math.round((maxX - minX) * 100) / 100, h: Math.round((maxY - minY) * 100) / 100 };
}

function extractPrototype(doc) {
  const changes = (doc.msg && doc.msg.nodeChanges) || [];
  const interactions = {};
  const rects = {};
  const overlay = {};
  const scroll = {};
  const scrollBehavior = {};
  const targets = new Set();
  const scrollTargets = new Set();
  let total = 0;
  const orderMap = new Map();
  (doc.ordered || []).forEach(function (n, i) { orderMap.set(gk(n.guid), i); });

  /* 向上找到顶层画板（父级是 CANVAS 的节点） */
  function topFrameOf(node) {
    let cur = node, guard = 0;
    while (cur && guard++ < 120) {
      const pg = cur.parentIndex && cur.parentIndex.guid;
      const par = pg ? doc.byId.get(gk(pg)) : null;
      if (par && par.type === 'CANVAS') return cur;
      if (!par) return null;
      cur = par;
    }
    return null;
  }

  for (const n of changes) {
    if (n.scrollDirection && typeof n.scrollDirection === 'string') scroll[gk(n.guid)] = n.scrollDirection;
    if (n.scrollBehavior && typeof n.scrollBehavior === 'string') scrollBehavior[gk(n.guid)] = n.scrollBehavior;
    const ov = protoOverlay(n);
    if (ov) overlay[gk(n.guid)] = ov;
    const list = protoInteractionList(n);
    if (list.length) {
      const id = gk(n.guid);
      interactions[id] = list;
      total += list.length;
      for (const it of list) for (const a of it.actions) {
        if (a.target) targets.add(a.target);
        if (a.type === 'NODE' && a.nav === 'SCROLL_TO' && a.target) scrollTargets.add(a.target);
      }
      const top = topFrameOf(n);
      if (top) {
        const r = pRectInFrame(doc, n, top);
        if (r.w > 0 && r.h > 0) {
          r.frame = gk(top.guid);
          r.o = orderMap.has(id) ? orderMap.get(id) : 0;
          rects[id] = r;
        }
      }
    }
  }

  /* SCROLL_TO 的目标节点可能没有交互，也补一份几何，供普通长画板的播放视口滚动定位 */
  for (const sid of scrollTargets) {
    if (rects[sid]) continue;
    const tn = doc.byId.get(sid);
    if (!tn) continue;
    const top = topFrameOf(tn);
    if (!top) continue;
    const r = pRectInFrame(doc, tn, top);
    if (r.w > 0 && r.h > 0) {
      r.frame = gk(top.guid);
      r.o = orderMap.has(sid) ? orderMap.get(sid) : 0;
      rects[sid] = r;
    }
  }

  const pageOf = id => {
    let cur = doc.byId.get(id), guard = 0;
    while (cur && guard++ < 100) {
      if (cur.type === 'CANVAS') return cur;
      const p = cur.parentIndex && cur.parentIndex.guid;
      cur = p ? doc.byId.get(gk(p)) : null;
    }
    return null;
  };

  const starts = [];
  const pagesWithFlow = new Set();
  for (const n of changes) {
    if (!n.prototypeStartingPoint) continue;
    const page = pageOf(gk(n.guid));
    if (page && page.internalOnly) continue;
    const sp = n.prototypeStartingPoint;
    starts.push({
      id: gk(n.guid), name: n.name || '',
      flow: sp.name || '', description: sp.description || '', position: sp.position || '',
      pageId: page ? gk(page.guid) : '', pageName: page ? (page.name || '') : ''
    });
    if (page) pagesWithFlow.add(gk(page.guid));
  }
  /* 旧文件：起始画板写在页面的 prototypeStartNodeID 上 */
  for (const n of changes) {
    if (n.type !== 'CANVAS' || n.internalOnly) continue;
    const pid = gk(n.guid);
    if (pagesWithFlow.has(pid)) continue;
    const startId = n.prototypeStartNodeID ? gk(n.prototypeStartNodeID) : '';
    if (!startId) continue;
    const target = doc.byId.get(startId);
    if (!target) continue;
    starts.push({ id: startId, name: target.name || '', flow: '', description: '', position: '', pageId: pid, pageName: n.name || '' });
    pagesWithFlow.add(pid);
  }

  /* 旧字段：节点上的 flowStartingPoint / isFlowStartingPoint */
  for (const n of changes) {
    const fl = n.flowStartingPoint != null ? n.flowStartingPoint : n.isFlowStartingPoint;
    if (fl == null || fl === false) continue;
    if (starts.some(s => s.id === gk(n.guid))) continue;
    const page = pageOf(gk(n.guid));
    starts.push({
      id: gk(n.guid), name: n.name || '',
      flow: (fl && typeof fl === 'object' ? (fl.name || '') : (typeof fl === 'string' ? fl : '')),
      description: '', position: '', pageId: page ? gk(page.guid) : '', pageName: page ? (page.name || '') : ''
    });
  }

  const devNode = changes.find(n => n.prototypeDevice && n.prototypeDevice.type);
  const device = devNode ? {
    type: devNode.prototypeDevice.type,
    size: devNode.prototypeDevice.size || null,
    presetIdentifier: devNode.prototypeDevice.presetIdentifier || '',
    rotation: devNode.prototypeDevice.rotation || 'NONE'
  } : null;

  return {
    interactions: interactions,
    rects: rects,
    total: total,
    targets: Array.from(targets),
    starts: starts,
    device: device,
    overlay: overlay,
    scroll: scroll,
    scrollBehavior: scrollBehavior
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
        x: Math.round(c.transform ? c.transform.m02 : 0),
        y: Math.round(c.transform ? c.transform.m12 : 0),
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
