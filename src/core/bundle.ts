import * as path from 'path';
import { gzip as gzipCb, brotliCompress as brotliCb, constants as zc } from 'zlib';
import { promisify } from 'util';
import { builtinModules } from 'module';
import { PackageInfo } from './types';
import { getPackageJson, getPackageName, isRelative } from './resolve';

// esbuild-wasm runs its Go service in a child process: bundling never blocks the extension host,
// and the same .vsix works on every OS/CPU (no native binary).
let esbuildMod: any;
function esbuild(): any {
  if (!esbuildMod) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    esbuildMod = require('esbuild-wasm');
  }
  return esbuildMod;
}

export async function stopBundler(): Promise<void> {
  if (esbuildMod) {
    try {
      await esbuildMod.stop();
    } catch {
      /* ignore */
    }
  }
}

export class TimeoutError extends Error {
  type = 'TimeoutError';
  constructor(ms: number) {
    super(`Size calculation timed out after ${ms} ms`);
  }
}

const ASSET_LOADERS: Record<string, string> = {};
for (const e of ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.ico', '.bmp', '.woff', '.woff2', '.ttf', '.eot', '.otf', '.wav', '.mp3', '.mp4', '.webm']) ASSET_LOADERS[e] = 'file';
const NODE_BUILTINS = builtinModules.flatMap((m) => [m, `${m}/*`, `node:${m}`]).concat(['node:*']);

function externalsFor(pkg: PackageInfo): string[] {
  const own = pkg.relative ? undefined : getPackageName(pkg.name);
  const peers = own ? Object.keys((getPackageJson(pkg.fileName, pkg.name) || {}).peerDependencies || {}) : [];
  // like upstream: react and react-dom are assumed to be in the app already
  const ext = peers.concat(['react', 'react-dom', 'electron']).filter((p) => p !== own);
  return ext.flatMap((p) => [p, `${p}/*`]).concat(NODE_BUILTINS);
}

/** Puts the top contributors (grouped by package) out of an esbuild metafile. */
export function partsFromMetafile(metafile: any, limit = 8): { name: string; bytes: number }[] {
  const by: Record<string, number> = {};
  for (const out of Object.values<any>(metafile.outputs || {})) {
    for (const [input, info] of Object.entries<any>(out.inputs || {})) {
      const norm = input.replace(/\\/g, '/');
      const i = norm.lastIndexOf('node_modules/');
      let name: string;
      if (i >= 0) {
        const rest = norm.slice(i + 'node_modules/'.length).split('/');
        name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
        if (name === '.pnpm') {
          const j = norm.lastIndexOf('/node_modules/', norm.length);
          const r2 = norm.slice(j + 14).split('/');
          name = r2[0].startsWith('@') ? `${r2[0]}/${r2[1]}` : r2[0];
        }
      } else if (input.startsWith('<stdin>')) {
        continue;
      } else {
        name = '(your code)';
      }
      by[name] = (by[name] || 0) + (info.bytesInOutput || 0);
    }
  }
  return Object.entries(by)
    .map(([name, bytes]) => ({ name, bytes }))
    .filter((p) => p.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, limit);
}

export interface SizeResult {
  size: number;
  gzip?: number;
  brotli?: number;
  parts: { name: string; bytes: number }[];
}

export type Compression = 'gzip' | 'brotli';

// Async zlib runs in libuv's thread pool, so compression never blocks the extension host's event loop.
const gzipAsync = promisify(gzipCb);
const brotliAsync = promisify(brotliCb);
/** Counts compressions actually run (tests check brotli is not computed when not configured). */
export const compressionStats = { gzip: 0, brotli: 0 };

export function compressedSize(buf: Buffer, c: Compression): Promise<number> {
  compressionStats[c]++;
  return c === 'brotli'
    ? brotliAsync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } }).then((b) => b.length)
    : gzipAsync(buf, { level: 9 }).then((b) => b.length);
}

/** Bundles the import and computes its minified size plus only the compressed sizes asked for (default gzip). */
export async function calcSize(pkg: PackageInfo, maxCallTime = Infinity, compressions: Compression[] = ['gzip']): Promise<SizeResult> {
  const resolveDir = path.dirname(path.resolve(pkg.fileName));
  const build = esbuild().build({
    stdin: { contents: pkg.string, resolveDir, sourcefile: '<stdin>.js', loader: 'js' },
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    mainFields: ['browser', 'module', 'main'],
    outdir: '/__import_cost_out',
    metafile: true,
    logLevel: 'silent',
    treeShaking: true,
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
    loader: { ...ASSET_LOADERS, '.css': 'css', '.scss': 'empty', '.sass': 'empty', '.less': 'empty' },
    external: externalsFor(pkg),
    tsconfigRaw: '{}',
  });
  let timer: NodeJS.Timeout | undefined;
  const result: any = await (Number.isFinite(maxCallTime)
    ? Promise.race([
        build,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new TimeoutError(maxCallTime)), maxCallTime);
        }),
      ]).finally(() => timer && clearTimeout(timer))
    : build);
  const files = (result.outputFiles || []).filter((f: any) => /\.(js|css)$/.test(f.path));
  const bufs = files.map((f: any) => Buffer.from(f.contents));
  const out: SizeResult = { size: bufs.reduce((n: number, b: Buffer) => n + b.length, 0), parts: partsFromMetafile(result.metafile) };
  for (const c of [...new Set(compressions)]) {
    const sizes = await Promise.all(bufs.map((b: Buffer) => compressedSize(b, c)));
    out[c] = sizes.reduce((n, x) => n + x, 0);
  }
  return out;
}

export { isRelative };
