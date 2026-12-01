#!/usr/bin/env node
/* ============================================================
 * scripts/bundle.js
 * ------------------------------------------------------------
 * 把整个应用打成一个自包含的 CommonJS 文件 build/app.cjs：
 *   - 所有 src/**、vendor/kiwi-schema/** 模块内联成一个模块表
 *   - public/ 里的前端资源（html/js/css）内联成 globalThis.__FIG_ASSETS
 *   - 不依赖 node_modules、不依赖运行目录下的文件
 *
 * 生成的 bundle 既能被 `node build/app.cjs` 直接跑，
 * 也能作为 Node SEA（单文件 exe）的 main 脚本。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

const ROOT = path.join(__dirname, '..');
const ENTRY = 'src/server.js';
const OUT = path.join(ROOT, 'build', 'app.cjs');

function normalize(p) { return p.split(path.sep).join('/'); }
function toPosix(p) { return p.split('\\').join('/'); }

function resolveSpec(fromId, spec) {
  if (spec.startsWith('node:')) return { builtin: true, spec };
  if (builtinModules.includes(spec)) return { builtin: true, spec };
  if (spec === 'kiwi-schema') return { id: 'vendor/kiwi-schema/kiwi.js' };
  let base;
  if (spec.startsWith('.')) {
    base = path.posix.normalize(path.posix.dirname(fromId) + '/' + spec);
  } else {
    throw new Error('无法解析依赖 ' + spec + '（来自 ' + fromId + '）');
  }
  const candidates = [base, base + '.js', base + '/index.js', base + '/package.json'];
  for (const c of candidates) {
    const abs = path.join(ROOT, c);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    if (c.endsWith('package.json')) {
      const pkg = JSON.parse(fs.readFileSync(abs, 'utf8'));
      const main = pkg.main || 'index.js';
      const mainPath = path.posix.normalize(path.posix.dirname(c) + '/' + main);
      return { id: mainPath };
    }
    return { id: c };
  }
  throw new Error('找不到模块 ' + spec + '（来自 ' + fromId + '）');
}

const modules = new Map(); /* id → { code, requires: Map<spec, id|null> } */

function load(id) {
  if (modules.has(id)) return;
  const abs = path.join(ROOT, id);
  let code = fs.readFileSync(abs, 'utf8');
  if (code.startsWith('#!')) code = code.replace(/^#![^\n]*\n/, '');
  const requires = new Map();
  const re = /require\(\s*(['"])([^'"]+)\1\s*\)/g;
  let m;
  while ((m = re.exec(code))) {
    const spec = m[2];
    if (requires.has(spec)) continue;
    const r = resolveSpec(id, spec);
    requires.set(spec, r.builtin ? null : r.id);
  }
  modules.set(id, { code, requires });
  for (const target of requires.values()) {
    if (target) load(target);
  }
}

load(ENTRY);
/* kiwi-schema 是运行时动态加载的，构建时显式拉进来 */
load('vendor/kiwi-schema/kiwi.js');

/* ---------- 前端资源 ---------- */
const publicDir = path.join(ROOT, 'src', 'public');
const assets = {};
for (const name of fs.readdirSync(publicDir)) {
  const abs = path.join(publicDir, name);
  if (!fs.statSync(abs).isFile()) continue;
  assets['public/' + name] = fs.readFileSync(abs, 'utf8');
}

/* ---------- 生成 bundle ---------- */
const lines = [];
lines.push('/* 本文件由 scripts/bundle.js 自动生成，请勿手改。 */');
lines.push('"use strict";');
lines.push('(function () {');
lines.push('  var __nativeRequire = require;');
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
lines.push('      if (!target) {');
lines.push('        return __nativeRequire(spec);');
lines.push('      }');
lines.push('      return __require(target);');
lines.push('    };');
lines.push('    __modules[id](mod, mod.exports, localRequire, __dirnameMap[id], __filenameMap[id]);');
lines.push('    return mod.exports;');
lines.push('  }');

lines.push('  globalThis.__FIG_ASSETS = ' + JSON.stringify(assets) + ';');
lines.push('  globalThis.__FIG_KIWI__ = __require(' + JSON.stringify('vendor/kiwi-schema/kiwi.js') + ');');
lines.push('  __require(' + JSON.stringify(ENTRY) + ');');
lines.push('})();');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join('\n'));
const size = fs.statSync(OUT).size;
console.log('[bundle] ' + modules.size + ' 个模块 + ' + Object.keys(assets).length + ' 个前端资源 -> ' +
  normalize(path.relative(ROOT, OUT)) + ' (' + (size / 1024).toFixed(0) + ' KB)');
