<div align="center">

<a href="https://fig.zhaokening.ccwu.cc/">
  <img src="docs/readme/hero.svg" width="100%" alt="HANDOFF — UI 设计到前端交付工作台">
</a>

<br>

<a href="https://fig.zhaokening.ccwu.cc/"><img src="https://img.shields.io/website?down_message=offline&label=WEBSITE&logo=googlechrome&style=for-the-badge&up_color=7C5CFF&up_message=ONLINE&url=https%3A%2F%2Ffig.zhaokening.ccwu.cc%2F" alt="Website status"></a>
<a href="https://github.com/U1s1-king/handoff/releases"><img src="https://img.shields.io/github/v/release/U1s1-king/handoff?style=for-the-badge&logo=github&label=RELEASE&color=1ED760" alt="Latest release"></a>
<a href="https://github.com/U1s1-king/handoff"><img src="https://img.shields.io/github/stars/U1s1-king/handoff?style=for-the-badge&logo=github&label=STARS&color=7C5CFF" alt="GitHub stars"></a>
<a href="https://github.com/U1s1-king/handoff/forks"><img src="https://img.shields.io/github/forks/U1s1-king/handoff?style=for-the-badge&logo=git&label=FORKS&color=22D3EE" alt="GitHub forks"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/LICENSE-MIT-7C5CFF?style=for-the-badge" alt="License MIT"></a>
<a href="https://github.com/U1s1-king/handoff/releases"><img src="https://img.shields.io/badge/PLATFORM-Windows%2010%2F11%20x64-22D3EE?style=for-the-badge&logo=windows&logoColor=white" alt="Platform"></a>

<br><br>

<img src="assets/icon-256.png" width="96" alt="Handoff icon">

# HANDOFF

**UI 设计到前端交付工作台**

把 Figma 本地保存的 **`.fig`** 拖进界面，一键得到设计标准、页面 / 画板 / 组件 / 文案、高保真预览、原型播放，以及可直接开工的「全局总览 + 每页标准 + 多栈提示词」交付包。

<a href="https://fig.zhaokening.ccwu.cc/"><img src="https://img.shields.io/badge/ENTER_HANDOFF-fig.zhaokening.ccwu.cc-7C5CFF?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Open online app"></a>
<a href="https://github.com/U1s1-king/handoff/releases"><img src="https://img.shields.io/badge/DOWNLOAD_WINDOWS-v2.1.0-1ED760?style=for-the-badge&logo=windows&logoColor=white" alt="Download for Windows"></a>

<br>

<sub>QUICK NAVIGATION</sub>

