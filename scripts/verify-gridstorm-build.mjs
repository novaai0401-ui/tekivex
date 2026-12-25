import assert from 'node:assert/strict';
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {JSDOM} from 'jsdom';
import {DOCS_INDEXED} from './docs-index-policy.mjs';
const root = resolve(process.argv[2] || 'dist/gridstorm');
// While documentation is kept out of search (docs-index-policy.mjs) no
// sitemap is published, so there is nothing to list.
const sitemapFile = join(root, 'sitemap.xml');
assert.equal(existsSync(sitemapFile), DOCS_INDEXED, `Gridstorm sitemap should ${DOCS_INDEXED ? '' : 'not '}be published`);
const sitemap = new JSDOM(DOCS_INDEXED ? readFileSync(sitemapFile, 'utf8') : '<urlset/>', {contentType:'text/xml'});
let docs = 0;
for (const loc of sitemap.window.document.querySelectorAll('loc')) {
  const url = new URL(loc.textContent);
  assert.equal(url.origin, 'https://www.tekivex.com');
  assert.equal(url.hash, '', `Fragment in sitemap: ${url}`);
  assert.ok(url.pathname.startsWith('/gridstorm/'));
  const file = join(root, url.pathname.slice('/gridstorm/'.length), 'index.html');
  assert.ok(existsSync(file), `Missing sitemap file: ${file}`);
  assert.ok(url.pathname.startsWith('/gridstorm/docs/'), `Application shell listed in sitemap: ${url}`);
  const document = new JSDOM(readFileSync(file, 'utf8')).window.document;
  assert.ok(!document.querySelector('meta[name="robots"]')?.content.includes('noindex'), `Noindex documentation page: ${url}`);
  assert.equal(document.querySelector('link[rel=canonical]')?.href, url.href);
  assert.ok(document.querySelector('main h1'), `Missing document heading: ${url}`);
  assert.ok(document.querySelector('main')?.textContent.length > 100);
  for (const link of document.querySelectorAll('a[href^="/gridstorm/docs/"]')) {
    const path = link.getAttribute('href').split('#')[0].split('?')[0];
    assert.ok(existsSync(join(root, path.slice('/gridstorm/'.length), 'index.html')), `Broken documentation link ${path}`);
  }
  if (!process.argv[2]) {
    for (const link of document.querySelectorAll('a[href]')) {
      const target = new URL(link.getAttribute('href'), url);
      if (target.origin !== url.origin) continue;
      const local = join(root, '..', decodeURIComponent(target.pathname));
      assert.ok(existsSync(local) || existsSync(join(local, 'index.html')), `Broken same-site documentation link: ${target}`);
    }
  }
  docs++;
}
if (DOCS_INDEXED) assert.ok(docs > 1, 'Missing documentation pages');
for (const shell of ['index.html', 'playground/index.html', 'spreadsheet/index.html', 'financial-trading/index.html', 'feature-showcase/index.html', 'cookbook/index.html', 'analytics-explorer/index.html', 'pdf-viewer/index.html', 'react-demo/index.html']) {
  const file = join(root, shell);
  if (!existsSync(file)) continue;
  const document = new JSDOM(readFileSync(file, 'utf8')).window.document;
  assert.ok(document.querySelector('meta[name="robots"]')?.content.includes('noindex'), `Application shell is indexable: ${shell}`);
  assert.ok(!document.querySelector('script[src*="adsbygoogle"], ins.adsbygoogle'), `Advertising on application shell: ${shell}`);
}
const hub = new JSDOM(readFileSync(join(root, 'index.html'), 'utf8')).window.document;
assert.equal(hub.querySelector('link[rel=canonical]')?.href, 'https://www.tekivex.com/gridstorm/');
assert.ok(hub.querySelector('script[src="/gridstorm/documentation-route.js"]'));
assert.ok(readdirSync(join(root, 'hub-assets')).some(f=>f.endsWith('.js')), 'Interactive hub assets lost');
console.log(`Verified ${docs} readable Gridstorm documentation pages, links and canonical URLs.`);
