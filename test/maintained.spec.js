// Tests for what the maintained fork adds or fixes (upstream issue numbers in the titles).
const fs = require('fs');
const path = require('path');
const { expect } = require('chai');
const core = require('../dist/core.js');
const { importCost, Lang, clearSizeCache, getPackages, getPackageJsonDependencies, formatSize, decorationText, hoverMarkdown } = core;

const F = (...p) => path.join(__dirname, 'fixtures2', ...p);
const F1 = (...p) => path.join(__dirname, 'fixtures', ...p);

function run(file, lang, config = {}, text) {
  const content = text !== undefined ? text : fs.readFileSync(file, 'utf8');
  return new Promise((resolve, reject) => {
    const e = importCost(file, content, lang, config);
    e.on('done', resolve);
    e.on('error', reject);
  });
}
const byName = (list, name) => list.find((p) => p.name === name);

describe('maintained fork', () => {
  beforeEach(() => clearSizeCache());
  after(() => core.cleanup());

  describe('engine (esbuild-wasm)', () => {
    it('pnpm layout: follows the node_modules symlink into .pnpm (#259)', async () => {
      const r = await run(F('pnpm', 'app.js'), Lang.JAVASCRIPT);
      const chai = byName(r, 'chai');
      expect(chai.version).to.equal('chai@1.0.0');
      expect(chai.size).to.be.within(10000, 15000);
    });
    it('package with only an "exports" map and type: module (#291)', async () => {
      const r = await run(F('src', 'modern.js'), Lang.JAVASCRIPT);
      const p = byName(r, 'exports-only');
      expect(p.error).to.equal(undefined);
      // only `a` is used: the 3000-char `b` is shaken away, and the ESM entry (not the 9000-char CJS one) is used
      expect(p.size).to.be.within(3000, 3300);
    });
    it('subpath export ("exports-only/small")', async () => {
      const r = await run(F('src', 'relative.ts'), Lang.TYPESCRIPT);
      expect(byName(r, 'exports-only/small').size).to.be.within(10, 200);
    });
    it('CSS imported by a package counts in the size', async () => {
      const r = await run(F('src', 'modern.js'), Lang.JAVASCRIPT);
      const p = byName(r, 'with-css');
      expect(p.size).to.be.greaterThan(2000);
    });
    it('gzip by default: brotli is not computed (1.0.1, main-process CPU)', async () => {
      const before = { ...core.compressionStats };
      const r = await run(F('src', 'modern.js'), Lang.JAVASCRIPT);
      const p = byName(r, 'with-css');
      expect(p.gzip).to.be.within(1, p.size);
      expect(p.brotli).to.equal(undefined);
      expect(core.compressionStats.brotli).to.equal(before.brotli);
      expect(core.compressionStats.gzip).to.be.greaterThan(before.gzip);
      expect(hoverMarkdown(p)).to.not.contain('brotli');
    });
    it('compression: brotli computes brotli only, and the cache adds it to a gzip entry', async () => {
      await run(F('src', 'modern.js'), Lang.JAVASCRIPT);
      const before = { ...core.compressionStats };
      const r = await run(F('src', 'modern.js'), Lang.JAVASCRIPT, { compression: 'brotli' });
      const p = byName(r, 'with-css');
      expect(p.brotli).to.be.within(1, p.size);
      expect(p.gzip).to.be.within(1, p.size); // kept from the cached gzip entry
      expect(core.compressionStats.brotli).to.be.greaterThan(before.brotli);
      expect(core.compressionStats.gzip).to.equal(before.gzip);
      // now cached with both: no compression at all on the next run, in either mode
      const mid = { ...core.compressionStats };
      const again = byName(await run(F('src', 'modern.js'), Lang.JAVASCRIPT, { compression: 'brotli' }), 'with-css');
      const gz = byName(await run(F('src', 'modern.js'), Lang.JAVASCRIPT), 'with-css');
      expect(again.cached).to.equal(true);
      expect(gz.cached).to.equal(true);
      expect(core.compressionStats).to.deep.equal(mid);
    });
    it('not installed packages are skipped, not errors', async () => {
      const r = await run(F('src', 'modern.js'), Lang.JAVASCRIPT);
      expect(byName(r, 'react')).to.equal(undefined);
    });
    it('node built-ins (fs, node:path) are not listed', async () => {
      const r = await run(F('src', 'relative.ts'), Lang.TYPESCRIPT);
      expect(byName(r, 'fs')).to.equal(undefined);
      expect(byName(r, 'node:path')).to.equal(undefined);
    });
    it('the default import name does not split the cache (React vs R)', async () => {
      const a = await run(F1('x.js'), Lang.JAVASCRIPT, {}, "import React from 'react';\nconsole.log(React);");
      const b = await run(F1('y.js'), Lang.JAVASCRIPT, {}, "import R from 'react';\nconsole.log(R);");
      expect(a[0].cached).to.equal(false);
      expect(b[0].cached).to.equal(true);
      expect(b[0].size).to.equal(a[0].size);
    });
    it('hover breakdown lists the packages inside the bundle', async () => {
      const r = await run(F('src', 'relative.ts'), Lang.TYPESCRIPT, { includeRelative: true });
      const rel = byName(r, './local.js');
      const names = rel.parts.map((p) => p.name);
      expect(names).to.include('chai');
      expect(names).to.include('(your code)');
      const md = hoverMarkdown(rel);
      expect(md).to.contain('Biggest parts');
      expect(md).to.contain('`chai`');
    });
  });

  describe('relative imports (#13)', () => {
    it('are off by default', async () => {
      const r = await run(F('src', 'relative.ts'), Lang.TYPESCRIPT);
      expect(byName(r, './local.js')).to.equal(undefined);
    });
    it('with includeRelative: bundles the local file and its dependencies (./x.js -> x.ts)', async () => {
      const r = await run(F('src', 'relative.ts'), Lang.TYPESCRIPT, { includeRelative: true });
      const rel = byName(r, './local.js');
      expect(rel.relative).to.equal(true);
      expect(rel.size).to.be.within(10000, 16000);
    });
    it('a missing relative file is skipped', async () => {
      const r = await run(F('src', 'x.ts'), Lang.TYPESCRIPT, { includeRelative: true }, "import a from './nope';\nconsole.log(a);");
      expect(r).to.eql([]);
    });
  });

  describe('parser', () => {
    it('skips `import type` and all-type named imports, keeps mixed ones', () => {
      const p = getPackages(F('src', 'types.ts'), fs.readFileSync(F('src', 'types.ts'), 'utf8'), Lang.TYPESCRIPT);
      const lines = p.filter((x) => x.name === 'chai').map((x) => x.line);
      expect(lines).to.eql([3]);
      expect(p.find((x) => x.line === 3).string).to.contain('expect as __ic0');
      expect(p.find((x) => x.line === 3).string).not.to.contain('Baz');
    });
    it('`<T>x` casts in .ts files parse (no JSX clash)', () => {
      expect(() => getPackages('a.ts', 'const x = <number>(1 as any);\nimport "chai";', Lang.TYPESCRIPT)).not.to.throw();
    });
    it('require(variable) and template literals with ${} are ignored, not a crash', () => {
      const p = getPackages(F('src', 'types.ts'), fs.readFileSync(F('src', 'types.ts'), 'utf8'), Lang.TYPESCRIPT);
      expect(p.map((x) => x.name)).to.eql(['chai']);
    });
    it('vue: every <script> block, incl. <script setup lang="ts">, on the right lines', () => {
      const p = getPackages(F('src', 'comp.vue'), fs.readFileSync(F('src', 'comp.vue'), 'utf8'), Lang.VUE);
      expect(p.map((x) => [x.name, x.line])).to.eql([
        ['chai', 6],
        ['exports-only', 11],
      ]);
    });
    it('JSX in .tsx and Flow types in .js parse', () => {
      expect(getPackages('a.tsx', "import x from 'chai';\nconst a = <div>{x}</div>;", Lang.TYPESCRIPT)).to.have.length(1);
      expect(getPackages('a.js', "// @flow\nimport x from 'chai';\nfunction f(a: number): string { return '' }", Lang.JAVASCRIPT)).to.have.length(1);
    });
    it('import attributes (with { type: "json" }) parse', () => {
      expect(getPackages('a.js', "import data from 'chai' with { type: 'json' };", Lang.JAVASCRIPT)).to.have.length(1);
    });
    it('dynamic import() and require() with backticks', () => {
      const p = getPackages('a.js', "const a = import(`chai`);\nconst b = require(`react`);", Lang.JAVASCRIPT);
      expect(p.map((x) => x.name)).to.eql(['chai', 'react']);
    });
  });

  describe('package.json (#77)', () => {
    it('lists each dependency on its own line, not devDependencies', () => {
      const text = fs.readFileSync(F('package.json'), 'utf8');
      const deps = getPackageJsonDependencies(F('package.json'), text);
      expect(deps.map((d) => [d.name, d.line])).to.eql([
        ['exports-only', 5],
        ['with-css', 6],
        ['chai', 7],
      ]);
    });
    it('sizes them (whole package)', async () => {
      const r = await run(F('package.json'), Lang.PACKAGE_JSON);
      expect(byName(r, 'exports-only').size).to.be.within(6000, 6400); // a + b, nothing shaken
      expect(byName(r, 'chai').size).to.be.within(10000, 16000);
    });
    it('one-line and invalid package.json do not crash', () => {
      expect(getPackageJsonDependencies('p.json', '{"dependencies": {"chai": "1"}}').map((d) => d.line)).to.eql([1]);
      expect(getPackageJsonDependencies('p.json', '{ not json')).to.eql([]);
    });
  });

  describe('display', () => {
    it('formats like upstream (filesize unix)', () => {
      expect([0, 46, 1023, 1500, 12395, 102400, 1048576, 1234567, 999960].map(formatSize)).to.eql(['0', '46', '1k', '1.5k', '12.4k', '102.4k', '1M', '1.2M', '1M']);
    });
    it('decoration text: both / minified / compressed, gzip or brotli', () => {
      const p = { size: 12395, gzip: 4100, brotli: 3600 };
      expect(decorationText(p, {})).to.equal('12.4k (gzipped: 4.1k)');
      expect(decorationText(p, { compression: 'brotli' })).to.equal('12.4k (brotli: 3.6k)');
      expect(decorationText(p, { bundleSizeDecoration: 'minified' })).to.equal('12.4k');
      expect(decorationText(p, { bundleSizeDecoration: 'compressed' })).to.equal('4.1k');
      expect(decorationText(p, { bundleSizeDecoration: 'gzipped' })).to.equal('4.1k');
    });
    it('hover on a failed import says why', () => {
      expect(hoverMarkdown({ name: 'x', version: 'x@1', size: 0, error: new Error('Could not resolve "y"') })).to.contain('Could not resolve');
    });
  });
});
