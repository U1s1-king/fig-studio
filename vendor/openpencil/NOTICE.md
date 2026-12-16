# OpenPencil engine (vendored)

`op-cli.mjs` in this folder is a bundled build of the [OpenPencil](https://github.com/open-pencil/open-pencil)
headless CLI (`@open-pencil/cli` 0.18.0), used by fig-studio's desktop build for **high-fidelity
`.fig` rendering** (Skia / CanvasKit).

- OpenPencil is licensed under the MIT License — see `LICENSE-OpenPencil.txt`
  (Copyright (c) 2026 Danila Poyarkov and OpenPencil contributors).
- The bundle also contains third-party packages; their licenses are collected in `licenses/`
  (css-tree, mdn-data, source-map-js, harfbuzzjs, @open-pencil/canvaskit, @open-pencil/taffy,
  @open-pencil/scene-graph, @open-pencil/fig).
- Runtime assets shipped next to the bundle: `canvaskit.wasm`, `harfbuzz.wasm`, `taffy.wasm`,
  `assets/` (bundled fonts from `@open-pencil/core`), and `node_modules/css-tree` (+ its deps).

## How `op-cli.mjs` was built

```powershell
npm install @open-pencil/cli@0.18.0 esbuild@0.25.10
esbuild node_modules/@open-pencil/cli/bin/openpencil.js `
  --bundle --platform=node --format=esm --outfile=op-cli.mjs `
  --external:css-tree `
  --banner:js="import { createRequire as __openPencilCR } from 'module'; const require = __openPencilCR(import.meta.url);"

# runtime assets
cp node_modules/@open-pencil/canvaskit/dist/canvaskit.wasm .
cp node_modules/harfbuzzjs/dist/harfbuzz.wasm .
cp node_modules/@open-pencil/taffy/dist/taffy.wasm .
cp -r node_modules/@open-pencil/core/assets ./assets
```

The desktop launcher embeds `node.exe`, our `app.cjs`, this engine, and its assets into a single
exe; `src/server.js` spawns `node.exe op-cli.mjs export ...` to render frames (PNG/SVG/PDF/…)
with OpenPencil's Skia renderer.

fig-studio itself is MIT licensed; see the repository `LICENSE`.
