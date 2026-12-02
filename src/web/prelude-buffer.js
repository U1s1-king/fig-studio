/* ============================================================
 * 浏览器端 Buffer 兼容层（只实现本项目解码用到的 API）
 * 由 scripts/bundle-web.js 内联到 web 包最前面。
 * ============================================================ */
(function () {
  'use strict';
  if (typeof globalThis.Buffer === 'function' && globalThis.Buffer.__figShim) return;

  function dataViewOf(b) { return new DataView(b.buffer, b.byteOffset, b.byteLength); }

  class FigBuffer extends Uint8Array {
    static from(value) {
      if (value instanceof FigBuffer) return new FigBuffer(value);
      if (value instanceof Uint8Array) return new FigBuffer(value);
      if (value instanceof ArrayBuffer) return new FigBuffer(value);
      if (Array.isArray(value)) return new FigBuffer(value);
      if (value && value.buffer instanceof ArrayBuffer) {
        return new FigBuffer(value.buffer, value.byteOffset || 0, value.byteLength);
      }
      throw new TypeError('Buffer.from: 不支持的输入类型');
    }
    static alloc(size) { return new FigBuffer(size); }
    static isBuffer(v) { return v instanceof FigBuffer; }
    static concat(list) {
      let len = 0;
      for (const b of list) len += b.length;
      const out = new FigBuffer(len);
      let off = 0;
      for (const b of list) { out.set(b, off); off += b.length; }
      return out;
    }
    readUInt32LE(o) { return dataViewOf(this).getUint32(o, true); }
    readUInt32BE(o) { return dataViewOf(this).getUint32(o, false); }
    readUInt16LE(o) { return dataViewOf(this).getUint16(o, true); }
    readUInt16BE(o) { return dataViewOf(this).getUint16(o, false); }
    readInt32LE(o) { return dataViewOf(this).getInt32(o, true); }
    readFloatLE(o) { return dataViewOf(this).getFloat32(o, true); }
    readUIntLE(o, bytes) {
      let v = 0, mul = 1;
      for (let i = 0; i < bytes; i++) { v += this[o + i] * mul; mul *= 256; }
      return v;
    }
    writeUInt32LE(v, o) { dataViewOf(this).setUint32(o, v, true); return o + 4; }
    writeUInt16LE(v, o) { dataViewOf(this).setUint16(o, v, true); return o + 2; }
    toString(enc, start, end) {
      enc = (enc || 'utf8').toLowerCase();
      const s = start || 0;
      const e = end == null ? this.length : end;
      if (enc === 'latin1' || enc === 'binary' || enc === 'ascii') {
        let out = '';
        for (let i = s; i < e; i++) out += String.fromCharCode(this[i]);
        return out;
      }
      if (enc === 'hex') {
        let out = '';
        for (let i = s; i < e; i++) out += this[i].toString(16).padStart(2, '0');
        return out;
      }
      return new TextDecoder('utf-8').decode(this.subarray(s, e));
    }
  }
  FigBuffer.__figShim = true;
  globalThis.Buffer = FigBuffer;
})();
