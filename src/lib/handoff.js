/* ============================================================
 * src/lib/handoff.js —— 前端交付模板库
 * ------------------------------------------------------------
 * 内置多种模板，按「全局 + 页面」生成前端交付文档：
 *   交付模板/00-全局交付总览.md      全局设计标准 / 页面 / 组件 / 流程 / 模板矩阵
 *   交付模板/00-全局实现提示词.md    整份稿子的实施提示词
 *   交付模板/00-交付模板索引.md      所有文件索引
 *   交付模板/NN-页面名/页面标准.md   本页结构 / 用色 / 字体 / 组件 / 文案 / 交互
 *   交付模板/NN-页面名/提示词-*.md   通用 / React / Vue / 原生 HTML 多套提示词
 * 模板里 {{placeholder}} 由本文件填充，改文案只需改本文件。
 * ============================================================ */
'use strict';

const core = require('./fig-core');
const gk = core.gk;

/* ---------------- 提示词模板（多种技术栈） ---------------- */
const PROMPT_VARIANTS = [
  {
    id: 'general', name: '通用 / AI 编码', file: '提示词-通用.md',
    stack: '按项目现有技术栈；未指定时使用语义化 HTML + 现代 CSS + 原生 JavaScript',
    rules: [
      '- 技术栈未指定时，默认使用语义化 HTML + 现代 CSS（CSS 变量 / 设计 token）+ 原生 JavaScript；如果项目已有框架，请沿用项目现有技术栈。',
      '- 把可复用的部分抽成组件 / 函数，避免单文件堆砌；动效优先使用 CSS transition / animation，必要时使用 Web Animations API。',
      '- 不要引入未声明的第三方依赖；如果确实需要，先说明理由和替代方案。'
    ].join('\n')
  },
  {
    id: 'react', name: 'React + TypeScript', file: '提示词-React.md',
    stack: 'React 18+ + TypeScript',
    rules: [
      '- 使用 React 18+ 函数组件与 TypeScript，props / state 明确类型；按页面拆分为可复用组件。',
      '- 样式沿用项目现有方案（CSS Modules / Tailwind / styled-components 等）；没有既有方案时使用 CSS 变量 + CSS Modules。',
      '- 状态尽量局部化；原型里的叠加层 / 弹窗用受控状态实现；不要无故引入状态管理库。',
      '- 动效优先用 CSS transition / animation；若项目已使用 Framer Motion 可用它实现转场。',
      '- 输出组件目录结构、关键组件代码和运行说明。'
    ].join('\n')
  },
  {
    id: 'vue', name: 'Vue 3 + TypeScript', file: '提示词-Vue.md',
    stack: 'Vue 3 + TypeScript + <script setup>',
    rules: [
      '- 使用 Vue 3 组合式 API + <script setup lang="ts">，按页面拆分为可复用组件。',
      '- 样式使用 scoped CSS 或项目现有的 CSS 方案；优先抽离设计 token 为 CSS 变量。',
      '- 叠加层 / 弹窗可用 Teleport；状态尽量放在组件内或组合式函数（composables）中。',
      '- 动效优先用 CSS transition / <Transition> / <TransitionGroup>。',
      '- 输出组件目录结构、关键组件代码和运行说明。'
    ].join('\n')
  },
  {
    id: 'native', name: '原生 HTML / CSS / JS', file: '提示词-原生HTML.md',
    stack: '原生 HTML + CSS + JavaScript（零构建）',
    rules: [
      '- 输出可直接在浏览器打开的单页 / 多文件静态页面，不依赖构建工具和框架。',
      '- 使用语义化 HTML、CSS 变量、Flex/Grid 布局；脚本使用 ES Modules 或普通脚本均可。',
      '- 交互用原生事件和类名 / data 属性管理；动效用 CSS transition / animation，必要时用 IntersectionObserver 实现滚动 reveal。',
      '- 图片与图标使用导出目录 images/ 或内联 SVG；注意相对路径可直接运行。'
    ].join('\n')
  }
];

