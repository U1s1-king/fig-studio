/* ============================================================
 * gui/public/app.js —— 前端交互（零依赖，原生 JS）
 * ============================================================ */
'use strict';

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

const state = {
  data: null,
  tab: 'overview',
  preview: { page: 'all', group: 'all', q: '' },
  comp: { folder: 'all', q: '' },
  layer: { open: new Set(), sel: null, q: '' },
  modal: { type: null, id: null, zoom: 1, fit: 1, src: '', title: '' },
  edit: { frameId: null, zoom: 1, overrides: {}, selected: null, history: [], redo: [] },
  player: { open: false, frameId: null, overlays: [], stack: [], scale: 1, flowIndex: 0, startFrame: null, screenEl: null, overlayEls: new Map(), heldEls: [], timers: [], epoch: 0, hotCache: new Map() },
  canvas: { page: 'all', zoom: 1, x: 0, y: 0, needsFit: true },
  parentMap: null,
  nodeMap: null,
  frameIndex: null,
  opAvailable: false,
  outputDir: ''
};

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtBytes = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
const jobBase = () => '/api/job/' + state.data.id;
const LOCAL = window.FigStudioLocal || null;
const imageUrl = hash => (LOCAL ? LOCAL.imageUrl(hash) : jobBase() + '/image/' + hash);
const previewSrc = (id, zoom, hl) => (LOCAL ? ''
  : jobBase() + '/preview?frame=' + id + '&zoom=' + zoom + (hl ? '&hl=' + encodeURIComponent(hl) : ''));
const symbolSrc = (id, zoom) => (LOCAL ? ''
  : jobBase() + '/symbol?id=' + encodeURIComponent(id) + '&zoom=' + zoom);
const imgUrl = imageUrl;

/* ---------------- 启动 ---------------- */
document.addEventListener('DOMContentLoaded', init);

async function init() {
  bindEvents();
  initDesktopShell();
  /* 记住空状态节点，换文件时放回去（事件监听还在） */
  window.__emptyNode = $('#emptyState');
  if (LOCAL) {
    state.outputDir = LOCAL.outputDir;
    $('#outDirText').textContent = LOCAL.outputDir;
    const bs = document.querySelector('.brand-sub');
    if (bs) bs.textContent = '在线体验版 · 文件只在浏览器解析，不会上传';
    const openBtn = $('#btnOpenOut');
    if (openBtn) openBtn.style.display = 'none';
  } else {
    try {
      const cfg = await fetch('/api/config').then(r => r.json());
      state.outputDir = cfg.outputDir;
      $('#outDirText').textContent = cfg.outputDir;
    } catch (e) { /* ignore */ }
  }
  /* 支持 #job=xxx 直接打开刚解析的任务（刷新页面也能回来） */
  const m = !LOCAL && /^#job=([0-9a-f]+)/.exec(location.hash || '');
  if (m) {
    try {
      const data = await fetch('/api/job/' + m[1] + '/data').then(r => r.json());
      if (data.error) toast(data.error, true);
      else { onParsed(data); applyHashState(); }
    } catch (e) { /* ignore */ }
  }

  /* 在线版的本地测试钩子：?testfig=/test.fig 自动加载一个示例（仅本机） */
  if (LOCAL) {
    const q = new URLSearchParams(location.search || '');
    const figUrl = q.get('testfig');
    const isLocalHost = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
    if (figUrl && isLocalHost) {
      try {
        showLoading('正在解析测试文件…', '纯浏览器解析，文件不会上传');
        const blob = await fetch(figUrl).then(r => r.blob());
        const file = new File([blob], 'test.fig', { type: 'application/octet-stream' });
        const data = await LOCAL.parse(file);
        hideLoading();
        onParsed(data);
        applyHashState();
      } catch (e) {
        hideLoading();
        toast('测试文件解析失败：' + e.message, true);
      }
    }
  }
}

/* 支持 #job=xxx&tab=preview&page=... 深链接（在线版也支持 ?tab= 查询参数） */
function applyHashState() {
  if (!state.data) return;
  const h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
  const q = new URLSearchParams(location.search || '');
  const get = k => h.get(k) || q.get(k);
  const tab = get('tab');
  const tabs = ['overview', 'preview', 'canvas', 'editor', 'tokens', 'components', 'layers', 'assets', 'raw'];
  if (tab && tabs.indexOf(tab) >= 0) {
    if (get('page')) state.preview.page = get('page');
    if (get('group')) state.preview.group = get('group');
    setTab(tab);
  }
}

function bindEvents() {
  /* 导航 */
  $$('.nav-item').forEach(btn => btn.addEventListener('click', () => {
    if (!state.data) return;
    setTab(btn.dataset.tab);
  }));

  /* 选文件 / 拖拽 */
  $('#btnPick').addEventListener('click', () => $('#fileInput').click());
  $('#dropzone').addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', e => {
    if (e.target.files && e.target.files[0]) uploadFile(e.target.files[0]);
    e.target.value = '';
  });
  let dragDepth = 0;
  window.addEventListener('dragenter', e => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    $('#dropOverlay').classList.remove('hidden');
  });
  window.addEventListener('dragover', e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
  });
  window.addEventListener('dragleave', e => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) $('#dropOverlay').classList.add('hidden');
  });
  window.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    $('#dropOverlay').classList.add('hidden');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) uploadFile(f);
  });

  /* 顶栏 */
  $('#btnExport').addEventListener('click', exportAll);
  $('#btnOpenOut').addEventListener('click', async () => {
    if (LOCAL) return toast('在线版没有本地输出目录，请用右上角「导出全部」下载 zip');
    try {
      const r = await fetch('/api/open-output', { method: 'POST' }).then(x => x.json());
      toast(r.ok ? '已打开：' + r.dir : '打不开文件夹，路径：' + r.dir);
    } catch (e) { toast('打开失败', true); }
  });
  $('#btnNew').addEventListener('click', resetAll);
  $('#btnPlay').addEventListener('click', () => startPlayer());

  /* 弹窗 */
  $('#modalClose').addEventListener('click', closeModal);
  $('#modalZoomIn').addEventListener('click', () => setModalZoom(state.modal.zoom * 1.25));
  $('#modalHq').addEventListener('click', () => {
    const m = state.modal;
    if (m.type !== 'frame') return;
    m.hq = !m.hq;
    if (m.hq) renderModalHq(); else renderModalFrame();
  });
  $('#modalPlay').addEventListener('click', () => {
    if (state.modal.type !== 'frame') return;
    const id = state.modal.id;
    closeModal();
    startPlayer({ frameId: id });
  });
  $('#modalZoomOut').addEventListener('click', () => setModalZoom(state.modal.zoom / 1.25));
  $('#modalOpenNew').addEventListener('click', () => {
    if (state.modal.src) window.open(state.modal.src, '_blank');
  });
  $('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', e => {
    if (state.player.open) {
      if (playerKeyEvent(e)) e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (!$('#modal').classList.contains('hidden')) closeModal();
    }
  });

  /* 编辑器 / 播放器：iframe 里的事件转发过来 */
  window.addEventListener('message', e => {
    const d = e.data || {};
    if (state.player.open && playerIsPlayerSource(e.source)) {
      playerIframeMessage(d, e.source);
      return;
    }
    if (d.type !== 'fig-edit:select') return;
    const fr = document.getElementById('editFrame');
    if (!fr || e.source !== fr.contentWindow) return;
    selectEditNode(d.id);
  });

  /* 播放器窗口大小变化时重新适配 */
  let playerResizeTimer = null;
  window.addEventListener('resize', () => {
    if (!state.player.open) return;
    if (playerResizeTimer) clearTimeout(playerResizeTimer);
    playerResizeTimer = setTimeout(() => { if (state.player.open) playerReflow(); }, 220);
  });

  /* 内容区事件委托 */
  $('#content').addEventListener('click', onContentClick);
  $('#content').addEventListener('change', onContentChange);
  $('#content').addEventListener('input', onContentInput);
}

/* ---------------- 上传解析 ---------------- */
function showLoading(title, sub) {
  $('#loadingTitle').textContent = title || '正在解析…';
  $('#loadingSub').textContent = sub || '';
  $('#loadingBar').style.width = '4%';
  $('#loading').classList.remove('hidden');
}
function setLoading(pct, sub) {
  if (sub != null) $('#loadingSub').textContent = sub;
  $('#loadingBar').style.width = Math.round(Math.max(4, Math.min(100, pct * 100))) + '%';
}
function hideLoading() { $('#loading').classList.add('hidden'); }

function uploadFile(file) {
  if (!/\.fig$/i.test(file.name)) { toast('只支持 .fig 文件（Figma 本地副本）', true); return; }
  if (file.size > 512 * 1024 * 1024) { toast('文件超过 512 MB，太大了解不动', true); return; }
  if (LOCAL) {
    showLoading('正在浏览器里解析 ' + file.name, '文件不会上传，解析在本机完成…');
    setTimeout(async () => {
      try {
        const data = await LOCAL.parse(file);
        hideLoading();
        onParsed(data);
      } catch (e) {
        hideLoading();
        const build = window.__FIG_BUILD__ || 'dev';
        toast('解析失败：' + e.message + '（版本 ' + build + '）', true, '复制诊断', () => {
          const diag = window.__FIG_DIAG__ ? window.__FIG_DIAG__() : { message: e.message, stack: e.stack, build };
          copyText(JSON.stringify(diag, null, 2));
          toast('诊断信息已复制，发给开发者即可');
        });
      }
    }, 60);
    return;
  }
  showLoading('正在读取 ' + file.name, '准备上传…');
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/parse');
  xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
  xhr.upload.onprogress = e => {
    if (!e.lengthComputable) return;
    const p = e.loaded / e.total;
    setLoading(p * 0.55, '上传中 ' + fmtBytes(e.loaded) + ' / ' + fmtBytes(e.total));
    if (p >= 1) setLoading(0.6, '文件已送达，服务端正在解码（大文件需要几秒）…');
  };
  xhr.onload = () => {
    if (xhr.status === 200) {
      let data;
      try { data = JSON.parse(xhr.responseText); } catch (e) { hideLoading(); return toast('返回数据解析失败', true); }
      hideLoading();
      onParsed(data);
    } else {
      let msg = 'HTTP ' + xhr.status;
      try { msg = JSON.parse(xhr.responseText).error || msg; } catch (e) { /* ignore */ }
      hideLoading();
      toast('解析失败：' + msg, true);
    }
  };
  xhr.onerror = () => { hideLoading(); toast('上传失败，服务还在跑吗？', true); };
  xhr.send(file);
}

function onParsed(data) {
  window.__figLastPayload = data;
  state.data = data;
  state.tab = 'overview';
  state.preview = { page: 'all', group: 'all', q: '' };
  state.comp = { folder: 'all', q: '' };
  state.layer = { open: new Set(), sel: null, q: '' };
  state.edit = { frameId: null, zoom: 1, overrides: {}, selected: null, history: [], redo: [] };
  state.canvas = { page: 'all', zoom: 1, x: 0, y: 0, needsFit: true };
  if (state.player && state.player.open) closePlayer();
  state.player = newPlayerState();
  buildIndexes();
  if (!LOCAL && !/^#job=[0-9a-f]+/.test(location.hash || '')) history.replaceState(null, '', '#job=' + data.id);
  const i = data.info;
  $('#fileChip').classList.remove('hidden');
  $('#fileChip').innerHTML = '<span class="dot"></span><b>' + esc(i.fileName) + '.fig</b><span>' + i.nodes + ' 节点</span>';
  $('#btnExport').disabled = false;
  $('#btnNew').classList.remove('hidden');
  $('#btnPlay').classList.remove('hidden');
  $('#outDirText').textContent = data.outputDir || state.outputDir;
  updateNavCounts();
  setTab('overview');
  if (!LOCAL) {
    fetch(jobBase() + '/op/status').then(r => r.json()).then(st => {
      state.opAvailable = !!(st && st.available);
      if (state.tab === 'editor' || state.tab === 'preview' || state.tab === 'canvas') render();
    }).catch(() => { });
  }
  toast('解析完成 · ' + data.elapsedMs + ' ms');
}

function resetAll() {
  if (LOCAL) LOCAL.reset();
  if (state.player && state.player.open) closePlayer();
  state.data = null;
  state.canvas = { page: 'all', zoom: 1, x: 0, y: 0, needsFit: true };
  state.parentMap = null; state.nodeMap = null; state.frameIndex = null;
  state.assetsFilter = 'all';
  $('#fileChip').classList.add('hidden');
  $('#btnExport').disabled = true;
  $('#btnNew').classList.add('hidden');
  $('#btnPlay').classList.add('hidden');
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === 'overview'));
  $$('.nav-count').forEach(e => e.textContent = '');
  const c = $('#content');
  c.innerHTML = '';
  c.appendChild(window.__emptyNode);
  history.replaceState(null, '', location.pathname + '#');
  $('#fileInput').value = '';
}

function buildIndexes() {
  const parentMap = new Map();
  const nodeMap = new Map();
  const walk = (n, parent) => {
    nodeMap.set(n.id, n);
    parentMap.set(n.id, parent);
    (n.kids || []).forEach(k => walk(k, n));
  };
  if (state.data.tree) walk(state.data.tree, null);
  state.parentMap = parentMap;
  state.nodeMap = nodeMap;
  const frameIndex = new Map();
  for (const pg of state.data.pages) for (const f of pg.frames) frameIndex.set(f.id, { page: pg.name, frame: f });
  state.frameIndex = frameIndex;
  /* 默认展开前两层 */
  if (state.data.tree) {
    state.layer.open.add(state.data.tree.id);
    (state.data.tree.kids || []).forEach(k => state.layer.open.add(k.id));
  }
}

function updateNavCounts() {
  if (!state.data) return;
  const i = state.data.info;
  const set = (k, v) => { const el = document.querySelector('.nav-count[data-count="' + k + '"]'); if (el) el.textContent = v; };
  set('frames', i.frames);
  set('colors', i.colors);
  set('components', i.components);
  set('nodes', i.nodes);
  set('images', i.images);
}

function setTab(tab) {
  state.tab = tab;
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  render();
  $('#content').scrollTop = 0;
}

/* ---------------- Toast ---------------- */
let toastTimer = null;
function toast(msg, isError, actionLabel, onAction) {
  const t = $('#toast');
  $('#toastText').textContent = msg;
  t.classList.toggle('error', !!isError);
  const btn = $('#toastAction');
  if (actionLabel) {
    btn.classList.remove('hidden');
    btn.textContent = actionLabel;
    btn.onclick = () => { hideToast(); if (onAction) onAction(); };
  } else btn.classList.add('hidden');
  t.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, actionLabel ? 9000 : 4200);
}
function hideToast() { $('#toast').classList.add('hidden'); }

/* ---------------- 导出 ---------------- */
async function exportAll() {
  if (!state.data) return;
  if (LOCAL) {
    toast('正在浏览器里打包…');
    setTimeout(() => {
      try {
        if (LOCAL.setEditOverrides) LOCAL.setEditOverrides(state.edit.overrides);
        const r = LOCAL.exportZip();
        toast('已生成 ' + r.name + '（' + fmtBytes(r.size) + '），正在下载');
      } catch (e) {
        toast('导出失败：' + e.message, true);
      }
    }, 80);
    return;
  }
  toast('正在导出…');
  try {
    const r = await fetch(jobBase() + '/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ editOverrides: state.edit.overrides || {} })
    }).then(x => x.json());
    if (r.error) return toast(r.error, true);
    state.outputDir = r.dir;
    if (state.data) state.data.outputDir = r.dir;
    $('#outDirText').textContent = r.dir;
    toast('已导出到：' + r.dir, false, '打开文件夹', async () => {
      await fetch(jobBase() + '/open', { method: 'POST' });
    });
  } catch (e) { toast('导出失败：' + e.message, true); }
}

/* 修改输出目录（桌面版）：写服务端配置并更新当前任务的导出子目录 */
async function saveOutputDir(dir) {
  if (LOCAL) return toast('在线版没有本地输出目录，请用「导出全部」下载 zip', true);
  const v = String(dir == null ? '' : dir).trim();
  if (!v) return toast('输出目录不能为空', true);
  try {
    const r = await fetch('/api/settings/output', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir: v })
    }).then(x => x.json());
    if (r.error) return toast(r.error, true);
    const old = (state.data && state.data.outputDir) || state.outputDir || '';
    const seg = old.split(/[\\/]/).filter(Boolean).pop() || '';
    const sep = r.dir.indexOf('\\') >= 0 ? '\\' : '/';
    state.outputDir = r.dir;
    if (state.data) state.data.outputDir = r.dir + (seg ? sep + seg : '');
    const el = $('#outDirText');
    if (el) el.textContent = state.data ? state.data.outputDir : r.dir;
    toast('输出目录已改为：' + (state.data ? state.data.outputDir : r.dir));
    if (state.tab === 'raw') render();
    return r.dir;
  } catch (e) { toast('保存输出目录失败：' + e.message, true); return null; }
}

/* ---------------- 内容渲染 ---------------- */
function render() {
  if (!state.data) return;
  const c = $('#content');
  const map = { overview: renderOverview, preview: renderPreview, canvas: renderCanvas, editor: renderEditor, tokens: renderTokens, components: renderComponents, layers: renderLayers, assets: renderAssets, raw: renderRaw };
  c.innerHTML = (map[state.tab] || renderOverview)();
  if (state.tab === 'layers') renderLayersDetail();
  mountLocalFrames();
  if (state.tab === 'canvas') bindCanvas();
  if (state.tab === 'editor') mountEditorFrame();
  /* 预览/组件 iframe 也套用编辑器里的修改 */
  $$('iframe[data-local-frame],iframe[data-ov-wire]').forEach(wireFrameOverrides);
  if (LOCAL) { const mn = document.getElementById('modalOpenNew'); if (mn) mn.style.display = 'none'; }
}

/* 在线版：把生成好的 HTML 直接用 srcdoc 塞进 iframe（同源，图片用父页面的 blob URL 不会被拦） */
function mountLocalFrames() {
  if (!LOCAL) return;
  $$('iframe[data-local-frame]').forEach(fr => {
    if (fr.dataset.mounted) return;
    fr.dataset.mounted = '1';
    try { fr.srcdoc = LOCAL.previewHtml(fr.dataset.localFrame, Number(fr.dataset.zoom) || 1, fr.dataset.hl || null); } catch (e) { /* ignore */ }
  });
  $$('iframe[data-local-symbol]').forEach(fr => {
    if (fr.dataset.mounted) return;
    fr.dataset.mounted = '1';
    try { fr.srcdoc = LOCAL.symbolHtml(fr.dataset.localSymbol, Number(fr.dataset.zoom) || 1); } catch (e) { /* ignore */ }
  });
}

