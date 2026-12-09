import * as vscode from 'vscode';
import * as path from 'path';
import { importCost, cleanup, Lang, LangId, PackageInfo, clearSizeCache, setCacheFile, decorationText, hoverMarkdown, compressedOf } from './core/index';
import { DebounceError } from './core/debounce';

const ORIGINAL_ID = 'wix.vscode-import-cost';
let output: vscode.OutputChannel;
let isActive = true;
const decorationType = vscode.window.createTextEditorDecorationType({});
/** fileName -> line -> package (size undefined while calculating) */
const results = new Map<string, Map<number, PackageInfo>>();
const emitters = new Map<string, any>();
const timers = new Map<string, NodeJS.Timeout>();
const waiters = new Map<string, ((r: PackageInfo[]) => void)[]>();

function cfg() {
  return vscode.workspace.getConfiguration('importCost');
}

function log(s: string) {
  if (cfg().get<boolean>('debug')) output.appendLine(`[${new Date().toISOString()}] ${s}`);
}

export function language(doc: { fileName: string; languageId: string }): LangId | undefined {
  const c = cfg();
  const { fileName, languageId } = doc;
  if (languageId === 'Log' || languageId === 'log') return undefined;
  const re = (k: string) => {
    const list = c.get<string[]>(k) || [];
    return list.length ? new RegExp(list.join('|')) : /$^/;
  };
  if (path.basename(fileName) === 'package.json') return c.get<boolean>('packageJson', true) ? Lang.PACKAGE_JSON : undefined;
  if (languageId === 'svelte' || re('svelteExtensions').test(fileName)) return Lang.SVELTE;
  if (languageId === 'vue' || re('vueExtensions').test(fileName)) return Lang.VUE;
  if (languageId === 'typescript' || languageId === 'typescriptreact' || re('typescriptExtensions').test(fileName)) return Lang.TYPESCRIPT;
  if (languageId === 'javascript' || languageId === 'javascriptreact' || re('javascriptExtensions').test(fileName)) return Lang.JAVASCRIPT;
  return undefined;
}

function color(p: PackageInfo | undefined) {
  const c = cfg();
  const size = (c.get('bundleSizeColoring') === 'minified' ? p?.size : compressedOf(p || {}, c.get('compression'))) || 0;
  const kb = size / 1024;
  const pick = (k: string) => ({
    dark: { after: { color: c.get<string>(`${k}PackageColor`) || c.get<string>(`${k}PackageDarkColor`) } },
    light: { after: { color: c.get<string>(`${k}PackageColor`) || c.get<string>(`${k}PackageLightColor`) } },
  });
  if (kb < (c.get<number>('smallPackageSize') ?? 50)) return pick('small');
  if (kb < (c.get<number>('mediumPackageSize') ?? 100)) return pick('medium');
  return pick('large');
}

function decoration(line: number, p: PackageInfo | undefined): vscode.DecorationOptions {
  const c = cfg();
  const text = p ? decorationText(p, { bundleSizeDecoration: c.get('bundleSizeDecoration'), compression: c.get('compression') }) : 'Calculating...';
  return {
    range: new vscode.Range(line - 1, 1024, line - 1, 1024),
    renderOptions: {
      ...color(p),
      after: { contentText: text, margin: `0 0 0 ${c.get<number>('margin') ?? 1}rem`, fontStyle: c.get<string>('fontStyle') || 'normal' },
    } as any,
  };
}

function flush(fileName: string) {
  const map = results.get(fileName);
  const showCalc = cfg().get<boolean>('showCalculatingDecoration', true);
  const list: vscode.DecorationOptions[] = [];
  if (map && isActive) {
    for (const [line, p] of map) {
      if (p.size === undefined) {
        if (showCalc) list.push(decoration(line, undefined));
      } else if (p.size > 0) list.push(decoration(line, p));
    }
  }
  for (const ed of vscode.window.visibleTextEditors) {
    if (ed.document.fileName === fileName) ed.setDecorations(decorationType, list);
  }
}

function processDoc(doc: vscode.TextDocument | undefined) {
  if (!isActive || !doc || doc.uri.scheme !== 'file') return;
  const lang = language(doc);
  if (!lang) return;
  const { fileName } = doc;
  const old = emitters.get(fileName);
  if (old) old.removeAllListeners();
  const c = cfg();
  const emitter = importCost(fileName, doc.getText(), lang, {
    maxCallTime: c.get<number>('timeout') ?? 20000,
    includeRelative: c.get<boolean>('includeRelativeImports', false),
    compression: c.get<string>('compression') === 'brotli' ? 'brotli' : 'gzip',
  });
  emitters.set(fileName, emitter);
  emitter.on('log', (s: string) => log(s));
  emitter.on('error', (e: any) => {
    if (e !== DebounceError) log(`error in ${fileName}: ${e && e.message ? e.message : e}`);
    // keep the last good decorations while the file does not parse (typing)
  });
  emitter.on('start', (pkgs: PackageInfo[]) => {
    const prev = results.get(fileName) || new Map();
    const map = new Map<number, PackageInfo>();
    for (const p of pkgs) {
      const before = [...prev.values()].find((x) => x.string === p.string && x.version === p.version && x.size !== undefined);
      map.set(p.line, before ? { ...before, line: p.line } : p);
    }
    results.set(fileName, map);
    flush(fileName);
  });
  emitter.on('calculated', (p: PackageInfo) => {
    if (p.error) log(`could not size ${p.name}: ${p.error.message || p.error}`);
    else log(`${p.name}: ${p.size} min, ${p.gzip ?? '-'} gzip, ${p.brotli ?? '-'} brotli${p.cached ? ' (cache)' : ''}`);
    const map = results.get(fileName);
    if (map) map.set(p.line, p);
    flush(fileName);
  });
  emitter.on('done', (pkgs: PackageInfo[]) => {
    const map = new Map<number, PackageInfo>();
    for (const p of pkgs) map.set(p.line, p);
    results.set(fileName, map);
    flush(fileName);
    for (const w of waiters.get(fileName) || []) w(pkgs);
    waiters.delete(fileName);
  });
}

