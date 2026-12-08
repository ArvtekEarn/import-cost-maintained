import { parse as babelParse, ParserPlugin } from '@babel/parser';
import { walk } from './walk';
import { Lang, LangId } from './langs';
import { PackageInfo } from './types';

const COMMON: ParserPlugin[] = [
  'decorators-legacy',
  'doExpressions',
  'functionBind',
  'functionSent',
  'exportDefaultFrom',
  'throwExpressions',
  'importAttributes' as ParserPlugin,
];

function parse(source: string, language: LangId, fileName: string) {
  const opts = (plugins: ParserPlugin[]) => ({
    sourceType: 'unambiguous' as const,
    allowImportExportEverywhere: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    plugins,
  });
  if (language === Lang.TYPESCRIPT) {
    // .ts files may use <T>x casts, which clash with JSX: try the likely variant first, then the other one.
    const tsx = !/\.(m|c)?ts$/i.test(fileName);
    const first: ParserPlugin[] = tsx ? ['typescript', 'jsx', ...COMMON] : ['typescript', ...COMMON];
    const second: ParserPlugin[] = tsx ? ['typescript', ...COMMON] : ['typescript', 'jsx', ...COMMON];
    try {
      return babelParse(source, opts(first));
    } catch (e) {
      try {
        return babelParse(source, opts(second));
      } catch {
        throw e;
      }
    }
  }
  try {
    return babelParse(source, opts(['jsx', 'flow', ...COMMON]));
  } catch (e) {
    // plain JS that the flow plugin rejects (rare): retry without it
    try {
      return babelParse(source, opts(['jsx', ...COMMON]));
    } catch {
      throw e;
    }
  }
}

function literalArg(node: any): string | undefined {
  const a = node.arguments && node.arguments[0];
  if (!a) return undefined;
  if (a.type === 'StringLiteral') return a.value;
  if (a.type === 'TemplateLiteral' && a.expressions.length === 0) return a.quasis[0].value.cooked ?? a.quasis[0].value.raw;
  return undefined;
}

function specName(n: any): string {
  return n.type === 'StringLiteral' ? JSON.stringify(n.value) : n.name;
}

export function compileImportString(node: any): string {
  const specifiers = (node.specifiers || []).filter((s: any) => s.importKind !== 'type' && s.importKind !== 'typeof');
  const src = String(node.source.value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  if (specifiers.length === 0) {
    return `import * as tmp from '${src}';\nconsole.log(tmp);`;
  }
  // Local names are normalised (and named imports sorted) so that equivalent statements share one cache entry.
  const parts: string[] = [];
  const logged: string[] = [];
  const named = specifiers
    .filter((s: any) => s.type === 'ImportSpecifier')
    .map((s: any) => specName(s.imported))
    .sort();
  for (const s of specifiers) {
    if (s.type === 'ImportDefaultSpecifier') {
      parts.push('__icd');
      logged.push('__icd');
    } else if (s.type === 'ImportNamespaceSpecifier') {
      parts.push('* as __icn');
      logged.push('__icn');
    }
  }
  if (named.length) {
    parts.push(`{${named.map((n: string, i: number) => `${n} as __ic${i}`).join(', ')}}`);
    named.forEach((_: string, i: number) => logged.push(`__ic${i}`));
  }
  return `import ${parts.join(', ')} from '${src}';\nconsole.log(${logged.join(', ')});`;
}

export function getPackages(fileName: string, source: string, language: LangId, lineOffset = 0): PackageInfo[] {
  const packages: PackageInfo[] = [];
  const ast = parse(source, language, fileName);
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  walk(ast.program, (node) => {
    if (node.type === 'ImportDeclaration') {
      if (node.importKind === 'type' || node.importKind === 'typeof') return;
      const specs = node.specifiers || [];
      if (specs.length > 0 && specs.every((s: any) => s.importKind === 'type' || s.importKind === 'typeof')) return;
      packages.push({ fileName, name: node.source.value, line: node.loc.end.line + lineOffset, string: compileImportString(node) });
    } else if (node.type === 'CallExpression') {
      const callee = node.callee;
      if (callee.type === 'Identifier' && callee.name === 'require') {
        const name = literalArg(node);
        if (name !== undefined) packages.push({ fileName, name, line: node.loc.end.line + lineOffset, string: `require('${esc(name)}')` });
      } else if (callee.type === 'Import') {
        const name = literalArg(node);
        if (name !== undefined) packages.push({ fileName, name, line: node.loc.end.line + lineOffset, string: `import('${esc(name)}').then(res => console.log(res));` });
      }
    } else if (node.type === 'ImportExpression') {
      const s = node.source;
      const name = s && s.type === 'StringLiteral' ? s.value : s && s.type === 'TemplateLiteral' && s.expressions.length === 0 ? s.quasis[0].value.cooked : undefined;
      if (name !== undefined) packages.push({ fileName, name, line: node.loc.end.line + lineOffset, string: `import('${esc(name)}').then(res => console.log(res));` });
    }
  });
  return packages;
}
