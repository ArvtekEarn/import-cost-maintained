// Real-world check (CI and by hand): installs popular packages in a temp dir and sizes one import each.
// Sizes must be in a sane range; prints a table. Usage: node scripts/realworld.js
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../dist/core.js');

const CASES = [
  ["import { debounce } from 'lodash-es';", 'lodash-es', 1000, 8000],
  ["import _ from 'lodash';", 'lodash', 60000, 90000],
  ["import dayjs from 'dayjs';", 'dayjs', 4000, 15000],
  ["import * as THREE from 'three';", 'three', 400000, 1500000],
  ["import { format } from 'date-fns';", 'date-fns', 8000, 40000],
  ["import axios from 'axios';", 'axios', 25000, 120000],
];
const dir = fs.mkdtempSync(path.join(os.homedir(), 'ic-realworld-'));
fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"rw","version":"1.0.0"}');
execSync(`npm i --no-audit --no-fund --silent ${CASES.map((c) => c[1]).join(' ')}`, { cwd: dir, stdio: 'inherit' });
const file = path.join(dir, 'app.js');
fs.writeFileSync(file, CASES.map((c) => c[0]).join('\n'));
const e = core.importCost(file, fs.readFileSync(file, 'utf8'), 'javascript', { maxCallTime: 60000 });
e.on('done', async (res) => {
  let bad = 0;
  for (const [, name, lo, hi] of CASES) {
    const p = res.find((x) => x.name === name);
    const ok = p && !p.error && p.size >= lo && p.size <= hi;
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'BAD '} ${(p && p.version) || name}: ${p ? core.decorationText(p, {}) : 'missing'}${p && p.error ? ' ' + p.error.message : ''}`);
  }
  await core.cleanup();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
});
e.on('error', (x) => {
  console.error(x);
  process.exit(1);
});