function schedule(doc: vscode.TextDocument | undefined, delay = 400) {
  if (!doc) return;
  const k = doc.fileName;
  const t = timers.get(k);
  if (t) clearTimeout(t);
  timers.set(
    k,
    setTimeout(() => {
      timers.delete(k);
      processDoc(doc);
    }, delay),
  );
}

async function offerToDisableOriginal(context: vscode.ExtensionContext) {
  if (!vscode.extensions.getExtension(ORIGINAL_ID)) return;
  if (context.globalState.get('askedAboutOriginal')) return;
  await context.globalState.update('askedAboutOriginal', true);
  const pick = await vscode.window.showInformationMessage(
    'The original Import Cost extension is also installed, so sizes may show twice. Disable it? Your importCost.* settings keep working here.',
    'Open Extensions',
    'Not now',
  );
  if (pick === 'Open Extensions') await vscode.commands.executeCommand('workbench.extensions.search', `@installed ${ORIGINAL_ID}`);
}

export function activate(context: vscode.ExtensionContext) {
  output = vscode.window.createOutputChannel('Import Cost (Maintained)');
  if (context.globalStorageUri) setCacheFile(path.join(context.globalStorageUri.fsPath, 'size-cache.json'));
  const toggle = () => {
    isActive = !isActive;
    if (isActive) vscode.window.visibleTextEditors.forEach((e) => processDoc(e.document));
    else for (const f of results.keys()) flush(f);
    vscode.window.setStatusBarMessage(`Import Cost ${isActive ? 'on' : 'off'}`, 2000);
  };
  context.subscriptions.push(
    output,
    decorationType,
    vscode.commands.registerCommand('importCostMaintained.toggle', toggle),
    vscode.commands.registerCommand('importCostMaintained.clearCache', () => {
      clearSizeCache();
      results.clear();
      vscode.window.visibleTextEditors.forEach((e) => processDoc(e.document));
      vscode.window.setStatusBarMessage('Import Cost: size cache cleared', 2000);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (vscode.window.visibleTextEditors.some((ed) => ed.document === e.document)) schedule(e.document);
    }),
    vscode.window.onDidChangeActiveTextEditor((e) => schedule(e?.document, 0)),
    vscode.window.onDidChangeVisibleTextEditors((eds) => eds.forEach((e) => (results.has(e.document.fileName) ? flush(e.document.fileName) : schedule(e.document, 0)))),
    vscode.workspace.onDidSaveTextDocument((d) => {
      // a package.json save may mean new versions installed soon: recompute open files
      if (path.basename(d.fileName) === 'package.json') vscode.window.visibleTextEditors.forEach((e) => schedule(e.document, 1500));
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('importCost')) vscode.window.visibleTextEditors.forEach((ed) => schedule(ed.document, 0));
    }),
    vscode.languages.registerHoverProvider(
      [{ scheme: 'file', language: 'javascript' }, { scheme: 'file', language: 'javascriptreact' }, { scheme: 'file', language: 'typescript' }, { scheme: 'file', language: 'typescriptreact' }, { scheme: 'file', language: 'vue' }, { scheme: 'file', language: 'svelte' }, { scheme: 'file', pattern: '**/package.json' }],
      {
        provideHover(doc, pos) {
          if (!isActive || !cfg().get<boolean>('hover', true)) return undefined;
          const p = results.get(doc.fileName)?.get(pos.line + 1);
          if (!p || p.size === undefined) return undefined;
          return new vscode.Hover(new vscode.MarkdownString(hoverMarkdown(p)));
        },
      },
    ),
  );
  // Same command id as the original when it is not installed, so old keybindings keep working.
  if (!vscode.extensions.getExtension(ORIGINAL_ID)) {
    try {
      context.subscriptions.push(vscode.commands.registerCommand('importCost.toggle', toggle));
    } catch {
      /* registered by someone else */
    }
  }
  vscode.window.visibleTextEditors.forEach((e) => processDoc(e.document));
  offerToDisableOriginal(context).catch(() => undefined);
  // API for tests: sizes computed for a file (waits for the current run).
  return {
    results: (fileName: string) => [...(results.get(fileName)?.values() || [])],
    whenDone: (fileName: string) =>
      new Promise<PackageInfo[]>((resolve) => {
        const list = waiters.get(fileName) || [];
        list.push(resolve);
        waiters.set(fileName, list);
      }),
    refresh: (doc: vscode.TextDocument) => processDoc(doc),
  };
}

export function deactivate() {
  return cleanup();
}
