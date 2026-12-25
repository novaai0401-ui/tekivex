// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { noindexHtml, deindexDocs, DOCS_INDEXED, INDEXED_UI_PAGES } from './docs-index-policy.mjs';

describe('docs index policy', () => {
  it('adds or replaces the robots meta', () => {
    expect(noindexHtml('<html><head><title>x</title></head></html>')).toContain('<head><meta name="robots" content="noindex, follow">');
    expect(noindexHtml('<head><meta name="robots" content="index, follow"></head>')).toBe('<head><meta name="robots" content="noindex, follow"></head>');
  });
  it('noindexes every page under the target and publishes no sitemap without an allowlist', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docs-policy-'));
    try {
      mkdirSync(join(dir, 'a/b'), { recursive: true });
      writeFileSync(join(dir, 'index.html'), '<html><head></head></html>');
      writeFileSync(join(dir, 'a/b/index.html'), '<html><head><meta name="robots" content="index"></head></html>');
      writeFileSync(join(dir, 'sitemap.xml'), '<urlset><url><loc>https://www.tekivex.com/ui/</loc></url></urlset>');
      expect(deindexDocs(dir)).toEqual({ noindexed: 2, indexed: [], skipped: [] });
      for (const f of ['index.html', 'a/b/index.html']) expect(readFileSync(join(dir, f), 'utf8')).toContain('content="noindex, follow"');
      expect(existsSync(join(dir, 'sitemap.xml'))).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('keeps docs out by default, with four /ui exceptions', () => {
    expect(DOCS_INDEXED).toBe(false);
    expect(INDEXED_UI_PAGES).toEqual(['/ui/', '/ui/csv-to-grid', '/ui/mui-data-grid-alternative', '/ui/components/data-grid/']);
  });
  it('indexes only allowlisted pages that are fit, at their canonical address', () => {
    const dir = mkdtempSync(join(tmpdir(), 'docs-policy-'));
    const put = (path, words, canonical, robots = '') => {
      mkdirSync(join(dir, path), { recursive: true });
      writeFileSync(join(dir, path, 'index.html'), `<html><head>${robots}<link rel="canonical" href="https://www.tekivex.com${canonical}"></head><body><main>${'word '.repeat(words)}</main></body></html>`);
    };
    const robotsOf = (path) => readFileSync(join(dir, path, 'index.html'), 'utf8');
    const run = () => deindexDocs(dir, { base: '/ui', allow: ['/ui/', '/ui/no-slash', '/ui/slash/', '/ui/elsewhere', '/ui/gone'] });
    try {
      put('', 149, '/ui/');
      put('no-slash', 150, '/ui/no-slash');
      put('slash', 300, '/ui/slash/');
      put('elsewhere', 300, '/ui/slash/');
      put('unlisted', 900, '/ui/unlisted/');
      mkdirSync(join(dir, 'playground'));
      writeFileSync(join(dir, 'playground/sitemap.xml'), '<urlset><url><loc>https://www.tekivex.com/ui/</loc></url></urlset>');
      const locs = () => [...readFileSync(join(dir, 'sitemap.xml'), 'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
      const { noindexed, skipped } = run();
      expect(noindexed).toBe(3);
      expect(skipped).toEqual(expect.arrayContaining([
        { path: '/ui/', reason: '149 words, needs 150' },
        { path: '/ui/elsewhere', reason: 'its canonical tag is https://www.tekivex.com/ui/slash/' },
        { path: '/ui/gone', reason: 'no such page in the build' },
      ]));
      expect(locs()).toEqual(['https://www.tekivex.com/ui/no-slash', 'https://www.tekivex.com/ui/slash/']);
      for (const p of ['', 'elsewhere', 'unlisted']) expect(robotsOf(p)).toContain('noindex, follow');
      for (const p of ['no-slash', 'slash']) expect(robotsOf(p)).not.toContain('noindex');
      expect(existsSync(join(dir, 'playground/sitemap.xml'))).toBe(false);

      put('', 150, '/ui/'); // enough text now: included with no change to the list
      run();
      expect(locs()).toContain('https://www.tekivex.com/ui/');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
