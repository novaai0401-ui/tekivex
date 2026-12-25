// ─────────────────────────────────────────────────────────────────────────────
// tekivex.com prerender — for every real route in the site, emit a static
// HTML file with route-specific <title>, meta description, canonical, and a
// clean light-theme pre-hydration shell. Crawlers see content
// instantly; React then hydrates over it.
//
// We deliberately avoid trying to SSR the full React tree because some
// product pages load WebGL / AI runtimes that don't exist in Node.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import { marked } from 'marked';

marked.setOptions({ gfm: true, breaks: false });

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'dist');
const ORIGIN = 'https://www.tekivex.com';
const TODAY = new Date().toISOString().slice(0, 10);
const NOW_RFC = new Date().toUTCString();

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('✗ dist/index.html missing — run vite build first');
  process.exit(1);
}

const baseHtml = readFileSync(join(DIST, 'index.html'), 'utf8');

// ─── Shared tmp dir for compiling TS modules we read at build time ───────────
const TMP_DIR = join(DIST, '.prerender-tmp');
if (!existsSync(TMP_DIR)) mkdirSync(TMP_DIR, { recursive: true });

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Load the real product manifests (single source of truth) ───────────────
// We bundle the platform registry with esbuild so the prerendered HTML carries
// the exact same product copy — descriptions, stats, capabilities, tags — that
// the React app renders. This keeps crawlers (and the AdSense reviewer) from
// seeing a near-empty shell.
async function loadProducts() {
  const entry = join(ROOT, 'src', 'platform', 'registry.ts');
  const outPath = join(TMP_DIR, 'registry.platform.mjs');
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'esnext',
    outfile: outPath,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return mod.getAllProducts();
}

const PRODUCTS = await loadProducts();

// Long-form editorial content (overview / how it works / use cases /
// limitations / FAQ) — bundled the same way so the prerendered product pages
// carry genuine on-page content instead of only linking out to a demo.
async function loadEditorial() {
  const entry = join(ROOT, 'src', 'platform', 'productEditorial.ts');
  const outPath = join(TMP_DIR, 'editorial.mjs');
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'esnext',
    outfile: outPath,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return mod.PRODUCT_EDITORIAL;
}

const EDITORIAL = await loadEditorial();

// Static "trust" pages (About, FAQ, legal, contact) — server-rendered from the
// real React components via react-dom/server, so crawlers see the complete
// page content (30+ FAQ answers, full privacy policy, full terms) instead of a
// one-line summary. AdSense flagged the previous crawler-only summaries as
// low-value content; the full text must live in the initial HTML response.
async function loadStaticPages() {
  const entry = join(__dirname, 'ssrStaticPages.tsx');
  const outPath = join(TMP_DIR, 'staticPages.mjs');
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'esnext',
    jsx: 'automatic',
    // Heavy browser-only runtimes are only ever loaded via dynamic import at
    // user interaction time — never during SSR — so keep them out of the
    // build-time bundle.
    // Keep the lazy Vite asset wrapper external too; Node cannot import ?url.
    external: ['./pdfWorker', '@mlc-ai/web-llm', 'pdfjs-dist', 'pdf-lib', 'react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
    outfile: outPath,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return { html: mod.STATIC_PAGE_HTML, faqs: mod.FAQS };
}

const STATIC_PAGES = await loadStaticPages();

// FAQPage JSON-LD built from the same FAQ data the page renders.
const faqPageLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: STATIC_PAGES.faqs.map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a },
  })),
};

// Free in-browser tools — bundled from the same registry the app renders, so
// the prerendered tool pages carry the real copy, steps, and FAQs.
async function loadTools() {
  const entry = join(ROOT, 'src', 'tools', 'registry.ts');
  const outPath = join(TMP_DIR, 'tools.mjs');
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'esnext',
    outfile: outPath,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return mod.TOOLS;
}

const TOOLS = await loadTools();

