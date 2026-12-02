/* 浏览器端 fs 兼容层：Web 版不会真的读写磁盘，保留空实现避免模块加载报错 */
'use strict';

function notSupported() {
  throw new Error('浏览器环境没有文件系统，请使用「导出全部」下载 zip');
}

module.exports = {
  readFileSync: notSupported,
  writeFileSync: notSupported,
  mkdirSync: notSupported,
  statSync: notSupported,
  existsSync: function () { return false; }
};