[工具定位](#01--工具定位) · [能提供什么](#02--能提供什么) · [内置交付模板](#03--内置交付模板) · [原型播放与动效](#原型播放与动效) · [技术栈](#技术栈) · [Releases](https://github.com/U1s1-king/handoff/releases) · [在线体验](https://fig.zhaokening.ccwu.cc/)

</div>

---

<div align="center">
<img src="docs/readme/delivery.svg" width="100%" alt="内置交付模板：全局汇总 + 每页标准 + 多栈提示词">
</div>

## 01 — 工具定位

<div align="center">

**Handoff 不是 Figma 的替代品，而是「UI 设计 → 前端交付」之间的工作台。**

把零散的 `.fig` 设计稿整理成前端真正能用的事实源和任务说明。

</div>

| 面向角色 | 能拿到什么 |
| --- | --- |
| **前端开发** | 页面结构、画板尺寸、设计 token、组件清单、完整文案、原型交互与转场；每页一份页面标准 + 通用 / React / Vue / 原生 HTML 提示词 |
| **AI 编码工具（Claude / Cursor / Codex / DeepSeek 等）** | 全局总览 + 页面标准 + 多套提示词 + 动效 / 验收清单，明确要求先读事实源、再实现页面、最后自检，减少“凭感觉还原” |
| **UI / 设计验收** | 高保真渲染、原型播放、设计标准与组件使用统计，方便逐页对照 |
| **产品 / 项目经理** | 概览页、页面与画板清单、导出产物，快速了解一份稿子里有什么 |

核心交付链路：

```text
.fig  →  解析  →  全局总览 / 页面标准 / 多栈提示词  →  前端 / AI 编码  →  验收
```

## 02 — 能提供什么

| 能力 | 你得到什么 |
| --- | --- |
| **设计标准** | 命名色板、高频色、文字颜色、字体规格（字族 / 字重 / 字号 / 行高 / 字距）、圆角、阴影、描边、变量 |
| **页面 / 画板 / 组件** | 页面与画板清单、组件缩略预览、尺寸、被实例化次数、内含文案、变体、文件夹分组 |
| **页面预览与画布** | 稿子自带整页截图看原图，其余按节点树渲染；Figma 式画布可拖动平移 / 缩放 / 按页筛选，桌面版放大后自动加载 OpenPencil 高保真 |
| **高保真预览（桌面版）** | 内置 OpenPencil（Skia / CanvasKit），画板可一键切换高保真，按需渲染并可下载 PNG / SVG |
| **原型播放** | 点击 / 悬停 / 按下 / 拖拽 / 延时 / 键盘等触发器；跳转 / 叠加层 / 返回 / URL / 滚动等动作；溶解 / 淡入淡出 / 滑入滑出 / 移入移出 / 推入等转场；真实几何热区、限高视口滚动；无交互自动幻灯片播放 |
| **内置编辑器** | 直接在界面里改文字 / 颜色 / 字号 / 圆角 / 透明度 / 位置，实时预览，可导出修改后的 HTML 与修改记录 |
| **交付模板** | 全局总览 + 全局提示词 + 每页标准 + 4 套技术栈提示词，含页面文案、颜色、字体、组件、交互、动效清单与验收清单 |
| **一键导出** | `提炼.md`、`交付模板/`、结构化 JSON、节点树、图片、可双击打开的离线 `预览.html`、截图总览；默认写到用户「文档\Handoff\解析结果」，可在界面自定义并记住 |
| **两种形态** | 桌面单文件 exe（离线、圆角无边框 WebView2、无需 Node / Figma）+ 纯浏览器在线版（`.fig` 只在内存解析，不上传） |

<div align="center">

<img src="docs/screenshots/13-player-flow.gif" width="300" alt="原型播放动效：Start → Signup-1 → Signup-2">

<br>

<sub>真实桌面播放器：Start → Signup-1 → Signup-2（高保真画面 + 转场 + 几何热区）</sub>

</div>

## 03 — 内置交付模板

内置模板库在 [handoff.js](src/lib/handoff.js)，会把一份 `.fig` 拆成 **全局 + 每页 + 多技术栈** 的交付包：

```text
交付模板/
├── 00-全局交付总览.md
├── 00-全局实现提示词.md
├── 00-交付模板索引.md
├── 01-Prototype/
│   ├── 页面标准.md
│   ├── 提示词-通用.md
│   ├── 提示词-React.md
│   ├── 提示词-Vue.md
│   └── 提示词-原生HTML.md
├── 02-Components/
│   └── ...
└── 03-Thumbnail/
    └── ...
```

### 全局汇总

`00-全局交付总览.md` 汇总整份稿子：

- 文件信息与统计（页面 / 画板 / 节点 / 组件 / 实例 / 文字节点 / 图片 / 颜色 / 字体规格 / 变量）
- 页面与画板清单，直接链接到每个页面的标准与提示词
- 命名色板、高频颜色、文字颜色
- 全局字体排版、圆角、阴影、描边粗细、变量
- 组件清单（按使用次数排序）、原型起始流程
- 模板矩阵与推荐的交付顺序

`00-全局实现提示词.md` 是整份稿子的实施提示词：先建立全局 token / 组件，再逐页实现，最后按页验收。

### 每页标准

`NN-页面名/页面标准.md` 逐页解析：

- **页面结构**：画板名、类型、尺寸、设计坐标、分组
- **本页颜色**：可见填充 / 描边 / 渐变色，按出现次数排序（如 Spotify 的 `#FFFFFF`、`#121212`、`#1ED760`）
- **本页字体**：字族 / 字重 / 字号 / 行高 + 文字节点数
- **本页组件**：出现的组件实例
- **页面文案**：按画板分组列出文字（每画板最多 80 条，超出见 `screens-text.md`）
- **原型流程与交互**：起始流程、节点、触发、动作、转场类型 / 方向 / 时长 / 缓动
- **交付约定**：滚动、叠加层、动效、图片素材与来源

### 多套实现提示词

每个页面生成 4 套提示词，选项目对应的一套直接复制：

| 模板 | 技术栈 / 场景 | 内置内容 |
| --- | --- | --- |
| `提示词-通用.md` | 通用 / AI 编码助手 | 事实源、页面范围、实现要求、原型交互、动效清单、验收清单 |
| `提示词-React.md` | React 18+ + TypeScript | 函数组件、hooks、样式方案、受控叠加层、动效与目录输出要求 |
| `提示词-Vue.md` | Vue 3 + TypeScript | `<script setup>`、组合式函数、scoped 样式、Teleport / Transition |
| `提示词-原生HTML.md` | 原生 HTML / CSS / JS | 零构建、语义化 HTML、CSS 变量、原生事件与 CSS 动效 |

每套提示词都包含：

- 角色设定与事实源路径（全局总览 / 页面标准 / 文案 / 图片）
- 本页用色、字体、组件、画板范围
- 技术栈与实现规则
- **动效补充清单**：页面 / 路由转场、叠加层 / 弹窗、按钮 / 卡片微交互、输入 / 开关状态、列表 stagger、滚动 reveal、loading / Toast、`prefers-reduced-motion` 降级
- 原型交互列表与验收清单

### 在哪里查看

- 界面左侧 **原始数据** → **交付模板**：每份文档都可在线查看 / 下载
- 点「导出全部」后写入 `文档\Handoff\解析结果\<文件名>_解析\交付模板\`（可在界面里自定义输出目录）
- 在线版导出 zip 同样包含，自动跳过 `Internal Only Canvas`

模板文案集中在 [handoff.js](src/lib/handoff.js) 顶部的 `PAGE_STANDARD_TEMPLATE`、`PAGE_PROMPT_TEMPLATE`、`GLOBAL_OVERVIEW_TEMPLATE`、`GLOBAL_PROMPT_TEMPLATE`、`INDEX_TEMPLATE` 与 `PROMPT_VARIANTS`，后续扩展技术栈只需加一组配置。

## 项目简介

**Handoff（UI 设计到前端交付工作台）** 是一个本地优先的 `.fig` 设计文件工具链，两种形态共用同一套解码 / 分析 / 渲染代码：

| 形态 | 说明 |
| --- | --- |
| **桌面单文件 exe** | Windows 10/11 x64；圆角无边框 WebView2 窗口；内置 Node 运行时与 OpenPencil 渲染引擎；**不需要安装 Node 或 Figma** |
| **纯浏览器在线版** | 静态网页部署在 Cloudflare Pages；`.fig` 只在浏览器内存里解析，**不会上传**；在浏览器里直接生成导出 zip |

桌面版全程离线：文件只在本机解析，不上传、不需要 Figma 账号、不联网。在线版只需第一次加载网页，`.fig` 也只在浏览器内存里解析、不上传。

当前版本：**v2.1.0**（见 [Releases](https://github.com/U1s1-king/handoff/releases)）。

> 原型播放的已知边界：交互组件状态切换（`SWAP_STATE` / Change to）、变量与条件动作暂不支持；Smart Animate 暂按溶解转场降级处理；`SCROLL_TO` 目前直接定位，不做滚动补间动画。交付模板里的颜色来自页面可见填充 / 描边 / 渐变色，组件内部文案与颜色以设计稿和组件页面为准。

<div align="center">
<img src="docs/readme/divider.svg" width="100%" alt="Animated divider">
</div>

## 技术栈

| 层 | 技术选型 | 代码位置 |
| --- | --- | --- |
| `.fig` 文件格式 | 自研解码：ZIP + fig-kiwi（DEFLATE compressed Kiwi schema + ZSTD data） | `src/lib/fig-decode.js` |
| Kiwi 运行时 | [kiwi-schema](https://github.com/nicbarker/kiwi-schema)（MIT，已内置 vendor） | `vendor/kiwi-schema/` |
| 设计标准提炼 | 自研分析器（颜色 / 字体 / 圆角 / 阴影 / 描边 / 变量 / 组件 / 页面 / 资源） | `src/lib/analyze.js` |
| 近似渲染 | 自研「节点树 → HTML/CSS」渲染：变换矩阵、渐变、图片填充、矢量 `fillGeometry → SVG path` | `src/lib/render.js`、`src/lib/svg-path.js` |
| 高保真渲染（桌面版） | [OpenPencil](https://openpencil.dev) 0.18.0 渲染引擎（Skia / CanvasKit WASM、Taffy、HarfBuzz），MIT | `vendor/openpencil/`（来源与许可见 `NOTICE.md`、`licenses/`） |
| 前端 | 原生 JavaScript + HTML + CSS，零框架、零构建 | `src/public/` |
| 浏览器端解码 | 自研 Node 兼容层（Buffer / fs / path / zlib shim）+ fflate（deflate）+ fzstd（zstd） | `src/web/`、`vendor/web-libs/` |
| 桌面本地服务 | Node.js 22+（用内置 `zlib.zstdDecompressSync`） | `src/server.js` |
| 桌面外壳 | C#（.NET Framework 4.x，系统 `csc.exe` 编译）+ WebView2 SDK；Win32 / DWM 实现无边框、边缘缩放、高 DPI 适配 | `scripts/launcher-template.cs` |
| 桌面打包 | 自研单文件 exe：`app.cjs` 打包 → `runtime.zip`（node.exe + app.cjs + OpenPencil 引擎 + 字体/WASM）→ csc 资源嵌入；纯 JS 生成 ICO | `scripts/bundle.js`、`scripts/build.js` |
| 在线部署 | Cloudflare Pages 直接上传（用 BLAKE3 对静态资产寻址） | `scripts/deploy-pages.js` |
| 测试 | 自研冒烟测试（模块加载 → 解码 → 提炼 → 渲染 → SVG 路径） | `test/smoke.js` |

**项目特点**：

- 除 `vendor/` 里的 MIT 组件外**没有 npm 运行时依赖**；不跑 `npm install` 也能构建
- 桌面 exe **不需要安装 Node**、不需要管理员权限；首次运行自动解压内部运行时
- 在线版与桌面版共享同一份解码/分析/渲染源码，行为一致
- 高保真渲染来自 OpenPencil（MIT），桌面版内置、按需渲染、可下载 PNG / SVG

## 架构与数据流

```
┌─────────── 界面（桌面：WebView2 无边框窗口 / 在线：浏览器）───────────┐
│ src/public/app.js（原生 JS 单页）                                      │
│ 概览 · 页面预览 · 编辑器 · 设计标准 · 组件 · 图层结构 · 图片资源 · 原始数据 │
└─────────┬──────────────────────────────────────────┬───────────────────┘
          │ 桌面版：HTTP 127.0.0.1:7788              │ 在线版：同页 window.FigStudioLocal
          ▼                                          ▼
  src/server.js（Node 本地服务）             web-bundle.js（浏览器内）
  ├─ fig-decode.js  解码 .fig               ├─ fig-decode.js（同一份代码）
  ├─ analyze.js     提炼设计标准             ├─ analyze.js
  ├─ render.js      近似渲染                 ├─ render.js
  ├─ OpenPencil 子进程：高保真 PNG / SVG     └─ 导出 zip（fflate，纯浏览器）
  └─ 导出：文件 / 预览.html / JSON
```

数据流：

1. 拖入 `.fig` → 解 ZIP → `canvas.fig`（fig-kiwi）→ Kiwi 解码 → 节点树 + 图片 + 缩略图
2. 建索引（父级 / 画板归属、`transform` 逐层累乘绝对坐标、组件实例展开）
3. 分析器提取设计标准 / 组件清单 / 页面 / 图片引用关系
4. 界面展示 + 导出 `提炼.md`、JSON、`预览.html`、图片等
5. 高保真预览：服务端调用 `node.exe op-cli.mjs export <source.fig> --node <id> -f png|svg -o <cache>`，结果缓存到 `.runtime/op-cache/`
6. 编辑器：在近似渲染的 iframe DOM 上点选 / 修改，可导出修改后的 HTML 与 `编辑覆盖.json`

---

## 🌐 在线体验版（纯浏览器解析）

> 地址：**https://fig.zhaokening.ccwu.cc** （自定义域名）
> 备用（旧 Pages 项目地址仍保留）：https://fig-studio.pages.dev

在线版和桌面版功能基本一致（高保真渲染是桌面版专属功能），只是把**解码 / 提炼 / 渲染全部搬进了浏览器**：

- **文件不会上传**：`.fig` 只在你本机的浏览器内存里解析，服务器只托管静态网页
- 支持大文件：125 MB 的示例稿解析约 0.4 秒（浏览器里，不含图片解码）
- 导出：在浏览器里直接生成 `解析结果.zip`（提炼.md / JSON / 图片 / 预览.html）下载
- 浏览器要求：Chrome / Edge 等现代浏览器（用了 `DecompressionStream`/Canvas/WebAssembly 级别的 API）

不想用在线版就用下面的单文件 exe，功能一致且完全离线。

![概览](docs/screenshots/01-overview.png)

![页面预览](docs/screenshots/05-saint-preview.png)

![内置编辑器](docs/screenshots/10-editor.png)

![无边框窗口](docs/screenshots/11-shell.png)

![OpenPencil 高保真预览](docs/screenshots/12-hq-preview.png)

---

## 一、直接用（推荐）

### 方式 A：单文件 exe

从 [Releases](https://github.com/U1s1-king/handoff/releases) 下载 `Handoff-v*.exe`（就是**一个 exe**，不需要 zip、不需要安装包），双击 → 直接打开无边框窗口，把 `.fig` 拖进去即可。

- 首次运行如果系统缺少 WebView2 运行时，程序会**自动联网下载安装**（约 2MB，微软官方引导包），不需要你手动准备环境
- 没网络/安装失败时自动回退到 Edge 应用窗口，功能不受影响

- **无边框窗口**：新版（v1.2.0+）直接打开一个**没有系统标题栏**的原生窗口，最小化 / 最大化 / 关闭按钮内嵌在页面顶栏里，拖动顶栏空白处即可移动窗口（边缘可拖拽缩放）
  - 窗口用 WebView2 显示界面（Win10/11 自带 Edge 的机器一般都有；万一没有会自动回退到 Edge 应用窗口）
  - **已适配高 DPI**：125% / 150% 缩放下窗口会按屏幕工作区 92% 自适应并居中，不会再出现“被系统放大、内容裁切”
  - 无边框窗口：用 `WM_NCCALCSIZE` 让客户区覆盖整个窗口并关闭系统描边；Win11 使用 DWM 原生圆角 + 轻阴影，Win10 用圆角窗口 Region 兜底，窗口四角为现代圆角矩形；最小化 / 最大化 / 关闭按钮内嵌在页面顶栏，边缘可拖拽缩放，最大化贴合工作区
  - 滚动条改为深色样式，避免深色界面里出现一条白色滚动条
- 也可以把 `.fig` **拖到 exe 上**，启动即解析
- 首次启动会在 exe 旁边解压一个 `.runtime\` 目录（内部运行时约 130 MB：node.exe + 应用 + OpenPencil 引擎 + 字体/WASM），之后直接启动（首次解压需要几秒）；删掉它会自动重建
- 不需要安装 Node、不需要联网、不需要管理员权限
- 解析结果默认输出到：`<当前用户文档>\Handoff\解析结果\<文件名>_解析\`，不再依赖 exe 所在目录；`--out` 可以临时指定其它目录
  - 在界面 **原始数据 → 输出目录** 可以填写任意目录或点「选择文件夹…」，保存后会记住到 `%APPDATA%\Handoff\settings.json`
  - 用 `安装到开始菜单.cmd` 安装后快捷方式不再固定 `--out`，会跟随你保存的输出目录设置

### 方式 B：安装到桌面 / 开始菜单

双击 **`安装到开始菜单.cmd`**：会把 exe 复制到 `%LOCALAPPDATA%\Programs\Handoff\`，并在桌面和开始菜单创建「Handoff」快捷方式（当前用户，不需要管理员）。

卸载：双击 **`卸载.cmd`**（只删程序，不碰你的 `.fig`）。

### 方式 C：源码运行（开发/改代码）

需要 Node.js 22+（用到内置 zstd 解压）：

```powershell
cd handoff
node src/server.js               # 打开 http://127.0.0.1:7788
node src/server.js --port 8899   # 换端口（被占用会自动顺延）
node src/server.js --out "D:\我的解析输出"
node src/server.js "D:\某文件.fig"   # 启动时直接解析
```

也可以双击 `启动工作台(开发模式).cmd`。

---

## 二、高保真预览（OpenPencil 引擎，桌面版）

桌面版 exe 内置了开源项目 [OpenPencil](https://github.com/open-pencil/open-pencil) 的 `.fig` 渲染引擎
（MIT 许可， bundles 见 `vendor/openpencil/`，版本 0.18.0）：

- 在「页面预览」里点开任意画板 → 弹窗右上角 **「高保真」**，就会用 OpenPencil 的 Skia/CanvasKit 渲染真实效果
  （渐变、阴影、字体、图标、组件实例都比我们自己的 HTML 近似渲染更接近 Figma）
- 再次点击切回我们的「近似渲染」（零等待、可定位图层）
- 高保真模式下可直接 **下载 PNG / SVG**
- 编辑器页的 **「高保真预览」** 按钮也会直接打开当前画板的高保真渲染
- 渲染按画板逐个按需进行（首次一个画板约 2~6 秒，之后命中缓存）；缓存放在 `.runtime/op-cache/`
- 该能力依赖桌面版内置的 Node 运行时，**在线版/开发模式不可用**（按钮会自动隐藏）

> 说明：高保真预览是「只读渲染」。我们自己的编辑器仍然是在近似 HTML 上做 DOM 级修改（改文案/颜色/圆角等），
> 两套引擎各自负责擅长的事。OpenPencil 是独立开源项目，版权归 Danila Poyarkov 和 OpenPencil 贡献者所有，MIT 许可见 `vendor/openpencil/LICENSE-OpenPencil.txt`。

---

## 三、内置编辑器（改稿预览）

> 桌面版从 v1.2.0 起是**无边框窗口**：没有系统标题栏，窗口按钮内嵌在 UI 顶栏右侧；
> 无边框模式下同样可以渲染预览、点击编辑、拖动窗口、缩放大小。



解析完成后，左侧点 **「编辑器」**：

- 点画板里的**文字 / 色块 / 图标**选中元素，右侧属性面板可改：
  - 文字：**文案、颜色、字号、字重、字距**
  - 图形：**填充色、圆角、透明度**
  - 通用：**X/Y 偏移、隐藏/显示**
- 所有修改**实时预览**；「撤销 / 重做 / 清空修改 / 重置该元素」随时回退
- 只改当前浏览器里的预览和导出，**不会改动你的 `.fig` 源文件**
- 可以 **导出修改 JSON**（按节点 id 记录所有修改，可再次导入/交给程序处理）
- 也可以 **导出修改后 HTML**（单页，直接打开就是改完的样子）
- 点「导出全部」时，修改记录会一起写进导出目录的 `编辑覆盖.json`

> 说明：这是「预览级」编辑器——改的是渲染出来的 DOM（文字/颜色/尺寸/位置等样式），
> 不是 Figma 那种矢量重绘。适合做快速改文案、配色预览、导出给前端参考。

---

<div align="center">
<img src="docs/readme/divider.svg" width="100%" alt="Animated divider">
</div>

## 原型播放与动效

播放器既按 `.fig` 原型配置播放，也把「可实现的动效」写进交付提示词：

| 能力 | 内容 |
| --- | --- |
| 触发器 | 点击、悬停、按下、鼠标进入/离开、按下/抬起、拖拽、延时、键盘、滚动到 |
| 动作 | 跳转（navigate）、打开/替换/关闭叠加层、返回、打开 URL、`SCROLL_TO` |
| 转场 | 溶解、淡入淡出、滑入/滑出、移入/移出、推入，支持方向 / 时长 / 缓动；`SMART_ANIMATE` 按溶解降级 |
| 叠加层 | 位置、背景、遮罩点击关闭、关闭与返回动画、多处转场 |
| 过程感 | 多起始流程、按宽度展示 + 限高滚动的长画板、`SCROLL_TO` 定位、gallery 中的画板切换 |
| 高保真播放 | 桌面端自动叠加 OpenPencil 画面；跳转目标后台预渲染；热区按 `.fig` 真实几何映射 |
| 交付动效清单 | 每个页面的提示词内置「页面/路由转场、叠加层/弹窗、按钮/卡片微交互、输入/开关状态、列表 stagger、滚动 reveal、loading/Toast、reduced-motion 降级」等建议 |

没有配置交互的 `.fig` 会自动按幻灯片播放。原型里标记为 `INSTANT` 的交互，提示词也会要求不要强加动画。

---

## 四、打包单文件 exe

双击 **`生成exe.cmd`**，或者：

```powershell
npm run build
# 等价于 node scripts/build.js
```

产物：`dist\Handoff.exe`（约 54 MB，单文件，内含 Node 运行时 + 前端资源 + 内置图标）。

打包原理（不需要联网、不需要 npm install）：

1. `scripts/bundle.js` 把 `src/**` + `vendor/kiwi-schema` + `src/public/**` 打成一个自包含的 `build/app.cjs`
2. 把 `app.cjs`、本机 `node.exe`、`vendor/openpencil/`（OpenPencil 引擎 + WASM + 字体）压成 `build/runtime.zip`
3. 用纯 JS 画图标，生成 C# 启动器源码
4. 用 Windows 自带的 `csc.exe`（.NET Framework 4.x）把 `runtime.zip`、WebView2 SDK 作为资源嵌入，编译成 **GUI 程序**（无控制台窗口）
   —— 启动器首次运行时把 `runtime.zip` 解压到 `.runtime/`，再用内置 `node.exe` 启动 `app.cjs`

首次启动解压运行时、后台启动本地服务、调起浏览器/Edge 应用窗口，全部由启动器完成。

---

## 五、构建 / 部署在线版（Cloudflare Pages）

```powershell
npm run web:build        # 生成 web-dist/（index.html + app.js + web-bundle.js + style.css）
npm run web:serve        # 本地预览 http://127.0.0.1:8080（带 ?testfig=/__test.fig 测试钩子）
```

部署到 Cloudflare Pages（需要一个只有 `Pages:Edit` 权限的 API Token，**不要用全局密钥**）：

> 直接上传 Pages 不是「把文件塞进 deployment」这么简单：Cloudflare 把静态文件存成按 BLAKE3 哈希寻址的资产，
> 必须先 `upload-token` → `check-missing` → `assets/upload` → 最后才创建 deployment。
> 本仓库的脚本已经实现完整流程（见 `scripts/deploy-pages.js`），也内置了 `vendor/blake3-wasm`。

```powershell
$env:CLOUDFLARE_API_TOKEN = "你的 API Token"
$env:CLOUDFLARE_ACCOUNT_ID = "你的账号 ID"
npm run web:deploy
```

脚本默认沿用旧的 Pages 项目名 `fig-studio`（保留现有域名与备用地址），把 `web-dist/` 直接上传，输出 `https://fig-studio.pages.dev`。
也可以把 `web-dist/` 扔到任何静态托管（Netlify / Vercel / 自己的 Nginx）。

浏览器端技术点：ZIP 用自写解析器、deflate 用 [fflate](https://github.com/101arrowz/fflate)、zstd 用 [fzstd](https://github.com/101arrowz/fzstd)、Kiwi 用 kiwi-schema 的浏览器可用构建，全部内联进一个 `web-bundle.js`（约 210 KB），无外部依赖、无 CDN。

---

## 六、界面里有什么

| 页面 | 内容 |
| --- | --- |
| 概览 | 文件信息、节点/页面/组件/颜色统计、页面列表、节点类型分布 |
| 页面预览 | 桌面/移动/组件筛选；稿子自带截图显示原图，否则按节点树渲染；点开可缩放、新窗口打开 |
| 设计标准 | 色板、字体规格、圆角、阴影、描边、变量；可复制成 CSS 变量 / JSON |
| 组件 | 组件缩略预览、尺寸、使用次数、文案、变体，按文件夹分组、可搜索 |
| 图层结构 | 完整节点树 + 搜索，点节点看属性，可在预览里高亮 |
| 图片资源 | 缩略图、尺寸、体积、引用次数，可筛未引用 |
| 原始数据 | 提炼.md / outline.txt / screens-text.md / JSON / schema.txt；「交付模板」含全局总览、全局提示词、每页标准与通用 / React / Vue / 原生 HTML 四套提示词；底部可查看 / 修改 / 打开输出目录 |

### 导出产物

`文档\Handoff\解析结果\<文件名>_解析\`（可在界面「原始数据 → 输出目录」更改）：

| 文件 | 内容 |
| --- | --- |
| `预览.html` | 双击就能看所有画板（截图或近似渲染，离线，图片相对路径） |
| `截图.html` | 稿子自带的整页截图总览 |
| `提炼.md` | 设计标准 / 组件 / 页面 / 资源，一页看完 |
| `report.md` | 解析概览 |
| `设计标准.json` / `组件.json` / `页面.json` / `资源.json` | 结构化数据 |
| `outline.txt` | 完整节点树（含累乘后的绝对坐标） |
| `screens-text.md` | 按页面与画板分组的全部文案 |
| `交付模板/` | 全局交付总览 + 全局实现提示词 + 索引；每页一份「页面标准」和 4 套技术栈提示词（通用 / React / Vue / 原生 HTML），可直接用于前端联调 / AI 编码 |
| `export.json` | 完整文档 JSON（去掉二进制大字段） |
| `schema.txt` | 从 `.fig` 里提取的 Kiwi Schema |
| `images/` | 原样导出的全部图片（SHA-1 命名） |
| `screens/desktop|mobile/` | 稿子自带整页截图，按编号重命名 |

---

## 七、命令行（不打开界面）

```powershell
# 解码：节点树 / 文案 / 图片 / JSON（产物和以前一样）
node src/cli/fig-decode.js "D:\某文件.fig" "D:\输出目录"

# 在解码产物上再做一轮提炼（截图分名 / 设计令牌 / 组件清单）
node src/cli/analyze.js "D:\输出目录"
```

或者把 `.fig` 拖到 **`命令行解析.cmd`** 上。

---

## 八、预览是怎么实现的（为什么叫“近似渲染”）

`.fig` 是 Figma 的私有格式，本地没有官方渲染器。这里不依赖 Figma，把节点树直接翻译成 HTML/CSS：

| Figma 里的东西 | 渲染方式 |
| --- | --- |
| 坐标 / 旋转 / 缩放 | `transform` 2×3 矩阵逐层嵌套 |
| 纯色 / 渐变填充 | CSS background（线性/径向/角度渐变按矩阵算角度、圆心） |
| 图片填充 | CSS background-image + `FILL/FIT/CROP/STRETCH/TILE` 映射 |
| 圆角 / 描边 / 阴影 | border-radius / border·outline / box-shadow |
| 文字 | 字族、字重、字号、行高、字距、对齐、大小写、下划线 |
| 图标（VECTOR / BOOLEAN_OPERATION） | 解 `fillGeometry` / `strokeGeometry` 的二进制命令流 → **SVG path**；只有矢量网络的做兜底解码 |
| 组件实例（INSTANCE） | 按 symbolID 展开组件定义，套用文字/图片/尺寸覆盖（支持嵌套覆盖） |
| 稿子自带的整页截图 | 直接显示原图，最准 |

已知取舍：字体用系统字体近似（Avenir Next / Rubik 等不一定有）；遮罩、混合模式、复杂排版为近似；个别只有矢量网络的文件会略有偏差。要 100% 还原，看稿子自带的整页截图。

---

## 九、目录结构

```
handoff/
├─ dist/                         构建产物（Handoff.exe）
├─ src/
│  ├─ server.js                  本地服务：上传/解析/预览/导出
│  ├─ lib/
│  │  ├─ fig-decode.js           解码核心：ZIP / fig-kiwi / 节点树 / 产物
│  │  ├─ fig-core.js             解码封装：索引、图片、颜色、几何小工具
│  │  ├─ svg-path.js             矢量几何 → SVG path
│  │  ├─ analyze.js              设计标准 / 组件 / 页面 / 资源提炼
│  │  └─ render.js               节点树 → HTML/CSS 近似渲染
│  ├─ cli/
│  │  ├─ fig-decode.js           命令行解码入口
│  │  └─ analyze.js              命令行提炼入口
│  └─ public/                    前端（原生 JS，零依赖）
├─ src/web/                      浏览器版入口 + Node 兼容层（Buffer/fs/path/zlib）
├─ scripts/
│  ├─ bundle.js                  打成一个 app.cjs（exe 用）
│  ├─ bundle-web.js              打成 web-bundle.js（浏览器用）
│  ├─ build.js                   一键生成单文件 exe（打包 runtime.zip + WebView2 + csc）
│  ├─ launcher-template.cs        无边框 WebView2 启动器（C#）
│  ├─ package.js                 生成可分发的 zip 包
│  ├─ build-web.js               生成 web-dist/
│  ├─ serve-web.js               本地预览 web-dist
│  ├─ deploy-pages.js            直接部署到 Cloudflare Pages
│  ├─ install.ps1 / uninstall.ps1
├─ vendor/
│  ├─ kiwi-schema/               唯一依赖，已内置（MIT），离线可用
│  └─ web-libs/                  fflate + fzstd（浏览器版用，MIT）
├─ test/smoke.js                 冒烟测试（npm test）
├─ web-dist/                     在线版构建产物（gitignore）
├─ docs/screenshots/             界面截图
├─ 生成exe.cmd / 安装到开始菜单.cmd / 卸载.cmd
├─ 启动工作台(开发模式).cmd / 命令行解析.cmd
└─ package.json
```

---

## 十、开发 / 测试

```powershell
npm test                 # 冒烟测试：解码 → 提炼 → 渲染 → Markdown
npm run bundle           # 只生成 build/app.cjs
npm run build            # 生成 dist 单文件 exe
```

测试会自动找上层目录 `设计稿\` 或 `UI设计\` 里的示例 `.fig`；也可以用环境变量指定：

```powershell
$env:FIG_TEST_FILE = "D:\test.fig"; npm test
```

依赖只有一个 [kiwi-schema](https://github.com/nicbarker/kiwi-schema)（Kiwi 序列化格式的公开实现，MIT），已放在 `vendor/`，**不需要 npm install**。

---

## 十一、技术备忘：`.fig` 到底是什么

`.fig` 外层是 **ZIP**：`canvas.fig`（文档载荷）、`meta.json`、`thumbnail.png`、`images/<sha1>`。

`canvas.fig` 是 Figma 自研的 **fig-kiwi**：

```
偏移 0    8 字节  magic = "fig-kiwi"
偏移 8    u32     version
偏移 12   u32     schemaLength
偏移 16   ...     DEFLATE 压缩的 Kiwi BinarySchema
紧跟其后  u32     dataLength
再其后    ...     ZSTD 压缩的数据块（magic 28 B5 2F FD）
```

几个坑：

1. 数据块是 **zstd**（不是 deflate），需要 Node 22+ 的内置 `zstdDecompressSync`
2. schema / data 必须按长度字段严格切片，不能把“剩下的全部”丢给解压
3. 图片引用是 `paint.image.hash`（20 字节 SHA-1），不是 `imageRef`
4. `images/` 目录条目要排除，否则会导出 0 字节假文件
5. `nodeChanges` 里的 `transform` 是 2×3 仿射矩阵，逐层累乘才是绝对坐标

参考/借鉴的开源项目：

- [OpenFig-org/openfig-core](https://github.com/OpenFig-org/openfig-core) —— `.fig` 格式文档最全，`fillGeometry` / `vectorNetworkBlob` 的二进制布局参考
- [OpenFig-org/openfig-cli](https://github.com/OpenFig-org/openfig-cli) —— 离线 inspect / 导出 PNG·PDF 的同类工具
- [open-pencil/open-pencil](https://github.com/open-pencil/open-pencil) —— 开源 Figma 兼容编辑器；**桌面版内置了它的渲染引擎**（`vendor/openpencil/`，MIT）
- [FigFig](https://lobehub.com/zh/mcp/qingyumin-figfig) —— 中文的本地 `.fig` 只读查看器
- [bernaferrari/FigmaToCode](https://github.com/bernaferrari/FigmaToCode) —— Figma → HTML/Tailwind/Flutter 代码
- [deepfounder-ai/desigma](https://github.com/deepfounder-ai/desigma)（MIT / Apache-2.0）—— 其原型播放（trigger / action / overlay / scroll / Smart Animate 语义）是 v1.5.0 播放器设计的重要参考
- [baxyz/folioscope](https://github.com/baxyz/folioscope)（AGPL-3.0-or-later）—— 只作为 `.fig` 原型交互字段与播放行为的参考（未包含其任何代码；本项目仍为 MIT）

---

## 十二、常见问题

**Q：双击 exe 后窗口没出来？**
看 exe 目录下 `.runtime\server.log` 和 `.runtime\launcher.log`；也可以手动把 `http://127.0.0.1:7788/` 粘到浏览器。

**Q：exe 多大？为什么还要解压 `.runtime`？**
v2.1.0 的 exe 约 54 MB，里面压缩了一个 `runtime.zip`（约 47 MB）：Node 运行时、应用 `app.cjs`、OpenPencil 渲染引擎 + WASM + 字体。首次启动解压到 `.runtime\`（约 130 MB）。不想带运行时可以用源码方式跑 `node src/server.js`。

**Q：`.runtime` 能删吗？**
能。删掉后下次启动会重新解压（几秒）。

**Q：导出目录在哪？**
默认在「文档\Handoff\解析结果\」，跟着当前 Windows 用户走；界面 **原始数据 → 输出目录** 可以改路径或点「选择文件夹…」，保存后会自动记住。左下角会显示当前路径，点「打开输出目录」可打开。

**Q：在线版安全吗？**
安全。在线版是纯静态网页，所有解析都在浏览器里完成，`.fig` 不会发到任何服务器（托管方 Cloudflare 只提供 HTML/JS 文件）。

**Q：在线版提示「buf.readUInt32LE is not a function」？**
这是旧版本在线包的 bug：有些 `.fig` 的 `canvas.fig` 在 ZIP 里是 deflate 压缩的，浏览器解压库返回的是普通 Uint8Array，没有包成 Buffer，后续调用 Buffer 方法就报错。新版本已修复（解压结果统一包 Buffer），强制刷新页面（Ctrl+F5）即可；桌面版 Node 环境不受影响。

**Q：在线版打不开？**
`*.pages.dev` 在国内部分网络会被墙，需要代理；也可以给 Pages 项目绑定自己的域名（在 Cloudflare 控制台 → Pages → 自定义域）。

**Q：换电脑能用吗？**
能。exe 是自包含的，复制到任何 Windows 10/11 x64 机器上双击即可（首次启动可能被 SmartScreen 拦一下，选“仍要运行”）。

---

## 十三、许可

- 本项目代码：[MIT](LICENSE) © 2026 Handoff contributors，可自由使用/修改/分发
- 第三方：[kiwi-schema](https://github.com/nicbarker/kiwi-schema)（MIT）见 `vendor/kiwi-schema/`；[fflate](https://github.com/101arrowz/fflate)、[fzstd](https://github.com/101arrowz/fzstd)（MIT）见 `vendor/web-libs/`
- 高保真渲染：[OpenPencil](https://github.com/open-pencil/open-pencil) 0.18.0（MIT，© Danila Poyarkov and OpenPencil contributors）见 `vendor/openpencil/`（含打包来源与第三方许可清单 `NOTICE.md`、`licenses/`）
- 桌面运行时内含 Node.js（MIT）与 Microsoft WebView2 SDK（见 `vendor/webview2/`）
- Figma 是 Figma, Inc. 的商标，本项目与 Figma 官方无关；只处理你自己导出的本地 `.fig` 文件
仓库作者@U1s1-king

<div align="center">

<img src="docs/readme/footer.svg" width="100%" alt="HANDOFF — built for design and code">

<sub>BUILT FOR DESIGN → CODE</sub>

</div>
