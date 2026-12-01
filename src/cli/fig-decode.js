#!/usr/bin/env node
/* ============================================================
 * 命令行入口：node src/cli/fig-decode.js <文件.fig> [输出目录]
 * ------------------------------------------------------------
 * 不传输出目录时，会在 .fig 旁边建一个 <文件名>_解析 文件夹。
 * 纯解码产物：report.md / outline.txt / screens-text.md /
 *            export.json / schema.txt / images/ / canvas.fig / meta.json
 *
 * 想要图形界面请运行 `npm start`（或双击 启动工作台.cmd）。
 * ============================================================ */
'use strict';

const path = require('path');
const fs = require('fs');
const fd = require('../lib/fig-decode.js');

function main() {
  const file = process.argv[2];
  if (!file) {
    console.log('用法: node src/cli/fig-decode.js <文件.fig> [输出目录]');
    process.exit(1);
  }
  if (!fs.existsSync(file)) {
    console.error('文件不存在: ' + file);
    process.exit(1);
  }
  const outDir = process.argv[3] || path.join(path.dirname(file), path.basename(file, path.extname(file)) + '_解析');
  fd.ensureDir(outDir);

  console.log('▶ 读取 ' + file);
  console.log('  输出到 ' + outDir);
  const r = fd.decodeToDir(file, outDir);

  console.log('');
  console.log('  ZIP 条目 ' + r.zipEntries + ' 个（其中图片 ' + r.images + ' 张）');
  console.log('  fig-kiwi v' + r.version + '  根消息=' + r.messageType + '  节点=' + r.nodes + '  blob=' + r.blobs);
  console.log('');
  console.log('✅ 完成（' + r.elapsedMs + ' ms）');
  console.log('   report.md        总览（先看这个）');
  console.log('   outline.txt      节点树');
  console.log('   screens-text.md  按画板分组的文案');
  console.log('   export.json      完整 JSON');
  console.log('   schema.txt       Kiwi Schema');
  if (r.images) console.log('   images/          ' + r.images + ' 张图片');
}

try {
  main();
} catch (e) {
  console.error('\n❌ 解析失败：' + e.message);
  console.error(e.stack);
  process.exit(1);
}
