// Bundles the extension (dist/extension.js) and the engine for tests (dist/core.js).
// esbuild-wasm stays external: it ships in node_modules inside the .vsix (wasm + its service script).
const esbuild = require('esbuild');
const common = { bundle: true, platform: 'node', target: 'node18', format: 'cjs', external: ['vscode', 'esbuild-wasm'], sourcemap: false, minify: false, logLevel: 'warning' };
Promise.all([
  esbuild.build({ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js' }),
  esbuild.build({ ...common, entryPoints: ['src/core/index.ts'], outfile: 'dist/core.js' }),
]).catch(() => process.exit(1));