const MOTION_LIST = [
  '- 页面 / 路由转场：优先使用原型记录的转场；未记录时使用 240ms 淡入 + 8px 上移，避免夸张。',
  '- 叠加层 / 弹窗：遮罩淡入 160–220ms；面板从底部/方向滑入或轻微缩放（0.96→1）+ 淡入；关闭播反向动画。',
  '- 按钮 / 卡片微交互：hover 提升（translateY(-1~2px) / 阴影渐变）、active 缩放 0.98、focus 出现焦点环，150–200ms。',
  '- 输入框 / 开关 / 选中态：聚焦边框、阴影、勾选标记、滑块位置使用 transition（200ms 左右）。',
  '- 列表 / 画板进入：首屏元素依次淡入 + 轻微上移（stagger 30–50ms），离开时不要阻塞点击。',
  '- 滚动增强：固定顶栏 / 底栏不随内容滚动；可用 IntersectionObserver 做进入视口 reveal；滚动容器加 `overscroll-behavior: contain`。',
  '- 加载与反馈：骨架屏 / 按钮 loading / Toast 进出场（180–240ms）；错误提示不连续抖动超过 2 次。',
  '- 始终支持 `prefers-reduced-motion: reduce`：关闭非必要位移、缩放与循环动画，只保留必要状态反馈。'
].join('\n');

/* ---------------- 页面模板 ---------------- */
const PAGE_STANDARD_TEMPLATE = `# {{pageName}} · 前端交付标准

> 来源：\`{{fileName}}.fig\` · 页面：\`{{pageName}}\` · 画板：{{frameCount}} 个
> 本文件由 fig-studio 内置「页面标准文档模板」生成；同一页面还提供多套实现提示词：{{promptLinks}}

## 1. 页面结构

{{framesTable}}

## 2. 本页设计标准

### 颜色（按出现次数）

{{colorsTable}}

### 字体与排版（按文字节点数）

{{typeTable}}

> 圆角、阴影、描边、完整色板与变量见 \`../00-全局交付总览.md\`、\`提炼.md\` / \`设计标准.json\`；实现时优先复用这些 token。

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
- 动效按同目录提示词里的「动效补充清单」增强；\`prefers-reduced-motion\` 下关闭非必要动效。
- 图片与图标优先从导出目录的 \`images/\` 取，不要凭空重绘图标。
- 全局标准与整份稿子的实施顺序见 \`../00-全局交付总览.md\` 与 \`../00-全局实现提示词.md\`。
`;

const PAGE_PROMPT_TEMPLATE = `# {{pageName}} · 页面实现提示词（{{variantName}}）

> 来源：\`{{fileName}}.fig\` · 页面：\`{{pageName}}\` · 画板：{{frameCount}} 个
> 本文件由 fig-studio 内置「页面提示词模板」生成（{{variantName}}）；配套标准：\`{{standardFile}}\`

## 技术栈

{{stack}}

## 使用方式

把下面这段提示词，连同同目录的 \`页面标准.md\`，以及导出目录里的 \`提炼.md\`、\`设计标准.json\`、\`screens-text.md\`、\`页面.json\`、\`images/\` 一起交给前端工程师或 AI 编码工具。

\`\`\`text
你是一名资深前端工程师。请基于我提供的设计解析产物，实现页面「{{pageName}}」，目标是可直接进入真实项目的前端交付。

一、事实源（不要凭感觉改设计）
- 全局总览：交付模板/00-全局交付总览.md
- 本页标准：{{standardFile}}（画板结构、颜色、字体、组件、文案、交互）
- 本页用色：{{colorsBrief}}
- 本页字体：{{typeBrief}}
- 本页组件：{{componentsBrief}}
- 文案：见同目录标准文档、screens-text.md
- 图片与图标：见导出目录 images/

二、页面范围
{{framesBrief}}

三、技术栈与实现要求
- 技术栈：{{stack}}
{{stackRules}}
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

/* ---------------- 全局模板 ---------------- */
const GLOBAL_OVERVIEW_TEMPLATE = `# {{fileName}} · 全局前端交付总览

> 来源：\`{{fileName}}.fig\` · 页面：{{pageCount}} 个 · 画板：{{frameCount}} 个 · 节点：{{nodeCount}} 个
> 本文件由 fig-studio 内置「全局交付模板」生成；页面级文档见 {{pageTableNote}}

## 1. 这份稿子里有什么

{{statsTable}}

## 2. 页面与画板

{{pagesTable}}

## 3. 全局设计标准

### 命名色板

{{namedColors}}

### 高频颜色（按出现次数）

{{topColors}}

### 文字颜色（按使用次数）

{{textColors}}

### 字体排版规格

{{typography}}

### 圆角

{{radii}}

### 阴影

{{shadows}}

### 描边粗细

{{strokes}}

### 变量

{{variablesList}}

## 4. 组件

{{componentsTable}}

## 5. 原型流程与全局交付顺序

{{flowsTable}}

推荐交付顺序：

1. 先看本文件，确定全局 token、组件库和页面清单；
2. 再按页面打开 \`页面标准.md\` 和对应技术栈的提示词；
3. 每完成一个页面，按提示词里的验收清单自检；
4. 对照 \`预览.html\` / 高保真画面 / 原型播放进行设计验收。

## 6. 内置模板矩阵

{{templateMatrix}}

## 7. 自动解析边界

- 交互组件状态切换（SWAP_STATE / Change to）、变量与条件动作暂不还原；
- Smart Animate / Magic Move 在播放器里按溶解降级；
- 本文件中的颜色来自页面可见填充 / 描边 / 渐变色；组件内部文案与颜色以设计稿和组件页面为准。
`;