/* ===== 概览 ===== */
function renderOverview() {
  const d = state.data, i = d.info;
  const stats = [
    ['节点数', i.nodes, false], ['页面', i.pages, false], ['画板 / 界面', i.frames, true],
    ['组件', i.components, true], ['颜色', i.colors, false], ['字体规格', i.textStyles, false],
    ['图片资源', i.images, false], ['变量', i.variables, false], ['解析耗时', (d.elapsedMs || 0) + ' ms', false]
  ];
  let html = '<div class="hero"><div class="hero-main"><h1>' + esc(i.fileName) + '</h1>' +
    '<div class="hero-meta"><span>fig-kiwi v' + i.version + '</span><span>' + fmtBytes(i.fileSize) + '</span>' +
    '<span>' + i.nodes + ' 个节点</span><span>' + i.pages + ' 个页面</span>' +
    (i.exportedAt ? '<span>导出时间 ' + esc(i.exportedAt.slice(0, 10)) + '</span>' : '') + '</div>' +
    '<div class="hero-actions"><button class="btn" data-act="export">导出全部</button>' +
    '<button class="btn ghost" data-act="preview-all">去看预览 →</button></div></div>' +
    (d.thumbUrl ? (i.thumbnailSize && i.thumbnailSize.height && i.thumbnailSize.width / i.thumbnailSize.height > 2.5
      ? '<img class="hero-thumb wide" src="' + d.thumbUrl + '" alt="缩略图">'
      : '<img class="hero-thumb" src="' + d.thumbUrl + '" alt="缩略图">') : '') + '</div>';

  html += '<div class="stats">' + stats.map(([l, v, hl]) =>
    '<div class="stat' + (hl ? ' hl' : '') + '"><div class="num">' + v + '</div><div class="lbl">' + l + '</div></div>').join('') + '</div>';

  html += '<div class="section-title"><h2>页面</h2><span class="sub">点页面里的画板名可以直接跳到预览</span></div><div class="pages-grid">';
  for (const pg of d.pages) {
    const renderCount = pg.frames.filter(f => f.kind === 'render').length;
    const shotCount = pg.frames.filter(f => f.kind === 'image').length;
    html += '<div class="page-card"><h3>' + esc(pg.name) + '</h3><div class="pmeta">' + pg.frames.length + ' 个画板' +
      (shotCount ? ' · 其中 ' + shotCount + ' 张整页截图' : '') + (renderCount ? ' · ' + renderCount + ' 个可渲染' : '') + '</div><div class="chips">';
    for (const f of pg.frames.slice(0, 14)) {
      html += '<span class="chip" data-chip-frame="' + esc(f.id) + '" title="' + esc(f.name) + ' ' + f.w + '×' + f.h + '">' + esc(f.name || '(未命名)') + '</span>';
    }
    if (pg.frames.length > 14) html += '<span class="chip">… 还有 ' + (pg.frames.length - 14) + ' 个</span>';
    html += '</div></div>';
  }
  html += '</div>';

  const counts = Object.entries(i.counts).sort((a, b) => b[1] - a[1]);
  const max = counts[0] ? counts[0][1] : 1;
  html += '<div class="section-title"><h2>节点类型分布</h2></div><div class="bar-list">';
  for (const [k, v] of counts) {
    html += '<div class="bar-row"><span class="t">' + esc(k) + '</span><span class="bar-track"><span class="bar-fill" style="width:' + (v / max * 100).toFixed(1) + '%"></span></span><span class="v">' + v + '</span></div>';
  }
  html += '</div>';
  return html;
}

/* ===== 预览 ===== */
function pageScore(pg) {
  const designLike = /internal|component|design|style|palette|icon|token|brand/i.test(pg.name);
  const shots = pg.frames.filter(f => f.kind === 'image').length;
  const big = pg.frames.filter(f => f.kind === 'render' && f.w >= 700).length;
  return (designLike ? -100 : 0) + shots * 2 + big;
}
function allFrames() {
  const out = [];
  const pages = [...state.data.pages].sort((a, b) => pageScore(b) - pageScore(a));
  for (const pg of pages) for (const f of pg.frames) out.push(Object.assign({ page: pg.name }, f));
  return out;
}
function boxFor(f) {
  if (f.group === 'mobile') return { w: 150, h: 300 };
  if (f.group === 'component') return { w: 130, h: 120 };
  return { w: 360, h: 250 };
}
function normFrameName(name) { return (name || '(未命名)').replace(/^\s*\d+[.\-_\s]+/, ''); }

