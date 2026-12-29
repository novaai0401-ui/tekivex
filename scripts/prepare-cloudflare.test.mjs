import { afterEach, beforeEach, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { prepare, redirectsFile, servedDirectly } from './prepare-cloudflare.mjs';

const RENDER = readFileSync(join(process.cwd(), 'render.yaml'), 'utf8');
const page = (path, body = '') => `<link rel="canonical" href="https://www.tekivex.com${path}">${body}`;
let root, dist, out;
const put = (file, text) => {
  mkdirSync(dirname(join(dist, file)), { recursive: true });
  writeFileSync(join(dist, file), text);
};
const sitemap = (...paths) => put('sitemap.xml', paths.map((p) => `<loc>https://www.tekivex.com${p}</loc>`).join(''));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tekivex-cf-'));
  dist = join(root, 'dist');
  out = join(root, 'out');
  put('index.html', page('/'));
  put('_redirects', 'https://www.tekivex.com/* https://tekivex.com/:splat 301!');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('serves each page at its canonical address and leaves dist alone', () => {
  put('about/index.html', page('/about'));
  put('tools/index.html', page('/tools'));
  put('tools/merge/index.html', page('/tools/merge'));
  put('ui/index.html', page('/ui/'));
  sitemap('/', '/about', '/tools', '/tools/merge', '/ui/');
  prepare(dist, out, RENDER);
  for (const p of ['/', '/about', '/tools', '/tools/merge', '/ui/']) expect(servedDirectly(out, p), p).toBe(true);
  expect(existsSync(join(out, 'about/index.html'))).toBe(false);
  expect(existsSync(join(dist, 'about/index.html'))).toBe(true);
});

it('keeps one copy of a page saved both ways, and stops if the copies differ', () => {
  put('about.html', page('/about'));
  put('about/index.html', page('/about'));
  sitemap('/about');
  prepare(dist, out, RENDER);
  expect(existsSync(join(out, 'about/index.html'))).toBe(false);
  put('about/index.html', page('/about', 'changed'));
  expect(() => prepare(dist, out, RENDER)).toThrow(/Two different pages/);
});

it('fails when a sitemap address would redirect or be missing', () => {
  put('ui/index.html', page('/ui/'));
  sitemap('/ui');
  expect(() => prepare(dist, out, RENDER)).toThrow(/Sitemap addresses/);
});

it('carries over every redirect but no wildcard, and drops the www rule', () => {
  sitemap('/');
  prepare(dist, out, RENDER);
  const rules = readFileSync(join(out, '_redirects'), 'utf8');
  expect(rules).toBe(redirectsFile(RENDER));
  expect(rules).toContain('/privacy /privacy-policy 301\n/privacy/ /privacy-policy 301\n');
  expect(rules).not.toMatch(/\*|tekivex\.com| 200/);
});

it('matches the folder wrangler.jsonc deploys, with real 404s', () => {
  const config = readFileSync(join(process.cwd(), 'wrangler.jsonc'), 'utf8');
  expect(config).toContain('"directory": "./dist-cloudflare"');
  expect(config).toContain('"command": "node scripts/prepare-cloudflare.mjs"');
  expect(config).toContain('"not_found_handling": "404-page"');
});
