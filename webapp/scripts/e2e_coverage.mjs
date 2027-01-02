// TEN-COVERAGE-FLOORS (owner 2027-01-01), the screens: with E2E_COVERAGE=<folder> set, every page a browser test opens
// writes which code of the build it ran (V8 coverage) into that folder. Without it this file does nothing.
// Both Playwright configs import it, and every test process loads its config, so no test file has to change.
// Read by scripts/check_screen_coverage.mjs.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const folder = process.env.E2E_COVERAGE;
let written = 0;

function save(list) {
  const own = list.filter((e) => /\/assets\/.*\.js$/.test(e.url)).map((e) => ({ url: new URL(e.url).pathname, functions: e.functions }));
  if (own.length) writeFileSync(`${folder}/${process.pid}-${written++}.json.gz`, gzipSync(JSON.stringify(own)));
}

if (folder && !chromium.writesCoverage) {
  mkdirSync(folder, { recursive: true });
  chromium.writesCoverage = true;
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...options) => {
      const context = await newContext(...options);
      const pages = new Map();
      // One page's coverage, once: when the test closes the page, or when its context closes.
      const stop = async (page) => {
        const started = pages.get(page);
        pages.delete(page);
        if (!started || page.isClosed()) return;
        // A page that crashed or is gone has nothing to give; the test itself says what went wrong there.
        await started.then(() => page.coverage.stopJSCoverage()).then(save, () => undefined);
      };
      context.on('page', (page) => {
        pages.set(page, page.coverage.startJSCoverage({ resetOnNavigation: false }));
        pages.get(page).catch(() => undefined);
        const closePage = page.close.bind(page);
        page.close = async (...o) => { await stop(page); return closePage(...o); };
      });
      const close = context.close.bind(context);
      context.close = async (...o) => { await Promise.all([...pages.keys()].map(stop)); return close(...o); };
      return context;
    };
    return browser;
  };
}
