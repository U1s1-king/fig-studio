/* 浏览器端的 zlib 兼容层：deflate 用 fflate，zstd 用 fzstd（都由 bundle-web 内联）
 * 注意：fflate/fzstd 返回的是普通 Uint8Array，这里必须再用项目的 Buffer 包一层，
 * 否则上层代码调用 readUInt32LE/readFloatLE 会报 "buf.readUInt32LE is not a function"。
 */
'use strict';

function toU8(buf) {
  if (buf instanceof Uint8Array) return buf;
  return new Uint8Array(buf);
}
function toBuf(buf) {
  return globalThis.Buffer.from(buf);
}

module.exports = {
  inflateRawSync(buf) {
    return toBuf(globalThis.fflate.inflateSync(toU8(buf)));
  },
  zstdDecompressSync(buf) {
    return toBuf(globalThis.fzstd.decompress(toU8(buf)));
  }
};
