// Drives the built preview in headless Chrome: `npm run web:build && npm run web:check`.
// Parts can run on their own and at the same time: `node web/check.mjs flow|en|ur`.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const parts = process.argv.slice(2).length ? process.argv.slice(2) : ['flow', 'en', 'ur'];
mkdirSync(here('./screenshots'), { recursive: true });

const server = await preview({ configFile: here('./vite.config.mts'), preview: { port: 0 }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
const browsers = [];
const problems = [];
const pages = {};
// react-native-web has no `direction` style; the preview sets the page direction instead.
const EXPECTED = /Invalid style property of "direction"/;

async function open(name) {
  // One browser each: Chrome pauses pages that are not in front.
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
  });
  browsers.push(browser);
  const [page] = await browser.pages();
  pages[name] = page;
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => problems.push(`${name}: ${e.message ?? e}`));
  page.on('console', m => m.type() === 'error' && !EXPECTED.test(m.text()) && problems.push(`${name}: ${m.text()}`));
  await page.goto(url);
  const shown = `(() => { const seen = e => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false;
    const top = document.elementFromPoint(r.x + r.width / 2, Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2)));
    return !!top && (e.contains(top) || top.contains(e)); }; window.__seen = seen; })()`;
  await page.evaluate(shown);
  const find = (label, nth = 0) =>
    page.waitForFunction(
      (text, n) => {
        const all = [...document.querySelectorAll('[role=button],[role=radio],[role=checkbox],[role=tab],a,button,input,textarea')];
        const name = e => e.getAttribute('aria-label') || e.innerText || '';
        const match = [...all.filter(e => name(e).trim() === text), ...all.filter(e => name(e).trim() !== text && name(e).includes(text))];
        for (const e of match) { e.scrollIntoView({ block: 'center' }); if (window.__seen(e) && n-- === 0) return e; }
        return null;
      }, {}, label, nth);
  const settle = () => new Promise(r => setTimeout(r, 200));
  return {
    page,
    settle,
    async tap(label, nth) {
      const element = await find(label, nth).catch(() => { throw new Error(`${name}: cannot find "${label}"`); });
      await element.click();
      await settle();
    },
    async type(label, text) {
      const element = await find(label).catch(() => { throw new Error(`${name}: cannot find field "${label}"`); });
      await element.click();
      await settle();
      await element.type(text);
    },
    async sees(text) {
      await page.waitForFunction(
        x => [...document.querySelectorAll('div,span,h1')].some(e => e.childElementCount === 0 && e.textContent.includes(x) && window.__seen(e)),
        {}, text,
      ).catch(() => { throw new Error(`${name}: expected to see "${text}"`); });
    },
    shot: file => page.screenshot({ path: here(`./screenshots/${file}.png`) }),
    async wide(file) {
      const over = await page.evaluate(() =>
        [...document.querySelectorAll('div')].filter(e => {
          const r = e.getBoundingClientRect();
          return window.__seen(e) && e.childElementCount === 0 && e.textContent && (r.left < -1 || r.right > innerWidth + 1);
        }).map(e => e.textContent.slice(0, 40)));
      if (over.length) problems.push(`${name} ${file}: text runs off the screen: ${over.slice(0, 3).join(' | ')}`);
    },
  };
}

/** What a farmer does in the first days, through the screens only. */
async function flow() {
  const a = await open('flow');
  await a.tap('Add animal');
  await a.tap('Save');
  await a.sees('Tag number is required.');
  await a.type('Tag number', 'C-1');
  await a.type('Name', 'Rani');
  await a.tap('Back');
  await a.sees('Leave without saving your changes?');
  await a.tap('Cancel');
  await a.tap('Save');
  await a.tap('Herd');
  await a.sees('C-1 · Rani');
  await a.tap('C-1 · Rani');
  await a.tap('Add event');
  await a.tap('Calving');
  await a.type('Calf tag number', 'K-1');
  await a.tap('Save');
  await a.sees('In milk');
  await a.tap('Back');
  await a.sees('Animals: 2');
  await a.tap('Home');
  await a.tap('Milk');
  await a.tap('Record milk');
  await a.type('C-1 Litres', '12.5');
  await a.sees('12.5 L');
  await a.tap('Save');
  await a.tap('Back');
  await a.tap('Milk sales');
  await a.tap('Add milk sale');
  await a.type('Litres', '10');
  await a.type('Rate per litre', '200');
  await a.tap('Save');
  await a.sees('Rs 2,000');
  await a.tap('Back');
  await a.tap('Back');
  await a.sees('12.5 L');
  // Backup to a file, lose data, restore, then undo.
  await a.tap('Settings');
  await a.tap('Backup and restore');
  await a.tap('Save backup file');
  await a.sees('Last backup:');
  await a.page.evaluate(() => { window.preview.pick = window.preview.saved; });
  await a.tap('Back');
  await a.tap('Herd');
  await a.tap('K-1');
  await a.tap('Delete');
  await a.tap('Delete', 0);
  await a.sees('Animals: 1');
  await a.tap('Settings');
  await a.tap('Backup and restore');
  await a.tap('Restore from file');
  await a.sees('It holds: animals 2, milk records 1, account entries 1.');
  await a.tap('Restore');
  await a.sees('Data restored');
  await a.tap('Back');
  await a.tap('Herd');
  await a.sees('Animals: 2');
  await a.tap('Settings');
  await a.tap('Backup and restore');
  await a.tap('Undo last restore');
  await a.tap('Restore');
  await a.tap('Back');
  await a.tap('Herd');
  await a.sees('Animals: 1');
  // A bad file is refused.
  await a.page.evaluate(() => { window.preview.pick = window.preview.saved.slice(0, -9); });
  await a.tap('Settings');
  await a.tap('Backup and restore');
  await a.tap('Restore from file');
  await a.sees('damaged or incomplete');
  // Google Drive, against a stand-in for its API.
  await a.tap('Connect Google Drive');
  await a.sees('Connected as farm@example.com');
  await a.tap('Back up now');
  await a.sees('KB');
  await a.shot('flow-drive');
  await a.tap('Restore');
  await a.sees('It holds: animals 1');
  await a.tap('Cancel');
  await a.tap('Back');
  await a.tap('اردو');
  await a.sees('زبان');
}

