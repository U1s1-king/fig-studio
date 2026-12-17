/* ============================================================
 * src/lib/handoff.js —— 前端交付模板
 * ------------------------------------------------------------
 * 内置两套模板，为每个页面生成：
 *   交付模板/NN-页面名-页面标准.md   页面结构 / 用色 / 字体 / 组件 / 文案 / 原型交互
 *   交付模板/NN-页面名-页面提示词.md 可直接复制给 AI / 前端工程师的提示词 + 动效清单
 *   交付模板/00-交付模板索引.md
 * 模板里 {{placeholder}} 由本文件填充，便于后续单独改文案。
 * ============================================================ */
'use strict';

const core = require('./fig-core');
const gk = core.gk;

const PAGE_STANDARD_TEMPLATE = `# {{pageName}} · 前端交付标准

> 来源：\`{{fileName}}.fig\` · 页面：\`{{pageName}}\` · 画板：{{frameCount}} 个
> 本文件由 fig-studio 内置「页面标准文档模板」生成，配套提示词：\`{{promptFile}}\`

## 1. 页面结构

{{framesTable}}

## 2. 本页设计标准

### 颜色（按出现次数）

{{colorsTable}}

### 字体与排版（按文字节点数）

{{typeTable}}

> 圆角、阴影、描边、完整色板与变量见 \`提炼.md\` / \`设计标准.json\`；实现时优先复用这些 token。

## 3. 使用到的组件

{{componentsList}}

## 4. 页面文案（按画板）

{{copyBrief}}

## 5. 原型交互与流程

{{flowsBrief}}

{{interactionsTable}}

## 6. 交付约定

- 画板宽高是设计视口基准；移动端按内容滚动，桌面端按断点适配。
- 叠加层按原型配置的 position / backgroundInteraction 实现；关闭/返回要恢复原屏。
- 动效按 \`{{promptFile}}\` 中的「动效补充清单」增强；\`prefers-reduced-motion\` 下关闭非必要动效。
- 图片与图标优先从导出目录的 \`images/\` 取，不要凭空重绘图标。
`;

const PAGE_PROMPT_TEMPLATE = `# {{pageName}} · 页面实现提示词

> 来源：\`{{fileName}}.fig\` · 页面：\`{{pageName}}\` · 画板：{{frameCount}} 个
> 本文件由 fig-studio 内置「页面提示词模板」生成；配套标准文档：\`{{standardFile}}\`

## 使用方式

把下面这段提示词，连同同目录的 \`{{standardFile}}\`，以及导出目录里的 \`提炼.md\`、\`设计标准.json\`、\`screens-text.md\`、\`页面.json\`、\`images/\` 一起交给前端工程师或 AI 编码工具。

\`\`\`text
你是一名资深前端工程师。请基于我提供的设计解析产物，实现页面「{{pageName}}」，目标是可直接进入真实项目的前端交付。

一、事实源（不要凭感觉改设计）
- 页面结构：见「{{standardFile}}」中的画板清单、尺寸与层级
- 本页用色：{{colorsBrief}}
- 本页字体：{{typeBrief}}
- 本页组件：{{componentsBrief}}
- 文案：见同目录标准文档、screens-text.md
- 图片与图标：见导出目录 images/

二、页面范围
{{framesBrief}}

三、实现要求
1. 结构：按画板拆分组件与布局；保持尺寸、间距、对齐和 z 序与设计稿一致。
2. 样式：优先抽离设计 token（颜色 / 字号 / 行高 / 字距 / 圆角 / 阴影 / 描边），不要重复硬编码同一值。
3. 组件：可复用组件与变体先实现、再组装页面；保留组件状态。
4. 交互：按下方「原型交互」实现点击、悬停、按下、延时、键盘、拖拽等行为，叠加层、返回、关闭、滚动都要工作。
5. 动效：原型里记录了转场的交互，按转场类型 / 方向 / 时长 / 缓动实现；标记为 INSTANT 的交互不要强加转场。在此基础上，为真实前端交付补充以下动效（不能偏离设计稿）：
{{motionList}}
6. 响应式与滚动：画板是设计视口基准；超出一屏的内容用滚动容器；固定头部/底部栏和叠加层在滚动时保持固定，不抖动。
7. 可访问性：语义化标签、键盘可达、可见焦点环、图片 alt、足够对比度；动效适配 prefers-reduced-motion。
8. 性能：动效尽量只动 transform / opacity，避免布局抖动；列表和图片懒加载。

四、原型交互
{{interactionsBrief}}

五、验收清单
- [ ] 与画板的设计稿/高保真渲染对照：尺寸、文案、颜色、字体层级、间距一致（字体可用近似字体，但字号层级与换行应一致）
- [ ] 全部原型热区可点击；悬停 / 按下 / 延时 / 键盘 / 拖拽行为符合描述
- [ ] 叠加层与弹窗可打开、关闭、返回；遮罩点击行为正确
- [ ] 长内容可上下滚动；固定层不随内容滚动
- [ ] 动效平滑且不阻塞交互；开启“减少动态效果”后自动降级
- [ ] 没有控制台错误，图片与图标路径正确

请输出：实现步骤、文件清单、关键组件代码、样式 token 与最终验收说明。
\`\`\`
`;