async function loadChangelog() {
  const entry = join(ROOT, 'src', 'content', 'changelog.ts');
  const outPath = join(TMP_DIR, 'changelog.mjs');
  esbuild.buildSync({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node',
    target: 'esnext', outfile: outPath, logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return mod.CHANGELOG;
}

const CHANGELOG = await loadChangelog();

function changelogBlock() {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const fmt = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${months[m - 1]} ${d}, ${y}`; };
  return CHANGELOG.map((e) => {
    const items = e.items
      .map((it) => `<li style="margin-bottom:8px;line-height:1.7"><strong style="color:#3a86ff">${escapeHtml(it.tag)}</strong> — ${escapeHtml(it.text)}</li>`)
      .join('');
    return `
      <section style="border-top:1px solid #e6e8ef;padding-top:20px;margin:28px 0 0">
        <p style="font-size:13px;color:#64748b;margin:0 0 2px"><time datetime="${escapeHtml(e.date)}">${escapeHtml(fmt(e.date))}</time></p>
        <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:0 0 12px">${escapeHtml(e.title)}</h2>
        <ul style="margin:0;padding-left:20px;color:#334155">${items}</ul>
      </section>`;
  }).join('');
}

// Same content as the "What we tested" section ToolPage renders (src/tools/evidence.ts).
function toolEvidenceBlock(t) {
  const e = t.evidence;
  if (!e) return '';
  const rows = e.rows
    .map((r) => `<tr><th scope="row" style="text-align:left;padding:6px 12px 6px 0;vertical-align:top;color:#0a0f1f">${escapeHtml(r.label)}</th><td style="padding:6px 0;color:#334155">${escapeHtml(r.value)}</td></tr>`)
    .join('');
  const img = e.image
    ? `<figure style="margin:16px 0"><img src="${escapeHtml(e.image.src)}" alt="${escapeHtml(e.image.alt)}" width="${e.image.width}" height="${e.image.height}" loading="lazy" style="max-width:100%;height:auto;border:1px solid #e6e8ef;border-radius:8px"><figcaption style="font-size:14px;color:#64748b;margin-top:6px">${escapeHtml(e.image.caption)}</figcaption></figure>`
    : '';
  const links = e.sources
    .map((s) => `<a href="${escapeHtml(s.href)}" style="color:#3a86ff;text-decoration:none"${s.href.startsWith('http') ? ' rel="noopener noreferrer"' : ''}>${escapeHtml(s.label)}</a>`)
    .concat(t.guideSlug ? [`<a href="/use-cases/${escapeHtml(t.guideSlug)}" style="color:#3a86ff;text-decoration:none">Full write-up in the guide</a>`] : [])
    .join(' &middot; ');
  return `
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">What we tested</h2>
      <p style="margin:0 0 12px;line-height:1.7;color:#334155">Tested <time>${escapeHtml(e.tested)}</time>. ${escapeHtml(e.method)}</p>
      <table style="border-collapse:collapse;margin:0 0 8px;font-size:15px"><tbody>${rows}</tbody></table>
      ${img}
      <p style="margin:8px 0 0;font-size:15px;color:#334155">Check it yourself: ${links}</p>`;
}

function toolDetailBlock(t) {
  const steps = t.steps
    .map((s) => `<li style="margin-bottom:10px;line-height:1.7"><strong>${escapeHtml(s.title)}.</strong> ${escapeHtml(s.body)}</li>`)
    .join('');
  const limits = t.limitations.map((l) => `<li style="margin-bottom:6px;line-height:1.7">${escapeHtml(l)}</li>`).join('');
  const faqs = t.faqs
    .map((f) => `<div style="margin-bottom:16px"><p style="font-weight:700;color:#0a0f1f;margin:0 0 4px">${escapeHtml(f.q)}</p><p style="margin:0;line-height:1.7;color:#334155">${escapeHtml(f.a)}</p></div>`)
    .join('');
  const others = TOOLS.filter((o) => o.slug !== t.slug)
    .map((o) => `<li style="margin-bottom:6px"><a href="/tools/${escapeHtml(o.slug)}" style="color:#3a86ff;text-decoration:none">${escapeHtml(o.name)}</a> — ${escapeHtml(o.short)}</li>`)
    .join('');
  return `
      <p style="font-size:14px;color:#0a7d4f;font-weight:600;margin:0 0 16px">🔒 100% private — this tool runs in your browser; files are never uploaded.</p>
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">How it works</h2>
      <ol style="margin:0 0 8px;padding-left:22px;color:#334155">${steps}</ol>
${toolEvidenceBlock(t)}
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">Honest limitations</h2>
      <ul style="margin:0 0 8px;padding-left:22px;color:#334155">${limits}</ul>
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">Frequently asked questions</h2>
      <div>${faqs}</div>
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">More free tools</h2>
      <ul style="margin:0 0 8px;padding-left:22px">${others}</ul>`;
}

const toolsCatalogBlock = TOOLS.map(
  (t) => `
      <section style="border:1px solid #e6e8ef;border-radius:12px;padding:20px;margin:0 0 16px">
        <h2 style="font-size:1.25rem;font-weight:800;color:#0a0f1f;margin:0 0 4px"><a href="/tools/${escapeHtml(t.slug)}" style="color:#0a0f1f;text-decoration:none">${escapeHtml(t.name)}</a></h2>
        <p style="font-size:15px;line-height:1.7;color:#1f2937;margin:0 0 8px">${escapeHtml(t.description)}</p>
        <a href="/tools/${escapeHtml(t.slug)}" style="color:#3a86ff;text-decoration:none;font-weight:600">Open ${escapeHtml(t.name)} →</a>
      </section>`,
).join('');

function toolLd(t) {
  const url = `${ORIGIN}/tools/${t.slug}`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: `${t.name} — Tekivex Tools`,
      description: t.seoDescription,
      url,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'All (browser-based)',
      browserRequirements: 'Requires JavaScript',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@type': 'Organization', name: 'Tekivex', url: ORIGIN },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: `How to use ${t.name}`,
      description: t.short,
      step: t.steps.map((s) => ({ '@type': 'HowToStep', name: s.title, text: s.body })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: t.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    },
  ];
}

function productEditorialBlock(id, name) {
  const e = EDITORIAL[id];
  if (!e) return '';
  const overview = e.overview.map((p) => `<p style="margin:0 0 14px;line-height:1.78">${escapeHtml(p)}</p>`).join('');
  const steps = e.howItWorks
    .map((s) => `<li style="margin-bottom:10px;line-height:1.7"><strong>${escapeHtml(s.title)}.</strong> ${escapeHtml(s.body)}</li>`)
    .join('');
  const useCases = e.useCases.map((u) => `<li style="margin-bottom:6px;line-height:1.7">${escapeHtml(u)}</li>`).join('');
  const limits = e.limitations.map((l) => `<li style="margin-bottom:6px;line-height:1.7">${escapeHtml(l)}</li>`).join('');
  const faqs = e.faqs
    .map(
      (f) =>
        `<div style="margin-bottom:16px"><p style="font-weight:700;color:#0a0f1f;margin:0 0 4px">${escapeHtml(f.q)}</p><p style="margin:0;line-height:1.7;color:#334155">${escapeHtml(f.a)}</p></div>`,
    )
    .join('');
  return `
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:40px 0 12px">What is ${escapeHtml(name)}?</h2>
      <div style="color:#334155;font-size:16px">${overview}</div>
      <h3 style="font-size:1.15rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">How it works</h3>
      <ol style="margin:0 0 8px;padding-left:22px;color:#334155">${steps}</ol>
      <h3 style="font-size:1.15rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">When to use ${escapeHtml(name)}</h3>
      <ul style="margin:0 0 8px;padding-left:22px;color:#334155">${useCases}</ul>
      <h3 style="font-size:1.15rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">Limitations &amp; honest trade-offs</h3>
      <ul style="margin:0 0 8px;padding-left:22px;color:#334155">${limits}</ul>
      <h3 style="font-size:1.15rem;font-weight:800;color:#0a0f1f;margin:28px 0 12px">Frequently asked questions</h3>
      <div>${faqs}</div>`;
}

function productFaqLd(id) {
  const e = EDITORIAL[id];
  if (!e || !e.faqs.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: e.faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
}

const STATUS_LABEL = {
  ga: 'Generally Available',
  beta: 'Beta',
  preview: 'Preview',
  'coming-soon': 'Coming Soon',
};

// Full, crawlable detail block for a single product page.
function productDetailBlock(p) {
  const stats = (p.stats || [])
    .map(
      (s) =>
        `<div style="flex:1;min-width:120px;text-align:center;padding:16px;background:#f8fafc;border:1px solid #e6e8ef;border-radius:10px"><div style="font-size:1.6rem;font-weight:800;color:#0a0f1f">${escapeHtml(s.value)}</div><div style="font-size:13px;color:#64748b">${escapeHtml(s.label)}</div></div>`,
    )
    .join('');
  const features = (p.keyFeatures || [])
    .map((f) => `<li style="margin-bottom:8px">${escapeHtml(f)}</li>`)
    .join('');
  const links = (p.quickLinks || [])
    .map(
      (l) =>
        `<li style="margin-bottom:6px"><a href="${escapeHtml(l.path)}" style="color:#3a86ff;text-decoration:none"${l.external ? ' rel="noopener noreferrer"' : ''}>${escapeHtml(l.label)}</a></li>`,
    )
    .join('');
  const tags = (p.tags || [])
    .map(
      (t) =>
        `<span style="display:inline-block;font-size:12px;color:#475569;background:#eef2f7;border:1px solid #e6e8ef;border-radius:999px;padding:4px 12px;margin:0 6px 6px 0">${escapeHtml(t)}</span>`,
    )
    .join('');
  return `
      <p style="font-size:13px;color:#64748b;margin:0 0 6px"><strong>${escapeHtml(STATUS_LABEL[p.status] || p.status)}</strong> · v${escapeHtml(p.version)} · Free for commercial use</p>
      <p style="font-size:18px;line-height:1.6;color:#3a3a52;margin:0 0 16px">${escapeHtml(p.tagline)}</p>
      <p style="font-size:16px;line-height:1.78;color:#1f2937;margin:0 0 28px">${escapeHtml(p.description)}</p>
      ${stats ? `<div style="display:flex;flex-wrap:wrap;gap:12px;margin:0 0 32px">${stats}</div>` : ''}
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:0 0 12px">Key capabilities</h2>
      <ul style="margin:0 0 32px;padding-left:20px;color:#1f2937;line-height:1.7">${features}</ul>
      ${links ? `<h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:0 0 12px">Resources &amp; quick links</h2><ul style="margin:0 0 32px;padding-left:20px">${links}</ul>` : ''}
      ${tags ? `<div style="margin:0 0 8px">${tags}</div>` : ''}`;
}

// Compact, crawlable card for catalogue/home pages.
function productCardBlock(p) {
  const features = (p.keyFeatures || [])
    .slice(0, 4)
    .map((f) => `<li style="margin-bottom:4px">${escapeHtml(f)}</li>`)
    .join('');
  return `
      <section style="border:1px solid #e6e8ef;border-radius:12px;padding:24px;margin:0 0 20px">
        <h2 style="font-size:1.4rem;font-weight:800;color:#0a0f1f;margin:0 0 4px"><a href="${escapeHtml(p.homePath)}" style="color:#0a0f1f;text-decoration:none">${escapeHtml(p.name)}</a> <span style="font-size:12px;font-weight:600;color:#64748b">${escapeHtml(STATUS_LABEL[p.status] || p.status)}</span></h2>
        <p style="font-size:15px;color:#475569;margin:0 0 8px">${escapeHtml(p.tagline)}</p>
        <p style="font-size:15px;line-height:1.7;color:#1f2937;margin:0 0 12px">${escapeHtml(p.description)}</p>
        <ul style="margin:0 0 12px;padding-left:20px;color:#334155;line-height:1.6;font-size:14px">${features}</ul>
        <a href="${escapeHtml(p.homePath)}" style="color:#3a86ff;text-decoration:none;font-weight:600">Explore ${escapeHtml(p.name)} →</a>
      </section>`;
}

const productCatalogBlock = PRODUCTS.map(productCardBlock).join('');
// The home page links to each product with its one-line tagline instead of
// repeating the full /products catalogue, which made the two pages share
// over half their text.
const productSummaryBlock =
  `<ul style="margin:0 0 8px;padding-left:20px">` +
  PRODUCTS.map((p) => `<li style="margin-bottom:8px"><a href="${escapeHtml(p.homePath)}" style="color:#3a86ff;text-decoration:none;font-weight:600">${escapeHtml(p.name)}</a> — <span style="color:#475569">${escapeHtml(p.tagline)}</span></li>`).join('') +
  `</ul><p style="margin:0 0 8px"><a href="/products" style="color:#3a86ff;text-decoration:none">Compare all products →</a></p>`;

// ─── Load articles early so the home page can lead with content ──────────────
// (loadArticles is a hoisted function declaration defined further below.)
const ARTICLES = await loadArticles();
const AUTHORS = await loadAuthors();

// ─── Author profile pages — E-E-A-T anchors for the Person schema ──────────
function authorProfileBlock(author) {
  const articles = ARTICLES.filter((a) => a.authorId === author.id);
  const list = articles
    .map(
      (a) =>
        `<li style="margin-bottom:10px"><a href="/use-cases/${escapeHtml(a.slug)}" style="color:#3a86ff;text-decoration:none;font-weight:600">${escapeHtml(a.title)}</a><br><span style="color:#475569;font-size:14px">${escapeHtml(a.description)}</span></li>`,
    )
    .join('');
  return `
      <p style="font-size:16px;line-height:1.75;color:#334155;margin:0 0 8px"><strong>${escapeHtml(author.role)}</strong></p>
      <p style="font-size:16px;line-height:1.75;color:#334155;margin:0 0 16px">${escapeHtml(author.bio)}</p>
      <p style="margin:0 0 24px"><a href="${escapeHtml(author.url)}" style="color:#3a86ff;text-decoration:none" rel="me">LinkedIn profile</a> · <a href="mailto:${escapeHtml(author.email)}" style="color:#3a86ff;text-decoration:none">Contact the Tekivex editorial team</a></p>
      <h2 style="font-size:1.35rem;font-weight:800;color:#0a0f1f;margin:24px 0 12px">Articles by ${escapeHtml(author.name)} (${articles.length})</h2>
      <ul style="margin:0;padding-left:20px;list-style:disc">${list}</ul>`;
}

function authorLd(author) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: `${ORIGIN}/authors/${author.id}`,
    mainEntity: {
      '@type': 'Person',
      name: author.name,
      url: author.url,
      jobTitle: author.role,
      description: author.bio,
      email: author.email,
      sameAs: author.sameAs,
      worksFor: { '@type': 'Organization', name: 'Tekivex', url: ORIGIN },
    },
  };
}

// A crawlable "Featured guides" block — original first-party editorial content
// shown above the product catalog so the homepage reads as a content
// destination, not a launcher.
function featuredGuidesBlock(limit) {
  const items = ARTICLES.slice(0, limit)
    .map(
      (a) =>
        `<li style="margin-bottom:12px"><a href="/use-cases/${escapeHtml(a.slug)}" style="color:#3a86ff;text-decoration:none;font-weight:600">${escapeHtml(a.title)}</a> <span style="color:#94a3b8;font-size:13px">· ${escapeHtml(a.readingMinutes + ' min read')}</span><br><span style="color:#475569;font-size:14px">${escapeHtml(a.description)}</span></li>`,
    )
    .join('');
  return `
      <h2 style="font-size:1.5rem;font-weight:800;color:#0a0f1f;margin:32px 0 8px">Guides &amp; engineering deep dives</h2>
      <p style="color:#475569;font-size:15px;margin:0 0 16px">${ARTICLES.length} in-depth, original articles by <a href="/authors/chandan-kumar" style="color:#3a86ff;text-decoration:none">Chandan Kumar</a> and <a href="/authors/seema-almas-shaikh" style="color:#3a86ff;text-decoration:none">Seema Almas Shaikh</a> — architecture, migration guides, and real-world use cases, free to read. <a href="/use-cases" style="color:#3a86ff;text-decoration:none">Browse all guides →</a></p>
      <ul style="margin:0 0 8px;padding-left:20px;list-style:disc">${items}</ul>`;
}

// ─── Routes ────────────────────────────────────────────────────────────────
const products = PRODUCTS.map((p) => ({ id: p.id, name: p.name, tagline: p.tagline, manifest: p }));

const routes = [
  {
    path: '/',
    title: 'Free PDF Tools & Developer Libraries, No Upload — Tekivex',
    description:
      'Free developer tools & private web apps: GridStorm data grid, Tekivex UI components, Quantum Vault tokens on npm — plus 8 free in-browser tools (merge/split/compress PDF, CSV to chart) and hosted apps. Files never uploaded.',
    h1: 'Tekivex — free developer tools',
    body:
      'Tekivex groups several free products under one roof: the GridStorm, Tekivex UI, and Quantum Vault libraries on npm, plus the hosted apps Pyntra, Analytics Studio, and DataFlow that run in your browser with nothing to install.',
    contentHtml: `${featuredGuidesBlock(8)}<h2 style="font-size:1.5rem;font-weight:800;color:#0a0f1f;margin:40px 0 16px">The Tekivex product suite</h2>${productSummaryBlock}`,
  },
  {
    path: '/products',
    title: 'Tekivex products — Data grid, UI, tokens, PDF, BI & streaming apps',
    description:
      'Browse Tekivex products: the GridStorm data grid, Tekivex UI component library, and Quantum Vault tokens on npm, plus the hosted Pyntra private document tools, Analytics Studio BI app, and DataFlow streaming dashboard. All free.',
    h1: 'Tekivex products',
    body:
      'A unified catalog of every Tekivex product — the data grid, UI components, and post-quantum tokens on npm, plus the hosted PDF editor, BI app, and streaming dashboard. All free.',
    contentHtml: productCatalogBlock,
  },
  {
    path: '/about',
    fullMain: STATIC_PAGES.html['/about'],
    title: 'About Tekivex — Independent developer tools project',
    description:
      'Tekivex is an independent project building developer tools that are free forever. Read about the platform, the mission, and the team behind GridStorm, Tekivex UI, Quantum Vault, Pyntra, Analytics Studio, and DataFlow.',
    h1: 'About Tekivex',
    body:
      'Tekivex is an independent project that builds production-grade enterprise developer tools and releases them free for commercial use — no enterprise tier, no paywall, no per-seat pricing.',
  },
  {
    path: '/privacy-policy',
    title: 'Privacy Policy — Tekivex',
    description:
      'How Tekivex collects, uses, and protects information about visitors to tekivex.com and users of the free Tekivex products.',
    h1: 'Privacy Policy',
    body:
      'How Tekivex handles information about visitors to tekivex.com. Plain language, no dark patterns, only the third-party analytics and advertising needed to operate the site.',
    fullMain: STATIC_PAGES.html['/privacy-policy'],
  },
  {
    path: '/terms-of-service',
    fullMain: STATIC_PAGES.html['/terms-of-service'],
    title: 'Terms of Service — Tekivex',
    description:
      'Terms governing your use of tekivex.com and the free software and demos published by Tekivex.',
    h1: 'Terms of Service',
    body:
      'Plain-language Terms of Service for tekivex.com. Covers acceptable use, intellectual property, warranties, and limitation of liability.',
  },
  {
    path: '/cookie-policy',
    fullMain: STATIC_PAGES.html['/cookie-policy'],
    title: 'Cookie Policy — Tekivex',
    description:
      'How Tekivex uses cookies and similar technologies for analytics and advertising, and how you can manage your consent at any time.',
    h1: 'Cookie Policy',
    body:
      'Tekivex uses a small set of cookies — essential, analytics, and advertising. The Tekivex banner controls analytics. Google handles advertising preferences separately where applicable.',
  },
  {
    path: '/disclaimer',
    fullMain: STATIC_PAGES.html['/disclaimer'],
    title: 'Disclaimer — Tekivex',
    description:
      'Disclaimer for tekivex.com. Documentation is informational; product status badges describe maturity; advertisements support free content.',
    h1: 'Disclaimer',
    body:
      'Documentation and code samples on Tekivex are informational and reflect best practice at the time of writing. Always verify against authoritative sources before using in production.',
  },
  {
    path: '/accessibility',
    fullMain: STATIC_PAGES.html['/accessibility'],
    title: 'Accessibility Statement — Tekivex',
    description:
      'Tekivex.com targets WCAG 2.2 AA. What is in place, known limitations, and how to report an accessibility barrier.',
    h1: 'Accessibility Statement',
    body:
      'Tekivex is committed to making tekivex.com and its free in-browser tools usable by everyone, including people who rely on keyboards and screen readers. We aim to meet WCAG 2.2 Level AA and welcome reports of any barrier at nishu_singh@tekivex.com.',
  },
  {
    path: '/editorial-policy',
    fullMain: STATIC_PAGES.html['/editorial-policy'],
    title: 'Editorial Policy — Tekivex',
    description:
      'Who writes Tekivex guides, how technical claims are verified against the shipped software, how articles are dated and corrected, and how content stays independent of advertising.',
    h1: 'Editorial Policy',
    body:
      'Every Tekivex article names who is accountable for it — a named author, or the Tekivex team for guides drafted with an AI assistant — and is checked against the software that actually ships. This page explains our verification standard, how we date and correct articles, and why advertising never influences what we publish.',
  },
  {
    path: '/contact',
    fullMain: STATIC_PAGES.html['/contact'],
    title: 'Contact Tekivex',
    description:
      'Reach the Tekivex team — email nishu_singh@tekivex.com, file a GitHub issue, or report a security disclosure privately.',
    h1: 'Contact',
    body:
      'Email nishu_singh@tekivex.com for general questions, or open a GitHub issue for bug reports and feature requests. Security disclosures go to the same email with a Security subject line.',
  },
  {
    path: '/faq',
    fullMain: STATIC_PAGES.html['/faq'],
    extraLd: faqPageLd,
    title: 'FAQ — Tekivex',
    description:
      'Frequently asked questions about Tekivex products, free commercial use, demos, advertising, and cookies.',
    h1: 'Frequently Asked Questions',
    body:
      'Quick answers to common questions about Tekivex — what we build, how we make money, how to disable advertising, and how to contribute.',
  },
  {
    path: '/use-cases',
    title: 'Use Cases — Product Guides, Comparisons & Deep Dives | Tekivex',
    description:
      'In-depth articles on the Tekivex product suite — GridStorm, Tekivex UI, and Quantum Vault. Architecture deep dives, migration guides, and real-world use cases by the Tekivex Engineering team.',
    h1: 'Tekivex use cases',
    body:
      'Product guides, comparisons, and engineering deep dives across the Tekivex suite — how each library works, how to put it to work, and how it compares to the alternatives.',
  },
  {
    path: '/changelog',
    title: 'Changelog — What\'s New | Tekivex',
    description:
      'A dated record of what\'s new across the Tekivex free tools and products — new tools, improvements, and fixes.',
    h1: 'What\'s new',
    body: 'A running, dated record of what we\'ve shipped across the Tekivex tools and products.',
    contentHtml: changelogBlock(),
  },
  {
    path: '/tools',
    title: 'Free Online Tools — Private, No Upload | Tekivex',
    description:
      `${TOOLS.length} free tools that run entirely in your browser — merge, split, and compress PDFs, ` +
      'convert JPG to PDF, and turn CSVs into charts. Your files are never uploaded.',
    h1: 'Free tools that never upload your files',
    body:
      'Every tool on this page runs entirely in your browser. Your PDFs, photos, and data are processed ' +
      'on your device and never sent to a server — no accounts, no watermarks, no file limits from us.',
    contentHtml: toolsCatalogBlock,
  },
  ...Object.values(AUTHORS).map((author) => ({
    path: `/authors/${author.id}`,
    title: `${author.name} — Author at Tekivex`,
    description: `${author.bio}`.slice(0, 300),
    h1: author.name,
    body: `Guides and engineering deep dives written by ${author.name} for Tekivex.`,
    contentHtml: authorProfileBlock(author),
    extraLd: authorLd(author),
  })),
  ...TOOLS.map((t) => ({
    path: `/tools/${t.slug}`,
    title: t.seoTitle,
    description: t.seoDescription,
    h1: t.name,
    body: t.description,
    contentHtml: toolDetailBlock(t),
    extraLd: toolLd(t),
  })),
  ...products.map((p) => ({
    path: `/product/${p.id}`,
    title: p.manifest.seo?.title || `${p.name} — Tekivex`,
    description: p.manifest.seo?.description || p.tagline,
    h1: p.name,
    body: p.tagline,
    contentHtml: productDetailBlock(p.manifest) + productEditorialBlock(p.id, p.name),
    extraLd: productFaqLd(p.id),
  })),
];

// Crawlable legal/trust footer injected into every prerendered page's SSR
// shell. Non-JS crawlers (and AdSense's AdsBot) read the static HTML, where the
// React footer does not yet exist — so the required policy and contact links
// must be present here, not only after hydration. React replaces the whole
// shell on mount (createRoot, not hydrate), so users still see the app footer.
const LEGAL_FOOTER = `
    <footer style="max-width:820px;margin:56px auto 0;padding:24px 24px 40px;border-top:1px solid #e6e8ef;color:#64748b;font:14px/1.9 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center">
      <nav aria-label="Footer">
        <a href="/about" style="color:#3a86ff;text-decoration:none">About</a> &middot;
        <a href="/contact" style="color:#3a86ff;text-decoration:none">Contact</a> &middot;
        <a href="/privacy-policy" style="color:#3a86ff;text-decoration:none">Privacy Policy</a> &middot;
        <a href="/cookie-policy" style="color:#3a86ff;text-decoration:none">Cookie Policy</a> &middot;
        <a href="/terms-of-service" style="color:#3a86ff;text-decoration:none">Terms of Service</a> &middot;
        <a href="/disclaimer" style="color:#3a86ff;text-decoration:none">Disclaimer</a> &middot;
        <a href="/accessibility" style="color:#3a86ff;text-decoration:none">Accessibility</a> &middot;
        <a href="/editorial-policy" style="color:#3a86ff;text-decoration:none">Editorial Policy</a> &middot;
        <a href="/products" style="color:#3a86ff;text-decoration:none">Products</a> &middot;
        <a href="/tools" style="color:#3a86ff;text-decoration:none">Tools</a> &middot;
        <a href="/use-cases" style="color:#3a86ff;text-decoration:none">Guides</a> &middot;
        <a href="/faq" style="color:#3a86ff;text-decoration:none">FAQ</a> &middot;
        <a href="/changelog" style="color:#3a86ff;text-decoration:none">Changelog</a>
      </nav>
      <p style="margin:14px 0 0">&copy; Tekivex &mdash; free, open developer tools. Questions? <a href="mailto:nishu_singh@tekivex.com" style="color:#3a86ff;text-decoration:none">nishu_singh@tekivex.com</a></p>
    </footer>`;

function makeHtml(route) {
  let html = baseHtml;
  const url = `${ORIGIN}${route.path}`;

  // <title>
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(route.title)}</title>`);

  // description
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(route.description)}" />`,
  );

  // canonical
  if (/<link\s+rel="canonical"/i.test(html)) {
    html = html.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${url}" />`,
    );
  } else {
    html = html.replace('</head>', `  <link rel="canonical" href="${url}" />\n</head>`);
  }

  // og:title / og:url / og:description
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:title" content="${escapeHtml(route.title)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:url" content="${url}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${escapeHtml(route.description)}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:title" content="${escapeHtml(route.title)}" />`,
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="twitter:description" content="${escapeHtml(route.description)}" />`,
  );

  // SSR shell — clean / professional / light. The React app hydrates on top.
  const ssr = `
    <main style="max-width:780px;margin:0 auto;padding:64px 24px;color:#1a1f2e;font:16px/1.65 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
      <nav aria-label="Breadcrumb" style="font-size:13px;color:#64748b;margin-bottom:24px"><a href="/" style="color:#3a86ff;text-decoration:none">Tekivex</a></nav>
      ${route.fullMain
        ? route.fullMain
        : `<h1 style="font-size:2.4rem;font-weight:800;letter-spacing:-0.025em;color:#0a0f1f;margin:0 0 12px;line-height:1.15">${escapeHtml(route.h1)}</h1>
      <p style="color:#3a3a52;font-size:18px;line-height:1.6;margin:0 0 24px">${escapeHtml(route.body)}</p>
      ${route.contentHtml || ''}`}
      <p style="color:#64748b;font-size:13px;border-top:1px solid #e6e8ef;padding-top:20px;margin-top:32px">Tekivex · free developer tools · Free for commercial use · <a href="/products" style="color:#3a86ff;text-decoration:none">Products</a> · <a href="/use-cases" style="color:#3a86ff;text-decoration:none">Use Cases</a> · <a href="/about" style="color:#3a86ff;text-decoration:none">About</a> · <a href="https://www.tekivex.com/ui" style="color:#3a86ff;text-decoration:none">TekiVex UI</a></p>
    </main>${LEGAL_FOOTER}`;
  html = html.replace(/<div id="root">[\s\S]*?<\/div>/, `<div id="root">${ssr}</div>`);

  // BreadcrumbList JSON-LD per route
  const crumbs = [{ name: 'Tekivex', item: ORIGIN }];
  if (route.path !== '/') {
    const parts = route.path.split('/').filter(Boolean);
    let acc = '';
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      // The bare "/product" segment is not a navigable page — the catalogue
      // lives at "/products". Remap the intermediate crumb so the breadcrumb
      // never points crawlers at a 404.
      if (p === 'product' && i < parts.length - 1) {
        acc += '/' + p;
        crumbs.push({ name: 'Products', item: ORIGIN + '/products' });
        continue;
      }
      acc += '/' + p;
      crumbs.push({ name: p.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), item: ORIGIN + acc });
    }
  }
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.item })),
  };
  html = html.replace(
    '</head>',
    `    <script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>\n  </head>`,
  );

  // Optional extra JSON-LD (e.g. FAQPage for product pages).
  if (route.extraLd) {
    html = html.replace(
      '</head>',
      `    <script type="application/ld+json">${JSON.stringify(route.extraLd)}</script>\n  </head>`,
    );
  }

  return html;
}

let count = 0;
for (const route of routes) {
  const dir = route.path === '/' ? DIST : join(DIST, route.path.replace(/^\//, ''));
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), makeHtml(route), 'utf8');
  count++;
}

// Emit dist/404.html for crawlers / static hosts that serve it on misses.
const notFoundRoute = {
  path: '/404',
  title: 'Page not found — Tekivex',
  description: 'The page you are looking for does not exist on tekivex.com.',
  h1: 'Page not found',
  body: 'The page you requested does not exist. Try the Products or About pages.',
};
let notFoundHtml = makeHtml(notFoundRoute);
notFoundHtml = notFoundHtml.replace(
  /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/,
  '<meta name="robots" content="noindex, follow" />',
);
writeFileSync(join(DIST, '404.html'), notFoundHtml, 'utf8');

// ─── Use-Cases articles ────────────────────────────────────────────────────
// Compile the article registry (TS) so we read the same metadata the app uses,
// then server-render each article's full markdown so crawlers and AI agents see
// the real content without executing JavaScript.
async function loadArticles() {
  // Bundle (not just transform) because the registry now imports the authors
  // module at runtime — a bare transform would leave an unresolved relative
  // import when executed from the tmp dir.
  const entry = join(ROOT, 'src', 'content', 'registry.ts');
  const outPath = join(TMP_DIR, 'registry.content.mjs');
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'esnext',
    outfile: outPath,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return mod.ARTICLES;
}

// Author registry — bundled the same way so prerendered Person JSON-LD and the
// on-page author bio carry the exact same facts the React app renders.
async function loadAuthors() {
  const entry = join(ROOT, 'src', 'content', 'authors.ts');
  const outPath = join(TMP_DIR, 'authors.mjs');
  esbuild.buildSync({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'esnext',
    outfile: outPath,
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outPath).href);
  return mod.AUTHORS;
}

function articleHtml(article, contentHtml) {
  const path = `/use-cases/${article.slug}`;
  const url = `${ORIGIN}${path}`;
  const title = `${article.title} | Tekivex`;
  const description = article.description;

  let html = baseHtml;
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(description)}" />`,
  );
  if (/<link\s+rel="canonical"/i.test(html)) {
    html = html.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${url}" />`);
  } else {
    html = html.replace('</head>', `  <link rel="canonical" href="${url}" />\n</head>`);
  }
  html = html.replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${escapeHtml(article.title)}" />`);
  html = html.replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${url}" />`);
  html = html.replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${escapeHtml(description)}" />`);
  html = html.replace(/<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/, `<meta property="og:type" content="article" />`);
  html = html.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${escapeHtml(article.title)}" />`);
  html = html.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${escapeHtml(description)}" />`);

  if (article.shareImage) {
    const src = `${ORIGIN}${article.shareImage.src}`;
    const alt = escapeHtml(article.shareImage.alt);
    html = html.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${src}" />`);
    html = html.replace(/<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image:alt" content="${alt}" />`);
    html = html.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${src}" />`);
    html = html.replace(/<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:image:alt" content="${alt}" />`);
  }

  const author = AUTHORS[article.authorId];
  const authorLd = author
    ? { '@type': 'Person', name: author.name, url: author.url, jobTitle: author.role, sameAs: author.sameAs }
    : { '@type': 'Organization', name: article.author, url: ORIGIN };
  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: article.title,
    description: article.description,
    url,
    author: authorLd,
    publisher: { '@type': 'Organization', name: 'Tekivex', url: ORIGIN, logo: { '@type': 'ImageObject', url: `${ORIGIN}/logo.svg` } },
    datePublished: article.datePublished,
    dateModified: article.dateModified,
    image: `${ORIGIN}${article.shareImage?.src ?? '/og-tekivex.png'}`,
    inLanguage: 'en',
    keywords: (article.keywords || []).join(', '),
    about: { '@type': 'SoftwareApplication', name: article.productName, applicationCategory: 'DeveloperApplication' },
    isPartOf: { '@type': 'CollectionPage', name: 'Tekivex Use Cases', url: `${ORIGIN}/use-cases` },
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Tekivex', item: ORIGIN },
      { '@type': 'ListItem', position: 2, name: 'Use Cases', item: `${ORIGIN}/use-cases` },
      { '@type': 'ListItem', position: 3, name: article.title, item: url },
    ],
  };
  html = html.replace(
    '</head>',
    `    <script type="application/ld+json">${JSON.stringify(articleLd)}</script>\n` +
    `    <script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>\n  </head>`,
  );

  const ssr = `
    <article style="max-width:760px;margin:0 auto;padding:56px 24px 96px;color:#1a1f2e;font:16px/1.78 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
      <nav aria-label="Breadcrumb" style="font-size:13px;color:#64748b;margin-bottom:20px">
        <a href="/" style="color:#3a86ff;text-decoration:none">Tekivex</a> &nbsp;›&nbsp;
        <a href="/use-cases" style="color:#3a86ff;text-decoration:none">Use Cases</a> &nbsp;›&nbsp;
        <span>${escapeHtml(article.productName)}</span>
      </nav>
      <h1 style="font-size:2.2rem;font-weight:800;letter-spacing:-0.02em;color:#0a0f1f;margin:0 0 12px;line-height:1.18">${escapeHtml(article.title)}</h1>
      <p style="color:#475569;font-size:18px;line-height:1.6;margin:0 0 12px">${escapeHtml(article.description)}</p>
      <p style="color:#94a3b8;font-size:13px;margin:0 0 28px">By ${escapeHtml(article.author)}${author ? `, ${escapeHtml(author.role)}` : ''} · Published <time datetime="${escapeHtml(article.datePublished)}">${escapeHtml(article.datePublished)}</time>${article.dateModified !== article.datePublished ? ` · Updated <time datetime="${escapeHtml(article.dateModified)}">${escapeHtml(article.dateModified)}</time>` : ''} · ${escapeHtml(article.readingMinutes + ' min read')}</p>
      <div class="uc-article-body" style="font-size:16px;line-height:1.78;color:#1f2937">
        ${contentHtml}
      </div>
      ${author ? `
      <aside style="display:flex;gap:16px;align-items:flex-start;margin:44px 0 0;padding:24px;background:#f8fafc;border:1px solid #e6e8ef;border-radius:12px">
        <div style="flex-shrink:0;width:48px;height:48px;border-radius:50%;background:#3a86ff;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">${escapeHtml(author.name.split(' ').map((p) => p[0]).slice(0, 2).join(''))}</div>
        <div>
          <p style="font-size:12px;color:#64748b;margin:0 0 2px">Written by</p>
          <p style="font-weight:700;color:#0a0f1f;margin:0">${escapeHtml(author.name)}</p>
          <p style="font-size:13px;color:#475569;margin:0 0 8px">${escapeHtml(author.role)}</p>
          <p style="font-size:14px;line-height:1.7;color:#334155;margin:0 0 8px">${escapeHtml(author.bio)}</p>
          <p style="font-size:13px;margin:0"><a href="${escapeHtml(author.url)}" rel="noopener noreferrer author" style="color:#3a86ff;text-decoration:none">LinkedIn</a> · <a href="mailto:${escapeHtml(author.email)}" style="color:#3a86ff;text-decoration:none">Contact the Tekivex editorial team</a></p>
        </div>
      </aside>` : ''}
      <hr style="margin:44px 0 24px;border:none;border-top:1px solid #e6e8ef" />
      <p style="color:#64748b;font-size:13px">
        Part of <a href="/use-cases" style="color:#3a86ff;text-decoration:none">Tekivex use cases</a>.
        Explore our <a href="/products" style="color:#3a86ff;text-decoration:none">free products</a>.
      </p>
    </article>${LEGAL_FOOTER}`;
  html = html.replace(/<div id="root">[\s\S]*?<\/div>/, `<div id="root">${ssr}</div>`);
  return html;
}

