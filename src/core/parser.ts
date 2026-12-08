import { getPackages as getPackagesFromJS } from './babelParser';
import { Lang, LangId } from './langs';
import { PackageInfo } from './types';

/** All <script> blocks of a .vue / .svelte file, with the 0-based line where each block's content starts. */
export function extractScripts(source: string): { code: string; line: number; ts: boolean }[] {
  const out: { code: string; line: number; ts: boolean }[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const attrs = m[1];
    if (/\bsrc\s*=/.test(attrs)) continue;
    const contentStart = m.index + m[0].indexOf('>') + 1;
    const line = source.slice(0, contentStart).split('\n').length - 1;
    out.push({ code: m[2], line, ts: /\blang\s*=\s*["']?(ts|tsx|typescript)\b/i.test(attrs) });
  }
  return out;
}

export function getPackages(fileName: string, source: string, language: LangId): PackageInfo[] {
  if (language === Lang.VUE || language === Lang.SVELTE) {
    const blocks = extractScripts(source);
    if (blocks.length === 0 && /<script\b/i.test(source)) throw new Error('Unclosed <script> block');
    // TypeScript parser accepts plain JS too, as upstream did
    return blocks.flatMap((b) => getPackagesFromJS(fileName + '.ts', b.code, Lang.TYPESCRIPT, b.line)).map((p) => ({ ...p, fileName }));
  }
  if (language === Lang.TYPESCRIPT || language === Lang.JAVASCRIPT) {
    return getPackagesFromJS(fileName, source, language);
  }
  return [];
}
