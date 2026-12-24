/**
 * Browser smoke test: loads the generated site in Chromium, checks for
 * console/network errors, exercises the converter with a real FIT file and
 * takes screenshots.
 *
 *   node tests/browser.smoke.mjs [baseUrl]
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
// playwright-core is a dev-only dependency and is not vendored into the repo.
// Point PLAYWRIGHT_CORE at an installed copy, or install it locally.
const pwPath = process.env.PLAYWRIGHT_CORE || 'playwright-core';
const { chromium } = require(pwPath);

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const base = process.argv[2] || 'http://127.0.0.1:8080';
const shots = path.join(root, 'tests', 'screenshots');
fs.mkdirSync(shots, { recursive: true });

const CHROME = 'C:/Users/lgf/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';

let failures = 0;
const fail = (msg) => { failures++; console.log('  FAIL ' + msg); };
const pass = (msg) => console.log('  ok   ' + msg);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();

const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`); });

/* ------------------------------------------------------------------ */
console.log('\n[1] Static pages render without errors');
const pages = [
  '/', '/tools/', '/convert/', '/pace/', '/pace/marathon/', '/pace/marathon-in-3h30/',
  '/tools/repair-fit/', '/tools/viewer/', '/tools/trim/', '/tools/merge/',
  '/tools/time-adjuster/', '/tools/sport-changer/', '/tools/field-stripper/',
  '/tools/pace-calculator/', '/tools/grade-pace/', '/convert/fit-to-gpx/',
  '/about/', '/privacy/', '/nope/',
];
for (const p of pages) {
  const intentional404 = p === '/nope/';
  const before = errors.length;
  const res = await page.goto(base + p, { waitUntil: 'load' });
  const h1 = await page.locator('h1').first().textContent().catch(() => null);
  const title = await page.title();
  const status = res.status();
  const expected = p === '/nope/' ? 404 : 200;
  if (status !== expected) fail(`${p} status ${status} (expected ${expected})`);
  else if (!h1 || !h1.trim()) fail(`${p} has no <h1>`);
  else if (!title) fail(`${p} has no <title>`);
  else if (!intentional404 && errors.length > before) fail(`${p} raised errors: ${errors.slice(before).join(' | ')}`);
  else if (intentional404) { errors.length = before; pass(`${p} — 404 page served`); }
  else pass(`${p} — "${h1.trim().slice(0, 52)}"`);
}

/* ------------------------------------------------------------------ */
console.log('\n[2] SEO metadata present');
for (const p of ['/', '/tools/repair-fit/', '/pace/marathon-in-3h30/', '/convert/fit-to-gpx/']) {
  await page.goto(base + p, { waitUntil: 'load' });
  const meta = await page.evaluate(() => ({
    desc: document.querySelector('meta[name="description"]')?.content || '',
    canonical: document.querySelector('link[rel="canonical"]')?.href || '',
    og: document.querySelector('meta[property="og:title"]')?.content || '',
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
      try { return JSON.parse(s.textContent)['@type']; } catch { return 'INVALID'; }
    }),
    faq: document.querySelectorAll('.faq-item, details').length,
  }));
  const problems = [];
  if (meta.desc.length < 50) problems.push('short description');
  if (!meta.canonical.startsWith('http')) problems.push('canonical not absolute');
  if (!meta.og) problems.push('no og:title');
  if (meta.ld.includes('INVALID')) problems.push('invalid JSON-LD');
  if (problems.length) fail(`${p}: ${problems.join(', ')}`);
  else pass(`${p} — desc ${meta.desc.length}ch, ld [${meta.ld.join(',')}]`);
}

/* ------------------------------------------------------------------ */
console.log('\n[3] Converter works end to end with a real FIT file');
await page.goto(base + '/convert/fit-to-gpx/', { waitUntil: 'load' });
const fixture = path.join(root, 'tests', 'fixtures-lake-loop.fit');
await page.locator('#file-input').setInputFiles(fixture);
await page.waitForTimeout(800);

const summaryVisible = await page.locator('#summary').isVisible();
if (summaryVisible) pass('file summary rendered after upload');
else fail('no summary shown after uploading a FIT file');

const runEnabled = await page.locator('#run').isEnabled();
if (runEnabled) pass('convert button enabled');
else fail('convert button stayed disabled');

const [gpxDownload] = await Promise.all([
  page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
  page.locator('#run').click(),
]);
if (gpxDownload) {
  const name = gpxDownload.suggestedFilename();
  const target = path.join(shots, name);
  await gpxDownload.saveAs(target);
  const content = fs.readFileSync(target, 'utf8');
  const points = (content.match(/<trkpt/g) || []).length;
  if (content.includes('<trkpt') && content.includes('<ele>') && points > 800) {
    pass(`GPX downloaded as ${name} — ${points} track points, ${content.length} bytes`);
  } else {
    fail(`GPX downloaded but looks wrong (${points} points, ${content.length} bytes)`);
  }
} else {
  fail('clicking convert produced no download');
}
await page.screenshot({ path: path.join(shots, 'convert.png'), fullPage: true });