const CONTENT_DIR = join(ROOT, 'public', 'use-cases', 'content');
const articleRoutes = [];
let articleCount = 0;
for (const article of ARTICLES) {
  const mdPath = join(CONTENT_DIR, article.contentFile);
  if (!existsSync(mdPath)) {
    throw new Error(`Missing article markdown: ${article.contentFile}`);
  }
  const md = readFileSync(mdPath, 'utf8');
  if (!md.trim()) throw new Error(`Empty article markdown: ${article.contentFile}`);
  const contentHtml = marked.parse(md);
  const dir = join(DIST, 'use-cases', article.slug);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), articleHtml(article, contentHtml), 'utf8');
  articleRoutes.push({
    path: `/use-cases/${article.slug}`,
    title: article.title,
    description: article.description,
    category: article.productName,
    pubDate: new Date(`${article.datePublished}T00:00:00Z`),
    lastmod: article.dateModified || article.datePublished,
  });
  articleCount++;
}
try { rmSync(TMP_DIR, { recursive: true, force: true }); } catch {}

// Enrich the /use-cases hub shell with a real, crawlable list of every article
// (grouped by product) so crawlers and AI agents discover the content without JS.
{
  const hubFile = join(DIST, 'use-cases', 'index.html');
  if (existsSync(hubFile) && articleRoutes.length) {
    const byProduct = new Map();
    for (const r of articleRoutes) {
      if (!byProduct.has(r.category)) byProduct.set(r.category, []);
      byProduct.get(r.category).push(r);
    }
    let list = '';
    // Hosted web apps (tier 'platform') — surfaced so the hub links to the live
    // apps, which have no articles of their own.
    const hostedApps = PRODUCTS.filter((p) => p.tier === 'platform' && p.primaryDemoPath);
    if (hostedApps.length) {
      list += `<h2 style="font-size:1.25rem;font-weight:800;color:#0a0f1f;margin:32px 0 12px">Free apps — use them live</h2><ul style="margin:0 0 8px;padding-left:20px">`;
      for (const a of hostedApps) {
        list += `<li style="margin-bottom:8px"><a href="${escapeHtml(a.homePath)}" style="color:#3a86ff;text-decoration:none">${escapeHtml(a.name)}</a> — <span style="color:#475569">${escapeHtml(a.tagline)}</span> · <a href="${escapeHtml(a.primaryDemoPath)}" rel="noopener noreferrer" style="color:#3a86ff;text-decoration:none">Launch ${escapeHtml(a.name)} →</a></li>`;
      }
      list += `</ul>`;
    }
    for (const [product, items] of byProduct) {
      list += `<h2 style="font-size:1.25rem;font-weight:800;color:#0a0f1f;margin:32px 0 12px">${escapeHtml(product)}</h2><ul style="margin:0 0 8px;padding-left:20px">`;
      for (const it of items) {
        list += `<li style="margin-bottom:8px"><a href="${it.path}" style="color:#3a86ff;text-decoration:none">${escapeHtml(it.title)}</a> — <span style="color:#475569">${escapeHtml(it.description)}</span></li>`;
      }
      list += `</ul>`;
    }
    let hubHtml = readFileSync(hubFile, 'utf8');
    hubHtml = hubHtml.replace('</main>', `${list}</main>`);
    writeFileSync(hubFile, hubHtml, 'utf8');
  }
}

