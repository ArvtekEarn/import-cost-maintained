import * as fs from 'fs';
import * as path from 'path';
import { builtinModules } from 'module';

const BUILTINS = new Set(builtinModules);

export function isBuiltin(name: string): boolean {
  return name.startsWith('node:') || BUILTINS.has(name) || BUILTINS.has(name.split('/')[0]);
}

/** 'lodash/fp' -> 'lodash', '@scope/pkg/x' -> '@scope/pkg' */
export function getPackageName(spec: string): string {
  const parts = spec.split('/');
  return parts[0].startsWith('@') && parts.length > 1 ? `${parts[0]}/${parts[1]}` : parts[0];
}

export function isRelative(spec: string): boolean {
  return spec.startsWith('./') || spec.startsWith('../') || spec === '.' || spec === '..' || spec.startsWith('/');
}

function exists(p: string): boolean {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
}

/** Nearest directory at or above `dir` that has a package.json. */
export function pkgDir(dir: string): string | undefined {
  let d = path.resolve(dir);
  for (;;) {
    if (exists(path.join(d, 'package.json'))) return d;
    const up = path.dirname(d);
    if (up === d) return undefined;
    d = up;
  }
}

/** Directory of the installed package, searched like Node does (node_modules of every parent directory). Symlinks (pnpm) are followed. */
export function getPackageDirectory(fromFile: string, spec: string): string | undefined {
  const name = getPackageName(spec);
  let d = path.dirname(path.resolve(fromFile));
  for (;;) {
    const candidate = path.join(d, 'node_modules', name);
    if (exists(path.join(candidate, 'package.json'))) {
      try {
        return fs.realpathSync(candidate);
      } catch {
        return candidate;
      }
    }
    const up = path.dirname(d);
    if (up === d) return undefined;
    d = up;
  }
}

export function getPackageJson(fromFile: string, spec: string): any | undefined {
  const dir = getPackageDirectory(fromFile, spec);
  if (!dir) return undefined;
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
}

/** `name@version` for a package import; `undefined` when it is not installed (then it is not shown). */
export function getPackageVersion(fromFile: string, spec: string): string | undefined {
  if (isBuiltin(spec) && !getPackageDirectory(fromFile, spec)) return undefined;
  const json = getPackageJson(fromFile, spec);
  if (!json) return undefined;
  return `${getPackageName(spec)}@${json.version ?? '0.0.0'}`;
}

const EXT = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.json', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs'];

/** Resolved file for a relative import, or undefined. */
export function resolveRelative(fromFile: string, spec: string): string | undefined {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const e of EXT) {
    const p = base + e;
    try {
      if (fs.statSync(p).isFile()) return p;
    } catch {
      /* next */
    }
  }
  // TS projects import './x.js' that is really './x.ts'
  const m = /\.(m|c)?jsx?$/.exec(base);
  if (m) {
    for (const e of ['.ts', '.tsx', '.mts', '.cts']) {
      const p = base.slice(0, -m[0].length) + e;
      if (exists(p)) return p;
    }
  }
  return undefined;
}
