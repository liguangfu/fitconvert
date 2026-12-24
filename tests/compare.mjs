/**
 * Compares the Astro build against the Rust generator's output.
 *
 * The Rust `dist/` is the reference: those pages are the ones already deployed
 * and indexed, so anything that changes silently is a regression even when the
 * new build "looks fine". Run with the reference path as the first argument:
 *
 *   node tests/compare.mjs /tmp/rust-ref
 *
 * Asset URLs are normalised before comparison — the two generators put hashed
 * files under different directories (`/assets/` vs `/_astro/`) and use different
 * hash algorithms, but the *set* of scripts and their order must be identical.
 */
import fs from 'node:fs';
import path from 'node:path';

const refRoot = process.argv[2];
const newRoot = path.resolve('dist');

if (!refRoot) {
  console.error('usage: node tests/compare.mjs <path-to-rust-dist>');
  process.exit(2);
}

let failures = 0;
let checks = 0;

const fail = (msg) => {
  failures += 1;
  console.log(`  FAIL ${msg}`);
};
const pass = (msg) => {
  checks += 1;
  console.log(`  ok   ${msg}`);
};

/** Every page path, relative to the dist root, e.g. `tools/repair-fit/index.html`. */
function pageFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'index.html') out.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  walk(root);
  return out.sort();
}

const decodeEntities = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');

const pick = (html, re) => {
  const m = html.match(re);
  return m ? decodeEntities(m[1]).trim() : null;
};

const meta = (html, name) =>
  pick(html, new RegExp(`<meta name="${name}" content="([^"]*)"`));
const ogMeta = (html, prop) =>
  pick(html, new RegExp(`<meta property="${prop}" content="([^"]*)"`));

/** Script src values with the hashed path reduced to the bare filename. */
function scriptNames(html) {
  return [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => {
    const base = m[1].split('/').pop();
    return base.replace(/\.[A-Za-z0-9_-]{6,}\.(js|css)$/, '.$1');
  });
}

/** JSON-LD blocks, parsed so key order and whitespace do not matter. */
function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => {
      try {
        return JSON.parse(m[1]);
      } catch {
        return { __parseError: m[1].slice(0, 120) };
      }
    })
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/** Sort object keys so two semantically equal objects compare equal. */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  }
  return value;
}

const stable = (value) => JSON.stringify(canonical(value));

/** Internal links, ignoring asset URLs. */
function internalLinks(html) {
  return [...html.matchAll(/href="(\/[^"#?]*)"/g)]
    .map((m) => m[1])
    .filter((href) => !/\.(css|js|png|svg|ico|xml|txt)$/.test(href))
    .sort();
}

/** Visible text with whitespace collapsed, for a coarse content check. */
function textContent(html) {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/g, ' ')
      .replace(/<style[\s\S]*?<\/style>/g, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */

console.log('\n[1] Page inventory');
const refPages = pageFiles(refRoot);
const newPages = pageFiles(newRoot);

const missing = refPages.filter((p) => !newPages.includes(p));
const extra = newPages.filter((p) => !refPages.includes(p));

if (missing.length) fail(`${missing.length} page(s) missing from the Astro build:\n       ${missing.slice(0, 10).join('\n       ')}`);
else pass(`all ${refPages.length} reference pages present`);

if (extra.length) fail(`${extra.length} unexpected page(s) in the Astro build:\n       ${extra.slice(0, 10).join('\n       ')}`);
else pass('no extra pages');

console.log('\n[2] Per-page SEO and content');
const perPageFailures = new Map();

for (const rel of refPages) {
  if (!newPages.includes(rel)) continue;
  const refHtml = fs.readFileSync(path.join(refRoot, rel), 'utf8');
  const newHtml = fs.readFileSync(path.join(newRoot, rel), 'utf8');
  const problems = [];

  const compare = (label, a, b) => {
    if (a !== b) problems.push(`${label}\n         ref: ${JSON.stringify(a)?.slice(0, 200)}\n         new: ${JSON.stringify(b)?.slice(0, 200)}`);
  };

  compare('title', pick(refHtml, /<title>([^<]*)<\/title>/), pick(newHtml, /<title>([^<]*)<\/title>/));
  compare('description', meta(refHtml, 'description'), meta(newHtml, 'description'));
  compare('canonical', pick(refHtml, /<link rel="canonical" href="([^"]*)"/), pick(newHtml, /<link rel="canonical" href="([^"]*)"/));
  compare('og:title', ogMeta(refHtml, 'og:title'), ogMeta(newHtml, 'og:title'));
  compare('og:url', ogMeta(refHtml, 'og:url'), ogMeta(newHtml, 'og:url'));
  compare('robots', meta(refHtml, 'robots'), meta(newHtml, 'robots'));
  compare('h1', pick(refHtml, /<h1[^>]*>([\s\S]*?)<\/h1>/)?.replace(/<[^>]+>/g, ''), pick(newHtml, /<h1[^>]*>([\s\S]*?)<\/h1>/)?.replace(/<[^>]+>/g, ''));

  const refScripts = scriptNames(refHtml).join(' ');
  const newScripts = scriptNames(newHtml).join(' ');
  if (refScripts !== newScripts) {
    problems.push(`script set/order\n         ref: ${refScripts}\n         new: ${newScripts}`);
  }

  const refLd = stable(jsonLd(refHtml));
  const newLd = stable(jsonLd(newHtml));
  if (refLd !== newLd) {
    problems.push(`JSON-LD differs\n         ref: ${refLd.slice(0, 300)}\n         new: ${newLd.slice(0, 300)}`);
  }

  // Link sets are compared as a whole: the race index pages intentionally
  // gained cross-links, which is a deliberate fix rather than a regression.
  const refLinks = internalLinks(refHtml);
  const newLinks = internalLinks(newHtml);
  const lostLinks = refLinks.filter((l) => !newLinks.includes(l));
  if (lostLinks.length) {
    problems.push(`lost internal link(s): ${[...new Set(lostLinks)].slice(0, 5).join(', ')}`);
  }

  const refText = textContent(refHtml);
  const newText = textContent(newHtml);
  if (refText.length > 0 && newText.length < refText.length * 0.9) {
    problems.push(`visible text shrank from ${refText.length} to ${newText.length} chars`);
  }

  if (problems.length) perPageFailures.set(rel, problems);
}

if (perPageFailures.size === 0) {
  pass(`${refPages.length} pages match on title, description, canonical, OG, robots, h1, scripts, JSON-LD and links`);
} else {
  fail(`${perPageFailures.size} page(s) differ`);
  let shown = 0;
  for (const [rel, problems] of perPageFailures) {
    if (shown >= 8) {
      console.log(`       ... and ${perPageFailures.size - shown} more`);
      break;
    }
    console.log(`     ${rel}`);
    for (const p of problems) console.log(`       - ${p}`);
    shown += 1;
  }
}

console.log('\n[3] Sitemap and robots');
const refSitemap = fs.readFileSync(path.join(refRoot, 'sitemap.xml'), 'utf8');
const newSitemap = fs.readFileSync(path.join(newRoot, 'sitemap.xml'), 'utf8');

const locs = (xml) =>
  [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]).sort();
const priorityOf = (xml) => {
  const map = new Map();
  const blocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)];
  for (const b of blocks) {
    const loc = b[1].match(/<loc>([^<]*)<\/loc>/)?.[1];
    const pri = b[1].match(/<priority>([^<]*)<\/priority>/)?.[1];
    if (loc && pri) map.set(loc, pri);
  }
  return map;
};