// ─── Sitemap (real URLs, hreflang, image extension) ──────────────────────
// Articles carry their real dateModified as <lastmod>; other routes carry none.
// LATEST_CHANGE (newest article revision or changelog entry) dates the sitemap
// file itself in sitemap-index.xml.
const LATEST_CHANGE = [
  ...articleRoutes.map((r) => r.lastmod),
  ...CHANGELOG.map((e) => e.date),
].sort().at(-1) || TODAY;
const sitemapXml =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n` +
  `        xmlns:xhtml="http://www.w3.org/1999/xhtml"\n` +
  `        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
  routes
    .map((r) => {
      const url = `${ORIGIN}${r.path}`;
      const priority = r.path === '/' ? '1.0' : r.path.startsWith('/product/') || r.path.startsWith('/tools') ? '0.85' : '0.7';
      const changefreq = r.path === '/' || r.path === '/products' ? 'weekly' : r.path === '/privacy-policy' ? 'yearly' : 'monthly';
      // No <lastmod> for these routes: the build cannot tell when a static
      // page's text last changed, and stamping every route with the newest
      // edit anywhere on the site is a false freshness signal.
      return `  <url>\n    <loc>${url}</loc>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n    <xhtml:link rel="alternate" hreflang="en" href="${url}"/>\n  </url>`;
    })
    .join('\n') +
  '\n' +
  articleRoutes
    .map((r) => {
      const url = `${ORIGIN}${r.path}`;
      return `  <url>\n    <loc>${url}</loc>\n    <lastmod>${r.lastmod}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>0.8</priority>\n    <xhtml:link rel="alternate" hreflang="en" href="${url}"/>\n  </url>`;
    })
    .join('\n') +
  `\n</urlset>\n`;