function renderPreview() {
  const d = state.data;
  const st = state.preview;
  let list = allFrames();
  if (st.page !== 'all') list = list.filter(f => f.page === st.page);
  if (st.group !== 'all') list = list.filter(f => f.group === st.group);
  if (st.q) {
    const q = st.q.toLowerCase();
    list = list.filter(f => (f.name || '').toLowerCase().includes(q) || f.page.toLowerCase().includes(q));
  }

  let html = '<div class="toolbar">' +
    '<select data-filter="page"><option value="all">全部页面</option>' +
    d.pages.map(p => '<option value="' + esc(p.name) + '"' + (st.page === p.name ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' +
    '<div class="seg" data-filter="group">' +
    [['all', '全部'], ['desktop', '桌面'], ['mobile', '移动'], ['component', '组件']].map(([v, l]) =>
      '<button data-group="' + v + '" class="' + (st.group === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
    '<input type="search" placeholder="搜画板名…" data-filter="q" value="' + esc(st.q) + '">' +
    '<span class="grow"></span><span class="count">' + list.length + ' 个画板</span></div>';

  html += '<div class="shots">';
  for (const f of list) {
    const box = boxFor(f);
    /* 组件缩略图完整显示；页面按宽度铺满、上下裁切，这样缩略图里能看清内容 */
    const s = f.group === 'component'
      ? Math.min(1, box.w / Math.max(1, f.w), box.h / Math.max(1, f.h))
      : Math.min(1, box.w / Math.max(1, f.w));
    const cw = Math.max(24, Math.round(f.w * s)), ch = Math.max(24, Math.round(f.h * s));
    let inner;
    if (f.kind === 'image') {
      inner = '<img loading="lazy" src="' + imgUrl(f.image) + '" style="width:' + cw + 'px;height:' + ch + 'px">';
    } else {
      inner = LOCAL
        ? '<iframe scrolling="no" data-local-frame="' + esc(f.id) + '" data-zoom="' + s.toFixed(3) + '" style="width:' + cw + 'px;height:' + ch + 'px"></iframe>'
        : '<iframe loading="lazy" scrolling="no" src="' + previewSrc(f.id, s) + '" style="width:' + cw + 'px;height:' + ch + 'px"></iframe>';
    }
    html += '<figure class="shot" data-open-frame="' + f.id + '" title="' + esc(f.name) + '">' +
      '<span class="tag' + (f.kind === 'image' ? ' img' : '') + '">' + (f.kind === 'image' ? '截图' : '渲染') + '</span>' +
      '<div class="shot-canvas" style="width:' + box.w + 'px;height:' + box.h + 'px;display:flex;justify-content:center;align-items:flex-start">' + inner + '</div>' +
      '<figcaption><b>' + esc(normFrameName(f.name)) + '</b><span>' + f.w + '×' + f.h + '</span></figcaption></figure>';
  }
  html += '</div>';
  if (!list.length) html += '<div class="empty-hint">没有匹配的画板</div>';
  return html;
}

/* ===== 画布：类似 Figma 编辑页，把所有页面的画板按原坐标铺开 ===== */
function canvasPageLayout(pg) {
  const frames = pg.frames || [];
  if (!frames.length) return { w: 320, h: 90, placements: [] };
  const hasPos = frames.every(f => Number.isFinite(f.x) && Number.isFinite(f.y));
  if (!hasPos) {
    const gap = 60;
    let cx = 0, cy = 0, rowH = 0;
    const placements = [];
    for (const f of frames) {
      if (cx > 0 && cx + f.w > 4200) { cx = 0; cy += rowH + gap; rowH = 0; }
      placements.push({ f, x: cx, y: cy });
      cx += f.w + gap;
      rowH = Math.max(rowH, f.h);
    }
    let w = 0;
    for (const p of placements) w = Math.max(w, p.x + p.f.w);
    return { w, h: cy + rowH, placements };
  }
  let minX = Infinity, minY = Infinity;
  for (const f of frames) {
    if (f.x < minX) minX = f.x;
    if (f.y < minY) minY = f.y;
  }
  let w = 0, h = 0;
  const placements = frames.map(f => {
    const x = f.x - minX, y = f.y - minY;
    if (x + f.w > w) w = x + f.w;
    if (y + f.h > h) h = y + f.h;
    return { f, x, y };
  });
  return { w, h, placements };
}

function renderCanvas() {
  const d = state.data;
  const cv = state.canvas;
  const pages = d.pages.filter(p => cv.page === 'all' || p.id === cv.page);
  const headerH = 56;
  const pageGap = 44;
  let worldW = 0, worldH = 0, cursorY = 0, html = '';
  for (const pg of pages) {
    const lay = canvasPageLayout(pg);
    const boxW = Math.max(lay.w, 220);
    const boxH = Math.max(lay.h, 80);
    const framesHtml = [];
    for (const item of lay.placements) {
      const f = item.f;
      let inner;
      if (f.kind === 'image') {
        inner = '<img loading="lazy" draggable="false" src="' + imgUrl(f.image) + '">';
      } else if (LOCAL) {
        inner = '<iframe scrolling="no" data-local-frame="' + esc(f.id) + '" data-zoom="1" style="width:' + f.w + 'px;height:' + f.h + 'px"></iframe>';
      } else {
        inner = '<iframe loading="lazy" scrolling="no" src="' + previewSrc(f.id, 1) + '" style="width:' + f.w + 'px;height:' + f.h + 'px"></iframe>';
      }
      framesHtml.push('<div class="cv-frame" data-open-frame="' + esc(f.id) + '"' + (f.kind !== 'image' ? ' data-hq-frame="' + esc(f.id) + '"' : '') + ' style="left:' + item.x + 'px;top:' + item.y + 'px;width:' + f.w + 'px;height:' + f.h + 'px">' +
        '<div class="cv-label"><b>' + esc(normFrameName(f.name)) + '</b><span>' + f.w + '×' + f.h + '</span></div>' +
        '<div class="cv-frame-body" style="width:' + f.w + 'px;height:' + f.h + 'px">' + inner + '</div></div>');
    }
    html += '<div class="cv-page" style="left:0;top:' + cursorY + 'px;width:' + Math.max(boxW, 300) + 'px;height:' + (headerH + boxH) + 'px">' +
      '<div class="cv-page-head"><b>' + esc(pg.name) + '</b><span>' + pg.frames.length + ' 个画板</span></div>' +
      '<div class="cv-page-body" style="top:' + headerH + 'px;width:' + boxW + 'px;height:' + boxH + 'px">' +
        (framesHtml.length ? framesHtml.join('') : '<div class="cv-empty">此页没有画板</div>') +
      '</div></div>';
    if (boxW > worldW) worldW = boxW;
    cursorY += headerH + boxH + pageGap;
    if (cursorY > worldH) worldH = cursorY;
  }
  if (!pages.length) html = '<div class="cv-empty">没有页面</div>';
  worldW = Math.max(420, worldW + 80);
  worldH = Math.max(220, worldH + 40);
  const totalFrames = d.pages.reduce((s, p) => s + p.frames.length, 0);
  const opts = '<option value="all"' + (cv.page === 'all' ? ' selected' : '') + '>全部页面</option>' +
    d.pages.map(p => '<option value="' + esc(p.id) + '"' + (cv.page === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
  return '<div class="canvas-wrap">' +
    '<div class="canvas-toolbar">' +
      '<select data-canvas-page>' + opts + '</select>' +
      '<span class="count">' + totalFrames + ' 个画板 · ' + d.pages.length + ' 个页面</span>' +
      '<span class="grow"></span>' +
      '<button class="btn tiny ghost" data-canvas-act="zoom-out" title="缩小">−</button>' +
      '<span class="canvas-zoom" data-canvas-zoom>100%</span>' +
      '<button class="btn tiny ghost" data-canvas-act="zoom-in" title="放大">+</button>' +
      '<button class="btn tiny ghost" data-canvas-act="fit" title="适应窗口">适应画布</button>' +
      '<button class="btn tiny ghost" data-canvas-act="one" title="100% 缩放">100%</button>' +
    '</div>' +
    '<div class="canvas-viewport" id="canvasViewport">' +
      '<div class="canvas-world" id="canvasWorld" data-w="' + worldW + '" data-h="' + worldH + '" style="width:' + worldW + 'px;height:' + worldH + 'px">' + html + '</div>' +
      '<div class="canvas-hint">拖动平移 · Ctrl/⌘+滚轮缩放 · 点击画板打开' + (!LOCAL ? ' · 放大后自动切换高保真' : '') + '</div>' +
    '</div>' +
  '</div>';
}

function bindCanvas() {
  const vp = document.getElementById('canvasViewport');
  const world = document.getElementById('canvasWorld');
  if (!vp || !world) return;
  const cv = state.canvas;
  const worldW = Number(world.dataset.w) || 1000;
  const worldH = Number(world.dataset.h) || 700;

  /* 放大到可读尺寸后，自动把可见画板换成 OpenPencil 高保真 PNG（桌面版），并发 2 张 */
  let hqQueue = [], hqActive = 0, hqTimer = null;
  function processHq() {
    while (hqActive < 2 && hqQueue.length) {
      const el = hqQueue.shift();
      if (!el || !el.isConnected) { if (el) delete el.dataset.hqLoading; continue; }
      const id = el.getAttribute('data-hq-frame');
      const img = new Image();
      hqActive++;
      img.onload = function () {
        hqActive--;
        if (el.isConnected) {
          const body = el.querySelector('.cv-frame-body');
          if (body) { body.innerHTML = ''; body.appendChild(img); img.className = 'cv-hq'; }
          el.dataset.hqLoaded = '1';
          delete el.dataset.hqLoading;
        }
        processHq();
      };
      img.onerror = function () {
        hqActive--;
        if (el.isConnected) { el.dataset.hqFail = '1'; delete el.dataset.hqLoading; }
        processHq();
      };
      img.alt = '';
      img.draggable = false;
      img.src = jobBase() + '/op/render?node=' + encodeURIComponent(id) + '&format=png&scale=1';
    }
  }
  function loadVisibleHq() {
    if (LOCAL || !state.opAvailable) return;
    const vr = vp.getBoundingClientRect();
    const nodes = vp.querySelectorAll('.cv-frame[data-hq-frame]');
    for (const el of nodes) {
      if (el.dataset.hqLoaded === '1' || el.dataset.hqLoading === '1' || el.dataset.hqFail === '1') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 180) continue;
      if (r.right < vr.left - 120 || r.left > vr.right + 120 || r.bottom < vr.top - 120 || r.top > vr.bottom + 120) continue;
      el.dataset.hqLoading = '1';
      hqQueue.push(el);
    }
    processHq();
  }
  function scheduleHq() {
    if (hqTimer) clearTimeout(hqTimer);
    hqTimer = setTimeout(function () { hqTimer = null; loadVisibleHq(); }, 160);
  }

  function apply() {
    if (!world.isConnected) return;
    world.style.transform = 'translate(' + cv.x + 'px,' + cv.y + 'px) scale(' + cv.zoom + ')';
    world.dataset.w = worldW; world.dataset.h = worldH;
    const z = document.querySelector('[data-canvas-zoom]');
    if (z) z.textContent = Math.round(cv.zoom * 100) + '%';
    scheduleHq();
  }
  function fit() {
    const vw = vp.clientWidth || 1000, vh = vp.clientHeight || 700;
    let z = Math.min((vw - 48) / worldW, (vh - 48) / worldH, 1);
    if (!isFinite(z) || z <= 0) z = 0.1;
    z = Math.max(0.02, z);
    cv.zoom = z;
    cv.x = Math.max(16, (vw - worldW * z) / 2);
    cv.y = 20;
    apply();
  }
  function zoomAt(factor, cx, cy) {
    const old = cv.zoom;
    const z = Math.max(0.05, Math.min(4, old * factor));
    if (z === old) return;
    cv.x = cx - (cx - cv.x) * (z / old);
    cv.y = cy - (cy - cv.y) * (z / old);
    cv.zoom = z;
    apply();
  }
  function center() { return { x: vp.clientWidth / 2, y: vp.clientHeight / 2 }; }
  if (cv.needsFit) { fit(); cv.needsFit = false; } else apply();

  const wrap = vp.parentElement;
  const sel = wrap.querySelector('[data-canvas-page]');
  if (sel) sel.addEventListener('change', function () {
    state.canvas.page = this.value;
    state.canvas.needsFit = true;
    render();
  });
  wrap.querySelectorAll('[data-canvas-act]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const act = btn.dataset.canvasAct;
      const c = center();
      if (act === 'fit') { fit(); }
      else if (act === 'one') {
        const old = cv.zoom;
        const z = 1;
        cv.x = c.x - (c.x - cv.x) * (z / old);
        cv.y = c.y - (c.y - cv.y) * (z / old);
        cv.zoom = z;
        apply();
        cv.needsFit = false;
      } else if (act === 'zoom-in') zoomAt(1.25, c.x, c.y);
      else if (act === 'zoom-out') zoomAt(0.8, c.x, c.y);
    });
  });
  vp.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = vp.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    } else {
      cv.x -= e.deltaX;
      cv.y -= e.deltaY;
      apply();
    }
  }, { passive: false });

  let drag = null, moved = false, suppressClick = false;
  function onMove(e) {
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!moved && Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    if (moved) {
      vp.classList.add('dragging');
      cv.x = drag.x + dx;
      cv.y = drag.y + dy;
      apply();
    }
  }
  function onUp() {
    if (!drag) return;
    drag = null;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
    vp.classList.remove('dragging');
    if (moved) { suppressClick = true; setTimeout(function () { suppressClick = false; }, 0); }
  }
  vp.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    drag = { sx: e.clientX, sy: e.clientY, x: cv.x, y: cv.y };
    moved = false;
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
  });
  vp.addEventListener('pointerdown', function (e) {
    /* 中键拖动也平移 */
    if (e.button !== 1) return;
    e.preventDefault();
    drag = { sx: e.clientX, sy: e.clientY, x: cv.x, y: cv.y };
    moved = true;
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
  });
  vp.addEventListener('click', function (e) {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}

/* ===== 设计标准 ===== */
function parseColor(str) {
  if (!str) return { hex: '#000', alpha: 1 };
  const m = /^(#[0-9A-Fa-f]{6})(?:@([\d.]+))?$/.exec(str);
  if (!m) return { hex: str, alpha: 1 };
  return { hex: m[1], alpha: m[2] != null ? Number(m[2]) : 1 };
}
function colorCss(str) {
  const p = parseColor(str);
  if (p.alpha >= 1) return p.hex;
  const r = parseInt(p.hex.slice(1, 3), 16), g = parseInt(p.hex.slice(3, 5), 16), b = parseInt(p.hex.slice(5, 7), 16);
  return 'rgba(' + r + ',' + g + ',' + b + ',' + p.alpha + ')';
}
function sectionHead(title, sub, actions) {
  return '<div class="section-title"><h2>' + title + '</h2>' + (sub ? '<span class="sub">' + sub + '</span>' : '') +
    (actions ? '<span class="right row">' + actions + '</span>' : '') + '</div>';
}

function renderTokens() {
  const t = state.data.tokens;
  let html = '<div class="toolbar"><b style="font-size:15px">设计标准</b><span class="count">从节点属性和设计系统画板自动提炼</span>' +
    '<span class="grow"></span>' +
    '<button class="btn tiny ghost" data-act="copy-css">复制 CSS 变量</button>' +
    '<button class="btn tiny ghost" data-act="copy-json">复制 JSON</button></div>';

  if (t.namedColors.length) {
    const items = [];
    for (const c of t.namedColors) for (const v of c.colors) items.push({ name: c.name, value: v });
    html += sectionHead('命名色板', items.length + ' 个') + '<div class="token-grid" data-copy-group="color">';
    for (const it of items) {
      html += '<div class="swatch" data-copy="' + it.value.split('@')[0] + '"><div class="color" style="background:' + colorCss(it.value) + '"></div>' +
        '<div class="meta"><div class="name">' + esc(it.name) + '</div><div class="val">' + esc(it.value).toUpperCase() + '</div></div></div>';
    }
    html += '</div>';
  }

  html += sectionHead('高频颜色', '按出现次数排序，点色块复制色值') + '<div class="token-grid">';
  for (const c of t.topColors.slice(0, 32)) {
    html += '<div class="swatch" data-copy="' + c.color.split('@')[0] + '"><div class="color" style="background:' + colorCss(c.color) + '"></div>' +
      '<div class="meta"><div class="name mono">' + esc(c.color).toUpperCase() + '</div><div class="val">' + c.count + ' 处使用</div></div></div>';
  }
  html += '</div>';

  if (t.typography.length) {
    html += sectionHead('字体规格', t.typography.length + ' 套（字族 ' + t.fontFamilies.length + ' 种）') +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>样张</th><th>字族 / 字重</th><th>字号</th><th>行高</th><th>字距</th><th>使用</th><th>示例文案</th></tr></thead><tbody>';
    for (const ty of t.typography) {
      const fs = Math.min(ty.size, 30);
      html += '<tr><td><span class="type-sample" style="font-family:\'' + esc(ty.family) + '\',sans-serif;font-size:' + fs + 'px;line-height:1.2;font-weight:' +
        (/bold/i.test(ty.style) ? 700 : /medium|semibold/i.test(ty.style) ? 600 : /light/i.test(ty.style) ? 300 : 400) + '">Aa 字体</span></td>' +
        '<td>' + esc(ty.family) + ' <span class="dim">' + esc(ty.style) + '</span></td>' +
        '<td>' + ty.size + 'px</td><td>' + esc(ty.lineHeight) + '</td><td>' + esc(ty.letterSpacing) + '</td>' +
        '<td>' + ty.count + '</td><td class="dim">' + esc(ty.sample) + '</td></tr>';
    }
    html += '</tbody></table></div>';
  }

  if (t.radii.length || t.shadows.length || t.strokeWeights.length) {
    html += sectionHead('圆角 / 阴影 / 描边');
    html += '<div class="row" style="gap:26px;align-items:flex-start;flex-wrap:wrap">';
    if (t.radii.length) {
      html += '<div class="panel" style="padding:14px 16px;min-width:220px"><div class="dim" style="font-size:11.5px;margin-bottom:8px">圆角</div><div class="row">' +
        t.radii.map(r => '<span class="pill" data-copy="' + r.value + '">' + r.value + 'px · ' + r.count + '</span>').join('') + '</div></div>';
    }
    if (t.strokeWeights.length) {
      html += '<div class="panel" style="padding:14px 16px;min-width:180px"><div class="dim" style="font-size:11.5px;margin-bottom:8px">描边宽度</div><div class="row">' +
        t.strokeWeights.map(r => '<span class="pill">' + r.value + 'px · ' + r.count + '</span>').join('') + '</div></div>';
    }
    if (t.shadows.length) {
      html += '<div class="panel" style="padding:14px 16px"><div class="dim" style="font-size:11.5px;margin-bottom:8px">阴影</div>';
      for (const s of t.shadows.slice(0, 8)) {
        const css = (s.type === 'INNER_SHADOW' ? 'inset ' : '') + s.x + 'px ' + s.y + 'px ' + Math.round(s.radius / 2) + 'px ' + s.spread + 'px ' + colorCss(s.color);
        html += '<div class="shadow-chip" style="margin:6px 0"><span class="shadow-demo" style="box-shadow:' + css + '"></span>' +
          '<span class="mono" style="font-size:11px">' + esc(css) + '</span><span class="dim" style="font-size:11px">×' + s.count + '</span></div>';
      }
      html += '</div>';
    }
    html += '</div>';
  }

  if (t.variables.length) {
    html += sectionHead('变量', t.variables.length + ' 个') +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>变量</th><th>类型</th><th>集合</th><th>值</th></tr></thead><tbody>';
    for (const v of t.variables) {
      html += '<tr><td>' + esc(v.name) + '</td><td class="dim">' + esc(v.type) + '</td><td class="dim">' + esc(v.set || '-') + '</td>' +
        '<td class="mono">' + esc(v.values.join(' / ')) + '</td></tr>';
    }
    html += '</tbody></table></div>';
  }

  if (t.fontFamilies.length) {
    html += sectionHead('字体族') + '<div class="row">' +
      t.fontFamilies.map(f => '<span class="pill purple">' + esc(f.family) + ' · ' + f.count + '</span>').join('') + '</div>';
  }
  return html;
}

function tokensToCss() {
  const t = state.data.tokens;
  const lines = [':root {'];
  let n = 0;
  const seen = new Set();
  for (const c of t.namedColors) for (const v of c.colors) {
    const key = '--' + (c.name || '').replace(/[^\w\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').toLowerCase() + '-' + (++n);
    lines.push('  ' + key + ': ' + v + ';');
  }
  for (const c of t.topColors.slice(0, 20)) {
    if (seen.has(c.color)) continue;
    seen.add(c.color);
    lines.push('  --color-' + (++n) + ': ' + c.color + ';');
  }
  for (const ty of t.typography) {
    const safe = (ty.family + '-' + ty.size + '-' + ty.style).replace(/[^\w\u4e00-\u9fa5]+/g, '-').toLowerCase();
    if (seen.has('font-' + safe)) continue;
    seen.add('font-' + safe);
    lines.push('  /* ' + ty.family + ' ' + ty.style + ' ' + ty.size + 'px / ' + ty.lineHeight + ' */');
  }
  for (const r of t.radii) lines.push('  --radius-' + String(r.value).replace('.', '_') + ': ' + r.value + 'px;');
  lines.push('}');
  return lines.join('\n');
}

/* ===== 组件 ===== */
function renderComponents() {
  const d = state.data;
  const st = state.comp;
  let list = d.components;
  if (st.folder !== 'all') list = list.filter(c => c.folder === st.folder);
  if (st.q) { const q = st.q.toLowerCase(); list = list.filter(c => c.name.toLowerCase().includes(q)); }
  let html = '<div class="toolbar">' +
    '<div class="seg" data-filter="comp-folder"><button data-folder="all" class="' + (st.folder === 'all' ? 'on' : '') + '">全部</button>' +
    d.componentFolders.slice(0, 6).map(f => '<button data-folder="' + esc(f.name) + '" class="' + (st.folder === f.name ? 'on' : '') + '">' + esc(f.name) + ' · ' + f.count + '</button>').join('') +
    '</div>' +
    '<input type="search" placeholder="搜组件名…" data-filter="comp-q" value="' + esc(st.q) + '">' +
    '<span class="grow"></span><span class="count">' + list.length + ' 个组件 · 共被实例化 ' + d.info.componentInstances + ' 次</span></div>';

  html += '<div class="comp-grid">';
  for (const c of list) {
    const w = c.size ? c.size.w : 1, h = c.size ? c.size.h : 1;
    const s = Math.min(2.6, 150 / Math.max(1, w), 100 / Math.max(1, h));
    const cw = Math.max(16, Math.round(w * s)), ch = Math.max(16, Math.round(h * s));
    html += '<div class="comp-card" data-open-symbol="' + esc(c.id) + '" title="' + esc(c.name) + '">' +
      '<div class="comp-preview">' + (LOCAL
        ? '<iframe scrolling="no" data-local-symbol="' + esc(c.id) + '" data-zoom="' + s.toFixed(3) + '" style="width:' + cw + 'px;height:' + ch + 'px"></iframe>'
        : '<iframe loading="lazy" scrolling="no" src="' + symbolSrc(c.id, s) + '" style="width:' + cw + 'px;height:' + ch + 'px"></iframe>') + '</div>' +
      '<div class="comp-meta"><div class="comp-name">' + esc(c.name) + '</div>' +
      '<div class="comp-sub"><span>' + (c.size ? c.size.w + '×' + c.size.h : '-') + '</span>' +
      '<span class="comp-uses">被用 ' + c.uses + ' 次</span>' + (c.variant ? '<span class="pill">变体</span>' : '') + '</div></div></div>';
  }
  html += '</div>';
  if (!list.length) html += '<div class="empty-hint">没有匹配的组件</div>';
  return html;
}

/* ===== 图层 ===== */
function renderLayers() {
  const st = state.layer;
  let html = '<div class="toolbar">' +
    '<input type="search" placeholder="搜图层名 / 文案…" data-filter="layer-q" value="' + esc(st.q) + '" style="width:240px">' +
    '<button class="btn tiny ghost" data-act="layer-expand">展开全部</button>' +
    '<button class="btn tiny ghost" data-act="layer-collapse">收起全部</button>' +
    '<span class="grow"></span><span class="count">' + state.data.info.nodes + ' 个图层</span></div>';
  html += '<div class="layers-wrap"><div class="tree-panel"><ul class="tree">' + renderTreeLevel(state.data.tree, st.q) + '</ul></div>' +
    '<div class="detail-panel" id="layerDetail"></div></div>';
  return html;
}
function nodeMatches(n, q) {
  if (!q) return true;
  const s = (n.name || '') + ' ' + (n.text || '') + ' ' + n.type;
  return s.toLowerCase().includes(q);
}
function subtreeMatches(n, q) {
  if (nodeMatches(n, q)) return true;
  return (n.kids || []).some(k => subtreeMatches(k, q));
}
function renderTreeLevel(node, q) {
  if (!node) return '';
  if (q && !subtreeMatches(node, q)) return '';
  const st = state.layer;
  const kids = q ? (node.kids || []).filter(k => subtreeMatches(k, q)) : (node.kids || []);
  const open = q ? true : st.open.has(node.id);
  const hasKids = (node.kids || []).length > 0;
  const sel = st.sel === node.id ? ' sel' : '';
  let html = '<li><div class="node-row' + sel + '" data-node="' + esc(node.id) + '">' +
    '<span class="caret ' + (hasKids ? (open ? 'open' : '') : 'none') + '" data-caret="' + esc(node.id) + '">▶</span>' +
    '<span class="type-dot type-' + esc(node.type) + '"></span>' +
    '<span class="nm">' + esc(node.name || '(未命名)') + '</span>' +
    (node.text ? '<span class="dim" style="font-size:11px;overflow:hidden;text-overflow:ellipsis;max-width:220px">“' + esc(node.text.slice(0, 30)) + '”</span>' : '') +
    '<span class="sz">' + (node.w ? node.w + '×' + node.h : '') + '</span></div>';
  if (hasKids && open) {
    html += '<ul class="tree">' + kids.map(k => renderTreeLevel(k, q)).join('') + '</ul>';
  }
  return html + '</li>';
}
function renderLayersDetail() {
  const box = $('#layerDetail');
  if (!box) return;
  const n = state.layer.sel && state.nodeMap.get(state.layer.sel);
  if (!n) { box.innerHTML = '<h3>图层详情</h3><div class="dim" style="font-size:12px">在左边点一个图层看看</div>'; return; }
  const parent = state.parentMap.get(n.id);
  const fi = findFrameOf(n.id);
  let html = '<h3>图层详情</h3>' +
    '<div class="detail-row"><span class="k">名称</span><span class="v">' + esc(n.name || '(未命名)') + '</span></div>' +
    '<div class="detail-row"><span class="k">类型</span><span class="v">' + esc(n.type) + '</span></div>' +
    '<div class="detail-row"><span class="k">节点 ID</span><span class="v mono">' + esc(n.id) + '</span></div>' +
    '<div class="detail-row"><span class="k">尺寸</span><span class="v">' + n.w + ' × ' + n.h + '</span></div>' +
    '<div class="detail-row"><span class="k">可见</span><span class="v">' + (n.visible ? '是' : '否') + '</span></div>' +
    '<div class="detail-row"><span class="k">子图层</span><span class="v">' + (n.kids ? n.kids.length : 0) + ' 个</span></div>' +
    '<div class="detail-row"><span class="k">父图层</span><span class="v">' + (parent ? esc(parent.name || parent.type) : '-') + '</span></div>' +
    (n.text ? '<div class="detail-row"><span class="k">文案</span><span class="v">' + esc(n.text) + '</span></div>' : '');
  if (fi) {
    html += '<div class="detail-row"><span class="k">所在画板</span><span class="v">' + esc(fi.frame.name) + '</span></div>';
    html += '<button class="btn primary" data-act="locate-node" data-node="' + esc(n.id) + '">在预览中定位</button>';
  } else {
    html += '<div class="dim" style="font-size:11.5px;margin-top:12px">这个图层不属于任何顶层画板，无法定位预览。</div>';
  }
  box.innerHTML = html;
}
function findFrameOf(nodeId) {
  let cur = nodeId, guard = 0;
  while (cur && guard++ < 300) {
    if (state.frameIndex.has(cur)) return state.frameIndex.get(cur);
    const p = state.parentMap.get(cur);
    cur = p ? p.id : null;
  }
  return null;
}

/* ===== 资源 ===== */
function renderAssets() {
  const st = state.assetsFilter || 'all';
  const list = state.data.assets.filter(a => st === 'all' || (st === 'unused' ? !a.uses : a.uses > 0));
  let html = '<div class="toolbar"><div class="seg" data-filter="asset-tab">' +
    [['all', '全部'], ['used', '被引用'], ['unused', '未引用']].map(([v, l]) =>
      '<button data-asset-tab="' + v + '" class="' + (st === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
    '<span class="grow"></span><span class="count">' + list.length + ' 张图片 · 共 ' + fmtBytes(state.data.assets.reduce((s, a) => s + a.bytes, 0)) + '</span></div>';
  html += '<div class="asset-grid">';
  for (const a of list) {
    html += '<div class="asset" data-open-asset="' + esc(a.hash) + '" title="' + esc(a.hash) + '">' +
      '<div class="thumb"><img loading="lazy" src="' + imgUrl(a.hash) + '"></div>' +
      '<div class="am"><div class="an">' + esc(a.hash.slice(0, 12)) + '…</div>' +
      '<div class="as">' + a.w + '×' + a.h + ' · ' + fmtBytes(a.bytes) + ' · ' + (a.uses ? '被用 ' + a.uses + ' 次' : '未引用') + '</div></div></div>';
  }
  html += '</div>';
  if (!list.length) html += '<div class="empty-hint">没有匹配的图片</div>';
  return html;
}

/* ===== 原始数据 ===== */
const RAW_FILES = [
  ['提炼.md', '设计标准 / 组件 / 页面 / 资源，一页看完'],
  ['report.md', '解析概览与产物说明'],
  ['outline.txt', '完整节点树（含绝对坐标）'],
  ['screens-text.md', '按页面与画板分组的全部文案'],
  ['设计标准.json', '配色 / 字体 / 圆角 / 阴影 / 变量'],
  ['组件.json', '组件清单与使用次数'],
  ['页面.json', '页面与画板列表'],
  ['资源.json', '图片资源与引用关系'],
  ['schema.txt', '从 .fig 里提取的 Kiwi Schema 定义']
];
function renderRaw() {
  let html = '<div class="toolbar"><b style="font-size:15px">原始数据</b><span class="count">这些文件在导出后可离线查看</span>' +
    '<span class="grow"></span><button class="btn tiny ghost" data-act="export">导出全部</button></div><div class="raw-grid">';
  for (const [name, desc] of RAW_FILES) {
    html += '<div class="raw-card"><b>' + name + '</b><span>' + desc + '</span><div class="row">' +
      '<button class="btn tiny" data-view-file="' + name + '">查看</button>' +
      '<a class="btn tiny ghost" style="text-decoration:none" href="' + (LOCAL ? LOCAL.fileDownloadUrl(name) : jobBase() + '/file?name=' + encodeURIComponent(name)) + '" download="' + name + '">下载</a></div></div>';
  }
  html += '</div>';
  const hf = state.data.handoff || [];
  if (hf.length) {
    html += '<div class="section-title"><h2>交付模板</h2><span class="sub">全局总览 + 每页「页面标准」+ 通用 / React / Vue / 原生 HTML 多套提示词（含动效与验收清单）</span></div><div class="raw-grid">';
    for (const f of hf) {
      const label = f.kind === 'index' ? '交付模板索引'
        : (f.kind === 'overview' ? '全局交付总览'
          : (f.kind === 'prompt-global' ? '全局实现提示词'
            : ((f.page || '') + ' · ' + (f.title || (f.kind === 'prompt' ? '实现提示词' : '页面标准')))));
      const desc = f.kind === 'index' ? '所有交付文件索引'
        : (f.kind === 'overview' ? '全局设计标准 / 页面 / 组件 / 流程 / 模板矩阵'
          : (f.kind === 'prompt-global' ? '整份稿子的实施顺序与动效原则'
            : (f.kind === 'prompt' ? f.name.split('/').pop() : '页面交付标准')));
      html += '<div class="raw-card"><b>' + esc(label) + '</b><span>' + esc(desc) + '</span><div class="row">' +
        '<button class="btn tiny" data-view-file="' + esc(f.name) + '">查看</button>' +
        '<a class="btn tiny ghost" style="text-decoration:none" href="' + (LOCAL ? LOCAL.fileDownloadUrl(f.name) : jobBase() + '/file?name=' + encodeURIComponent(f.name)) + '" download="' + esc(f.name.split('/').pop()) + '">下载</a></div></div>';
    }
    html += '</div>';
  }
  html += '<div id="rawPreview"></div>';
  html += '<div class="section-title"><h2>输出目录</h2></div><div class="panel dim" style="padding:14px 16px;font-size:12.5px">' +
    '点右上角“导出全部”会把上面所有数据、交付模板、全部图片、稿子自带的整页截图、一个可双击打开的 <code>预览.html</code> 一起写到下面这个目录（每份稿子会建一个子目录）。' +
    '<div class="outdir-row">' +
    '<input class="outdir-input" id="outDirInput" spellcheck="false" value="' + esc(state.data.outputDir || state.outputDir) + '"' + (LOCAL ? ' disabled' : '') + '>' +
    (LOCAL ? '' : '<button class="btn tiny ghost" data-act="pick-out">选择文件夹…</button>' +
      '<button class="btn tiny ghost" data-act="save-out">保存</button>' +
      '<button class="btn tiny ghost" data-act="open-out">打开</button>') +
    '</div>' +
    (LOCAL ? '<div class="outdir-note">在线版没有本地输出目录，请用右上角「导出全部」下载 zip。</div>'
      : '<div class="outdir-note">默认在「文档\\Handoff\\解析结果」，也可以改成任意目录；更改后会自动记住，下次启动继续使用。</div>') +
    '</div>';
  return html;
}

/* ---------------- 内容事件 ---------------- */
async function onContentClick(e) {
  const t = e.target;
  const closest = sel => t.closest(sel);
  const f = state.data;

  /* 复制 */
  const copyEl = closest('[data-copy]');
  if (copyEl) {
    const v = copyEl.getAttribute('data-copy');
    copyText(v);
    toast('已复制 ' + v);
    copyEl.classList.add('copy-flash');
    setTimeout(() => copyEl.classList.remove('copy-flash'), 500);
    return;
  }

  const act = closest('[data-act]');
  if (act) {
    const a = act.getAttribute('data-act');
    if (a === 'export') return exportAll();
    if (a === 'save-out') {
      const inp = document.getElementById('outDirInput');
      return saveOutputDir(inp ? inp.value : '');
    }
    if (a === 'pick-out') {
      if (LOCAL) return toast('在线版没有本地输出目录', true);
      try {
        const r = await fetch('/api/settings/pick-output', { method: 'POST' }).then(x => x.json());
        if (r.error) return toast(r.error, true);
        if (r.canceled || !r.dir) return;
        const inp = document.getElementById('outDirInput');
        if (inp) inp.value = r.dir;
        await saveOutputDir(r.dir);
      } catch (e) { toast('选择文件夹失败：' + e.message, true); }
      return;
    }
    if (a === 'open-out') {
      if (LOCAL) return toast('在线版没有本地输出目录', true);
      try {
        const r = await fetch('/api/open-output', { method: 'POST' }).then(x => x.json());
        toast(r.ok ? '已打开：' + r.dir : '打不开文件夹，路径：' + r.dir);
      } catch (e) { toast('打开失败', true); }
      return;
    }
    if (a === 'preview-all') return setTab('preview');
    if (a === 'edit-undo') return editUndo();
    if (a === 'edit-redo') return editRedo();
    if (a === 'edit-reset') return editResetAll();
    if (a === 'edit-export-overrides') return editExportOverrides();
    if (a === 'edit-op-preview') {
      const fi = state.frameIndex.get(state.edit.frameId);
      if (fi) openFrameModal(fi.frame, fi.page, null, true);
      return;
    }
    if (a === 'edit-export-html') return editExportHtml();
    if (a === 'edit-select-parent') {
      const cur = state.edit.selected;
      const p = cur && state.parentMap.get(cur);
      if (p) selectEditNode(p.id);
      return;
    }
    if (a === 'edit-reset-node') {
      const id = state.edit.selected;
      if (id) { delete state.edit.overrides[id]; pushOverrides(); refreshInspector(); updateEditorStatus(); }
      return;
    }
    if (a === 'copy-css') { copyText(tokensToCss()); return toast('CSS 变量已复制'); }
    if (a === 'copy-json') { copyText(JSON.stringify(f.tokens, null, 2)); return toast('设计标准 JSON 已复制'); }
    if (a === 'layer-expand') { expandAll(state.data.tree); render(); return; }
    if (a === 'layer-collapse') { state.layer.open = new Set([state.data.tree.id]); render(); return; }
    if (a === 'locate-node') {
      const id = act.getAttribute('data-node');
      const fi = findFrameOf(id);
      if (fi) openFrameModal(fi.frame, fi.page, id);
      else toast('找不到所在画板', true);
      return;
    }
  }

  /* 概览里的画板 chip */
  const chip = closest('[data-chip-frame]');
  if (chip) {
    const id = chip.getAttribute('data-chip-frame');
    const fi = state.frameIndex.get(id);
    if (fi) openFrameModal(fi.frame, fi.page);
    return;
  }

  /* 预览卡片 */
  const frameEl = closest('[data-open-frame]');
  if (frameEl) {
    const id = frameEl.getAttribute('data-open-frame');
    const fi = state.frameIndex.get(id);
    if (fi) openFrameModal(fi.frame, fi.page);
    return;
  }
  /* 组件卡片 */
  const compEl = closest('[data-open-symbol]');
  if (compEl) return openSymbolModal(compEl.getAttribute('data-open-symbol'));

  /* 资源 */
  const assetEl = closest('[data-open-asset]');
  if (assetEl) {
    const hash = assetEl.getAttribute('data-open-asset');
    const a = state.data.assets.find(x => x.hash === hash);
    openImageModal(a);
    return;
  }

  /* 图层行 */
  const caret = closest('[data-caret]');
  if (caret) {
    const id = caret.getAttribute('data-caret');
    if (state.layer.open.has(id)) state.layer.open.delete(id); else state.layer.open.add(id);
    e.stopPropagation();
    const open = state.layer.open.has(id);
    caret.classList.toggle('open', open);
    const li = caret.closest('li');
    const sub = li && li.querySelector(':scope > ul.tree');
    if (open && !sub) {
      /* 重新渲染这一层，最省事 */
      const scrollTop = $('.tree-panel') ? $('.tree-panel').scrollTop : 0;
      render();
      const p = $('.tree-panel'); if (p) p.scrollTop = scrollTop;
    } else if (!open && sub) sub.remove();
    return;
  }
  const row = closest('[data-node]');
  if (row && state.tab === 'layers') {
    state.layer.sel = row.getAttribute('data-node');
    $$('.node-row.sel').forEach(x => x.classList.remove('sel'));
    row.classList.add('sel');
    renderLayersDetail();
    return;
  }

  /* 原始数据查看 */
  const view = closest('[data-view-file]');
  if (view) {
    const name = view.getAttribute('data-view-file');
    const box = $('#rawPreview');
    if (box) {
      box.innerHTML = '<pre class="raw-view">加载中…</pre>';
      try {
        const text = LOCAL ? LOCAL.fileText(name) : await fetch(jobBase() + '/file?name=' + encodeURIComponent(name)).then(r => r.text());
        box.innerHTML = '<pre class="raw-view">' + esc(text) + '</pre>';
      } catch (err) { box.innerHTML = '<pre class="raw-view">加载失败</pre>'; }
    }
    return;
  }
}

function onContentChange(e) {
  const t = e.target;
  if (t.dataset.filter === 'page') { state.preview.page = t.value; render(); }
  if (t.dataset.filter === 'edit-frame') { state.edit.frameId = t.value; state.edit.selected = null; render(); }
  if (t.dataset.edit) onEditInput(t);
}
let inputTimer = null;
function onContentInput(e) {
  const t = e.target;
  if (t.dataset.edit) { onEditInput(t); return; }
  if (t.dataset.filter === 'q') {
    state.preview.q = t.value.trim();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => { const s = t.selectionStart; render(); const el = $('[data-filter="q"]'); if (el) { el.focus(); el.setSelectionRange(s, s); } }, 180);
  } else if (t.dataset.filter === 'layer-q') {
    state.layer.q = t.value.trim();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => { const s = t.selectionStart; render(); const el = $('[data-filter="layer-q"]'); if (el) { el.focus(); el.setSelectionRange(s, s); } }, 200);
  } else if (t.dataset.filter === 'comp-q') {
    state.comp.q = t.value.trim();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => { const s = t.selectionStart; render(); const el = $('[data-filter="comp-q"]'); if (el) { el.focus(); el.setSelectionRange(s, s); } }, 200);
  }
}
/* seg 按钮 & 分组按钮（用 mousedown 提前于 change） */
document.addEventListener('click', e => {
  const g = e.target.closest('[data-group]');
  if (g) { state.preview.group = g.getAttribute('data-group'); render(); return; }
  const f = e.target.closest('[data-folder]');
  if (f) { state.comp.folder = f.getAttribute('data-folder'); render(); return; }
  const at = e.target.closest('[data-asset-tab]');
  if (at) { state.assetsFilter = at.getAttribute('data-asset-tab'); render(); return; }
  const ez = e.target.closest('[data-zoom]');
  if (ez) { state.edit.zoom = Number(ez.getAttribute('data-zoom')) || 1; render(); return; }
  const open = e.target.closest('[data-open-frame],[data-open-symbol],[data-open-asset]');
  /* 这些已在 onContentClick 处理，这里避免重复 */
});

function expandAll(node) {
  if (!node) return;
  state.layer.open.add(node.id);
  (node.kids || []).forEach(expandAll);
}

/* ---------------- 弹窗 ---------------- */
function openFrameModal(frame, pageName, highlightId, hqStart) {
  const innerW = Math.max(320, window.innerWidth * 0.92 - 60);
  const innerH = Math.max(240, window.innerHeight * 0.92 - 120);
  const fit = Math.min(1, innerW / Math.max(1, frame.w), innerH / Math.max(1, frame.h));
  state.modal = {
    type: 'frame', id: frame.id, frame, fit, zoom: fit, hl: highlightId || null,
    title: pageName + ' / ' + normFrameName(frame.name) + '  ' + frame.w + '×' + frame.h,
    src: '', hq: !!hqStart
  };
  $('#modalTitle').innerHTML = esc(pageName) + ' / ' + esc(normFrameName(frame.name)) + ' <span>' + frame.w + '×' + frame.h + '</span>';
  if (frame.kind === 'image') {
    state.modal.type = 'image';
    state.modal.src = imgUrl(frame.image);
    $('#modalBody').innerHTML = '<img src="' + state.modal.src + '">';
    state.modal.zoom = 1; state.modal.fit = 1;
  } else {
    if (state.modal.hq && !LOCAL && state.opAvailable) renderModalHq();
    else renderModalFrame();
  }
  updateModalHqButton();
  $('#modalZoomLabel').textContent = Math.round(state.modal.zoom * 100) + '%';
  $('#modal').classList.remove('hidden');
}
function renderModalFrame() {
  const m = state.modal;
  m.hq = false;
  const f = m.frame;
  const zoom = m.zoom;
  updateModalHqButton();
  m.src = previewSrc(f.id, zoom, m.hl);
  if (LOCAL) {
    $('#modalBody').innerHTML = '<iframe id="modalFrame" scrolling="no" style="width:' + Math.round(f.w * zoom) + 'px;height:' + Math.round(f.h * zoom) + 'px"></iframe>';
    const fr = document.getElementById('modalFrame');
    if (fr) fr.srcdoc = LOCAL.previewHtml(f.id, zoom, m.hl);
  } else {
    $('#modalBody').innerHTML = '<iframe src="' + m.src + '" style="width:' + Math.round(f.w * zoom) + 'px;height:' + Math.round(f.h * zoom) + 'px"></iframe>';
  }
  $('#modalZoomLabel').textContent = Math.round(zoom * 100) + '%';
}
function openSymbolModal(symbolId) {
  const c = state.data.components.find(x => x.id === symbolId);
  const innerW = Math.max(320, window.innerWidth * 0.92 - 60);
  const innerH = Math.max(240, window.innerHeight * 0.92 - 120);
  const w = c && c.size ? c.size.w : 200, h = c && c.size ? c.size.h : 200;
  const fit = Math.min(2, innerW / Math.max(1, w), innerH / Math.max(1, h));
  state.modal = { type: 'symbol', id: symbolId, fit, zoom: fit, src: '', comp: c };
  $('#modalTitle').innerHTML = '组件 / ' + esc(c ? c.name : symbolId) + ' <span>' + w + '×' + h + '</span>';
  renderModalSymbol();
  $('#modal').classList.remove('hidden');
}
function renderModalSymbol() {
  const m = state.modal;
  updateModalHqButton();
  const w = m.comp && m.comp.size ? m.comp.size.w : 200, h = m.comp && m.comp.size ? m.comp.size.h : 200;
  m.src = symbolSrc(m.id, m.zoom);
  if (LOCAL) {
    $('#modalBody').innerHTML = '<iframe id="modalSymbolFrame" scrolling="no" style="width:' + Math.round(w * m.zoom) + 'px;height:' + Math.round(h * m.zoom) + 'px"></iframe>';
    const fr = document.getElementById('modalSymbolFrame');
    if (fr) fr.srcdoc = LOCAL.symbolHtml(m.id, m.zoom);
  } else {
    $('#modalBody').innerHTML = '<iframe src="' + m.src + '" style="width:' + Math.round(w * m.zoom) + 'px;height:' + Math.round(h * m.zoom) + 'px"></iframe>';
  }
  $('#modalZoomLabel').textContent = Math.round(m.zoom * 100) + '%';
}
function openImageModal(a) {
  if (!a) return;
  state.modal = { type: 'asset', id: a.hash, src: imgUrl(a.hash), fit: 1, zoom: 1 };
  $('#modalTitle').innerHTML = '图片 <span>' + a.w + '×' + a.h + ' · ' + fmtBytes(a.bytes) + ' · ' + (a.uses ? '被引用 ' + a.uses + ' 次' : '未引用') + '</span>';
  $('#modalBody').innerHTML = '<img src="' + imgUrl(a.hash) + '" style="max-width:100%;max-height:100%">';
  $('#modalZoomLabel').textContent = '100%';
  updateModalHqButton();
  $('#modal').classList.remove('hidden');
}
function setModalZoom(z) {
  const m = state.modal;
  if (!m.type || m.type === 'asset' || m.type === 'image') return;
  m.zoom = Math.max(0.02, Math.min(6, z));
  if (m.type === 'frame') { if (m.hq) renderModalHq(); else renderModalFrame(); }
  else if (m.type === 'symbol') renderModalSymbol();
}
function closeModal() {
  $('#modal').classList.add('hidden');
  $('#modalBody').innerHTML = '';
  state.modal = { type: null, id: null, zoom: 1, fit: 1, src: '', title: '', hq: false };
  updateModalHqButton();
}

/* ---------------- 工具 ---------------- */
async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) return await navigator.clipboard.writeText(text);
  } catch (e) { /* fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) { /* ignore */ }
  ta.remove();
}