const refLocs = locs(refSitemap);
const newLocs = locs(newSitemap);
if (JSON.stringify(refLocs) === JSON.stringify(newLocs)) {
  pass(`sitemap has the same ${refLocs.length} URLs`);
} else {
  const gone = refLocs.filter((l) => !newLocs.includes(l));
  const added = newLocs.filter((l) => !refLocs.includes(l));
  if (gone.length) fail(`sitemap lost ${gone.length} URL(s): ${gone.slice(0, 5).join(', ')}`);
  if (added.length) fail(`sitemap gained ${added.length} URL(s): ${added.slice(0, 5).join(', ')}`);
}

const refPri = priorityOf(refSitemap);
const newPri = priorityOf(newSitemap);
const priMismatch = [...refPri].filter(([loc, pri]) => newPri.get(loc) !== pri);
if (priMismatch.length === 0) pass('sitemap priorities match');
else fail(`sitemap priority differs for ${priMismatch.length} URL(s): ${priMismatch.slice(0, 3).map(([l, p]) => `${l} ref=${p} new=${newPri.get(l)}`).join(', ')}`);

const nonAbsolute = newLocs.filter((l) => !l.startsWith('https://sportfitfile.com'));
if (nonAbsolute.length === 0) pass('all sitemap URLs are absolute');
else fail(`sitemap has ${nonAbsolute.length} non-absolute URL(s)`);

const refRobots = fs.readFileSync(path.join(refRoot, 'robots.txt'), 'utf8').trim();
const newRobots = fs.readFileSync(path.join(newRoot, 'robots.txt'), 'utf8').trim();
if (refRobots === newRobots) pass('robots.txt identical');
else fail(`robots.txt differs\n         ref: ${JSON.stringify(refRobots)}\n         new: ${JSON.stringify(newRobots)}`);

console.log('\n[4] Deployment prerequisites');
for (const file of ['404.html', '_headers', 'favicon.svg', 'apple-touch-icon.png']) {
  if (fs.existsSync(path.join(newRoot, file))) pass(`${file} present at the root`);
  else fail(`${file} missing from the root`);
}

const headers = fs.readFileSync(path.join(newRoot, '_headers'), 'utf8');
const cspLine = headers.split('\n').find((l) => l.includes('Content-Security-Policy'));
if (cspLine && cspLine.length <= 2000) pass(`_headers CSP line is ${cspLine.length} chars (limit 2000)`);
else fail('CSP line missing or over the 2000 character limit');

if (headers.includes('/_astro/*') && headers.includes('immutable')) {
  pass('_headers sets immutable caching for /_astro/*');
} else {
  fail('_headers does not set immutable caching for /_astro/*');
}

const longLine = headers.split('\n').find((l) => l.length > 2000);
if (!longLine) pass('no _headers line exceeds the limit');
else fail(`a _headers line is ${longLine.length} chars`);

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`} (${checks} passed)`);
process.exit(failures === 0 ? 0 : 1);