const GLOBAL_PROMPT_TEMPLATE = `# {{fileName}} · 全局项目实现提示词

> 本文件由 fig-studio 内置「全局提示词模板」生成；先读 \`00-全局交付总览.md\` 与各页面的 \`页面标准.md\`。

## 可直接复制的提示词

\`\`\`text
你是一名资深前端工程师 / AI 编码助手。请根据我提供的整份设计交付资料，完成「{{fileName}}」的前端实现与交付。

一、必须先读的事实源
- 全局交付总览：交付模板/00-全局交付总览.md
- 各页面标准：{{pagesList}}
- 每个页面的提示词：交付模板/NN-页面名/提示词-*.md（按项目技术栈选一份）
- 文案与素材：screens-text.md、images/、页面.json、设计标准.json

二、内置模板选择
{{variantsList}}

三、实施顺序
1. 先建立全局设计 token、布局基线和可复用组件；
2. 按页面清单逐页实现，先静态还原、再交互与动效、最后做响应式与可访问性；
3. 每个页面都按提示词里的验收清单自检，并对照高保真画面 / 预览.html 验收。

四、动效原则
{{motionList}}

五、输出要求
- 先给实现计划与文件清单，再给代码；
- 不要改动设计事实源；如发现不一致，先指出差异再实现；
- 完成后逐页说明验收结果和已知限制。
\`\`\`
`;

const INDEX_TEMPLATE = `# 前端交付模板索引

> 由 fig-studio 内置交付模板库生成。每份稿子包含：全局总览 + 全局提示词 + 每页的标准文档 + 多套技术栈提示词。
> 使用顺序：全局总览 → 页面标准 → 对应技术栈的页面提示词 → 前端 / AI 编码交付。

## 全局文档

- [全局交付总览](00-全局交付总览.md)
- [全局实现提示词](00-全局实现提示词.md)

## 页面清单

{{rows}}
`;