/* ------------------------------------------------------------------ */
console.log('\n[4] Viewer renders map + charts');
await page.goto(base + '/tools/viewer/', { waitUntil: 'load' });
await page.locator('input[type="file"]').first().setInputFiles(fixture);
await page.waitForTimeout(2000);
const viewer = await page.evaluate(() => ({
  canvases: document.querySelectorAll('canvas').length,
  stats: document.body.innerText.match(/\d+\.\d+\s*km|\d+:\d+/g)?.slice(0, 6) || [],
  mapNote: document.querySelector('.map-note')?.textContent || '',
}));
if (viewer.canvases >= 2) pass(`viewer drew ${viewer.canvases} canvases; stats ${viewer.stats.join(' ')}`);
else fail(`viewer only drew ${viewer.canvases} canvas(es)`);
await page.screenshot({ path: path.join(shots, 'viewer.png'), fullPage: true });

/* ------------------------------------------------------------------ */
console.log('\n[5] Repair tool accepts a truncated file');
await page.goto(base + '/tools/repair-fit/', { waitUntil: 'load' });
const bytes = fs.readFileSync(fixture);
const truncated = path.join(root, 'tests', 'fixtures-truncated.fit');
fs.writeFileSync(truncated, bytes.subarray(0, Math.floor(bytes.length * 0.6)));
await page.locator('#file-input').setInputFiles(truncated);
await page.waitForTimeout(1000);

const repairText = await page.evaluate(() => document.querySelector('#result')?.innerText || '');
if (/repair is possible|could not be repaired|looks healthy/i.test(repairText)) {
  pass('repair diagnosed the truncated file: ' + repairText.replace(/\s+/g, ' ').slice(0, 90));
} else {
  fail('repair showed no diagnosis: ' + repairText.replace(/\s+/g, ' ').slice(0, 120));
}

const [repairDownload] = await Promise.all([
  page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
  page.locator('#run').click().catch(() => {}),
]);
if (repairDownload) {
  const name = repairDownload.suggestedFilename();
  const target = path.join(shots, name);
  await repairDownload.saveAs(target);
  const out = fs.readFileSync(target);
  // FIT header: [0]=header size, [4..7]=data size, [8..11]=".FIT", [12..13]=header CRC.
  // Total file length must be headerSize + dataSize + 2 (file CRC).
  const headerSize = out[0];
  const magic = out.length > 12 && out.subarray(8, 12).toString('latin1') === '.FIT';
  const size = out.readUInt32LE(4);
  const expected = headerSize + size + 2;
  if (magic && expected === out.length) {
    pass(`repaired FIT downloaded as ${name} — ${out.length} bytes, header ${headerSize} + data ${size} + crc 2`);
  } else {
    fail(`repaired file structure wrong (len ${out.length}, magic ${magic}, header ${headerSize}, declared data ${size})`);
  }
} else {
  fail('repair produced no download');
}
await page.screenshot({ path: path.join(shots, 'repair.png'), fullPage: true });

/* ------------------------------------------------------------------ */
console.log('\n[6] Pace calculator computes');
await page.goto(base + '/tools/pace-calculator/', { waitUntil: 'load' });
await page.fill('#distance', '42.195');
await page.fill('#hours', '3');
await page.fill('#minutes', '30');
await page.fill('#seconds', '0');
await page.locator('#run').click();
await page.waitForTimeout(500);
const paceText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
if (/4:5[0-9]/.test(paceText)) {
  const line = paceText.match(/[^ ]*4:5[0-9][^ ]*/g)?.slice(0, 3).join(' ');
  pass('pace calculator shows ~4:58/km for a 3:30 marathon ' + (line ? `(${line})` : ''));
} else {
  fail('pace output not found: ' + paceText.slice(0, 260));
}
await page.screenshot({ path: path.join(shots, 'pace.png'), fullPage: true });

/* ------------------------------------------------------------------ */
console.log('\n[7] Screenshots of key pages');
for (const [name, p] of [['home', '/'], ['tools', '/tools/'], ['repair', '/tools/repair-fit/'], ['pace-page', '/pace/marathon-in-3h30/']]) {
  await page.goto(base + p, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true });
}
pass('screenshots written to tests/screenshots');

/* ------------------------------------------------------------------ */
console.log('\n[8] Mobile viewport');
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + '/', { waitUntil: 'load' });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
if (overflow > 2) fail(`home overflows horizontally by ${overflow}px on mobile`);
else pass('no horizontal overflow at 390px');
await page.screenshot({ path: path.join(shots, 'home-mobile.png'), fullPage: true });

await browser.close();

console.log('\n' + (failures === 0 ? 'ALL BROWSER CHECKS PASSED' : `${failures} CHECK(S) FAILED`));
if (errors.length) {
  console.log('\nCollected errors:');
  [...new Set(errors)].slice(0, 20).forEach((e) => console.log('  ' + e));
}
process.exit(failures === 0 ? 0 : 1);
