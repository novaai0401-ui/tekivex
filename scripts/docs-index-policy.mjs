// Whether the vendored library documentation (/ui and /gridstorm) is offered
// to search engines.
//
// November 2026: AdSense rejected tekivex.com four times for "Low value
// content". 153 of its 212 indexed pages were reference docs for Tekivex's own
// two libraries, so the site read as product documentation rather than
// publisher content. On the owner's decision the docs stay published and
// linked but are marked noindex and left out of every sitemap, so the site is
// judged on its guides and tools. Set DOCS_INDEXED to true to undo.
//
// December 2026: the owner chose a short list of /ui pages to offer to search
// engines while that default stays (INDEXED_UI_PAGES below). /gridstorm has no
// exceptions and publishes no sitemap.
import { readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { MIN_WORDS, PLACEHOLDER, pageContent, visibleWords } from './prepare-ui.mjs';

export const DOCS_INDEXED = false;
/**
 * The only /ui pages that may be indexed while DOCS_INDEXED is false. A listed
 * page must still have MIN_WORDS words of its own content; until it does it
 * stays noindex and the build prints a warning, and once it does it is
 * included with no change here.
 */
export const INDEXED_UI_PAGES = [
  '/ui/',
  '/ui/csv-to-grid',
  '/ui/mui-data-grid-alternative',
  '/ui/components/data-grid/',
];
const ORIGIN = 'https://www.tekivex.com';
const quiet = new VirtualConsole();
const trim = (path) => path.replace(/\/$/, '');
const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const META = '<meta name="robots" content="noindex, follow">';

/** Add or replace the robots meta tag so the page is noindex, follow. */
export function noindexHtml(html) {
  if (/<meta\s+name=["']robots["'][^>]*>/i.test(html)) return html.replace(/<meta\s+name=["']robots["'][^>]*>/gi, META);
  return html.replace(/<head([^>]*)>/i, `<head$1>${META}`);
}

function* htmlFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(f);
    else if (e.name.endsWith('.html')) yield f;
  }
}

function* sitemapFiles(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) yield* sitemapFiles(f);
    else if (/^sitemap.*\.xml$/.test(e.name)) yield f;
  }
}

/** Why an allowlisted page cannot be indexed (null if it can), its word count and canonical address. */
export function assessPage(html, path) {
  const { window } = new JSDOM(html, { virtualConsole: quiet });
  const { document } = window;
  const words = visibleWords(document);
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const robots = document.querySelector('meta[name="robots"]')?.getAttribute('content') || '';
  let reason = null;
  if (words < MIN_WORDS) reason = `${words} words, needs ${MIN_WORDS}`;
  else if (PLACEHOLDER.test(pageContent(document))) reason = 'contains placeholder text';
  else if (/noindex/i.test(robots)) reason = 'the page itself is marked noindex';
  else if (trim(canonical) !== ORIGIN + trim(path)) reason = `its canonical tag is ${canonical || 'missing'}`;
  window.close();
  return { words, canonical, reason };
}

/**
 * Mark every HTML page under `target` noindex, except pages in `allow` that
 * are fit to index. The sitemap lists exactly those, at their canonical
 * addresses. With nothing in `allow`, no sitemap is published at all.
 * @param {string} target vendored app directory, e.g. dist/ui
 * @param {{ base?: string, allow?: string[] }} options `base` is the app's URL path, e.g. /ui
 */
export function deindexDocs(target, { base = '', allow = [] } = {}) {
  const wanted = new Map(allow.map((path) => [trim(path), path]));
  const indexed = [];
  const skipped = [];
  let noindexed = 0;
  for (const f of htmlFiles(target)) {
    const html = readFileSync(f, 'utf8');
    const rel = relative(target, f).split(sep).join('/');
    const key = trim(`${base}/${rel.replace(/(^|\/)index\.html$/, '')}`);
    if (wanted.has(key)) {
      const path = wanted.get(key);
      wanted.delete(key);
      const { words, canonical, reason } = assessPage(html, path);
      if (!reason) { indexed.push({ path, words, canonical }); continue; }
      skipped.push({ path, reason });
    }
    const out = noindexHtml(html);
    if (out === html && !/noindex/i.test(html)) throw new Error(`could not add noindex to ${f}`);
    writeFileSync(f, out);
    noindexed++;
  }
  for (const path of wanted.values()) skipped.push({ path, reason: 'no such page in the build' });

  // Upstream builds also carry nested sitemaps (/ui/playground/sitemap.xml)
  // that list pages which are noindex here.
  for (const f of [...sitemapFiles(target)]) {
    if (allow.length && relative(target, f) === 'sitemap-index.xml') continue;
    rmSync(f);
  }
  if (allow.length) {
    // An empty list is written as is: audit-dist.mjs then fails the build.
    const urls = indexed.map((p) => p.canonical).sort();
    writeFileSync(
      join(target, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${escape(u)}</loc></url>`).join('')}</urlset>`,
    );
  }
  return { noindexed, indexed, skipped };
}
