import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ENGINE = 'esbuild-1';
export let cacheFileName = path.join(os.tmpdir(), `import-cost-maintained-cache-${ENGINE}.json`);
const MAX_ENTRIES = 5000;

let sizeCache: Record<string, any> = {};
let loaded = false;

export function setCacheFile(p: string): void {
  cacheFileName = p;
  sizeCache = {};
  loaded = false;
}

export function readSizeCache(): Record<string, any> {
  if (!loaded || Object.keys(sizeCache).length === 0) {
    loaded = true;
    try {
      sizeCache = { ...JSON.parse(fs.readFileSync(cacheFileName, 'utf8')), ...sizeCache };
    } catch {
      /* no cache yet */
    }
  }
  return sizeCache;
}

export function saveSizeCache(): void {
  writeNow();
}

export function writeNow(): void {
  try {
    const entries = Object.entries(sizeCache).filter(([, v]) => v && typeof v === 'object' && typeof v.size === 'number' && v.size > 0);
    const keep = entries.slice(-MAX_ENTRIES);
    if (keep.length) {
      fs.mkdirSync(path.dirname(cacheFileName), { recursive: true });
      fs.writeFileSync(cacheFileName, JSON.stringify(Object.fromEntries(keep)));
    }
  } catch {
    /* cache is best effort */
  }
}

export function clearSizeCache(): void {
  sizeCache = {};
  loaded = true;
  try {
    fs.unlinkSync(cacheFileName);
  } catch {
    /* none */
  }
}

/** Forget the in-memory copy only (the next read loads the file again). */
export function dropMemoryCache(): void {
  sizeCache = {};
  loaded = false;
}

export function getCache(): Record<string, any> {
  return sizeCache;
}
