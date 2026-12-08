const assert = require('assert');
const path = require('path');
const vscode = require('vscode');

const WS = path.resolve(__dirname, '..', 'test', 'fixtures2');

async function sizes(api, file) {
  const doc = await vscode.workspace.openTextDocument(path.join(WS, file));
  await vscode.window.showTextDocument(doc);
  const done = api.whenDone(doc.fileName);
  api.refresh(doc);
  const res = await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + file)), 60000))]);
  return Object.fromEntries(res.map((p) => [p.name, p]));
}

exports.run = async function () {
  const ext = vscode.extensions.getExtension('arvtekearn.import-cost-maintained');
  assert.ok(ext, 'extension not found');
  const api = await ext.activate();
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push(`PASS ${name}`);
    } catch (e) {
      results.push(`FAIL ${name}: ${e.message}`);
    }
  };
  await check('ESM exports-only package + CSS package in a .js file', async () => {
    const r = await sizes(api, 'src/modern.js');
    assert.ok(r['exports-only'].size > 3000 && r['exports-only'].size < 3300, JSON.stringify(r['exports-only']));
    assert.ok(r['with-css'].size > 2000);
  });
  await check('pnpm symlinked package', async () => {
    const r = await sizes(api, 'pnpm/app.js');
    assert.ok(r.chai.size > 10000, JSON.stringify(r.chai));
  });
  await check('package.json dependencies', async () => {
    const r = await sizes(api, 'package.json');
    assert.deepStrictEqual(Object.keys(r).sort(), ['chai', 'exports-only', 'with-css']);
  });
  await check('relative import after enabling includeRelativeImports', async () => {
    await vscode.workspace.getConfiguration('importCost').update('includeRelativeImports', true, vscode.ConfigurationTarget.Global);
    const r = await sizes(api, 'src/relative.ts');
    assert.ok(r['./local.js'] && r['./local.js'].size > 10000, JSON.stringify(Object.keys(r)));
  });
  await check('hover shows the breakdown', async () => {
    const doc = await vscode.workspace.openTextDocument(path.join(WS, 'src/relative.ts'));
    await vscode.window.showTextDocument(doc);
    const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(0, 5));
    const text = hovers.flatMap((h) => h.contents.map((c) => c.value || String(c))).join('\n');
    assert.ok(text.includes('Biggest parts'), text);
  });
  for (const r of results) console.log(r);
  const failed = results.filter((r) => r.startsWith('FAIL'));
  if (failed.length) throw new Error(`${failed.length} e2e checks failed`);
};