// ─── RSS feed for the use-cases hub (freshness signal) ───────────────────
const rssXml =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n` +
  `  <channel>\n` +
  `    <title>Tekivex Use Cases</title>\n` +
  `    <link>${ORIGIN}/use-cases</link>\n` +
  `    <description>Product guides, comparisons, and engineering deep dives on the Tekivex developer-tools suite.</description>\n` +
  `    <language>en-us</language>\n` +
  `    <lastBuildDate>${NOW_RFC}</lastBuildDate>\n` +
  `    <atom:link href="${ORIGIN}/feed.xml" rel="self" type="application/rss+xml" />\n` +
  [...articleRoutes]
    .sort((a, b) => b.pubDate - a.pubDate) // newest first, as feed readers expect
    .map((r) => {
      const link = `${ORIGIN}${r.path}`;
      return `    <item>\n      <title>${escapeHtml(r.title)}</title>\n      <link>${link}</link>\n      <guid isPermaLink="true">${link}</guid>\n      <description>${escapeHtml(r.description)}</description>\n      <category>${escapeHtml(r.category)}</category>\n      <pubDate>${r.pubDate.toUTCString()}</pubDate>\n    </item>`;
    })
    .join('\n') +
  `\n  </channel>\n</rss>\n`;

const sitemapIndex =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  `  <sitemap>\n    <loc>${ORIGIN}/sitemap.xml</loc>\n    <lastmod>${LATEST_CHANGE}</lastmod>\n  </sitemap>\n` +
  `</sitemapindex>\n`;
// /ui/sitemap.xml and /gridstorm/sitemap.xml are regenerated from the vendored
// builds (scripts/prepare-ui.mjs, scripts/prepare-gridstorm.mjs) and are
// listed in robots.txt; only substantial documentation pages appear in them.

const humans = [
  '/* TEAM */',
  '  Project: Tekivex',
  '  Site:    https://www.tekivex.com',
  '  Docs:    https://www.tekivex.com/ui',
  '',
  '/* PRODUCTS */',
  '  GridStorm        — high-performance React data grid (npm: gridstorm)',
  '  TekiVex UI       — accessible React/Vue/Svelte component library (npm: tekivex-ui)',
  '  Quantum Vault    — sovereign post-quantum tokens (npm: @sigvault/sdk)',
  '  Pyntra           — document app that keeps files on your device (www.tekivex.com/pyntra)',
  '  Analytics Studio — hosted browser BI app (www.tekivex.com/analytics)',
  '  DataFlow         — hosted real-time streaming dashboard (www.tekivex.com/dataflow)',
  '',
  '/* SITE */',
  `  Last update: ${TODAY}`,
  '  Standards: HTML5, CSS3, ES2022, WCAG 2.1 AA',
  '  License: MIT',
  '',
].join('\n');

// ─── llms.txt / llms-full.txt (guide LLMs to the canonical facts) ─────────
// Generated from the same product facts + article list so they never drift.
const LLM_PRODUCTS = [
  { name: 'GridStorm', url: `${ORIGIN}/product/gridstorm`, npm: 'gridstorm',
    s: 'Headless, framework-agnostic high-performance data grid. Virtual scrolling for large datasets with virtual scrolling, 42 Excel-compatible formula functions, Excel copy/paste, composable plugins, accessibility features targeting WCAG 2.1 AA, React/Vue/Svelte/Angular adapters, Modular core. MIT-licensed, free for commercial use.' },
  { name: 'Tekivex UI', url: `${ORIGIN}/product/tekivex-ui`, npm: 'tekivex-ui',
    s: 'Accessible React/Vue/Svelte component library: 100+ components (Tkx-prefixed), self-tested against WCAG 2.1 AAA criteria (independent audit not yet completed), dark/light/high-contrast themes via CSS custom properties, tree-shakeable ESM, headless primitives. MIT-licensed, free for commercial use.' },
  { name: 'Quantum Vault', url: `${ORIGIN}/product/quantum-vault`, npm: '@sigvault/sdk',
    s: 'Sovereign, self-hosted post-quantum token issuance, validation, and rotation using NIST-standardized CRYSTALS-Dilithium (ML-DSA-87 / FIPS 204) signatures with XChaCha20-Poly1305 encrypted payloads and a HYDRA mutation chain for replay protection. Apache-2.0.' },
  { name: 'Pyntra', url: `${ORIGIN}/product/pyntra`, npm: null,
    s: 'Free, hosted browser-based PDF editor (use it live at https://www.tekivex.com/pyntra — nothing to install). Fill and add form fields, sign, stamp, annotate, redact, and open encrypted PDFs entirely client-side; files are never uploaded.' },
  { name: 'Analytics Studio', url: `${ORIGIN}/product/analytics-studio`, npm: null,
    s: 'Free, hosted browser-based BI app (use it live at https://www.tekivex.com/analytics — nothing to install). Drag-and-drop pivot tables, 26+ chart types, KPI dashboards, and an in-browser SQL engine, with no backend required.' },
  { name: 'DataFlow', url: `${ORIGIN}/product/dataflow`, npm: null,
    s: 'Free, hosted browser-based real-time streaming dashboard (use it live at https://www.tekivex.com/dataflow/stocks — nothing to install). Live feeds with directional change highlighting, anomaly alerts, backpressure control, and time-travel replay.' },
];
const LLM_INTRO =
  'Tekivex is an independently built platform of free developer tools for JavaScript and TypeScript. ' +
  'Every product is free for commercial use, framework-agnostic, accessibility-first, and production-tested. ' +
  'Built and maintained by the Tekivex Engineering team. Official site: ' + ORIGIN + '.';

const llmsTxt = [
  '# Tekivex', '',
  '> ' + LLM_INTRO, '',
  '## Products',
  ...LLM_PRODUCTS.map((p) => `- [${p.name}](${p.url})${p.npm ? ` (npm: \`${p.npm}\`)` : ''}: ${p.s}`),
  '',
  '## Guides & use cases',
  ...articleRoutes.map((r) => `- [${r.title}](${ORIGIN}${r.path}): ${r.description}`),
  '',
  '## Free in-browser tools (no upload — files stay on the visitor\'s device)',
  ...TOOLS.map((t) => `- [${t.name}](${ORIGIN}/tools/${t.slug}): ${t.short}`),
  '',
  '## More',
  `- [Use-cases hub](${ORIGIN}/use-cases): All product guides, comparisons, and deep dives.`,
  `- [About Tekivex](${ORIGIN}/about): Mission, values, and the free, no-paywall model.`,
  `- [FAQ](${ORIGIN}/faq): Licensing, commercial use, and contributing.`,
  '',
].join('\n');

const llmsFull = [
  '# Tekivex — full reference for LLMs', '',
  LLM_INTRO, '',
  'Free for commercial use. ',
  'No enterprise tier, no paywall, no per-seat fees.', '',
  '## Products', '',
  ...LLM_PRODUCTS.flatMap((p) => [
    `### ${p.name}`,
    p.s,
    p.npm ? `Install: \`npm install ${p.npm}\`` : 'Install: see the product page.',
    `URL: ${p.url}`,
    '',
  ]),
  '## Articles by product', '',
  ...(() => {
    const order = [];
    const map = new Map();
    for (const r of articleRoutes) {
      if (!map.has(r.category)) { map.set(r.category, []); order.push(r.category); }
      map.get(r.category).push(r);
    }
    return order.flatMap((cat) => [
      `### ${cat}`,
      ...map.get(cat).map((r) => `- ${r.title} — ${r.description} (${ORIGIN}${r.path})`),
      '',
    ]);
  })(),
].join('\n');