/* ---------------- 数据收集 ---------------- */
function fillTemplate(tpl, vars) {
  return tpl.replace(/\{\{(\w+)\}\}/g, function (m, k) {
    return vars[k] == null ? '' : String(vars[k]);
  });
}
function safeName(s) {
  const v = String(s || '').replace(/[\\/:*?"<>|\r\n]+/g, '-').replace(/\s+/g, ' ').trim();
  return (v || 'page').slice(0, 40);
}
function pad2(n) { return String(n).padStart(2, '0'); }
function mdCell(v) { return String(v == null ? '' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '); }
function hexColor(c) { try { return core.hex(c); } catch (e) { return ''; } }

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

function collectPageData(doc, pg) {
  const frameById = new Map();
  for (const f of pg.frames || []) frameById.set(f.id, f);
  const colors = new Map();
  const types = new Map();
  const componentNames = new Set();
  const frameTexts = new Map();
  const nodeNames = new Map();
  const pageNode = doc.byId.get(pg.id);
  const roots = pageNode ? core.childrenOf(doc, pageNode) : [];
  function walk(node, frameName) {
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
          lh = node.lineHeight.units === 'PERCENT'
            ? ' / ' + Math.round(Number(node.lineHeight.value) || 0) + '%'
            : ' / ' + Math.round(Number(node.lineHeight.value) || 0) + 'px';
        }
        const spec = [fn.family || '', fn.style || '', size + 'px'].join(' ').trim() + lh;
        types.set(spec, (types.get(spec) || 0) + 1);
      }
    }
    if (node.type === 'INSTANCE' && node.name) componentNames.add(String(node.name));
    const nextFrameName = frameById.has(gk(node.guid)) ? (frameById.get(gk(node.guid)).name || '') : frameName;
    for (const c of core.childrenOf(doc, node)) walk(c, nextFrameName);
  }
  for (const r of roots) walk(r, frameById.has(gk(r.guid)) ? (r.name || '') : '');
  return { colors, types, componentNames, frameTexts, nodeNames };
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
  const map = { DISSOLVE: '溶解', FADE: '淡入淡出', SLIDE_IN: '滑入', SLIDE_OUT: '滑出', MOVE_IN: '移入', MOVE_OUT: '移出', PUSH: '推入', SMART_ANIMATE: '智能动画', INSTANT: '无' };
  let s = map[tr.type] || tr.type || '';
  if (tr.direction) s += '(' + tr.direction + ')';
  if (tr.duration) s += ' ' + tr.duration + 'ms';
  if (tr.easing && tr.easing.type) s += ' ' + tr.easing.type;
  return s;
}

/* ---------------- 全局文档 ---------------- */
function buildGlobalDocs(doc, analysis, fileName, pageFolders) {
  const a = analysis;
  const info = a.info || {};
  const counts = info.counts || {};
  const pages = pageFolders;
  const frameCount = pages.reduce((s, p) => s + p.frames.length, 0);
  const statsTable = [
    '| 指标 | 数量 |', '| --- | --- |',
    '| 节点 | ' + (info.nodes || 0) + ' |',
    '| 页面 | ' + pages.length + ' |',
    '| 画板 / 界面 | ' + frameCount + ' |',
    '| 组件 | ' + (info.components != null ? info.components : (a.components || []).length) + ' |',
    '| 组件实例 | ' + (info.componentInstances || counts.INSTANCE || 0) + ' |',
    '| 文字节点 | ' + (counts.TEXT || 0) + ' |',
    '| 图片资源 | ' + (info.images || 0) + ' |',
    '| 颜色 | ' + (info.colors || 0) + ' 种 |',
    '| 字体规格 | ' + (info.textStyles || 0) + ' 套 |',
    '| 变量 | ' + (info.variables != null ? info.variables : (a.tokens.variables || []).length) + ' 个 |'
  ].join('\n');

  const pagesTable = pages.length
    ? ['| 页面 | 画板数 | 页面标准 | 提示词模板 |', '| --- | --- | --- | --- |'].concat(
      pages.map(p => '| ' + mdCell(p.name) + ' | ' + p.frames.length + ' | [`' + p.folder + '/页面标准.md`](' + p.folder + '/页面标准.md) | ' + PROMPT_VARIANTS.map(v => '[' + v.name + '](' + p.folder + '/' + v.file + ')').join(' · ') + ' |')
    ).join('\n')
    : '没有页面。';

  const named = (a.tokens.namedColors || []).slice(0, 25);
  const namedColors = named.length ? named.map(n => '- **' + n.name + '**：' + (n.colors || []).join(' / ')).join('\n') : '没有命名色板。';
  const topColors = (a.tokens.topColors || []).slice(0, 30).map(c => '| `' + c.color + '` | ' + c.count + ' |');
  const topColorsTable = topColors.length ? ['| 色值 | 次数 |', '| --- | --- |'].concat(topColors).join('\n') : '没有颜色数据。';
  const textColors = (a.tokens.textColors || []).slice(0, 20).map(c => '| `' + c.color + '` | ' + c.count + ' |');
  const textColorsTable = textColors.length ? ['| 文字颜色 | 次数 |', '| --- | --- |'].concat(textColors).join('\n') : '没有文字颜色数据。';
  const typo = (a.tokens.typography || []).slice(0, 25).map(t => '| ' + mdCell(t.family + ' ' + t.style + ' ' + t.size + 'px') + ' | ' + mdCell((t.lineHeight || 'auto') + ' / ' + (t.letterSpacing || '0')) + ' | ' + t.count + ' |');
  const typoTable = typo.length ? ['| 字体规格 | 行高 / 字距 | 节点数 |', '| --- | --- | --- |'].concat(typo).join('\n') : '没有字体数据。';
  const radii = (a.tokens.radii || []).slice(0, 15).map(r => '| ' + r.value + 'px | ' + r.count + ' |');
  const radiiTable = radii.length ? ['| 圆角 | 次数 |', '| --- | --- |'].concat(radii).join('\n') : '没有圆角数据。';
  const shadows = (a.tokens.shadows || []).slice(0, 12).map(s => '| ' + s.type + ' | ' + s.x + ', ' + s.y + ' | ' + s.radius + ' | ' + s.spread + ' | ' + s.color + ' | ' + s.count + ' |');
  const shadowsTable = shadows.length ? ['| 类型 | 偏移 | 模糊 | 扩展 | 颜色 | 次数 |', '| --- | --- | --- | --- | --- | --- |'].concat(shadows).join('\n') : '没有阴影数据。';
  const strokes = (a.tokens.strokeWeights || []).slice(0, 12).map(s => '| ' + s.value + 'px | ' + s.count + ' |');
  const strokesTable = strokes.length ? ['| 描边粗细 | 次数 |', '| --- | --- |'].concat(strokes).join('\n') : '没有描边数据。';
  const variables = (a.tokens.variables || []);
  const variablesList = variables.length ? variables.slice(0, 30).map(v => '- ' + (typeof v === 'string' ? v : (v.name || JSON.stringify(v)))).join('\n') : '这份稿子没有声明变量。';

  const comps = (a.components || []).slice().sort((x, y) => (y.uses || 0) - (x.uses || 0)).slice(0, 35);
  const componentsTable = comps.length
    ? ['| 组件 | 尺寸 | 使用次数 | 文件夹 |', '| --- | --- | --- | --- |'].concat(
      comps.map(c => '| ' + mdCell(c.name) + ' | ' + (c.size ? c.size.w + '×' + c.size.h : '—') + ' | ' + (c.uses || 0) + ' | ' + mdCell(c.folder || '') + ' |')
    ).join('\n')
    : '没有组件。';

  const starts = (a.prototype && a.prototype.starts) || [];
  const flowsTable = starts.length
    ? ['| 起始流程 | 画板 | 页面 |', '| --- | --- | --- |'].concat(starts.map(s => '| ' + mdCell(s.flow || '—') + ' | ' + mdCell(s.name || s.id) + ' | ' + mdCell(s.pageName || '') + ' |')).join('\n')
    : '没有声明起始流程。';

  const templateMatrix = [
    '| 模板 | 范围 | 用途 |', '| --- | --- | --- |',
    '| 全局交付总览 | 全局 | 设计标准 / 页面清单 / 组件 / 流程 / 模板矩阵 |',
    '| 全局实现提示词 | 全局 | 整份稿子的实施顺序与动效原则 |',
    '| 页面标准 | 每页 | 画板结构 / 用色 / 字体 / 组件 / 文案 / 交互 |',
    ...PROMPT_VARIANTS.map(v => '| 提示词 · ' + v.name + ' | 每页 | ' + v.stack + ' |')
  ].join('\n');

  const overview = fillTemplate(GLOBAL_OVERVIEW_TEMPLATE, {
    fileName, pageCount: pages.length, frameCount, nodeCount: info.nodes || 0,
    pageTableNote: pages.map(p => '`' + p.folder + '/`').join('、') || '（无）',
    statsTable, pagesTable, namedColors, topColors: topColorsTable, textColors: textColorsTable,
    typography: typoTable, radii: radiiTable, shadows: shadowsTable, strokes: strokesTable,
    variablesList, componentsTable, flowsTable, templateMatrix
  });

  const globalPrompt = fillTemplate(GLOBAL_PROMPT_TEMPLATE, {
    fileName,
    pagesList: pages.map(p => '交付模板/' + p.folder + '/页面标准.md').join('、') || '（无页面）',
    variantsList: PROMPT_VARIANTS.map(v => '- ' + v.name + '：`' + v.file + '`（' + v.stack + '）').join('\n'),
    motionList: MOTION_LIST
  });

  return { overview, globalPrompt };
}

/* ---------------- 页面文档 ---------------- */
function buildPageDocs(doc, analysis, fileName, pg, index, allFrameNames) {
  const proto = analysis.prototype || {};
  const data = collectPageData(doc, pg);
  const frames = pg.frames || [];
  const folder = pad2(index + 1) + '-' + safeName(pg.name);
  const standardFile = '交付模板/' + folder + '/页面标准.md';
  const promptLinks = PROMPT_VARIANTS.map(v => '[' + v.name + '](' + v.file + ')').join(' · ');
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
    : '未在本页节点中找到可见填充 / 描边颜色。';
  const typeTable = types.length
    ? ['| 字体规格 | 文字节点数 |', '| --- | --- |'].concat(types.slice(0, 30).map(t => '| ' + mdCell(t[0]) + ' | ' + t[1] + ' |')).join('\n')
    : '本页没有文字节点。';
  const componentsList = data.componentNames.size ? Array.from(data.componentNames).map(n => '- ' + n).join('\n') : '- 本页未发现组件实例。';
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
  for (const [id, list] of Object.entries(proto.interactions || {})) {
    const nm = data.nodeNames.get(id);
    if (!nm) continue;
    for (const it of list) {
      for (const a of it.actions || []) {
        pageInteractions.push({ name: nm, trigger: (it.event && it.event.trigger) || 'ON_CLICK', action: actionText(proto, a, allFrameNames), transition: a.transition ? transitionText(a.transition) : '' });
      }
    }
  }
  const flows = (proto.starts || []).filter(s => s.pageId === pg.id || (frames.some(f => f.id === s.id)));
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
    pageName: pg.name || '(未命名页面)', fileName, frameCount: frames.length,
    promptLinks, framesTable, colorsTable, typeTable, componentsList, copyBrief, flowsBrief, interactionsTable
  });
  const files = [{ name: standardFile, content: standard, kind: 'standard', page: pg.name || '(未命名页面)', title: '页面标准' }];
  for (const v of PROMPT_VARIANTS) {
    const content = fillTemplate(PAGE_PROMPT_TEMPLATE, {
      pageName: pg.name || '(未命名页面)', fileName, frameCount: frames.length,
      standardFile, variantName: v.name, stack: v.stack, stackRules: v.rules,
      colorsBrief, typeBrief, componentsBrief, framesBrief, motionList: MOTION_LIST, interactionsBrief
    });
    files.push({ name: '交付模板/' + folder + '/' + v.file, content, kind: 'prompt', page: pg.name || '(未命名页面)', title: '提示词 · ' + v.name, variant: v.id });
  }
  return { page: pg.name || '(未命名页面)', folder, count: frames.length, standardFile, files };
}

