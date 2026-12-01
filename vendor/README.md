# vendor/kiwi-schema

Figma 的 Kiwi 序列化格式的公开实现，本项目唯一的第三方依赖。

- 上游：https://github.com/nicbarker/kiwi-schema
- 许可证：MIT（见上游仓库）
- 这里放的是 npm 包 `kiwi-schema@0.5.0` 的源码副本，
  目的是让本项目**离线可用**：不需要 `npm install` 也能解码 `.fig`。

升级方式：`npm pack kiwi-schema@最新版`，解压后覆盖本目录，
再跑 `npm test` 和 `npm run build` 验证。