/* ================= 编辑器 ================= */
function editorFrames() {
  if (!state.data) return [];
  const out = [];
  for (const pg of state.data.pages) {
    for (const f of pg.frames) if (f.kind === 'render') out.push(Object.assign({ page: pg.name }, f));
  }
  return out;
}
function pickEditorFrame() {
  const list = editorFrames();
  if (!list.length) return null;
  if (state.edit.frameId) {
    const hit = list.find(f => f.id === state.edit.frameId);
    if (hit) return hit;
  }
  /* 默认挑一个「成品界面」：成品页 > 设计系统页，移动/桌面画板 > 组件缩略图 */
  const pageMap = new Map(state.data.pages.map(pg => [pg.name, pg]));
  const badName = /thumbnail|cover|banner|preview|poster|hero|palette|token|style|guide|brand/i;
  const scoreOf = f => {
    const pg = pageMap.get(f.page);
    let sc = (pg ? pageScore(pg) : 0) * 20;
    if (f.group === 'mobile') sc += 40;
    else if (f.group === 'desktop') sc += 25;
    else if (f.group === 'component') sc -= 80;
    if (badName.test(f.name || '')) sc -= 60;
    if (badName.test(f.page || '')) sc -= 40;
    if (f.w >= 300 && f.h >= 300) sc += 15;
    return sc;
  };
  list.sort((a, b) => scoreOf(b) - scoreOf(a));
  const pick = list[0];
  state.edit.frameId = pick.id;
  if (pick.w > 1400 && (state.edit.zoom || 1) === 1) state.edit.zoom = 0.5;
  return pick;
}

function renderEditor() {
  if (!state.data) return '';
  const list = editorFrames();
  if (!list.length) return '<div class="empty-hint">这个文件里没有可渲染的画板（可能全是截图画板），暂时没法编辑。</div>';
  const f = pickEditorFrame();
  const zoom = state.edit.zoom || 1;
  const count = Object.keys(state.edit.overrides).length;
  let html = '<div class="toolbar editor-toolbar">' +
    '<b style="font-size:15px">编辑器</b>' +
    '<select data-filter="edit-frame" title="选择要编辑的画板">' +
    list.map(x => '<option value="' + esc(x.id) + '"' + (x.id === f.id ? ' selected' : '') + '>' + esc(x.page + ' / ' + normFrameName(x.name)) + ' · ' + x.w + '×' + x.h + '</option>').join('') +
    '</select>' +
    '<div class="seg" data-filter="edit-zoom">' + [0.25, 0.5, 1, 2].map(z =>
      '<button data-zoom="' + z + '" class="' + (Math.abs(zoom - z) < 1e-6 ? 'on' : '') + '">' + Math.round(z * 100) + '%</button>').join('') + '</div>' +
    '<span class="grow"></span>' +
    '<span class="count">' + (count ? '已修改 ' + count + ' 个节点' : '点画板里的元素开始修改') + '</span>' +
    '<button class="btn tiny ghost" data-act="edit-undo"' + (state.edit.history.length ? '' : ' disabled') + '>撤销</button>' +
    '<button class="btn tiny ghost" data-act="edit-redo"' + (state.edit.redo.length ? '' : ' disabled') + '>重做</button>' +
    '<button class="btn tiny ghost" data-act="edit-reset"' + (count ? '' : ' disabled') + '>清空修改</button>' +
    '<button class="btn tiny" data-act="edit-export-overrides"' + (count ? '' : ' disabled') + '>导出修改 JSON</button>' +
    ((state.opAvailable && !LOCAL) ? '<button class="btn tiny" data-act="edit-op-preview">高保真预览</button>' : '') +
    '<button class="btn tiny ghost" data-act="edit-export-html">导出修改后 HTML</button>' +
    '</div>';
  html += '<div class="editor-layout"><div class="editor-canvas" id="editorCanvas">' +
    '<iframe id="editFrame" scrolling="no"></iframe></div>' +
    '<aside class="inspector" id="inspector">' + inspectorHtml() + '</aside></div>';
  return html;
}

