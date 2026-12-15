# Changelog

## 1.0.2 (2026-12-15)

- The Sponsor link (VS Code Extensions view, Marketplace, Open VSX) and the README point to a pay-what-you-want support page: https://arvtek.gumroad.com/l/support. No code change.

## 1.0.1

- **No more stalls in the editor on big packages**: only the compressed size you show is computed (gzip by default,
  brotli only with `importCost.compression: "brotli"`), and compression runs off the extension host's main thread.
  On a 10-import file (lodash, three, zod, MUI...): main-thread CPU 3.8 s → 0.4 s, longest freeze 1.8 s → < 0.1 s.
  The hover shows the sizes that were computed.

## 1.0.0 (Import Cost (Maintained), fork of wix/import-cost 3.3.0)

- **New engine: esbuild (WebAssembly) instead of webpack 5.** Sizes in a fraction of the time, in a separate
  process, with at most two builds at once: no more high CPU or slow saves (#272, #274, #325).
- **pnpm** and symlinked `node_modules` work (#259); packages with only an `exports` map, `"type": "module"`,
  and subpath exports (`pkg/sub`) size correctly (#291).
- **Relative imports** (`./utils`) can be sized with their own dependencies: `importCost.includeRelativeImports` (#13).
- **package.json**: each dependency shows what it costs (#77). `importCost.packageJson` to turn off.
- **Hover** an import: minified, gzip and brotli sizes, and the biggest packages inside the bundle.
- **Brotli**: `importCost.compression: "brotli"` shows what most CDNs actually serve.
- CSS imported by a package counts in its size; Node built-ins (`fs`, `node:path`) are not listed.
- Parser: `import type` / `import { type X }` skipped, `<T>x` casts in `.ts`, import attributes, every
  `<script>` block of a Vue file (incl. `<script setup lang="ts">`) on the right line, `require(variable)` no
  longer breaks the file; `.mjs/.cjs/.mts/.cts` files.
- The size cache lives in the extension's storage (not /tmp) and is shared by equivalent imports
  (`import React` and `import R` from the same version).
- Same `importCost.*` settings as the original, so your configuration keeps working. Command ids are
  `importCostMaintained.*` (and `importCost.toggle` when the original is not installed); if the original is
  installed you are offered to disable it once, so sizes don't show twice.
- Not in 1.0.0: vscode.dev / browser-only VS Code (the original had a limited web build), Yarn Plug'n'Play.
