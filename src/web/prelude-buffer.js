/* ============================================================
 * 浏览器端 Buffer 兼容层（只实现本项目解码用到的 API）
 * 由 scripts/bundle-web.js 内联到 web 包最前面。
 *
 * 背景：某些浏览器/扩展会把 window.Uint8Array 换成 Proxy 或 bound function。
 * 这种“包装过的构造函数”会让 class FigBuffer extends Uint8Array 的实例
 * 丢掉原型方法（表现为 readUInt16LE is not a function）。
 * 因此这里：
 *   1. 优先找一个真正的（未被包装的）Uint8Array 构造函数；
 *   2. 找不到就退回“先造普通 Uint8Array，再改原型”的方式，绕开构造函数；
 *   3. 最后再做一次自检，哪种能用用哪种。
 * 结果以闭包变量 __FIGBUF 传给 bundle 内所有模块，不依赖 window.Buffer。
 * ============================================================ */
var __FIGBUF = (function () {
  'use strict';
  function hasRead(p) { return !!(p && typeof p.readUInt16LE === 'function'); }
  if (hasRead(globalThis.__FIG_BUFFER__ && globalThis.__FIG_BUFFER__.prototype)) {
    return globalThis.__FIG_BUFFER__;
  }

  function isU8(x) {
    return x && typeof x.length === 'number' && typeof x.byteLength === 'number' &&
      Object.prototype.toString.call(x) === '[object Uint8Array]';
  }

  /* 找一个真正可用的 Uint8Array 构造函数 */
  function findRealCtor() {
    var candidates = [];
    try {
      var inst = new Uint8Array(0);
      if (isU8(inst)) {
        var proto = Object.getPrototypeOf(inst);
        if (proto && proto.constructor) candidates.push(proto.constructor);
        if (inst.constructor) candidates.push(inst.constructor);
      }
    } catch (e) { }
    try { if (Uint8Array.prototype && Uint8Array.prototype.constructor) candidates.push(Uint8Array.prototype.constructor); } catch (e) { }
    candidates.push(Uint8Array);
    for (var i = 0; i < candidates.length; i++) {
      var C = candidates[i];
      if (typeof C !== 'function' || !C.prototype) continue;
      try {
        function Probe() { }
        var t = Reflect.construct(C, [8], Probe);
        if (t instanceof Probe && t.length === 8 && isU8(t) && typeof t.subarray === 'function') return C;
      } catch (e) { }
    }
    return null;
  }

  var RealU8 = findRealCtor();
  var baseProto = null;
  try { baseProto = Object.getPrototypeOf(new Uint8Array(0)); } catch (e) { baseProto = null; }
  if (!baseProto && RealU8) { try { baseProto = RealU8.prototype; } catch (e) { } }
  if (!baseProto) baseProto = Object.prototype;

  function rawU8(a, b, c) {
    var args = arguments.length;
    if (RealU8) {
      try {
        if (args === 1) return new RealU8(a);
        if (args === 3) return new RealU8(a, b, c);
      } catch (e) { }
    }
    if (args === 1) return new Uint8Array(a);
    return new Uint8Array(a, b, c);
  }

  function dataViewOf(o) { return new DataView(o.buffer, o.byteOffset, o.byteLength); }

  /* ------- FigBuffer：不做 class extends，避免被包装构造函数影响 ------- */
  function FigBuffer(n) {
    var u = rawU8(n);
    try { Object.setPrototypeOf(u, FigBuffer.prototype); } catch (e) { }
    return u;
  }
  FigBuffer.prototype = Object.create(baseProto);
  try {
    Object.defineProperty(FigBuffer.prototype, 'constructor', {
      value: FigBuffer, writable: true, configurable: true
    });
  } catch (e) { }

  function view(buffer, off, len) {
    var u = rawU8(buffer, off, len);
    try { Object.setPrototypeOf(u, FigBuffer.prototype); } catch (e) { }
    return u;
  }

  FigBuffer.from = function (value) {
    if (value instanceof FigBuffer || isU8(value)) {
      var out = FigBuffer(value.length);
      out.set(value);
      return out;
    }
    if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
      var out2 = FigBuffer(value.byteLength);
      out2.set(new Uint8Array(value));
      return out2;
    }
    if (Array.isArray(value)) {
      var out3 = FigBuffer(value.length);
      for (var i = 0; i < value.length; i++) out3[i] = value[i];
      return out3;
    }
    if (value && value.buffer && typeof ArrayBuffer !== 'undefined' && value.buffer instanceof ArrayBuffer) {
      var v = new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength);
      var out4 = FigBuffer(v.length);
      out4.set(v);
      return out4;
    }
    throw new TypeError('Buffer.from: 不支持的输入类型');
  };
  FigBuffer.alloc = function (size) { return FigBuffer(size); };
  FigBuffer.isBuffer = function (v) { return v instanceof FigBuffer; };
  FigBuffer.concat = function (list) {
    var len = 0;
    for (var i = 0; i < list.length; i++) len += list[i].length;
    var out = FigBuffer(len);
    var off = 0;
    for (var j = 0; j < list.length; j++) { out.set(list[j], off); off += list[j].length; }
    return out;
  };

  FigBuffer.prototype.readUInt32LE = function (o) { return dataViewOf(this).getUint32(o, true); };
  FigBuffer.prototype.readUInt32BE = function (o) { return dataViewOf(this).getUint32(o, false); };
  FigBuffer.prototype.readUInt16LE = function (o) { return dataViewOf(this).getUint16(o, true); };
  FigBuffer.prototype.readUInt16BE = function (o) { return dataViewOf(this).getUint16(o, false); };
  FigBuffer.prototype.readInt32LE = function (o) { return dataViewOf(this).getInt32(o, true); };
  FigBuffer.prototype.readFloatLE = function (o) { return dataViewOf(this).getFloat32(o, true); };
  FigBuffer.prototype.readUIntLE = function (o, bytes) {
    var v = 0, mul = 1;
    for (var i = 0; i < bytes; i++) { v += this[o + i] * mul; mul *= 256; }
    return v;
  };
  FigBuffer.prototype.writeUInt32LE = function (v, o) { dataViewOf(this).setUint32(o, v, true); return o + 4; };
  FigBuffer.prototype.writeUInt16LE = function (v, o) { dataViewOf(this).setUint16(o, v, true); return o + 2; };
  FigBuffer.prototype.subarray = function (begin, end) {
    var b = begin == null ? 0 : begin;
    if (b < 0) b += this.length;
    b = Math.max(0, Math.min(this.length, b));
    var e = end == null ? this.length : end;
    if (e < 0) e += this.length;
    e = Math.max(b, Math.min(this.length, e));
    return view(this.buffer, this.byteOffset + b, e - b);
  };
  FigBuffer.prototype.slice = function (begin, end) {
    return FigBuffer.from(this.subarray(begin, end));
  };
  FigBuffer.prototype.toString = function (enc, start, end) {
    enc = (enc || 'utf8').toLowerCase();
    var s = start || 0;
    var e = end == null ? this.length : end;
    if (enc === 'latin1' || enc === 'binary' || enc === 'ascii') {
      var out = '';
      for (var i = s; i < e; i++) out += String.fromCharCode(this[i]);
      return out;
    }
    if (enc === 'hex') {
      var h = '';
      for (var j = s; j < e; j++) h += this[j].toString(16).padStart(2, '0');
      return h;
    }
    return new TextDecoder('utf-8').decode(this.subarray(s, e));
  };
  FigBuffer.__figShim = true;

  /* 自检：如果实例拿不到方法，就再兜底一次（几乎不会走到） */
  try {
    var probe = FigBuffer.from(new Uint8Array([1, 2, 3, 4]));
    if (typeof probe.readUInt16LE !== 'function' || probe.readUInt16LE(0) !== 513) {
      FigBuffer.prototype.readUInt16LE = function (o) { return dataViewOf(this).getUint16(o, true); };
    }
  } catch (e) { }

  globalThis.__FIG_BUFFER__ = FigBuffer;
  try {
    Object.defineProperty(globalThis, 'Buffer', {
      value: FigBuffer, writable: false, configurable: false, enumerable: true
    });
  } catch (e) {
    try { globalThis.Buffer = FigBuffer; } catch (e2) { }
  }
  return FigBuffer;
})();