function mountEditorFrame() {
  const f = pickEditorFrame();
  if (!f) return;
  const fr = document.getElementById('editFrame');
  if (!fr) return;
  const zoom = state.edit.zoom || 1;
  fr.style.width = Math.round(f.w * zoom) + 'px';
  fr.style.height = Math.round(f.h * zoom) + 'px';
  fr.onload = () => setTimeout(pushOverrides, 30);
  if (LOCAL) fr.srcdoc = LOCAL.previewHtml(f.id, zoom, null, true);
  else fr.src = previewSrc(f.id, zoom, null) + '&edit=1';
}

function pushOverrides() {
  const fr = document.getElementById('editFrame');
  if (fr && fr.contentWindow && typeof fr.contentWindow.__figApplyOverrides === 'function') {
    try { fr.contentWindow.__figApplyOverrides(state.edit.overrides, state.edit.selected); } catch (e) { /* ignore */ }
    return true;
  }
  /* 服务端模式 iframe 还在加载时，重试几次 */
  if (fr && !fr.dataset.applyRetry) {
    fr.dataset.applyRetry = '1';
    let n = 0;
    const timer = setInterval(() => {
      n++;
      const ok = fr.contentWindow && typeof fr.contentWindow.__figApplyOverrides === 'function';
      if (ok) {
        clearInterval(timer);
        delete fr.dataset.applyRetry;
        try { fr.contentWindow.__figApplyOverrides(state.edit.overrides, state.edit.selected); } catch (e) { }
      } else if (n > 40) {
        clearInterval(timer);
        delete fr.dataset.applyRetry;
      }
    }, 120);
  }
}

function wireFrameOverrides(fr) {
  if (!fr || fr.dataset.ovWired) return;
  fr.dataset.ovWired = '1';
  fr.addEventListener('load', () => {
    const ov = state.edit.overrides;
    if (!ov || !Object.keys(ov).length) return;
    try {
      if (fr.contentWindow && typeof fr.contentWindow.__figApplyOverrides === 'function') {
        fr.contentWindow.__figApplyOverrides(ov, null);
      }
    } catch (e) { /* ignore */ }
  });
}

function selectEditNode(id) {
  state.edit.selected = id;
  refreshInspector();
  pushOverrides();
}

function refreshInspector() {
  const box = document.getElementById('inspector');
  if (box) box.innerHTML = inspectorHtml();
}

function liveOf(id) {
  const fr = document.getElementById('editFrame');
  try {
    if (fr && fr.contentWindow && typeof fr.contentWindow.__figGetLive === 'function') return fr.contentWindow.__figGetLive(id);
  } catch (e) { /* ignore */ }
  return null;
}

function toHex(css) {
  if (!css) return '#ffffff';
  const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/i.exec(css);
  if (m) return '#' + [1, 2, 3].map(i => Math.max(0, Math.min(255, Math.round(Number(m[i])))).toString(16).padStart(2, '0')).join('');
  if (/^#[0-9a-f]{6}$/i.test(css)) return css.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(css)) return '#' + css.slice(1).split('').map(c => c + c).join('');
  return '#ffffff';
}
function numOf(css) {
  const v = parseFloat(String(css || '').replace(/[^\d.\-]/g, ''));
  return isNaN(v) ? '' : Math.round(v * 100) / 100;
}

function inspectorHtml() {
  const id = state.edit.selected;
  if (!id) {
    return '<h3>属性</h3><div class="inspector-hint">在左边画板里<b>点一下</b>文字或图形，就能在这里修改。<br><br>' +
      '· 文字：改文案、颜色、字号、字重、字距<br>' +
      '· 图形：改填充色、圆角、透明度<br>' +
      '· 位置：X/Y 偏移<br><br>' +
      '所有修改只影响当前预览和导出，<b>不会改动 .fig 源文件</b>，随时可以「清空修改」。</div>';
  }
  const n = state.nodeMap.get(id) || {};
  const live = liveOf(id) || {};
  const ov = state.edit.overrides[id] || {};
  const isText = n.type === 'TEXT' || n.text != null;
  const F = (label, inner) => '<div class="field"><label>' + label + '</label>' + inner + '</div>';

  let html = '<h3>' + esc(n.name || n.type || id) + ' <span class="dim" style="font-weight:400">' + esc(n.type || '') + '</span></h3>' +
    '<div class="dim editor-node-id">' + esc(id) + ' · ' + (n.w || 0) + '×' + (n.h || 0) + '</div>';

  if (isText) {
    html += F('文案', '<textarea data-edit="text">' + esc(ov.text != null ? ov.text : (n.text || live.text || '')) + '</textarea>');
    html += F('文字色', '<input type="color" data-edit="color" value="' + toHex(ov.color || live.color) + '">');
    html += F('字号', '<input type="number" step="1" min="1" data-edit="fontSize" value="' + (ov.fontSize != null ? ov.fontSize : numOf(live.fontSize)) + '">');
    html += F('字重', '<select data-edit="fontWeight">' + ['300', '400', '500', '600', '700', '800'].map(w =>
      '<option value="' + w + '"' + (String(ov.fontWeight || numOf(live.fontWeight) || '400') === w ? ' selected' : '') + '>' + w + '</option>').join('') + '</select>');
    html += F('字距', '<input type="number" step="0.5" data-edit="letterSpacing" value="' + (ov.letterSpacing != null ? ov.letterSpacing : 0) + '">');
  } else {
    html += F('填充色', '<input type="color" data-edit="bg" value="' + toHex(ov.bg || live.bg) + '">');
    html += F('圆角', '<input type="number" step="1" min="0" data-edit="radius" value="' + (ov.radius != null ? ov.radius : numOf(live.radius)) + '">');
    html += F('透明度', '<input type="number" step="5" min="0" max="100" data-edit="opacity" value="' + Math.round((ov.opacity != null ? Number(ov.opacity) : (numOf(live.opacity) || 1)) * 100) + '">');
  }
  html += F('X 偏移', '<input type="number" step="1" data-edit="dx" value="' + (ov.dx || 0) + '">');
  html += F('Y 偏移', '<input type="number" step="1" data-edit="dy" value="' + (ov.dy || 0) + '">');
  html += '<div class="field"><label>可见</label><label class="check"><input type="checkbox" data-edit="hidden"' + (ov.hidden ? ' checked' : '') + '> 隐藏这个元素</label></div>';
  html += '<div class="row" style="margin-top:12px;gap:8px">' +
    '<button class="btn tiny ghost" data-act="edit-select-parent">选中父级</button>' +
    '<button class="btn tiny ghost" data-act="edit-reset-node">重置该元素</button></div>';
  return html;
}

function onEditInput(t) {
  const id = state.edit.selected;
  if (!id) return;
  const key = t.dataset.edit;
  let val;
  if (key === 'hidden') val = !!t.checked;
  else if (key === 'opacity') val = t.value === '' ? '' : Math.max(0, Math.min(1, Number(t.value) / 100));
  else if (t.type === 'number') val = t.value === '' ? '' : Number(t.value);
  else val = t.value;
  setEditProp(id, key, val);
}

function setEditProp(id, key, val) {
  const ov = state.edit.overrides;
  let cur = ov[id] || {};
  state.edit.history.push({ frameId: state.edit.frameId, overrides: JSON.stringify(ov) });
  if (state.edit.history.length > 100) state.edit.history.shift();
  state.edit.redo = [];
  if (key === 'hidden') {
    if (val) cur.hidden = true; else delete cur.hidden;
  } else if (val === '' || val == null) {
    delete cur[key];
  } else {
    cur[key] = val;
  }
  if (Object.keys(cur).length) ov[id] = cur; else delete ov[id];
  pushOverrides();
  updateEditorStatus();
}

function applyOverridesState(json) {
  state.edit.overrides = JSON.parse(json || '{}');
  pushOverrides();
  refreshInspector();
  updateEditorStatus();
}

function updateEditorStatus() {
  const count = Object.keys(state.edit.overrides).length;
  const toolbar = document.querySelector('.editor-toolbar');
  if (!toolbar) return;
  const c = toolbar.querySelector('.count');
  if (c) c.textContent = count ? ('已修改 ' + count + ' 个节点') : '点画板里的元素开始修改';
  const setDis = (act, dis) => { const b = toolbar.querySelector('[data-act="' + act + '"]'); if (b) b.disabled = dis; };
  setDis('edit-reset', !count);
  setDis('edit-export-overrides', !count);
  setDis('edit-undo', !state.edit.history.length);
  setDis('edit-redo', !state.edit.redo.length);
}

function editUndo() {
  if (!state.edit.history.length) return;
  state.edit.redo.push({ frameId: state.edit.frameId, overrides: JSON.stringify(state.edit.overrides) });
  const prev = state.edit.history.pop();
  applyOverridesState(prev.overrides);
}
function editRedo() {
  if (!state.edit.redo.length) return;
  state.edit.history.push({ frameId: state.edit.frameId, overrides: JSON.stringify(state.edit.overrides) });
  const next = state.edit.redo.pop();
  applyOverridesState(next.overrides);
}
function editResetAll() {
  if (!Object.keys(state.edit.overrides).length) return;
  state.edit.history.push({ frameId: state.edit.frameId, overrides: JSON.stringify(state.edit.overrides) });
  state.edit.redo = [];
  state.edit.overrides = {};
  pushOverrides();
  refreshInspector();
  updateEditorStatus();
  toast('已清空编辑器修改');
}

function downloadText(name, text, mime) {
  const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 6000);
}

function editExportOverrides() {
  const payload = {
    fileName: state.data.info.fileName + '.fig',
    generatedAt: new Date().toISOString(),
    note: '编辑器里对文字/颜色/圆角/透明度/位置/可见性的修改，按节点 id 记录。',
    overrides: state.edit.overrides
  };
  downloadText('编辑覆盖.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  toast('已导出 编辑覆盖.json');
}

function editExportHtml() {
  const fr = document.getElementById('editFrame');
  let html = null;
  try {
    if (fr && fr.contentDocument) html = '<!DOCTYPE html>\n' + fr.contentDocument.documentElement.outerHTML;
  } catch (e) { html = null; }
  if (!html) return toast('还没法导出：画板可能还在加载，稍等再试', true);
  downloadText((state.data.info.fileName || 'preview') + '-修改后.html', html, 'text/html;charset=utf-8');
  toast('已导出修改后的 HTML');
}

/* ---------------- 桌面版：无边框窗口（WebView2 宿主） ---------------- */
function initDesktopShell() {
  const wv = window.chrome && window.chrome.webview;
  if (!wv) return;
  document.documentElement.classList.add('desktop-shell');
  const bar = document.querySelector('.topbar');
  if (!bar) return;

  const wc = document.createElement('div');
  wc.className = 'win-controls';
  wc.innerHTML =
    '<button class="win-btn" data-win="min" title="最小化"><svg viewBox="0 0 12 12"><path d="M2 6h8" stroke="currentColor" stroke-width="1.2" fill="none"/></svg></button>' +
    '<button class="win-btn" data-win="max" title="最大化 / 还原"><svg viewBox="0 0 12 12"><rect x="2.2" y="2.2" width="7.6" height="7.6" fill="none" stroke="currentColor" stroke-width="1.1"/></svg></button>' +
    '<button class="win-btn close" data-win="close" title="关闭"><svg viewBox="0 0 12 12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.2" fill="none"/></svg></button>';
  bar.appendChild(wc);

  const post = msg => { try { wv.postMessage(msg); } catch (e) { /* ignore */ } };

  /* 顶部栏空白处按住可拖动窗口；双击最大化/还原 */
  bar.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('button,select,input,a,textarea,.win-controls,.file-chip')) return;
    post('win-drag');
  });
  bar.addEventListener('dblclick', e => {
    if (e.target.closest('button,select,input,a,textarea,.win-controls,.file-chip')) return;
    post('win-max');
  });
  wc.addEventListener('click', e => {
    const btn = e.target.closest('[data-win]');
    if (!btn) return;
    const act = btn.getAttribute('data-win');
    if (act === 'max') document.documentElement.classList.toggle('win-maximized');
    post('win-' + act);
  });
  wv.addEventListener('message', e => {
    const d = String(e.data || '');
    if (d === 'state:max') document.documentElement.classList.add('win-maximized');
    else if (d === 'state:normal') document.documentElement.classList.remove('win-maximized');
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'F11') { e.preventDefault(); post('win-max'); }
  });
}

/* ---------------- OpenPencil 高保真渲染（桌面版） ---------------- */
function updateModalHqButton() {
  const btn = document.getElementById('modalHq');
  if (btn) {
    const show = state.modal && state.modal.type === 'frame' && !LOCAL && state.opAvailable;
    btn.classList.toggle('hidden', !show);
    btn.textContent = state.modal && state.modal.hq ? '近似渲染' : '高保真';
  }
  const playBtn = document.getElementById('modalPlay');
  if (playBtn) playBtn.classList.toggle('hidden', !(state.modal && state.modal.type === 'frame'));
}
function renderModalHq() {
  const m = state.modal;
  const f = m.frame;
  const base = jobBase() + '/op/render?node=' + encodeURIComponent(f.id) + '&scale=' + encodeURIComponent(m.zoom);
  const png = base + '&format=png';
  const svg = base + '&format=svg';
  $('#modalBody').innerHTML =
    '<div class="hq-wrap">' +
    '<div class="hq-bar"><span>OpenPencil 引擎 · 高保真渲染</span>' +
    '<a href="' + png + '&download=1" download="frame.png">下载 PNG</a>' +
    '<a href="' + svg + '&download=1" download="frame.svg">下载 SVG</a></div>' +
    '<div class="hq-loading" id="hqLoading">正在用 OpenPencil 渲染（首次会慢几秒）…</div>' +
    '<img class="hq-img" id="hqImg" src="' + png + '"></div>';
  const img = document.getElementById('hqImg');
  const ld = document.getElementById('hqLoading');
  if (img) {
    img.onload = () => { if (ld) ld.remove(); };
    img.onerror = () => { if (ld) ld.textContent = '高保真渲染失败（该画板可能包含尚不支持的节点，可点右上角切回近似渲染）'; };
  }
  $('#modalZoomLabel').textContent = Math.round(m.zoom * 100) + '%';
  updateModalHqButton();
}


/* ================= 原型播放（类似 Adobe XD / Figma 的预览） =================
 * 运行时状态机：屏幕栈 + 叠加层 + 悬停/按下临时状态，支持
 *   - 触发器：点击 / 悬停 / 按下 / 进入离开 / 鼠标按下抬起 / 拖拽 / 延时 / 按键
 *   - 动作：跳转 / 打开叠加层 / 替换叠加层 / 关闭叠加层 / 返回 / URL / 滚动到
 *   - 转场：溶解、淡入淡出、滑入滑出、移入移出、推入、智能动画（退化为溶解）
 *   - 桌面版在近似渲染之上叠加 OpenPencil 高保真画面（iframe 透明化后仍负责命中/事件）
 * 参考语义：Figma prototype 字段（prototypeInteractions 等）；实现为本项目原创。
 * ============================================================================ */

function newPlayerState() {
  return {
    open: false, frameId: null, overlays: [], stack: [], scale: 1, flowIndex: 0, startFrame: null,
    screenEl: null, overlayEls: new Map(), heldEls: [], timers: [], epoch: 0, hotCache: new Map(),
    hotFlashTimer: null, hqCache: new Map()
  };
}

function playerFrameList() {
  const out = [];
  if (!state.data) return out;
  for (const pg of state.data.pages) {
    for (const f of pg.frames) if (f.kind === 'render' || f.kind === 'image') out.push(Object.assign({ page: pg.name }, f));
  }
  return out;
}

function playerProto() { return (state.data && state.data.prototype) || {}; }

function playerStarts() {
  const proto = playerProto();
  return (proto.starts || []).filter(s => state.frameIndex && state.frameIndex.has(s.id));
}

function playerHotIds(frameId) {
  const p = state.player;
  if (p.hotCache && p.hotCache.has(frameId)) return p.hotCache.get(frameId);
  const map = playerProto().interactions || {};
  const out = [];
  for (const id of Object.keys(map)) {
    let cur = state.nodeMap.get(id);
    let ok = id === frameId;
    let guard = 0;
    while (!ok && cur && guard++ < 100) {
      const par = state.parentMap.get(cur.id);
      if (par && par.id === frameId) { ok = true; break; }
      cur = par;
    }
    if (ok) out.push(id);
  }
  if (p.hotCache) p.hotCache.set(frameId, out);
  return out;
}

function playerIsPlayerSource(source) {
  const screen = state.player.screenEl;
  if (!screen || !source) return false;
  const ifs = screen.querySelectorAll('iframe.p-iframe');
  for (const ifr of ifs) if (ifr.contentWindow === source) return true;
  return false;
}

function playerViewportBy(dx, dy) {
  const p = state.player;
  if (!p || !p.screenEl) return;
  const vp = p.screenEl.closest('.p-viewport');
  if (!vp) return;
  vp.scrollTop += Number(dy) || 0;
  vp.scrollLeft += Number(dx) || 0;
}

function playerIframeMessage(d, source) {
  if (!state.player.open) return;
  if (d.type === 'fig-play:key') { playerKeyEvent(d); return; }
  if (d.type === 'fig-play:pointer') { playerHandlePointer(d); return; }
  if (d.type === 'fig-play:wheel') { playerViewportBy(d.dx, d.dy); return; }
  if (d.type === 'fig-play:bg') { playerClick(null); return; }
  if (d.type === 'fig-edit:select') { playerClick(d.id); return; }
}

/* ---------------- 启动 / 关闭 ---------------- */

