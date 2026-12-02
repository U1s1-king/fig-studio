/* 浏览器端的 path 兼容层（POSIX 语义，够本项目用） */
'use strict';

function normalize(p) {
  const abs = p.startsWith('/');
  const parts = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (parts.length && parts[parts.length - 1] !== '..') parts.pop(); else if (!abs) parts.push('..'); }
    else parts.push(seg);
  }
  return (abs ? '/' : '') + parts.join('/');
}

function join() {
  const parts = [];
  for (let i = 0; i < arguments.length; i++) if (arguments[i]) parts.push(String(arguments[i]));
  if (!parts.length) return '.';
  return normalize(parts.join('/'));
}

function dirname(p) {
  p = String(p).replace(/\/+$/, '');
  const i = p.lastIndexOf('/');
  if (i < 0) return '.';
  if (i === 0) return '/';
  return p.slice(0, i);
}

function basename(p, ext) {
  p = String(p).replace(/\/+$/, '');
  const i = p.lastIndexOf('/');
  let b = i < 0 ? p : p.slice(i + 1);
  if (ext && b.endsWith(ext)) b = b.slice(0, -ext.length);
  return b;
}

function extname(p) {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  if (i <= 0) return '';
  return b.slice(i);
}

module.exports = { join, dirname, basename, extname, normalize, sep: '/' };
