import { EventEmitter } from 'events';
import * as fs from 'fs';
import { getPackages } from './parser';
import { getPackageJsonDependencies } from './packageJson';
import { Lang, LangId } from './langs';
import { Config, PackageInfo } from './types';
import { getPackageVersion, isRelative, resolveRelative } from './resolve';
import { calcSize, stopBundler, TimeoutError, compressionStats } from './bundle';
import { debouncePromise, DebounceError } from './debounce';
import { readSizeCache, saveSizeCache, clearSizeCache, cacheFileName, setCacheFile, getCache } from './cache';

const failedSize = { size: 0, gzip: 0, brotli: 0 };

// esbuild-wasm runs one build at a time well; a small queue keeps CPU use low on big files (upstream #272/#274).
let running = 0;
const queue: (() => void)[] = [];
const MAX_PARALLEL = 2;
function limit<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          running--;
          const next = queue.shift();
          if (next) next();
        });
    };
    if (running < MAX_PARALLEL) run();
    else queue.push(run);
  });
}

export async function getSize(pkg: PackageInfo, config: Config): Promise<PackageInfo> {
  const key = `${pkg.string}#${pkg.version}`;
  const compression = config.compression === 'brotli' ? 'brotli' : 'gzip';
  const cache = pkg.relative ? undefined : readSizeCache();
  const hit = cache && cache[key] && !(cache[key] instanceof Promise) ? cache[key] : undefined;
  // a cached entry is reused when it has the compressed size asked for (switching to brotli computes it once)
  if (hit && typeof hit[compression] === 'number') {
    return { ...pkg, ...hit, cached: true };
  }
  try {
    const debKey = `${pkg.fileName}#${pkg.line}`;
    const result = await debouncePromise<any>(debKey, (resolve, reject) => {
      limit(() => calcSize(pkg, config.maxCallTime ?? Infinity, [compression])).then(resolve, reject);
    });
    if (cache) {
      getCache()[key] = { ...(hit || {}), ...result };
      saveSizeCache();
      return { ...pkg, ...getCache()[key], cached: false };
    }
    return { ...pkg, ...result, cached: false };
  } catch (e: any) {
    if (e === DebounceError) throw e;
    return { ...pkg, ...failedSize, error: normaliseError(e) };
  }
}

function normaliseError(e: any): any {
  if (e instanceof TimeoutError) return e;
  if (e && Array.isArray(e.errors)) {
    const err: any = new Error(e.errors.map((x: any) => x.text).join('\n') || e.message);
    err.errors = e.errors;
    return err;
  }
  return e;
}

/** Version key for a package import, or for a relative import its file + mtime. Undefined = not shown. */
export function versionOf(pkg: PackageInfo, config: Config): PackageInfo | undefined {
  if (isRelative(pkg.name)) {
    if (!config.includeRelative) return undefined;
    const file = resolveRelative(pkg.fileName, pkg.name);
    if (!file) return undefined;
    let mtime = 0;
    try {
      mtime = fs.statSync(file).mtimeMs;
    } catch {
      return undefined;
    }
    return { ...pkg, relative: true, version: `${file}#${mtime}` };
  }
  const version = getPackageVersion(pkg.fileName, pkg.name);
  return version ? { ...pkg, version } : undefined;
}

/**
 * Same contract as upstream import-cost: returns an emitter with
 * 'start' (packages found), 'calculated' (one package), 'done' (all), 'error', 'log'.
 */
export function importCost(fileName: string, text: string, language: LangId | undefined, config: Config = { maxCallTime: Infinity, concurrent: true }): EventEmitter {
  const emitter = new EventEmitter();
  const log = (s: string) => emitter.emit('log', s);
  setTimeout(async () => {
    try {
      log(`Scanning ${fileName} for packages...`);
      const found = !language ? [] : language === Lang.PACKAGE_JSON ? getPackageJsonDependencies(fileName, text) : getPackages(fileName, text, language);
      log(`Found ${found.length} imports`);
      const imports = found
        .map((p) => {
          const v = versionOf(p, config);
          log(`${v ? 'Found' : 'Skip'}: ${p.name}`);
          return v;
        })
        .filter((p): p is PackageInfo => !!p);
      emitter.emit('start', imports);
      const results = await Promise.all(
        imports.map((p) =>
          getSize(p, config).then((r) => {
            emitter.emit('calculated', r);
            return r;
          }),
        ),
      );
      emitter.emit('done', results);
    } catch (e) {
      emitter.emit('error', e);
    }
  }, 0);
  return emitter;
}

export function cleanup(): Promise<void> {
  return stopBundler();
}

export { formatSize, decorationText, hoverMarkdown, compressedOf } from './format';
export { getPackageJsonDependencies };
export { compressionStats };
export { Lang, clearSizeCache, cacheFileName, setCacheFile, DebounceError, TimeoutError, getPackages };
export type { PackageInfo, Config, LangId };