/* ---------------- 入口 ---------------- */
function buildHandoff(doc, analysis) {
  const fileName = (analysis.info && analysis.info.fileName) || doc.fileName || 'design';
  const filtered = (analysis.pages || []).filter(pg => !/internal\s*only/i.test(pg.name || ''));
  const allFrameNames = new Map();
  for (const p of (analysis.pages || [])) for (const f of (p.frames || [])) allFrameNames.set(f.id, f.name);
  const built = filtered.map((pg, i) => buildPageDocs(doc, analysis, fileName, pg, i, allFrameNames));
  const pageFolders = filtered.map((pg, i) => ({ name: pg.name, folder: pad2(i + 1) + '-' + safeName(pg.name), frames: pg.frames || [] }));
  const globals = buildGlobalDocs(doc, analysis, fileName, pageFolders);
  const files = [];
  const meta = [];
  function add(file, kind, page, title, extra) {
    files.push(file);
    meta.push(Object.assign({ name: file.name, kind, page: page || '', title: title || '' }, extra || {}));
  }
  add({ name: '交付模板/00-全局交付总览.md', content: globals.overview }, 'overview', '', '全局交付总览');
  add({ name: '交付模板/00-全局实现提示词.md', content: globals.globalPrompt }, 'prompt-global', '', '全局实现提示词');
  const indexRows = built.map(b => {
    const promptLinks = b.files.filter(f => f.kind === 'prompt').map(f => '[' + (f.title || '') + '](' + b.folder + '/' + f.name.split('/').pop() + ')').join(' · ');
    return '| ' + mdCell(b.page) + ' | ' + b.count + ' | [`' + b.folder + '/页面标准.md`](' + b.folder + '/页面标准.md) | ' + promptLinks + ' |';
  }).join('\n');
  const index = fillTemplate(INDEX_TEMPLATE, { rows: built.length ? ['| 页面 | 画板数 | 页面标准 | 页面提示词 |', '| --- | --- | --- | --- |'].concat(indexRows).join('\n') : '没有页面。' });
  add({ name: '交付模板/00-交付模板索引.md', content: index }, 'index', '', '交付模板索引');
  for (const b of built) {
    for (const f of b.files) add(f, f.kind, b.page, f.title, f.variant ? { variant: f.variant } : null);
  }
  return { files, meta };
}

module.exports = {
  buildHandoff,
  PAGE_PROMPT_TEMPLATE,
  PAGE_STANDARD_TEMPLATE,
  GLOBAL_OVERVIEW_TEMPLATE,
  GLOBAL_PROMPT_TEMPLATE,
  INDEX_TEMPLATE,
  PROMPT_VARIANTS
};
