#!/usr/bin/env node
/* ============================================================
 * scripts/package.js
 * ------------------------------------------------------------
 * 打包一个可直接分发的 Windows 压缩包：
 *   dist/fig-studio-<version>-win64.zip
 *
 * 内容：单文件 exe + 使用说明 + README + LICENSE
 * 依赖 vendored fflate（不引第三方 npm 包）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const fflate = require(path.join(__dirname, '..', 'vendor', 'web-libs', 'fflate.js'));

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;
const EXE = process.env.PKG_EXE ? path.resolve(process.env.PKG_EXE) : path.join(DIST, 'Figma解析工作台.exe');
const OUT = path.join(DIST, 'fig-studio-' + VERSION + '-win64.zip');

if (!fs.existsSync(EXE)) {
  console.error('找不到 ' + EXE + '，先运行 npm run build 生成 exe');
  process.exit(1);
}

const readme = [
  'FIG 解析工作台 v' + VERSION,
  '==============================',
  '',
  '双击「Figma解析工作台.exe」即可启动（不需要安装 Node，也不需要管理员权限）。',
  '',
  '它会：',
  '  1. 启动本地服务并自动打开一个 Edge/Chrome 应用窗口；',
  '  2. 在窗口里把 .fig 文件拖进去，自动解析；',
  '  3. 解析结果（预览/组件/设计标准/图片/原始数据）留在浏览器里看；',
  '  4. 点「导出全部」把结果写到 exe 同目录的「解析结果」文件夹。',
  '',
  '在线版（功能相同，文件只在浏览器里解析，不会上传）：',
  '  https://fig.zhaokening.ccwu.cc',
  '',
  '支持：Figma 本地保存的 .fig（Design / Slides / FigJam 本地副本可先试）。',
  '说明：近似渲染用节点属性还原，字体用系统字体代替，遮罩/混合模式为近似效果；',
  '     稿子自带整页截图的画板会直接显示原图（最准）。',
  '',
  '开源协议：MIT',
  ''
].join('\r\n');

const files = {
  '使用说明.txt': Buffer.from(readme, 'utf8'),
  'Figma解析工作台.exe': fs.readFileSync(EXE)
};
for (const extra of ['README.md', 'LICENSE']) {
  const p = path.join(ROOT, extra);
  if (fs.existsSync(p)) files[extra] = fs.readFileSync(p);
}

console.log('正在压缩 ' + Object.keys(files).length + ' 个文件…');
const zipped = fflate.zipSync(files, { level: 6 });
fs.writeFileSync(OUT, zipped);
console.log('✅ ' + OUT);
console.log('   大小 ' + (zipped.length / 1048576).toFixed(1) + ' MB');