const TOUR = [
  ['breeding', ['calendar', 'health', 'sheds', 'transfer', 'importAnimals']],
  ['milk', ['milkEntry', 'milkReport', 'milkSales']],
  ['feeding', ['feedings', 'rations']],
  ['stock', ['stockItems', 'assets']],
  ['accounts', ['ledger', 'pnl', 'invoices', 'contacts']],
  ['employees', ['employeeList', 'attendance', 'payroll', 'tasks']],
];
async function tour(language) {
  const { en, ur } = await loadTexts();
  const t = language === 'ur' ? ur : en;
  const a = await open(language);
  const look = async file => {
    await a.settle();
    await a.wide(file);
    await a.shot(`${language}-${file}`);
  };
  await a.sees('Your farm today');
  await a.page.evaluate(() => window.preview.demo());
  if (language === 'ur') {
    await a.tap('Settings');
    await a.tap('اردو');
    await a.tap(t.tabs.home);
  }
  await look('home');
  for (const [module, screens] of TOUR) {
    await a.tap(t.modules[module]);
    for (const screen of screens) {
      await a.tap(t.screens[screen]);
      await look(screen);
      const add = {
        health: 'healthNew', stockItems: 'itemNew', ledger: 'entryNew', invoices: 'invoiceNew',
        feedings: 'feeding', employeeList: 'employeeNew', rations: 'rationNew',
      }[screen];
      if (add) {
        await a.tap(t.forms[add]);
        await look(`form-${screen}`);
        await a.tap(t.common.back);
      }
      const detail = { stockItems: 'Wanda', assets: 'Milk chiller', invoices: 'City Milk Shop', payroll: 'Aslam' }[screen];
      if (detail) {
        await a.tap(detail);
        await look(`detail-${screen}`);
        await a.tap(t.common.back);
      }
      await a.tap(t.common.back);
    }
    await a.tap(t.common.back);
  }
  await a.tap(t.tabs.herd);
  await look('herd');
  await a.tap('C-101');
  await look('animal');
  await a.tap(t.herd.addEvent);
  await a.tap(t.options.breeding.insemination);
  await look('form-breeding');
  await a.tap(t.fields.date);
  await look('date-picker');
  await a.tap(t.common.today);
  await a.tap(t.common.back);
  await a.tap(t.common.discard);
  await a.tap(t.common.back);
  await a.tap(t.tabs.alerts);
  await look('alerts');
  await a.tap(t.tabs.settings);
  await look('settings');
  await a.tap(t.screens.backup);
  await look('backup');
}

async function loadTexts() {
  const { createServer } = await import('vite');
  const loader = await createServer({ configFile: false, root: here('..'), server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  const [{ en }, { ur }] = [await loader.ssrLoadModule('/src/i18n/en.ts'), await loader.ssrLoadModule('/src/i18n/ur.ts')];
  await loader.close();
  return { en, ur };
}

const results = await Promise.allSettled(parts.map(p => (p === 'flow' ? flow() : tour(p))));
for (const [i, r] of results.entries()) {
  if (r.status === 'rejected') {
    problems.push(`${parts[i]} stopped: ${r.reason.message}`);
    await pages[parts[i]]?.screenshot({ path: here(`./screenshots/${parts[i]}-stopped.png`) });
  }
}
await Promise.all(browsers.map(b => b.close()));
await new Promise(done => server.httpServer.close(done));
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log(`Checked: ${parts.join(', ')}`);
process.exit(0);