function startPlayer(opts) {
  if (!state.data) return;
  if (!$('#modal').classList.contains('hidden')) closeModal();
  if (state.player.open) closePlayer();
  state.player = newPlayerState();
  const p = state.player;
  ensurePlayerDom();
  const scenes = document.getElementById('playerScenes');
  if (scenes) scenes.innerHTML = '';
  const device = document.getElementById('playerDevice');
  if (device) device.querySelectorAll('.p-hold').forEach(function (el) { el.remove(); });
  document.getElementById('player').classList.remove('hidden');
  document.body.classList.add('player-open');

  const starts = playerStarts();
  let fid = null, flowIndex = -1;
  if (opts && opts.frameId && state.frameIndex.has(opts.frameId)) fid = opts.frameId;
  if (opts && opts.flowIndex != null && starts[opts.flowIndex]) {
    flowIndex = opts.flowIndex; fid = starts[flowIndex].id;
  }
  if (!fid && starts.length) { flowIndex = 0; fid = starts[0].id; }
  if (!fid) {
    if (state.edit.frameId && state.frameIndex.has(state.edit.frameId)) fid = state.edit.frameId;
    else { const list = playerFrameList(); if (list.length) fid = list[0].id; }
  }
  if (!fid) { toast('没有可播放的画板', true); closePlayer(); return; }
  if (flowIndex < 0) flowIndex = starts.findIndex(s => s.id === fid);
  p.flowIndex = flowIndex < 0 ? 0 : flowIndex;
  p.open = true;
  p.startFrame = fid;
  p.frameId = fid;
  playerPopulateFlows();
  playerSetScreen(fid, [], null, { initial: true });
  const pl = document.getElementById('player');
  if (pl && pl.focus) { try { pl.focus({ preventScroll: true }); } catch (e) { } }
}

function closePlayer() {
  const p = state.player;
  if (!p || !p.open) return;
  playerClearTimers();
  if (p.hqCache) {
    p.hqCache.forEach(function (v) {
      if (v && v.then) v.then(function (u) { if (u) { try { URL.revokeObjectURL(u); } catch (e) { } } });
    });
    p.hqCache = new Map();
  }
  if (p.hotFlashTimer) { clearTimeout(p.hotFlashTimer); p.hotFlashTimer = null; }
  if (p.screenEl) {
    try {
      p.screenEl.querySelectorAll('iframe.p-iframe').forEach(ifr => {
        try { ifr.contentWindow.postMessage({ type: 'fig-play:stop' }, '*'); } catch (e) { }
      });
    } catch (e) { }
    p.screenEl.remove();
  }
  p.screenEl = null;
  const dev = document.getElementById('playerDevice');
  if (dev) dev.querySelectorAll('.p-hold').forEach(function (el) { el.remove(); });
  p.open = false;
  p.overlayEls = new Map();
  p.heldEls = [];
  p.overlays = [];
  p.stack = [];
  p.frameId = null;
  p.timers = [];
  const el = document.getElementById('player');
  if (el) el.classList.add('hidden');
  document.body.classList.remove('player-open');
}

function ensurePlayerDom() {
  if (document.getElementById('player')) return;
  const div = document.createElement('div');
  div.id = 'player';
  div.className = 'player hidden';
  div.setAttribute('tabindex', '-1');
  div.innerHTML =
    '<div class="player-bar">' +
      '<button class="btn tiny ghost" id="playerExit" title="退出播放 (Esc)">✕ 退出</button>' +
      '<select id="playerFlow" class="player-select hidden" title="起始流程"></select>' +
      '<div class="player-title" id="playerTitle"></div>' +
      '<span class="grow"></span>' +
      '<button class="btn tiny ghost" id="playerBack" title="返回上一屏 (Backspace)">← 返回</button>' +
      '<button class="btn tiny ghost" id="playerPrev" title="上一张画板 (←)">‹</button>' +
      '<button class="btn tiny ghost" id="playerNext" title="下一张画板 (→)">›</button>' +
      '<button class="btn tiny ghost" id="playerRestart" title="从起始画板重播">↺ 重播</button>' +
      '<span class="player-count" id="playerCount"></span>' +
    '</div>' +
    '<div class="player-stage" id="playerStage">' +
      '<div class="player-device" id="playerDevice"><div class="p-viewport" id="playerViewport"><div class="p-scenes" id="playerScenes"></div></div></div>' +
      '<div class="player-hint" id="playerHint"></div>' +
    '</div>';
  document.body.appendChild(div);
  div.querySelector('#playerExit').addEventListener('click', closePlayer);
  div.querySelector('#playerBack').addEventListener('click', () => playerGoBack());
  div.querySelector('#playerPrev').addEventListener('click', playerPrev);
  div.querySelector('#playerNext').addEventListener('click', playerNext);
  div.querySelector('#playerRestart').addEventListener('click', playerRestart);
  div.querySelector('#playerFlow').addEventListener('change', function () {
    startPlayer({ flowIndex: Number(this.value) || 0 });
  });
}

function playerPopulateFlows() {
  const sel = document.getElementById('playerFlow');
  if (!sel) return;
  const starts = playerStarts();
  sel.innerHTML = '';
  if (!starts.length) { sel.classList.add('hidden'); return; }
  sel.classList.remove('hidden');
  const multiPage = starts.some(s => (s.pageName || '') !== (starts[0].pageName || ''));
  starts.forEach((s, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    let label = s.flow || s.name || ('流程 ' + (i + 1));
    if (!s.flow && s.pageName) label = s.pageName + ' · ' + label;
    else if (multiPage && s.pageName) label += ' · ' + s.pageName;
    o.textContent = label;
    sel.appendChild(o);
  });
  sel.value = String(Math.max(0, Math.min(starts.length - 1, state.player.flowIndex || 0)));
}

function playerUpdateChrome() {
  const p = state.player;
  if (!p.open) return;
  const info = state.frameIndex.get(p.frameId);
  const frame = info && info.frame;
  const titleEl = document.getElementById('playerTitle');
  if (titleEl) {
    let title = (info && info.page ? info.page + ' / ' : '') + (frame ? normFrameName(frame.name) : '') + (frame ? '  ' + frame.w + '×' + frame.h : '');
    if (p.overlays.length) title += '  · 叠加层 ' + p.overlays.length;
    titleEl.textContent = title;
  }
  const list = playerFrameList();
  const idx = list.findIndex(f => f.id === p.frameId);
  const countEl = document.getElementById('playerCount');
  if (countEl) countEl.textContent = idx >= 0 ? (idx + 1) + ' / ' + list.length : '';
  const proto = playerProto();
  const hintEl = document.getElementById('playerHint');
  if (hintEl) {
    let hint = proto.total
      ? '点击热区跳转 · 悬停/按下触发交互 · ← → 切换画板 · Backspace 返回 · Esc 退出'
      : '点击画面或按 → 下一张 · ← 上一张 · Esc 退出';
    const dev = document.getElementById('playerDevice');
    if (dev && dev.classList.contains('p-scrollable')) hint += ' · 滚轮/触控板上下滚动';
    hintEl.textContent = hint;
  }
  const backBtn = document.getElementById('playerBack');
  if (backBtn) backBtn.disabled = !(p.overlays.length || p.stack.length);
  const flowSel = document.getElementById('playerFlow');
  if (flowSel && !flowSel.classList.contains('hidden')) {
    const starts = playerStarts();
    if (starts.length) flowSel.value = String(Math.max(0, Math.min(starts.length - 1, p.flowIndex || 0)));
  }
}

/* ---------------- 图层 / 屏幕 / 叠加层 ---------------- */

/* ---------------- 高保真 PNG 缓存：同一帧只取一次，转场前预取目标帧 ---------------- */
function playerGetHq(frameId) {
  const p = state.player;
  if (LOCAL || !state.opAvailable) return Promise.resolve(null);
  const info = state.frameIndex.get(frameId);
  if (!info) return Promise.resolve(null);
  const frame = info.frame;
  const proto = playerProto();
  if (proto.scroll && proto.scroll[frameId]) return Promise.resolve(null);
  if (!p.hqCache) p.hqCache = new Map();
  if (p.hqCache.has(frameId)) {
    const v = p.hqCache.get(frameId);
    p.hqCache.delete(frameId);
    p.hqCache.set(frameId, v);
    return v;
  }
  const hs = frame.w > 1600 ? 1 : 2;
  const url = jobBase() + '/op/render?node=' + encodeURIComponent(frameId) + '&format=png&scale=' + hs;
  const pr = fetch(url)
    .then(function (r) { return r.ok ? r.blob() : null; })
    .then(function (b) { return b ? URL.createObjectURL(b) : null; })
    .catch(function () { return null; });
  p.hqCache.set(frameId, pr);
  while (p.hqCache.size > 20) {
    const firstKey = p.hqCache.keys().next().value;
    if (firstKey === frameId) break;
    const old = p.hqCache.get(firstKey);
    p.hqCache.delete(firstKey);
    if (old && old.then) old.then(function (u) { if (u) { try { URL.revokeObjectURL(u); } catch (e) { } } });
  }
  return pr;
}

function playerPrefetchHq() {
  const p = state.player;
  if (LOCAL || !state.opAvailable) return;
  const proto = playerProto();
  const targets = new Set();
  const frames = [p.frameId].concat(p.overlays.map(o => o.id));
  for (const fid of frames) {
    for (const id of playerHotIds(fid)) {
      const list = (proto.interactions || {})[id] || [];
      for (const it of list) {
        for (const a of it.actions || []) {
          if (a.type === 'NODE' && a.target && state.frameIndex.has(a.target)) {
            if (a.nav === 'NAVIGATE' || a.nav === 'OVERLAY' || a.nav === 'SWAP') targets.add(a.target);
          }
        }
      }
    }
  }
  if (!proto.total) {
    const list = playerFrameList();
    const idx = list.findIndex(f => f.id === p.frameId);
    if (idx >= 0) {
      targets.add(list[(idx + 1) % list.length].id);
      targets.add(list[(idx - 1 + list.length) % list.length].id);
    }
  }
  Array.from(targets).slice(0, 4).forEach(function (tid) { playerGetHq(tid); });
}

function playerGeoRects(frameId) {
  const rects = playerProto().rects || {};
  const out = [];
  for (const id of playerHotIds(frameId)) {
    const r = rects[id];
    if (r && r.frame === frameId) out.push({ id: id, x: r.x, y: r.y, w: r.w, h: r.h, o: r.o || 0 });
  }
  out.sort(function (a, b) { return a.o - b.o; });
  return out;
}

/* 高保真画面上的热区：直接按 .fig 里的节点几何画命中框，避免近似渲染与高保真画面的偏移 */
function playerBindGeo(geo) {
  let drag = null;
  let suppressClick = false;
  function hotOf(t) {
    if (!t || !t.closest) return null;
    return t.closest('.p-hotspot[data-id]');
  }
  geo.addEventListener('pointerover', function (e) {
    const h = hotOf(e.target), from = hotOf(e.relatedTarget);
    if (h && h !== from) playerHandlePointer({ phase: 'enter', id: h.dataset.id });
  });
  geo.addEventListener('pointerout', function (e) {
    const h = hotOf(e.target), to = hotOf(e.relatedTarget);
    if (h && h !== to) playerHandlePointer({ phase: 'leave', id: h.dataset.id });
  });
  geo.addEventListener('pointerdown', function (e) {
    const h = hotOf(e.target);
    if (!h) return;
    drag = { id: h.dataset.id, x: e.clientX, y: e.clientY, fired: false };
    const myDrag = drag;
    playerHandlePointer({ phase: 'down', id: myDrag.id });
    function move(ev) {
      if (!geo.isConnected || !myDrag || myDrag.fired) return;
      if (Math.abs(ev.clientX - myDrag.x) + Math.abs(ev.clientY - myDrag.y) > 14) {
        myDrag.fired = true;
        playerHandlePointer({ phase: 'dragstart', id: myDrag.id });
      }
    }
    function up(ev) {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      if (!geo.isConnected) { drag = null; return; }
      const upHot = (ev.target && ev.target.closest) ? ev.target.closest('.p-hotspot[data-id]') : null;
      playerHandlePointer({ phase: 'up', id: upHot ? upHot.dataset.id : '', pressedId: myDrag.id, hadHot: !!upHot });
      if (myDrag.fired) { suppressClick = true; setTimeout(function () { suppressClick = false; }, 400); }
      drag = null;
    }
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  });
  geo.addEventListener('click', function (e) {
    if (suppressClick) { suppressClick = false; return; }
    e.preventDefault();
    e.stopPropagation();
    const h = hotOf(e.target);
    if (h) playerClick(h.dataset.id);
    else if (e.target === geo) playerClick(null);
  });
  geo.addEventListener('mouseout', function (e) {
    if (!e.relatedTarget) playerHandlePointer({ phase: 'leaveall' });
  });
}

function playerBuildGeo(frame, scale) {
  const list = playerGeoRects(frame.id);
  if (!list.length) return null;
  const geo = document.createElement('div');
  geo.className = 'p-geo';
  for (const g of list) {
    const d = document.createElement('div');
    d.className = 'p-hotspot';
    d.dataset.id = g.id;
    d.style.left = (Math.round(g.x * scale * 100) / 100) + 'px';
    d.style.top = (Math.round(g.y * scale * 100) / 100) + 'px';
    d.style.width = Math.max(2, Math.round(g.w * scale * 100) / 100) + 'px';
    d.style.height = Math.max(2, Math.round(g.h * scale * 100) / 100) + 'px';
    geo.appendChild(d);
  }
  playerBindGeo(geo);
  return geo;
}

function playerBuildLayer(frame, scale, opts) {
  opts = opts || {};
  const wrap = document.createElement('div');
  wrap.className = 'p-frame';
  wrap.dataset.frame = frame.id;
  wrap.style.width = Math.round(frame.w * scale) + 'px';
  wrap.style.height = Math.round(frame.h * scale) + 'px';

  const proto = playerProto();
  const scrollable = !!(proto.scroll && proto.scroll[frame.id]);
  const geo = playerFrameUsesGeo(frame, scrollable, opts) ? playerBuildGeo(frame, scale) : null;
  const useGeo = !!geo;

  /* 热区必须跟随“当前正在显示的画面”：
     - 高保真 PNG 还没加载完时，用户看到的是近似渲染 iframe，此时用 iframe 自己的 DOM 热区（和网页版一致）；
     - 高保真 PNG onload 后再同时切到几何热区，避免加载期间近似画面与 .fig 几何不一致导致热区偏移。
     之前一进入播放就启用 p-geo-mode，若 OP 渲染较慢（首次几秒到几十秒），点击会落到错位的热区上。 */
  let hq = null;
  if (frame.kind === 'image' && frame.image) {
    hq = document.createElement('img');
    hq.className = 'p-hq';
    hq.alt = '';
    hq.draggable = false;
    hq.onerror = function () {
      wrap.classList.remove('p-hq-on');
      wrap.classList.remove('p-geo-mode');
    };
    hq.onload = function () {
      if (!hq.parentNode) return;
      wrap.classList.add('p-hq-on');
      if (geo) wrap.classList.add('p-geo-mode');
    };
    wrap.appendChild(hq);
    hq.src = imgUrl(frame.image);
  } else if (!LOCAL && state.opAvailable && !scrollable && !opts.noHq) {
    hq = document.createElement('img');
    hq.className = 'p-hq';
    hq.alt = '';
    hq.draggable = false;
    wrap.appendChild(hq);
    playerGetHq(frame.id).then(function (u) {
      if (!u) {
        if (hq.parentNode) hq.parentNode.removeChild(hq);
        wrap.classList.remove('p-geo-mode');
        return;
      }
      hq.onload = function () {
        if (!hq.parentNode) return;
        wrap.classList.add('p-hq-on');
        if (geo) wrap.classList.add('p-geo-mode');
      };
      hq.onerror = function () {
        if (hq.parentNode) hq.parentNode.removeChild(hq);
        wrap.classList.remove('p-hq-on');
        wrap.classList.remove('p-geo-mode');
      };
      hq.src = u;
    });
  }

  const ifr = document.createElement('iframe');
  ifr.className = 'p-iframe';
  ifr.setAttribute('scrolling', 'no');
  ifr.setAttribute('tabindex', '-1');
  ifr.style.width = Math.round(frame.w * scale) + 'px';
  ifr.style.height = Math.round(frame.h * scale) + 'px';
  ifr.addEventListener('load', function () { playerLayerReady(ifr, frame.id); });
  if (LOCAL) ifr.srcdoc = LOCAL.previewHtml(frame.id, scale, null, true);
  else ifr.src = jobBase() + '/preview?frame=' + encodeURIComponent(frame.id) + '&zoom=' + scale + '&edit=1';
  wrap.appendChild(ifr);

  if (geo) {
    wrap.appendChild(geo);
  }
  if (opts.held) wrap.style.pointerEvents = 'none';
  return wrap;
}

function playerFrameUsesGeo(frame, scrollable, opts) {
  if (scrollable || (opts && opts.noHq)) return false;
  const list = playerGeoRects(frame.id);
  if (!list.length) return false;
  if (frame.kind === 'image' && frame.image) return true;
  return !LOCAL && !!state.opAvailable;
}

function playerLayerReady(ifr, frameId) {
  try {
    ifr.contentWindow.postMessage({ type: 'fig-play:hotspots', ids: playerHotIds(frameId) }, '*');
    const proto = playerProto();
    const dir = proto.scroll && proto.scroll[frameId];
    if (dir) {
      ifr.contentWindow.postMessage({
        type: 'fig-play:scrollcfg', frameId: frameId, direction: dir,
        behavior: proto.scrollBehavior || {}
      }, '*');
    }
  } catch (e) { /* 窗口可能已经切换 */ }
}

function playerBuildScreen(frameId, overlays, scale) {
  const info = state.frameIndex.get(frameId);
  if (!info) return null;
  const f = info.frame;
  const el = document.createElement('div');
  el.className = 'p-screen';
  el.dataset.frame = frameId;
  el.style.width = Math.round(f.w * scale) + 'px';
  el.style.height = Math.round(f.h * scale) + 'px';

  const base = playerBuildLayer(f, scale, {});
  base.classList.add('p-base');
  el.appendChild(base);

  const backdrop = document.createElement('div');
  backdrop.className = 'p-backdrop';
  backdrop.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    playerBackdropClick();
  });
  el.appendChild(backdrop);
  el._backdrop = backdrop;

  const map = new Map();
  (overlays || []).forEach(function (ov, i) {
    const rec = playerBuildOverlay(ov, f, scale, el, i);
    if (rec) map.set(ov.id, rec);
  });

  const hot = document.createElement('div');
  hot.className = 'p-hotlayer';
  el.appendChild(hot);
  playerUpdateBackdrop(el, overlays || []);
  return { el: el, overlayEls: map };
}

