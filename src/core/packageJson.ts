import { PackageInfo } from './types';

/** Offsets of the top-level keys of the object that starts at `open` ('{'), and where it ends. */
function scanObject(text: string, open: number): { keys: { key: string; at: number }[]; end: number } {
  const keys: { key: string; at: number }[] = [];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (depth === 1 && /^\s*:/.test(text.slice(j + 1, j + 40))) keys.push({ key: JSON.parse(text.slice(i, j + 1)), at: i });
      i = j;
    } else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return { keys, end: i };
    }
  }
  return { keys, end: text.length };
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;

/**
 * One entry per dependency of a package.json (upstream #77): the cost of importing the whole package.
 * `line` is where the dependency is written, so the decoration lands next to it.
 */
export function getPackageJsonDependencies(fileName: string, text: string, sections = ['dependencies']): PackageInfo[] {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  if (!json || typeof json !== 'object') return [];
  const root = scanObject(text, text.indexOf('{'));
  const out: PackageInfo[] = [];
  for (const section of sections) {
    if (!json[section] || typeof json[section] !== 'object') continue;
    const k = root.keys.filter((x) => x.key === section).pop();
    if (!k) continue;
    const open = text.indexOf('{', k.at);
    if (open < 0) continue;
    for (const { key, at } of scanObject(text, open).keys) {
      const safe = key.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      out.push({ fileName, name: key, line: lineAt(text, at), string: `import * as tmp from '${safe}';\nconsole.log(tmp);` });
    }
  }
  return out;
}