const INDEX_TEMPLATE = `# 前端交付模板索引

> 由 fig-studio 内置交付模板生成。每个页面都有两份文档：一份标准文档、一份可直接使用的提示词。
> 使用顺序：先把标准文档交给前端/AI 作为事实源，再复制提示词执行；动效清单与验收清单已内置在提示词里。

| 页面 | 画板数 | 页面标准文档 | 页面提示词 |
| --- | --- | --- | --- |
{{rows}}
`;

function fillTemplate(tpl, vars) {
  return tpl.replace(/\{\{(\w+)\}\}/g, function (m, k) {
    return vars[k] == null ? '' : String(vars[k]);
  });
}

function safeName(s) {
  const v = String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, '-').replace(/\s+/g, ' ').trim();
  return (v || 'page').slice(0, 48);
}

function pad2(n) { return String(n).padStart(2, '0'); }

function mdCell(v) {
  return String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function hexColor(c) {
  try { return core.hex(c); } catch (e) { return ''; }
}

function addPaintColors(map, paints) {
  for (const p of paints || []) {
    if (!p || p.visible === false) continue;
    if (p.type === 'SOLID' && p.color) {
      const h = hexColor(p.color);
      if (h) map.set(h, (map.get(h) || 0) + 1);
    } else if (p.stops) {
      for (const st of p.stops) if (st && st.color) {
        const h = hexColor(st.color);
        if (h) map.set(h, (map.get(h) || 0) + 1);
      }
    }
  }
}

function walkAll(doc, node, fn) {
  if (!node) return;
  fn(node);
  for (const c of core.childrenOf(doc, node)) walkAll(doc, c, fn);
}

function collectPageData(doc, analysis, pg) {
  const frameById = new Map();
  for (const f of pg.frames || []) frameById.set(f.id, f);
  const colors = new Map();
  const types = new Map();
  const componentNames = new Set();
  const frameTexts = new Map();
  const nodeNames = new Map();

  const pageNode = doc.byId.get(pg.id);
  const roots = pageNode ? core.childrenOf(doc, pageNode) : [];

  function walk(node, frameId, frameName) {
    if (!node) return;
    nodeNames.set(gk(node.guid), node.name || '');
    addPaintColors(colors, node.fillPaints);
    addPaintColors(colors, node.strokePaints);
    if (node.type === 'TEXT') {
      const txt = core.textOf(node);
      if (txt) {
        if (frameName) {
          if (!frameTexts.has(frameName)) frameTexts.set(frameName, []);
          frameTexts.get(frameName).push(txt);
        }
        const fn = node.fontName || {};
        const size = Math.round(Number(node.fontSize) || 0);
        let lh = '';
        if (node.lineHeight) {
          if (node.lineHeight.units === 'PERCENT') lh = ' / ' + Math.round((Number(node.lineHeight.value) || 0)) + '%';
          else lh = ' / ' + Math.round(Number(node.lineHeight.value) || 0) + 'px';
        }
        const spec = [fn.family || '', fn.style || '', size + 'px'].join(' ').trim() + lh;
        types.set(spec, (types.get(spec) || 0) + 1);
      }
    }
    if (node.type === 'INSTANCE' && node.name) componentNames.add(String(node.name));
    const nextFrameId = frameById.has(gk(node.guid)) ? gk(node.guid) : frameId;
    const nextFrameName = frameById.has(gk(node.guid)) ? (frameById.get(gk(node.guid)).name || '') : frameName;
    for (const c of core.childrenOf(doc, node)) walk(c, nextFrameId, nextFrameName);
  }
  for (const r of roots) walk(r, gk(r.guid), frameById.get(gk(r.guid)) ? (r.name || '') : '');

  return { colors: colors, types: types, componentNames: componentNames, frameTexts: frameTexts, nodeNames: nodeNames };
}

function actionText(proto, a, frameNames) {
  if (!a) return '';
  if (a.type === 'BACK') return '返回上一屏';
  if (a.type === 'CLOSE') return '关闭叠加层';
  if (a.type === 'URL') return '打开链接 ' + (a.url || '');
  if (a.type === 'NODE') {
    let dst = (frameNames && frameNames.get(a.target)) || a.target || '';
    const tv = (proto.starts || []).find(s => s.id === a.target);
    if (tv) dst = tv.name || tv.flow || dst;
    if (a.nav === 'NAVIGATE') return '跳转 → ' + dst;
    if (a.nav === 'OVERLAY') return '打开叠加层 → ' + dst;
    if (a.nav === 'SWAP') return '替换叠加层 → ' + dst;
    if (a.nav === 'SWAP_STATE') return '切换组件状态 → ' + dst;
    if (a.nav === 'SCROLL_TO') return '滚动到 → ' + dst;
    return (a.nav || '动作') + ' → ' + dst;
  }
  return '';
}

function transitionText(tr) {
  if (!tr) return '';
  const map = {
    DISSOLVE: '溶解', FADE: '淡入淡出', SLIDE_IN: '滑入', SLIDE_OUT: '滑出',
    MOVE_IN: '移入', MOVE_OUT: '移出', PUSH: '推入', SMART_ANIMATE: '智能动画', INSTANT: '无'
  };
  let s = map[tr.type] || tr.type || '';
  if (tr.direction) s += '(' + tr.direction + ')';
  if (tr.duration) s += ' ' + tr.duration + 'ms';
  if (tr.easing && tr.easing.type) s += ' ' + tr.easing.type;
  return s;
}

const MOTION_LIST = [
  '- 页面/路由转场：优先使用原型记录的转场；未记录时使用 240ms 淡入 + 8px 上移，避免夸张。',
  '- 叠加层/弹窗：遮罩淡入 160–220ms；面板从底部/方向滑入或轻微缩放（0.96→1）+ 淡入；关闭播反向动画。',
  '- 按钮/卡片微交互：hover 提升（translateY(-1~2px) / 阴影渐变）、active 缩放 0.98、focus 出现焦点环，150–200ms。',
  '- 输入框/开关/选中态：聚焦边框、阴影、勾选标记、滑块位置使用 transition（200ms 左右）。',
  '- 列表/画板进入：首屏元素依次淡入 + 轻微上移（stagger 30–50ms），离开时不要阻塞点击。',
  '- 滚动增强：固定顶栏/底栏不随内容滚动；可用 IntersectionObserver 做进入视口 reveal；滚动容器加 `overscroll-behavior: contain`。',
  '- 加载与反馈：骨架屏/按钮 loading/Toast 进出场（180–240ms）；错误提示不连续抖动超过 2 次。',
  '- 始终支持 `prefers-reduced-motion: reduce`：关闭非必要位移、缩放与循环动画，只保留必要状态反馈。'
].join('\n');

function buildPageDocs(doc, analysis, fileName, pg, index) {
  const proto = analysis.prototype || {};
  const frameNames = new Map();
  for (const p of (analysis.pages || [])) for (const f of (p.frames || [])) frameNames.set(f.id, f.name);
  const data = collectPageData(doc, analysis, pg);
  const frames = pg.frames || [];
  const num = pad2(index + 1);
  const base = num + '-' + safeName(pg.name);
  const standardFile = '交付模板/' + base + '-页面标准.md';
  const promptFile = '交付模板/' + base + '-页面提示词.md';
  const colors = Array.from(data.colors.entries()).sort((a, b) => b[1] - a[1]);
  const types = Array.from(data.types.entries()).sort((a, b) => b[1] - a[1]);
  const colorsBrief = colors.slice(0, 8).map(c => c[0]).join('、') || '（见标准文档）';
  const typeBrief = types.slice(0, 5).map(t => t[0]).join('；') || '（见标准文档）';
  const componentsBrief = Array.from(data.componentNames).slice(0, 12).join('、') || '本页未使用组件实例';

  const framesTable = frames.length
    ? ['| 画板 | 类型 | 尺寸 | 设计坐标 | 分组 |', '| --- | --- | --- | --- | --- |'].concat(
      frames.map(f => '| ' + [mdCell(f.name), f.kind === 'image' ? '截图' : '渲染', f.w + '×' + f.h, (f.x || 0) + ', ' + (f.y || 0), f.group || ''].map(mdCell).join(' | ') + ' |')
    ).join('\n')
    : '此页没有画板。';

  const colorsTable = colors.length
    ? ['| 色值 | 出现次数 |', '| --- | --- |'].concat(colors.slice(0, 30).map(c => '| `' + c[0] + '` | ' + c[1] + ' |')).join('\n')
    : '未在本页节点中找到可见填充/描边颜色。';

  const typeTable = types.length
    ? ['| 字体规格 | 文字节点数 |', '| --- | --- |'].concat(types.slice(0, 30).map(t => '| ' + mdCell(t[0]) + ' | ' + t[1] + ' |')).join('\n')
    : '本页没有文字节点。';

  const componentsList = data.componentNames.size
    ? Array.from(data.componentNames).map(n => '- ' + n).join('\n')
    : '- 本页未发现组件实例。';

  const copyLines = [];
  for (const f of frames) {
    const texts = data.frameTexts.get(f.name || '') || [];
    if (!texts.length) continue;
    copyLines.push('### ' + (f.name || '(未命名画板)'));
    for (const t of texts.slice(0, 80)) copyLines.push('- ' + String(t).replace(/\r?\n/g, ' '));
    if (texts.length > 80) copyLines.push('- …（其余 ' + (texts.length - 80) + ' 条文案见 screens-text.md）');
    copyLines.push('');
  }
  const copyBrief = copyLines.length ? copyLines.join('\n') : '本页没有可直接提取的文字节点。';

  const pageInteractions = [];
  const frameIds = new Set(frames.map(f => f.id));
  for (const [id, list] of Object.entries(proto.interactions || {})) {
    const nm = data.nodeNames.get(id);
    if (!nm) continue;
    for (const it of list) {
      for (const a of it.actions || []) {
        pageInteractions.push({
          name: nm, trigger: (it.event && it.event.trigger) || 'ON_CLICK',
          action: actionText(proto, a, frameNames), transition: a.transition ? transitionText(a.transition) : ''
        });
      }
    }
  }
  const flows = (proto.starts || []).filter(s => s.pageId === pg.id || frameIds.has(s.id));
  const flowsBrief = flows.length
    ? flows.map(f => '- 起始流程：**' + (f.flow || '(未命名)') + '** → 画板 `' + (f.name || f.id) + '`').join('\n')
    : '- 本页没有声明起始流程（按第一张画板或手动选择播放）。';
  const interactionsTable = pageInteractions.length
    ? ['| 节点 | 触发 | 动作 | 转场 |', '| --- | --- | --- | --- |'].concat(
      pageInteractions.slice(0, 80).map(i => '| ' + [i.name, i.trigger, i.action, i.transition || '—'].map(mdCell).join(' | ') + ' |')
    ).join('\n')
    : '本页没有原型交互。';

  const framesBrief = frames.length
    ? frames.map(f => '- ' + (f.name || '(未命名)') + '（' + f.w + '×' + f.h + '，' + (f.kind === 'image' ? '截图' : '渲染') + '）').join('\n')
    : '- 此页没有画板。';
  const interactionsBrief = pageInteractions.length
    ? pageInteractions.slice(0, 40).map(i => '- ' + i.name + ' · ' + i.trigger + ' → ' + i.action + (i.transition && i.transition !== '无' ? '（' + i.transition + '）' : '')).join('\n')
    : '- 本页没有原型交互，按常规页面交互实现。';

  const standard = fillTemplate(PAGE_STANDARD_TEMPLATE, {
    pageName: pg.name || '(未命名页面)', fileName: fileName, frameCount: frames.length,
    promptFile: promptFile, framesTable: framesTable, colorsTable: colorsTable, typeTable: typeTable,
    componentsList: componentsList, copyBrief: copyBrief, flowsBrief: flowsBrief, interactionsTable: interactionsTable
  });
  const prompt = fillTemplate(PAGE_PROMPT_TEMPLATE, {
    pageName: pg.name || '(未命名页面)', fileName: fileName, frameCount: frames.length,
    standardFile: standardFile, colorsBrief: colorsBrief, typeBrief: typeBrief,
    componentsBrief: componentsBrief, framesBrief: framesBrief, motionList: MOTION_LIST,
    interactionsBrief: interactionsBrief
  });
  return {
    page: pg.name || '(未命名页面)', count: frames.length,
    standardFile: standardFile, promptFile: promptFile,
    files: [
      { name: standardFile, content: standard, kind: 'standard', page: pg.name || '(未命名页面)', title: '页面标准' },
      { name: promptFile, content: prompt, kind: 'prompt', page: pg.name || '(未命名页面)', title: '页面提示词' }
    ]
  };
}

function buildHandoff(doc, analysis) {
  const fileName = (analysis.info && analysis.info.fileName) || doc.fileName || 'design';
  const pages = (analysis.pages || []).filter(pg => !/internal\s*only/i.test(pg.name || ''));
  const built = pages.map((pg, i) => buildPageDocs(doc, analysis, fileName, pg, i));
  const indexRows = built.map(b => '| ' + mdCell(b.page) + ' | ' + b.count + ' | `' + b.standardFile + '` | `' + b.promptFile + '` |').join('\n');
  const index = fillTemplate(INDEX_TEMPLATE, { rows: indexRows || '| （无页面） | 0 | — | — |' });
  const files = [{ name: '交付模板/00-交付模板索引.md', content: index, kind: 'index', page: '', title: '交付模板索引' }];
  const meta = [{ name: files[0].name, kind: 'index', page: '', title: '交付模板索引' }];
  for (const b of built) {
    for (const f of b.files) {
      files.push(f);
      meta.push({ name: f.name, kind: f.kind, page: f.page, title: f.title });
    }
  }
  return { files: files, meta: meta };
}

module.exports = { buildHandoff, PAGE_PROMPT_TEMPLATE, PAGE_STANDARD_TEMPLATE, INDEX_TEMPLATE };
