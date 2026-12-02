/* 浏览器端的 zlib 兼容层：deflate 用 fflate，zstd 用 fzstd（都由 bundle-web 内联） */
'use strict';

function u8(buf) {
  if (buf instanceof Uint8Array) return buf;
  return new Uint8Array(buf);
}

module.exports = {
  inflateRawSync(buf) {
    return globalThis.fflate.inflateSync(u8(buf));
  },
  zstdDecompressSync(buf) {
    return globalThis.fzstd.decompress(u8(buf));
  }
};
