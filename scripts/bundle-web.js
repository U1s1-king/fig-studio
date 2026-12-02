#!/usr/bin/env node
/* ============================================================
 * scripts/bundle-web.js
 * ------------------------------------------------------------
 * 生成浏览器版单文件 web-dist/web-bundle.js：
 *   - 内联 fflate（deflate 解压/zip 打包）、fzstd（zstd 解压）
 *   - 内联 Buffer / fs / path / zlib 兼容层
 *   - 内联 kiwi-schema 与 src/lib 里的解码 / 提炼 / 渲染代码
 *   - 入口 src/web/web-entry.js，对外暴露 window.FigStudioLocal
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

const ROOT = path.join(__dirname, '..');
const ENTRY = 'src/web/web-entry.js';
const OUT = path.join(ROOT, 'web-dist', 'web-bundle.js');

const SHIMS = {
  fs: 'src/web/shims/fs.js',
  path: 'src/web/shims/path.js',
  zlib: 'src/web/shims/zlib.js'
};

function resolveSpec(fromId, spec) {
  if (SHIMS[spec]) return { id: SHIMS[spec] };
  if (spec === 'kiwi-schema') return { id: 'vendor/kiwi-schema/kiwi.js' };
  if (spec.startsWith('node:')) throw new Error('Web 版不支持 Node 内置模块：' + spec + '（来自 ' + fromId + '）');
  if (builtinModules.includes(spec)) throw new Error('Web 版不支持 Node 内置模块：' + spec + '（来自 ' + fromId + '）');
  if (!spec.startsWith('.')) throw new Error('无法解析依赖 ' + spec + '（来自 ' + fromId + '）');
  const base = path.posix.normalize(path.posix.dirname(fromId) + '/' + spec);
  for (const c of [base, base + '.js', base + '/index.js']) {
    if (fs.existsSync(path.join(ROOT, c)) && fs.statSync(path.join(ROOT, c)).isFile()) return { id: c };
  }
  throw new Error('找不到模块 ' + spec + '（来自 ' + fromId + '）');
}

const modules = new Map();
function load(id) {
  if (modules.has(id)) return;
  const abs = path.join(ROOT, id);
  let code = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  if (code.startsWith('#!')) code = code.replace(/^#![^\n]*\n/, '');
  const requires = new Map();
  const re = /require\(\s*(['"])([^'"]+)\1\s*\)/g;
  let m;
  while ((m = re.exec(code))) {
    const spec = m[2];
    if (requires.has(spec)) continue;
    requires.set(spec, resolveSpec(id, spec).id);
  }
  modules.set(id, { code, requires });
  for (const target of requires.values()) load(target);
}

load(ENTRY);
load('vendor/kiwi-schema/kiwi.js');

/* 前置内联：Buffer → fflate → fzstd（都是挂到 globalThis 上的原始脚本） */
const prelude = [
  'src/web/prelude-buffer.js',
  'vendor/web-libs/fflate.js',
  'vendor/web-libs/fzstd.js'
].map(f => '/* ===== ' + f + ' ===== */\n' + fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');

const lines = [];
lines.push('/* 本文件由 scripts/bundle-web.js 自动生成，请勿手改。 */');
lines.push('(function () {');
lines.push(prelude);
lines.push('  var __modules = Object.create(null);');
lines.push('  var __cache = Object.create(null);');
lines.push('  var __reqMap = Object.create(null);');
lines.push('  var __dirnameMap = Object.create(null);');
lines.push('  var __filenameMap = Object.create(null);');
for (const [id, mod] of modules) {
  const reqObj = {};
  for (const [spec, target] of mod.requires) reqObj[spec] = target;
  lines.push('  __reqMap[' + JSON.stringify(id) + '] = ' + JSON.stringify(reqObj) + ';');
  lines.push('  __dirnameMap[' + JSON.stringify(id) + '] = ' + JSON.stringify(path.posix.dirname(id)) + ';');
  lines.push('  __filenameMap[' + JSON.stringify(id) + '] = ' + JSON.stringify(id) + ';');
  lines.push('  __modules[' + JSON.stringify(id) + '] = function (module, exports, require, __dirname, __filename) {');
  /* 模块内私有的 Buffer：防止页面全局 Buffer 被其它脚本覆盖后解码失败 */
  lines.push('  var Buffer = __FIGBUF || globalThis.__FIG_BUFFER__ || globalThis.Buffer;');
  lines.push(mod.code);
  lines.push('  };');
}
lines.push('  function __require(id) {');
lines.push('    var cached = __cache[id];');
lines.push('    if (cached) return cached.exports;');
lines.push('    var mod = { exports: {} };');
lines.push('    __cache[id] = mod;');
lines.push('    var map = __reqMap[id] || {};');
lines.push('    var localRequire = function (spec) {');
lines.push('      var target = map[spec];');
lines.push('      if (!target) throw new Error("Web bundle 缺少模块：" + spec);');
lines.push('      return __require(target);');
lines.push('    };');
lines.push('    __modules[id](mod, mod.exports, localRequire, __dirnameMap[id], __filenameMap[id]);');
lines.push('    return mod.exports;');
lines.push('  }');
lines.push('  globalThis.__FIG_KIWI__ = __require(' + JSON.stringify('vendor/kiwi-schema/kiwi.js') + ');');
lines.push('  __require(' + JSON.stringify(ENTRY) + ');');
lines.push('})();');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join('\n'));
console.log('[bundle-web] ' + modules.size + ' 个模块 -> ' + path.relative(ROOT, OUT) +
  '（' + (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB）');
