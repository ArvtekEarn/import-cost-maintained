# End-to-end tests

- `run.js` + `suite.js`: desktop VS Code via @vscode/test-electron on the `test/fixtures2` workspace
  (CI runs it under xvfb): `npm run e2e`. Checks sizes through the extension's test API and the hover provider.
- `web.py`: VS Code *web server* build + Playwright, checks what VS Code actually renders (inline decorations,
  hover), on a workspace with real npm packages:
  1. download `https://update.code.visualstudio.com/latest/server-linux-x64-web/stable`, untar
  2. `code-server --extensions-dir ext --server-data-dir data --install-extension import-cost-maintained.vsix`
  3. `code-server --host 127.0.0.1 --port 8124 --without-connection-token --accept-server-license-terms --disable-workspace-trust --extensions-dir ext --server-data-dir data`
  4. workspace `~/rwtest`: `npm i lodash-es lodash dayjs three react react-dom date-fns zod axios @mui/material @emotion/react @emotion/styled`;
     `app.tsx` with one import of each (see web.py), `local.ts` (`debounce` from lodash-es), `rel.ts` importing
     `./local` and dayjs, `.vscode/settings.json` = `{"importCost.includeRelativeImports": true, "importCost.compression": "brotli"}`
  5. `WS=~/rwtest PORT=8124 python3 e2e/web.py`
- Result 8 Dec 2026 (VS Code 1.149.0 web server, extension 1.0.0 .vsix): **PASS**: 9/9 imports in app.tsx sized,
  relative import sized, 12/12 package.json dependencies sized, hover breakdown shows lodash-es 82 %.
- `node scripts/realworld.js` (also in CI): sizes 6 popular packages from npm in sane ranges.