function playerBuildOverlay(entry, baseFrame, scale, screenEl, index) {
  const info = state.frameIndex.get(entry.id);
  if (!info) return null;
  const frame = info.frame;
  const ov = (playerProto().overlay || {})[entry.id] || {};
  const pos = ov.position || 'CENTER';
  const rel = entry.relative || ov.relative || null;
  const computed = playerOverlayPos(pos, baseFrame, frame, entry.origin, rel);
  entry.x = computed.x; entry.y = computed.y; entry.w = frame.w; entry.h = frame.h;

  const wrap = document.createElement('div');
  wrap.className = 'p-overlay';
  wrap.dataset.ov = entry.id;
  wrap.style.left = Math.round(computed.x * scale) + 'px';
  wrap.style.top = Math.round(computed.y * scale) + 'px';
  wrap.style.width = Math.round(frame.w * scale) + 'px';
  wrap.style.height = Math.round(frame.h * scale) + 'px';
  wrap.style.zIndex = String(20 + (index || 0));
  const layer = playerBuildLayer(frame, scale, {});
  wrap.appendChild(layer);
  screenEl.appendChild(wrap);
  return { el: wrap, layer: layer, entry: entry, id: entry.id };
}

function playerOverlayPos(pos, base, ov, origin, rel) {
  const bw = base.w, bh = base.h, ow = ov.w, oh = ov.h;
  const rx = bw - ow, by = bh - oh;
  const cx = (bw - ow) / 2, cy = (bh - oh) / 2;
  let x = 0, y = 0;
  switch (pos) {
    case 'TOP_LEFT': x = 0; y = 0; break;
    case 'TOP_CENTER': x = cx; y = 0; break;
    case 'TOP_RIGHT': x = rx; y = 0; break;
    case 'BOTTOM_LEFT': x = 0; y = by; break;
    case 'BOTTOM_CENTER': x = cx; y = by; break;
    case 'BOTTOM_RIGHT': x = rx; y = by; break;
    case 'MANUAL': {
      const ox = origin && origin.x != null ? origin.x : 0;
      const oy = origin && origin.y != null ? origin.y : 0;
      const rx0 = rel && rel.x != null ? Number(rel.x) : 0;
      const ry0 = rel && rel.y != null ? Number(rel.y) : 0;
      x = ox + rx0; y = oy + ry0;
      if (rx >= 0) x = Math.max(0, Math.min(rx, x));
      if (by >= 0) y = Math.max(0, Math.min(by, y));
      break;
    }
    default: x = cx; y = cy;
  }
  return { x: x, y: y };
}

function playerUpdateBackdrop(screenEl, overlays) {
  if (!screenEl) return;
  const bd = screenEl._backdrop || screenEl.querySelector('.p-backdrop');
  if (!bd) return;
  if (!overlays || !overlays.length) {
    bd.style.display = 'none';
    bd.style.background = 'transparent';
    return;
  }
  const top = overlays[overlays.length - 1];
  const ov = (playerProto().overlay || {})[top.id] || {};
  const bg = ov.background;
  bd.style.display = 'block';
  if (bg && bg.type === 'SOLID_COLOR' && bg.color) {
    bd.style.background = coreCssColor(bg.color);
  } else {
    bd.style.background = 'transparent';
  }
}

function coreCssColor(c) {
  if (!c) return 'transparent';
  const to = v => Math.round(Math.min(1, Math.max(0, v == null ? 0 : v)) * 255);
  const a = c.a == null ? 1 : c.a;
  return 'rgba(' + to(c.r) + ',' + to(c.g) + ',' + to(c.b) + ',' + Math.round(a * 1000) / 1000 + ')';
}

function playerBackdropClick() {
  const p = state.player;
  if (!p.overlays.length) return;
  const top = p.overlays[p.overlays.length - 1];
  const ov = (playerProto().overlay || {})[top.id] || {};
  if (ov.backgroundInteraction === 'CLOSE_ON_CLICK_OUTSIDE') playerCloseOverlay();
}

/* ---------------- 状态切换 / 转场 ---------------- */

function playerSetScreen(frameId, overlays, transition, opts) {
  opts = opts || {};
  const p = state.player;
  if (!p.open) return;
  const baseChanged = frameId !== p.frameId || !p.screenEl;
  p.epoch++;
  if (baseChanged) {
    p.frameId = frameId;
    p.overlays = (overlays || []).slice();
    playerRebuildScreen(transition, opts);
  } else {
    playerSetOverlays((overlays || []).slice(), { animate: opts.animateOverlay !== false && !opts.instant });
  }
  playerScheduleTimers();
  playerUpdateChrome();
  playerPrefetchHq();
}

function playerFrameHasOverlayAction(frameId) {
  const proto = playerProto();
  for (const id of playerHotIds(frameId)) {
    const list = (proto.interactions || {})[id] || [];
    for (const it of list) {
      for (const a of it.actions || []) {
        if (a.type === 'NODE' && (a.nav === 'OVERLAY' || a.nav === 'SWAP')) return true;
      }
    }
  }
  return false;
}

function playerRebuildScreen(transition, opts) {
  opts = opts || {};
  const p = state.player;
  const info = state.frameIndex.get(p.frameId);
  if (!info) return;
  const stage = document.getElementById('playerStage');
  const device = document.getElementById('playerDevice');
  const viewport = document.getElementById('playerViewport');
  const scenes = document.getElementById('playerScenes');
  if (!stage || !device || !viewport || !scenes) return;
  const frame = info.frame;
  const availW = Math.max(160, (stage.clientWidth || window.innerWidth) - 40);
  const availH = Math.max(160, (stage.clientHeight || window.innerHeight - 120) - 56);
  const keepFit = playerFrameScrolls(p.frameId) || playerFrameHasOverlayAction(p.frameId);
  let scale, viewportH;
  if (keepFit) {
    /* 原型内部滚动 / 带叠加层的画板：整帧缩放到窗口里，叠加层与滚动坐标保持稳定 */
    scale = Math.max(0.05, Math.min(2, Math.min(availW / Math.max(1, frame.w), availH / Math.max(1, frame.h))));
    viewportH = frame.h * scale;
  } else {
    /* 其它画板：保持正常宽度比例（不放大），高度不够时限制高度并允许上下滚动 */
    scale = Math.max(0.05, Math.min(1, availW / Math.max(1, frame.w)));
    viewportH = Math.min(frame.h * scale, availH);
  }
  p.scale = scale;
  device.style.width = Math.round(frame.w * scale) + 'px';
  device.style.height = Math.round(viewportH) + 'px';
  scenes.style.width = Math.round(frame.w * scale) + 'px';
  scenes.style.height = Math.round(frame.h * scale) + 'px';
  device.classList.toggle('p-scrollable', frame.h * scale > viewportH + 1);

  const old = p.screenEl;
  /* 清掉上一次还没结束的转场屏幕 */
  Array.from(scenes.children).forEach(function (el) {
    if (el !== old) el.remove();
  });
  Array.from(device.children).forEach(function (el) {
    if (el.classList && el.classList.contains('p-hold')) el.remove();
  });
  p.heldEls = [];

  const built = playerBuildScreen(p.frameId, p.overlays, scale);
  if (!built) return;
  const fresh = built.el;
  p.screenEl = fresh;
  p.overlayEls = built.overlayEls;

  if (old && old.parentNode) {
    if (transition && transition.duration > 0 && transition.type !== 'INSTANT') {
      scenes.appendChild(fresh);
      playerAnimateScreens(old, fresh, transition, frame.w * scale, frame.h * scale);
    } else {
      old.remove();
      scenes.appendChild(fresh);
    }
  } else {
    scenes.appendChild(fresh);
  }
  viewport.scrollTop = 0;
  viewport.scrollLeft = 0;
}

function playerSetOverlays(next, opts) {
  opts = opts || {};
  const p = state.player;
  const prev = p.overlays || [];
  const prevIds = new Set(prev.map(o => o.id));
  const nextIds = new Set(next.map(o => o.id));
  const baseInfo = state.frameIndex.get(p.frameId);
  if (!baseInfo || !p.screenEl) { p.overlays = next; return; }
  const screenEl = p.screenEl;

  /* 移除的叠加层：播放它的进入转场（反向） */
  for (const o of prev) {
    if (nextIds.has(o.id)) continue;
    const rec = p.overlayEls.get(o.id);
    if (rec) {
      p.overlayEls.delete(o.id);
      playerAnimateOverlayOut(rec, opts.animate === false ? null : o.transition);
    }
  }
  /* 新出现的叠加层 */
  const recs = Array.from(p.overlayEls.values());
  next.forEach(function (o, i) {
    if (prevIds.has(o.id) && p.overlayEls.has(o.id)) return;
    const rec = playerBuildOverlay(o, baseInfo.frame, p.scale, screenEl, i);
    if (rec) {
      p.overlayEls.set(o.id, rec);
      if (opts.animate !== false) playerAnimateOverlayIn(rec, o.transition);
    }
  });
  /* z-index 重新排一下 */
  next.forEach(function (o, i) {
    const rec = p.overlayEls.get(o.id);
    if (rec) rec.el.style.zIndex = String(20 + i);
  });
  p.overlays = next;
  playerUpdateBackdrop(screenEl, next);
}

function playerMotionVec(kind, dir) {
  function side(s) {
    if (s === 'left') return { x: -1, y: 0 };
    if (s === 'right') return { x: 1, y: 0 };
    if (s === 'top') return { x: 0, y: -1 };
    if (s === 'bottom') return { x: 0, y: 1 };
    return null;
  }
  if (kind === 'MOVE_IN' || kind === 'SLIDE_IN' || kind === 'PUSH') {
    const c = side(dir || 'right') || side('right');
    return { x: -c.x, y: -c.y };
  }
  return side(dir || 'left') || side('left');
}

function playerEasingCss(e) {
  if (!e) return 'cubic-bezier(0.215, 0.61, 0.355, 1)';
  if (Array.isArray(e.cubic) && e.cubic.length >= 4) {
    return 'cubic-bezier(' + e.cubic.slice(0, 4).map(function (v) { return Number(v); }).join(',') + ')';
  }
  switch (e.type) {
    case 'LINEAR': return 'linear';
    case 'IN_CUBIC': return 'cubic-bezier(0.55, 0.055, 0.675, 0.19)';
    case 'OUT_CUBIC': return 'cubic-bezier(0.215, 0.61, 0.355, 1)';
    case 'INOUT_CUBIC': return 'cubic-bezier(0.645, 0.045, 0.355, 1)';
    case 'IN_BACK_CUBIC': return 'cubic-bezier(0.6, -0.28, 0.735, 0.045)';
    case 'OUT_BACK_CUBIC': return 'cubic-bezier(0.175, 0.885, 0.32, 1.275)';
    case 'INOUT_BACK_CUBIC': return 'cubic-bezier(0.68, -0.55, 0.265, 1.55)';
    case 'CUSTOM_CUBIC': return 'cubic-bezier(0.42, 0, 0.58, 1)';
    case 'SPRING': case 'GENTLE_SPRING': case 'CUSTOM_SPRING':
    case 'QUICK_SPRING': case 'BOUNCY_SPRING': case 'SLOW_SPRING':
      return 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    default: return 'cubic-bezier(0.215, 0.61, 0.355, 1)';
  }
}

function playerReverseTransition(tr) {
  if (!tr) return null;
  const k = tr.type;
  let type = k, direction = tr.direction;
  const opp = d => d === 'left' ? 'right' : d === 'right' ? 'left' : d === 'top' ? 'bottom' : d === 'bottom' ? 'top' : d;
  if (k === 'MOVE_IN') type = 'MOVE_OUT';
  else if (k === 'MOVE_OUT') type = 'MOVE_IN';
  else if (k === 'SLIDE_IN') type = 'SLIDE_OUT';
  else if (k === 'SLIDE_OUT') type = 'SLIDE_IN';
  else if (k === 'PUSH') direction = opp(direction); /* 推入反向时方向翻转 */
  return { type: type, direction: direction, duration: tr.duration, easing: tr.easing };
}

function playerAnimateScreens(oldEl, newEl, tr, W, H) {
  if (!tr || !(tr.duration > 0) || tr.type === 'INSTANT') {
    oldEl.remove();
    return;
  }
  const kind = tr.type;
  const v = playerMotionVec(kind, tr.direction);
  const dx = v.x * W, dy = v.y * H;
  const timing = { duration: tr.duration, easing: playerEasingCss(tr.easing), fill: 'both' };
  const anims = [];
  let newOnTop = true;
  const add = function (el, frames) { if (!el || !frames) return; anims.push(el.animate(frames, timing)); };
  const T = (x, y) => 'translate3d(' + x + 'px,' + y + 'px,0)';
  switch (kind) {
    case 'DISSOLVE': case 'FADE': case 'SMART_ANIMATE':
      add(newEl, [{ opacity: 0 }, { opacity: 1 }]);
      break;
    case 'MOVE_IN':
      add(newEl, [{ transform: T(-dx, -dy) }, { transform: T(0, 0) }]);
      break;
    case 'SLIDE_IN':
      add(newEl, [{ transform: T(-dx, -dy) }, { transform: T(0, 0) }]);
      add(oldEl, [{ transform: T(0, 0) }, { transform: T(dx * 0.3, dy * 0.3) }]);
      break;
    case 'PUSH':
      add(newEl, [{ transform: T(-dx, -dy) }, { transform: T(0, 0) }]);
      add(oldEl, [{ transform: T(0, 0) }, { transform: T(dx, dy) }]);
      break;
    case 'MOVE_OUT':
      newOnTop = false;
      add(oldEl, [{ transform: T(0, 0) }, { transform: T(dx, dy) }]);
      break;
    case 'SLIDE_OUT':
      newOnTop = false;
      add(oldEl, [{ transform: T(0, 0) }, { transform: T(dx, dy) }]);
      add(newEl, [{ transform: T(-dx * 0.3, -dy * 0.3) }, { transform: T(0, 0) }]);
      break;
    default:
      add(newEl, [{ opacity: 0 }, { opacity: 1 }]);
  }
  oldEl.style.zIndex = newOnTop ? '1' : '2';
  newEl.style.zIndex = newOnTop ? '2' : '1';
  oldEl.style.pointerEvents = 'none';
  newEl.style.pointerEvents = 'none';
  Promise.all(anims.map(function (a) { return a.finished.catch(function () { }); })).then(function () {
    anims.forEach(function (a) { try { a.cancel(); } catch (e) { } });
    if (oldEl.parentNode) oldEl.remove();
    if (newEl.parentNode) {
      newEl.style.zIndex = '';
      newEl.style.pointerEvents = '';
      newEl.style.transform = '';
      newEl.style.opacity = '';
    }
  });
}

/* ---------------- 叠加层进出动画 ---------------- */

function playerOverlayStart(tr, w, h) {
  if (!tr || !(tr.duration > 0)) return { kind: 'none' };
  if (tr.type === 'MOVE_IN' || tr.type === 'SLIDE_IN' || tr.type === 'PUSH') {
    const v = playerMotionVec(tr.type, tr.direction);
    return { kind: 'move', x: -v.x * w, y: -v.y * h };
  }
  if (tr.type === 'MOVE_OUT' || tr.type === 'SLIDE_OUT') {
    const v = playerMotionVec(tr.type, tr.direction);
    return { kind: 'move', x: v.x * w, y: v.y * h };
  }
  if (tr.type === 'DISSOLVE' || tr.type === 'FADE' || tr.type === 'SMART_ANIMATE') return { kind: 'fade' };
  return { kind: 'none' };
}

function playerAnimateOverlayIn(rec, tr) {
  if (!rec || !tr || !(tr.duration > 0)) return;
  const start = playerOverlayStart(tr, rec.entry.w || 0, rec.entry.h || 0);
  const timing = { duration: tr.duration, easing: playerEasingCss(tr.easing), fill: 'both' };
  let anim = null;
  if (start.kind === 'move') {
    anim = rec.el.animate([{ transform: 'translate3d(' + start.x + 'px,' + start.y + 'px,0)' }, { transform: 'translate3d(0,0,0)' }], timing);
  } else if (start.kind === 'fade') {
    anim = rec.el.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  }
  if (anim) anim.finished.catch(function () { }).then(function () { try { anim.cancel(); } catch (e) { } rec.el.style.transform = ''; rec.el.style.opacity = ''; });
}

