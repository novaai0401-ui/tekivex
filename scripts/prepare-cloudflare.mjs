// Copies the finished dist/ to dist-cloudflare/ and adapts it to Cloudflare
// Pages. dist/ itself is not changed, so the Render deploy is unaffected.
//
// Cloudflare Pages serves about/index.html at /about/ and redirects /about to
// it, but this site's canonical addresses have no trailing slash. Saved as
// about.html, the same page is served at /about and /about/ redirects there.
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILES = 20000; // Cloudflare Pages, free plan
const MAX_BYTES = 25 * 1024 * 1024;

export function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, e.name);
    if (e.isDirectory()) yield* walk(f);
    else yield f;
  }
}

function canonicalPath(html) {
  const tag = html.match(/<link\b[^>]*\brel=["']?canonical\b[^>]*>/i)?.[0];
  const href = tag?.match(/\bhref=["']([^"']+)["']/i)?.[1];
  return href ? new URL(href, 'https://www.tekivex.com').pathname : null;
}

/** Save each page whose canonical address has no trailing slash as <name>.html. */
export function flattenPages(dir) {
  let moved = 0;
  for (const file of [...walk(dir)]) {
    if (!file.endsWith(`${sep}index.html`)) continue;
    const folder = dirname(file);
    if (folder === dir) continue;
    const html = readFileSync(file, 'utf8');
    if (canonicalPath(html) !== '/' + relative(dir, folder).split(sep).join('/')) continue;
    const flat = `${folder}.html`;
    if (existsSync(flat)) {
      assert.equal(readFileSync(flat, 'utf8'), html, `Two different pages for one address: ${relative(dir, flat)}`);
      rmSync(file);
    } else {
      renameSync(file, flat);
    }
    if (readdirSync(folder).length === 0) rmdirSync(folder);
    moved++;
  }
  return moved;
}

/**
 * The _redirects file, from the redirects in render.yaml. The rewrites there
 * are left out on purpose: Cloudflare applies a rule even when a real file
 * matches, so /ui/* would replace every page and script under /ui. Each app has
 * a file for every page or routes after a #, so none needs a fallback.
 */
export function redirectsFile(renderYaml) {
  const rules = [...renderYaml.matchAll(/type:\s*redirect\s+source:\s*(\S+)\s+destination:\s*(\S+)/g)];
  assert.ok(rules.length > 0, 'No redirects found in render.yaml');
  return rules.flatMap(([, from, to]) => [`${from} ${to} 301`, `${from}/ ${to} 301`]).join('\n') + '\n';
}

/** Keeps the free pages.dev copies out of search results. */
export const HEADERS = [
  'https://:project.pages.dev/*',
  '  X-Robots-Tag: noindex',
  'https://:version.:project.pages.dev/*',
  '  X-Robots-Tag: noindex',
  '',
].join('\n');

/** Whether Cloudflare Pages answers this address directly, without a redirect. */
export function servedDirectly(dir, pathname) {
  const p = join(dir, decodeURIComponent(pathname));
  if (pathname.endsWith('/')) return existsSync(join(p, 'index.html'));
  if (pathname.endsWith('.html')) return false;
  return existsSync(`${p}.html`) || (existsSync(p) && statSync(p).isFile());
}

export function sitemapPaths(dir) {
  const paths = new Set();
  for (const f of walk(dir)) {
    if (!/[\\/]sitemap[^\\/]*\.xml$/.test(f)) continue;
    for (const [, loc] of readFileSync(f, 'utf8').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
      const url = new URL(loc);
      if (url.hostname === 'www.tekivex.com') paths.add(url.pathname);
    }
  }
  return [...paths];
}

export function prepare(dist, out, renderYaml) {
  assert.ok(existsSync(join(dist, 'index.html')), 'dist/ is missing: run npm run build first');
  rmSync(out, { recursive: true, force: true });
  cpSync(dist, out, { recursive: true });
  const moved = flattenPages(out);
  writeFileSync(join(out, '_redirects'), redirectsFile(renderYaml));
  writeFileSync(join(out, '_headers'), HEADERS);

  const paths = sitemapPaths(out);
  assert.ok(paths.length > 0, 'No sitemap addresses found');
  const bad = paths.filter((p) => !servedDirectly(out, p));
  assert.deepEqual(bad, [], 'Sitemap addresses that Cloudflare would redirect or not find');
  const files = [...walk(out)];
  assert.ok(files.length <= MAX_FILES, `${files.length} files, over Cloudflare's ${MAX_FILES}`);
  const big = files.filter((f) => statSync(f).size > MAX_BYTES);
  assert.deepEqual(big, [], "Files over Cloudflare's 25 MiB limit");
  return { moved, paths: paths.length, files: files.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const r = prepare(join(root, 'dist'), join(root, 'dist-cloudflare'), readFileSync(join(root, 'render.yaml'), 'utf8'));
  console.log(`dist-cloudflare/ is ready: ${r.files} files, ${r.moved} pages at slash-free addresses, ${r.paths} sitemap addresses checked.`);
}