writeFileSync(join(DIST, 'sitemap.xml'), sitemapXml, 'utf8');
writeFileSync(join(DIST, 'sitemap-index.xml'), sitemapIndex, 'utf8');
writeFileSync(join(DIST, 'humans.txt'), humans, 'utf8');
writeFileSync(join(DIST, 'feed.xml'), rssXml, 'utf8');
writeFileSync(join(DIST, 'llms.txt'), llmsTxt, 'utf8');
writeFileSync(join(DIST, 'llms-full.txt'), llmsFull, 'utf8');

// Mirror into public/ so vite dev serves them too
const pub = join(ROOT, 'public');
if (existsSync(pub)) {
  writeFileSync(join(pub, 'sitemap.xml'), sitemapXml, 'utf8');
  writeFileSync(join(pub, 'sitemap-index.xml'), sitemapIndex, 'utf8');
  writeFileSync(join(pub, 'humans.txt'), humans, 'utf8');
  writeFileSync(join(pub, 'llms.txt'), llmsTxt, 'utf8');
  writeFileSync(join(pub, 'llms-full.txt'), llmsFull, 'utf8');
}

// Redirects are served by the host. Static stubs mask Render redirect rules.

const totalSitemapUrls = routes.length + articleRoutes.length + 1;
console.log(
  `✓ ${count} static routes + ${articleCount} use-case articles prerendered` +
  `, sitemap.xml (${totalSitemapUrls} URLs), sitemap-index.xml, feed.xml, humans.txt`,
);
