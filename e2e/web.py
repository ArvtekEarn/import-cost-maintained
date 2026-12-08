"""End-to-end in a real VS Code (web server build + Chromium via Playwright), for machines without GTK.
Setup: see e2e/README.md. Usage: WS=/path/to/workspace PORT=8124 python3 e2e/web.py
Opens app.tsx, rel.ts and package.json of a workspace with real npm packages installed, waits for the
sizes, and checks the inline decorations VS Code rendered (and the hover breakdown)."""
import os
import re
import sys
import time

from playwright.sync_api import sync_playwright

WS = os.environ.get("WS", os.path.expanduser("~/rwtest"))
PORT = os.environ.get("PORT", "8124")
# file -> substrings that must appear among the rendered "after" decorations
EXPECT = {
    "app.tsx": ["lodash", "three"],
    "rel.ts": ["local"],
    "package.json": ["deps"],
}
SIZE = re.compile(r"^\d+(\.\d)?[kMG]? \(brotli: \d+(\.\d)?[kMG]?\)$")

JS_DECOS = """() => {
  const out = [];
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch (e) { continue; }
    for (const r of rules) {
      if (r.selectorText && r.selectorText.includes('::after') && r.style && r.style.content && r.style.content !== 'none')
        out.push({sel: r.selectorText, content: r.style.content});
    }
  }
  return out;
}"""

JS_VISIBLE = """() => {
  const lines = [...document.querySelectorAll('.monaco-editor .view-line')];
  const res = [];
  for (const l of lines) {
    for (const s of l.querySelectorAll('span[class*="ced-"]')) {
      const c = getComputedStyle(s, '::after').content;
      if (c && c !== 'none' && c !== 'normal') res.push({line: l.innerText.slice(0, 60), after: c.replace(/^"|"$/g, '')});
    }
  }
  return res;
}"""


def open_file(pg, name):
    pg.keyboard.press("Control+p"); time.sleep(1)
    pg.keyboard.type(name); time.sleep(1.2); pg.keyboard.press("Enter"); time.sleep(2)


def main():
    ok = True
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        pg = b.new_page(viewport={"width": 1600, "height": 1000})
        pg.goto(f"http://127.0.0.1:{PORT}/?folder={WS}")
        pg.wait_for_selector(".monaco-workbench", timeout=60000)
        time.sleep(6)
        for name in ["app.tsx", "rel.ts", "package.json"]:
            open_file(pg, name)
            found = []
            for _ in range(60):  # up to 60 s for the first bundles
                found = pg.evaluate(JS_VISIBLE)
                if found and not any("Calculating" in f["after"] for f in found) and len(found) >= {"app.tsx": 9, "rel.ts": 2, "package.json": 8}[name]:
                    break
                time.sleep(1)
            print(f"===== {name}: {len(found)} decorations")
            for f in found:
                print(f"  {f['line']!r:62} -> {f['after']}")
            bad = [f for f in found if not SIZE.match(f["after"])]
            need = {"app.tsx": 9, "rel.ts": 2, "package.json": 8}[name]
            if len(found) < need or bad:
                ok = False
                print(f"  FAIL: expected >= {need} size decorations, bad: {bad}")
        # hover breakdown on the relative import (line 1 of rel.ts)
        open_file(pg, "rel.ts")
        pg.click(".monaco-editor .view-lines"); time.sleep(0.3)
        pg.keyboard.press("Control+Home"); pg.keyboard.press("End")
        pg.keyboard.press("Control+k"); pg.keyboard.press("Control+i")
        time.sleep(2.5)
        hover = pg.evaluate("() => [...document.querySelectorAll('.monaco-hover-content')].map(e => e.innerText).join('\\n---\\n')")
        print("===== hover on ./local:\n" + hover)
        if "Biggest parts" not in hover or "lodash-es" not in hover:
            ok = False
            print("  FAIL: hover breakdown missing")
        pg.screenshot(path=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".last-run.png"))
        b.close()
    print("E2E", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