function playerAnimateOverlayOut(rec, tr) {
  if (!rec) return;
  if (!tr || !(tr.duration > 0)) { if (rec.el.parentNode) rec.el.remove(); return; }
  const start = playerOverlayStart(tr, rec.entry.w || 0, rec.entry.h || 0);
  const timing = { duration: tr.duration, easing: playerEasingCss(tr.easing), fill: 'both' };
  rec.el.style.pointerEvents = 'none';
  let anim = null;
  if (start.kind === 'move') {
    anim = rec.el.animate([{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(' + start.x + 'px,' + start.y + 'px,0)' }], timing);
  } else if (start.kind === 'fade') {
    anim = rec.el.animate([{ opacity: 1 }, { opacity: 0 }], timing);
  }
  if (!anim) { if (rec.el.parentNode) rec.el.remove(); return; }
  anim.finished.catch(function () { }).then(function () { try { anim.cancel(); } catch (e) { } if (rec.el.parentNode) rec.el.remove(); });
}

/* ---------------- 定时器 ---------------- */

function playerClearTimers() {
  const p = state.player;
  if (!p) return;
  (p.timers || []).forEach(function (t) { clearTimeout(t); });
  p.timers = [];
}

function playerScheduleTimers() {
  const p = state.player;
  if (!p || !p.open) return;
  playerClearTimers();
  const epoch = p.epoch;
  const frames = [p.frameId].concat(p.overlays.map(o => o.id));
  const proto = playerProto();
  for (const fid of frames) {
    for (const id of playerHotIds(fid)) {
      const list = (proto.interactions || {})[id] || [];
      for (const it of list) {
        if (!it.event || it.event.trigger !== 'AFTER_TIMEOUT') continue;
        const ms = Math.max(0, it.event.delay || 0);
        const t = setTimeout(function () {
          if (!state.player.open || state.player.epoch !== epoch) return;
          playerRunActions(it.actions, id);
        }, ms);
        p.timers.push(t);
      }
    }
  }
}

/* ---------------- 动作 / 运行时 ---------------- */

function playerRunActions(actions, nodeId) {
  if (!actions) return false;
  let ran = false;
  for (const a of actions) {
    if (playerRunAction(a, nodeId)) ran = true;
  }
  return ran;
}

function playerRunAction(a, nodeId) {
  if (!a) return false;
  if (a.type === 'BACK') { playerGoBack(); return true; }
  if (a.type === 'CLOSE') { playerCloseOverlay(); return true; }
  if (a.type === 'URL') { playerOpenUrl(a.url, a.newTab); return true; }
  if (a.type === 'NODE') {
    if (a.nav === 'NAVIGATE') { playerNavigate(a.target, a.transition || null); return true; }
    if (a.nav === 'OVERLAY') { playerOpenOverlay(a.target, a.transition || null, a.relative || null, nodeId); return true; }
    if (a.nav === 'SWAP') { playerSwapOverlay(a.target, a.transition || null, nodeId); return true; }
    if (a.nav === 'SCROLL_TO') { playerScrollTo(a.target, a.offset || null, a.transition || null); return true; }
    /* SWAP_STATE（交互组件/变体切换）暂不支持，返回 false 让调用方按“未处理”处理 */
    if (a.nav === 'SWAP_STATE') return false;
  }
  return false;
}

function playerNavigate(frameId, transition) {
  const p = state.player;
  if (!frameId || !state.frameIndex.has(frameId)) return;
  if (frameId === p.frameId && !p.overlays.length) return;
  p.stack.push({ frameId: p.frameId, overlays: p.overlays.slice(), transition: transition || null });
  playerSetScreen(frameId, [], transition, {});
}

function playerOpenOverlay(target, transition, actionRelative, sourceNodeId) {
  const p = state.player;
  if (!target || !state.frameIndex.has(target)) return;
  const openIdx = p.overlays.findIndex(o => o.id === target);
  if (openIdx >= 0) { playerCloseOverlayAt(openIdx); return; }
  const origin = sourceNodeId ? playerNodeRect(sourceNodeId) : null;
  const entry = {
    id: target, transition: transition || null,
    relative: actionRelative || null, origin: origin
  };
  playerSetScreen(p.frameId, p.overlays.concat([entry]), null, { animateOverlay: true });
}

function playerCloseOverlayAt(index) {
  const p = state.player;
  if (index < 0 || index >= p.overlays.length) return;
  const next = p.overlays.slice(0, index).concat(p.overlays.slice(index + 1));
  playerSetScreen(p.frameId, next, null, { animateOverlay: true });
}

function playerCloseOverlay() {
  const p = state.player;
  if (!p.overlays.length) return false;
  playerCloseOverlayAt(p.overlays.length - 1);
  return true;
}

function playerSwapOverlay(target, transition, sourceNodeId) {
  const p = state.player;
  if (!target || !state.frameIndex.has(target)) return;
  if (!p.overlays.length) { playerOpenOverlay(target, transition, null, sourceNodeId); return; }
  const top = p.overlays[p.overlays.length - 1];
  const nextTop = {
    id: target, transition: transition || null,
    relative: top.relative || null, origin: top.origin || null
  };
  playerSetScreen(p.frameId, p.overlays.slice(0, -1).concat([nextTop]), null, { animateOverlay: true });
}

function playerGoBack() {
  const p = state.player;
  if (!p.open) return;
  if (p.overlays.length) { playerCloseOverlay(); return; }
  if (!p.stack.length) return;
  const entry = p.stack.pop();
  const tr = playerReverseTransition(entry.transition);
  playerSetScreen(entry.frameId, entry.overlays || [], tr, {});
}

function playerOpenUrl(url, newTab) {
  if (!url) return;
  try {
    const u = new URL(url, location.href);
    if (['http:', 'https:', 'mailto:', 'tel:'].indexOf(u.protocol) < 0) return;
    if (newTab === false) location.href = u.href;
    else window.open(u.href, '_blank', 'noopener,noreferrer');
  } catch (e) { /* 忽略非法地址 */ }
}

function playerScrollTo(target, offset, transition) {
  const p = state.player;
  if (!p.screenEl) return;
  const r = (playerProto().rects || {})[target];
  if (r && r.frame === p.frameId) {
    const vp = document.getElementById('playerViewport');
    if (vp) {
      const oy = offset && offset.y ? Number(offset.y) : 0;
      const ox = offset && offset.x ? Number(offset.x) : 0;
      const top = Math.max(0, (r.y - oy) * p.scale);
      const left = Math.max(0, (r.x - ox) * p.scale);
      try { vp.scrollTo({ top: top, left: left, behavior: transition && transition.duration > 0 ? 'smooth' : 'auto' }); }
      catch (e) { vp.scrollTop = top; vp.scrollLeft = left; }
    }
  }
  p.screenEl.querySelectorAll('iframe.p-iframe').forEach(function (ifr) {
    try { ifr.contentWindow.postMessage({ type: 'fig-play:scrollto', target: target, offset: offset || null, transition: transition || null }, '*'); } catch (e) { }
  });
}

/* ---------------- 点击 / 指针 / 键盘 ---------------- */

function playerWalkInteractions(nodeId, trigger) {
  const map = playerProto().interactions || {};
  let cur = state.nodeMap.get(nodeId);
  if (!cur) {
    const fid = state.frameIndex.get(nodeId);
    if (fid) cur = { id: nodeId };
  }
  let guard = 0;
  while (cur && guard++ < 120) {
    const list = map[cur.id];
    if (list) {
      const hits = list.filter(it => it.event && (!trigger || it.event.trigger === trigger));
      if (hits.length) return { nodeId: cur.id, hits: hits, any: true };
    }
    cur = state.parentMap.get(cur.id);
  }
  return null;
}

function playerClick(nodeId) {
  const p = state.player;
  if (!p.open) return;
  const proto = playerProto();
  if (!nodeId) {
    if (proto.total) playerFlashHotspots(); else playerNext();
    return;
  }
  const found = playerWalkInteractions(nodeId, 'ON_CLICK');
  if (found) {
    const rect = playerNodeRect(found.nodeId || nodeId);
    let ran = false;
    for (const it of found.hits) {
      for (const a of it.actions) {
        if (playerRunAction(a, found.nodeId || nodeId)) ran = true;
      }
    }
    if (ran) return;
    /* 只有不支持的交互（例如组件状态切换）时不翻页，也不闪热区 */
    return;
  }
  /* 点击到只有悬停/按下交互的元素上也不当作“点空” */
  if (playerWalkInteractions(nodeId, null)) return;
  if (proto.total) playerFlashHotspots(); else playerNext();
}

function playerHandlePointer(d) {
  const p = state.player;
  if (!p || !p.open) return;
  const phase = d.phase;
  if (phase === 'leaveall') { playerReleaseHolds(null, 'all'); return; }
  if (phase === 'cancel') { playerReleaseHolds(null, 'all'); return; }
  if (phase === 'leave') { playerReleaseHolds(d.id || '', 'hover'); return; }
  if (phase === 'enter') {
    const f = playerWalkInteractions(d.id, 'ON_HOVER');
    if (f) {
      for (const it of f.hits) playerTriggerInteraction(it, f.nodeId, 'hover');
    }
    return;
  }
  if (phase === 'down') {
    const f = playerWalkInteractions(d.id, 'ON_PRESS');
    if (f) { for (const it of f.hits) playerTriggerInteraction(it, f.nodeId, 'press'); }
    const fd = playerWalkInteractions(d.id, 'MOUSE_DOWN');
    if (fd) { for (const it of fd.hits) playerRunActions(it.actions, fd.nodeId); }
    return;
  }
  if (phase === 'up') {
    const id = d.id || d.pressedId || '';
    if (id) {
      const fu = playerWalkInteractions(id, 'MOUSE_UP');
      if (fu) { for (const it of fu.hits) playerRunActions(it.actions, fu.nodeId); }
    }
    playerReleaseHolds(d.pressedId || id || null, 'press');
    return;
  }
  if (phase === 'dragstart') {
    const f = playerWalkInteractions(d.id, 'DRAG');
    if (f) { for (const it of f.hits) playerRunActions(it.actions, f.nodeId); }
    return;
  }
}

function playerTriggerInteraction(it, nodeId, kind) {
  const p = state.player;
  const nav = (it.actions || []).find(a => a.type === 'NODE' && a.nav === 'NAVIGATE' && state.frameIndex.has(a.target));
  if (nav && !p.overlays.length) {
    playerStartHold(nodeId, nav, kind);
    return;
  }
  playerRunActions(it.actions, nodeId);
}

function playerStartHold(sourceId, nav, kind) {
  const p = state.player;
  if (!p.screenEl) return;
  if (p.heldEls.some(h => h.id === sourceId && h.kind === kind)) return;
  const info = state.frameIndex.get(nav.target);
  if (!info) return;
  const layer = playerBuildLayer(info.frame, p.scale, { held: true });
  layer.classList.add('p-hold');
  const host = document.getElementById('playerDevice') || p.screenEl;
  host.appendChild(layer);
  const rec = { id: sourceId, kind: kind, target: nav.target, transition: nav.transition || null, el: layer, frame: info.frame };
  p.heldEls.push(rec);
  playerAnimateHold(rec, true);
}

function playerAnimateHold(rec, entering) {
  const tr = rec.transition;
  if (!tr || !(tr.duration > 0) || tr.type === 'INSTANT') {
    if (!entering && rec.el.parentNode) rec.el.remove();
    return;
  }
  const w = Math.round(rec.frame.w * state.player.scale);
  const h = Math.round(rec.frame.h * state.player.scale);
  const start = playerOverlayStart(tr, w, h);
  const timing = { duration: tr.duration, easing: playerEasingCss(tr.easing), fill: 'both' };
  let anim = null;
  if (start.kind === 'move') {
    anim = entering
      ? rec.el.animate([{ transform: 'translate3d(' + start.x + 'px,' + start.y + 'px,0)' }, { transform: 'translate3d(0,0,0)' }], timing)
      : rec.el.animate([{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(' + start.x + 'px,' + start.y + 'px,0)' }], timing);
  } else if (start.kind === 'fade') {
    anim = entering
      ? rec.el.animate([{ opacity: 0 }, { opacity: 1 }], timing)
      : rec.el.animate([{ opacity: 1 }, { opacity: 0 }], timing);
  }
  if (!anim) { if (!entering && rec.el.parentNode) rec.el.remove(); return; }
  anim.finished.catch(function () { }).then(function () {
    try { anim.cancel(); } catch (e) { }
    rec.el.style.transform = '';
    rec.el.style.opacity = '';
    if (!entering && rec.el.parentNode) rec.el.remove();
  });
}

function playerReleaseHolds(sourceId, kind) {
  const p = state.player;
  if (!p || !p.heldEls || !p.heldEls.length) return;
  const keep = [];
  for (const rec of p.heldEls) {
    let match = false;
    if (kind === 'all') match = true;
    else if (rec.kind === kind) match = !sourceId || rec.id === sourceId || kind === 'press';
    if (match) playerAnimateHold(rec, false);
    else keep.push(rec);
  }
  p.heldEls = keep;
}

function playerKeyEvent(ev) {
  const p = state.player;
  if (!p || !p.open) return false;
  const frames = [p.frameId].concat(p.overlays.map(o => o.id));
  let handled = false;
  /* 先匹配原型里的按键触发器 */
  for (const fid of frames) {
    for (const id of playerHotIds(fid)) {
      const list = (playerProto().interactions || {})[id] || [];
      for (const it of list) {
        if (!it.event || it.event.trigger !== 'ON_KEY_DOWN') continue;
        if (!playerKeyMatches(ev, it.event)) continue;
        playerRunActions(it.actions, id);
        handled = true;
        break;
      }
      if (handled) break;
    }
    if (handled) break;
  }
  if (handled) return true;

  if (ev.key === 'Escape') {
    if (p.overlays.length) playerCloseOverlay();
    else closePlayer();
    return true;
  }
  if (ev.key === 'Backspace') { playerGoBack(); return true; }
  if (ev.key === 'ArrowLeft' || ev.key === 'PageUp') { playerPrev(); return true; }
  if (ev.key === 'ArrowRight' || ev.key === ' ' || ev.key === 'PageDown') { playerNext(); return true; }
  if (ev.key === 'Home') {
    const list = playerFrameList();
    if (list.length) playerBrowseTo(list[0].id, 'left');
    return true;
  }
  if (ev.key === 'End') {
    const list = playerFrameList();
    if (list.length) playerBrowseTo(list[list.length - 1].id, 'right');
    return true;
  }
  return false;
}

function playerKeyMatches(ev, event) {
  const codes = event.keyCodes || [];
  if (!codes.length) return false;
  const mods = { 16: 'shiftKey', 17: 'ctrlKey', 18: 'altKey', 91: 'metaKey', 92: 'metaKey', 93: 'metaKey' };
  const need = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false };
  const mains = [];
  for (const c of codes) {
    if (mods[c]) need[mods[c]] = true; else mains.push(c);
  }
  if (!!ev.shiftKey !== need.shiftKey) return false;
  if (!!ev.ctrlKey !== need.ctrlKey) return false;
  if (!!ev.altKey !== need.altKey) return false;
  if (!!ev.metaKey !== need.metaKey) return false;
  if (!mains.length) return true;
  const code = ev.keyCode || ev.which || 0;
  const key = String(ev.key || '').toUpperCase();
  for (const c of mains) {
    if (c === code) return true;
    if (c >= 65 && c <= 90 && key === String.fromCharCode(c)) return true;
    if (c >= 48 && c <= 57 && key === String(c - 48)) return true;
  }
  return false;
}

/* ---------------- 浏览 / 重播 ---------------- */

function playerNext() { playerBrowse(1); }
function playerPrev() { playerBrowse(-1); }

function playerBrowse(dir) {
  const p = state.player;
  const list = playerFrameList();
  if (!list.length) return;
  const idx = list.findIndex(f => f.id === p.frameId);
  const next = list[(idx + dir + list.length) % list.length];
  playerBrowseTo(next.id, dir > 0 ? 'right' : 'left');
}

function playerBrowseTo(frameId, fromSide) {
  const p = state.player;
  if (!state.frameIndex.has(frameId)) return;
  const tr = { type: 'SLIDE_IN', direction: fromSide || 'right', duration: 220, easing: { type: 'OUT_CUBIC' } };
  p.stack.push({ frameId: p.frameId, overlays: p.overlays.slice(), transition: tr });
  playerSetScreen(frameId, [], tr, {});
}

function playerRestart() {
  const p = state.player;
  if (!p.open) return;
  const starts = playerStarts();
  if (starts.length && starts[p.flowIndex]) {
    startPlayer({ flowIndex: p.flowIndex });
    return;
  }
  const fid = p.startFrame || p.frameId;
  p.stack = [];
  playerSetScreen(fid, [], null, { instant: true });
}

function playerReflow() {
  const p = state.player;
  if (!p.open) return;
  playerRebuildScreen(null, {});
  playerUpdateChrome();
}

/* ---------------- 高保真/热区几何辅助 ---------------- */

function playerFrameScrolls(frameId) {
  const proto = playerProto();
  return !!(proto.scroll && proto.scroll[frameId]);
}

function playerNodeRect(nodeId) {
  const p = state.player;
  const screen = p.screenEl;
  if (!screen || !nodeId) return null;
  /* 优先用 .fig 里的真实几何（与高保真画面一致），滚动画板仍用 iframe 测当前滚动后的位置 */
  const proto = playerProto();
  const gr = (proto.rects || {})[nodeId];
  if (gr && !playerFrameScrolls(gr.frame)) {
    if (gr.frame === p.frameId) return { x: gr.x, y: gr.y, w: gr.w, h: gr.h };
    for (const ov of p.overlays) {
      if (ov.id === gr.frame && ov.x != null && ov.y != null) {
        return { x: gr.x + ov.x, y: gr.y + ov.y, w: gr.w, h: gr.h };
      }
    }
  }
  const layers = [];
  const base = screen.querySelector('.p-base');
  if (base) layers.push({ el: base, ox: 0, oy: 0 });
  for (const rec of p.overlayEls.values()) {
    layers.push({ el: rec.layer, ox: rec.el.offsetLeft || 0, oy: rec.el.offsetTop || 0 });
  }
  for (const l of layers) {
    const ifr = l.el.querySelector('iframe.p-iframe');
    const doc = ifr && ifr.contentDocument;
    if (!doc) continue;
    let el = null;
    try { el = doc.querySelector('.fn[data-id="' + String(nodeId).replace(/"/g, '\\"') + '"]'); } catch (e) { }
    if (!el) continue;
    const r = el.getBoundingClientRect();
    return { x: (l.ox + r.left) / p.scale, y: (l.oy + r.top) / p.scale, w: r.width / p.scale, h: r.height / p.scale };
  }
  return null;
}

function playerLayerHotRects(layerEl, ox, oy) {
  const out = [];
  if (!layerEl || layerEl.classList.contains('p-geo-mode')) return out;
  const ifr = layerEl.querySelector('iframe.p-iframe');
  const doc = ifr && ifr.contentDocument;
  if (!doc) return out;
  const els = doc.querySelectorAll('.fn.hot[data-id]');
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    out.push({ x: ox + r.left, y: oy + r.top, w: r.width, h: r.height, id: el.getAttribute('data-id') });
  }
  return out;
}

function playerHotRects() {
  const p = state.player;
  const screen = p.screenEl;
  if (!screen) return [];
  const out = [];
  const base = screen.querySelector('.p-base');
  if (base) out.push.apply(out, playerLayerHotRects(base, 0, 0));
  for (const rec of p.overlayEls.values()) {
    out.push.apply(out, playerLayerHotRects(rec.layer, rec.el.offsetLeft || 0, rec.el.offsetTop || 0));
  }
  return out;
}

function playerFlashHotspots() {
  const p = state.player;
  const screen = p.screenEl;
  if (!screen) return;
  const hot = screen.querySelector('.p-hotlayer');
  if (!hot) return;
  const geos = screen.querySelectorAll('.p-geo');
  geos.forEach(function (g) { g.classList.add('show'); });
  const rects = playerHotRects();
  hot.innerHTML = '';
  for (const r of rects) {
    const d = document.createElement('div');
    d.className = 'p-hot';
    d.style.left = Math.round(r.x) + 'px';
    d.style.top = Math.round(r.y) + 'px';
    d.style.width = Math.max(2, Math.round(r.w)) + 'px';
    d.style.height = Math.max(2, Math.round(r.h)) + 'px';
    hot.appendChild(d);
  }
  hot.classList.add('show');
  if (p.hotFlashTimer) clearTimeout(p.hotFlashTimer);
  p.hotFlashTimer = setTimeout(function () {
    geos.forEach(function (g) { g.classList.remove('show'); });
    hot.classList.remove('show');
    hot.innerHTML = '';
    p.hotFlashTimer = null;
  }, 1100);
}
