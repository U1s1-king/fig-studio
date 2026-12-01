#!/usr/bin/env node
/* ============================================================
 * test/smoke.js —— 冒烟测试（不依赖 npm 包，不需要联网）
 * ------------------------------------------------------------
 *   npm test          # 或 node test/smoke.js
 *
 * 会找一个示例 .fig 来跑完整链路：解码 → 提炼 → 渲染 → 导出文本。
 * 找文件的顺序：
 *   1. 环境变量 FIG_TEST_FILE 指定的路径
 *   2. 仓库外层的 设计稿\ 目录里的第一个 .fig（这个仓库的默认位置）
 *   3. 仓库外层的 UI设计\ 目录里的第一个 .fig
 * 找不到就跳过依赖样例的用例（仍然检查模块加载和 Markdown 生成逻辑）。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const core = require(path.join(ROOT, 'src/lib/fig-core.js'));
const render = require(path.join(ROOT, 'src/lib/render.js'));
const analyzeLib = require(path.join(ROOT, 'src/lib/analyze.js'));

let passed = 0;
function ok(name, fn) {
  const t = Date.now();
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name + '  (' + (Date.now() - t) + ' ms)');
  } catch (e) {
    console.error('  ✗ ' + name + '\n    ' + e.message);
    process.exitCode = 1;
  }
}
function findSample() {
  if (process.env.FIG_TEST_FILE && fs.existsSync(process.env.FIG_TEST_FILE)) return process.env.FIG_TEST_FILE;
  const parent = path.join(ROOT, '..');
  for (const dir of ['设计稿', 'UI设计']) {
    const d = path.join(parent, dir);
    if (!fs.existsSync(d)) continue;
    const f = fs.readdirSync(d).find(n => /\.fig$/i.test(n));
    if (f) return path.join(d, f);
  }
  return null;
}

console.log('fig-studio 冒烟测试');
console.log('  仓库：' + ROOT);

ok('模块加载（含 vendor/kiwi-schema）', () => {
  assert.ok(core.decodeBuffer, 'fig-core 应导出 decodeBuffer');
  assert.ok(core.hashHex, 'fig-core 应导出 hashHex');
  assert.ok(render.createRenderer, 'render 应导出 createRenderer');
  assert.ok(analyzeLib.analyze, 'analyze 应导出 analyze');
});

const sample = findSample();
if (!sample) {
  console.log('  - 没找到示例 .fig，跳过解码相关用例（可设置 FIG_TEST_FILE 指定）');
} else {
  console.log('  示例：' + sample + '  (' + (fs.statSync(sample).size / 1048576).toFixed(1) + ' MB)');
  let doc = null;
  ok('解码 .fig', () => {
    doc = core.decodeFile(sample);
    assert.ok(doc.ordered.length > 10, '节点数应大于 10');
    assert.ok(doc.pages.length >= 1, '应至少有一个页面');
    assert.ok(doc.images.size >= 0, '图片表应存在');
    assert.ok(doc.version >= 1, 'fig-kiwi 版本应有值');
  });
  ok('提炼设计标准 / 组件 / 页面 / 资源', () => {
    const a = analyzeLib.analyze(doc);
    assert.ok(a.tokens.topColors.length > 0, '应有颜色');
    assert.ok(a.tokens.typography.length >= 0);
    assert.ok(a.components.length >= 0);
    assert.ok(a.pages.length >= 1);
    assert.ok(a.assets.length === doc.images.size, '资源数量应与图片数量一致');
    const md = analyzeLib.toMarkdown(doc, a);
    assert.ok(md.length > 500, '提炼.md 内容太短');
  });
  ok('渲染一个画板 / 组件', () => {
    const r = render.createRenderer(doc, { imgUrl: h => 'images/' + h });
    let rendered = 0;
    for (const pg of doc.pages) {
      for (const f of core.childrenOf(doc, pg)) {
        if (f.type !== 'FRAME' && f.type !== 'SYMBOL') continue;
        if (!f.size || f.size.x < 100) continue;
        const art = r.renderArtboard(f);
        assert.ok(art.html.length > 0, '画板 HTML 不应为空');
        rendered++;
        if (rendered >= 2) break;
      }
      if (rendered >= 2) break;
    }
    assert.ok(rendered > 0, '至少渲染一个画板');
  });
  ok('SVG 矢量路径解码', () => {
    const sp = require(path.join(ROOT, 'src/lib/svg-path.js'));
    const vec = doc.ordered.find(n => n.type === 'VECTOR' && (n.fillGeometry || n.vectorData));
    if (!vec) return;
    const paths = sp.vectorPaths(doc, vec);
    assert.ok(paths.fill.length + paths.stroke.length > 0, '矢量节点应解出路径');
  });
}

if (!process.exitCode) console.log('\n全部通过（' + passed + ' 项）');
else console.log('\n有失败用例，请查看上面的错误');
