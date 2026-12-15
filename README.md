# Import Cost (Maintained)

See the size of every `import` and `require` right in the editor: minified, and gzip or brotli.
A maintained fork of [Import Cost](https://github.com/wix/import-cost) (wix, MIT), whose last release was in 2022,
rebuilt on **esbuild**.

**Docs and migration guide:** https://arvtekearn.github.io/import-cost-maintained/ (moving from the original, settings, fixes, FAQ).

```js
import { debounce } from 'lodash-es';   2.9k (gzipped: 1.4k)
import dayjs from 'dayjs';              7.8k (gzipped: 3.4k)
import * as THREE from 'three';         749.4k (gzipped: 189.8k)
```

## What is new compared with the original

- **Fast and light**: esbuild (WebAssembly, in its own process) replaces webpack; no more CPU spikes or slow saves.
- **pnpm, symlinks, `exports` maps, ESM-only packages, subpath imports** all size correctly.
- **Relative imports**: turn on `importCost.includeRelativeImports` to see what `./my-module` really pulls in.
- **package.json**: the cost of each dependency next to it.
- **Hover** an import to see minified / gzip / brotli and the biggest packages inside it.
- **Brotli** option, CSS shipped by packages counted, Node built-ins ignored.
- Same `importCost.*` settings as the original: your configuration keeps working.

## Settings

| Setting | Default | |
|---|---|---|
| `importCost.bundleSizeDecoration` | `both` | `both`, `minified` or `compressed` |
| `importCost.compression` | `gzip` | `gzip` or `brotli` |
| `importCost.includeRelativeImports` | `false` | size `./local` imports too |
| `importCost.packageJson` | `true` | sizes in package.json |
| `importCost.hover` | `true` | breakdown on hover |
| `importCost.smallPackageSize` / `mediumPackageSize` | `50` / `100` | KB limits for the colours |
| `importCost.*PackageDarkColor` / `*PackageLightColor` | | colours |
| `importCost.timeout` | `20000` | ms per import |

Commands: **Import Cost: Toggle**, **Import Cost: Clear Size Cache**.

## How the size is measured

Each import is bundled alone with esbuild (minified, tree-shaken, `NODE_ENV=production`, browser field first),
with the package's peer dependencies and `react`/`react-dom` left out, like the original. Two packages that
share a dependency are each counted with it. The result is cached per package version.

## Moving from the original

Install this one, then disable **Import Cost** (wix) so sizes don't show twice: you will be offered to once.
Settings are the same.

## Support

Free and open source, and it stays free. If it saves you time, you can [chip in what you like](https://arvtek.gumroad.com/l/support) (pay what you want): it pays for the fixes and for testing each new VS Code release.

## Licence

MIT. Original work © 2017 Wix.com; changes © 2026 ArvtekEarn.

---

Built with AI coding agents; every release is reviewed and approved by the maintainer.
