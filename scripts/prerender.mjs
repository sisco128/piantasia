// Runs after `vite build`. Writes one static HTML file per public page
// (home, journal, every article in every language, every product) with the
// page's real title, description, canonical, hreflang and text already in
// the HTML, plus sitemap.xml and robots.txt.
//
// Why: the site is a React SPA, so without JavaScript every URL is the same
// empty index.html. Google renders JavaScript, but most AI crawlers (and
// link previews) don't — they saw only "Piantasia | Rethink the gesture".
//
// Visitors see no difference: the static text sits inside #root, hidden by
// a one-line script when JavaScript runs, and React replaces it on start.
// Crawlers that don't run JavaScript read it as a normal page.
//
// No dependencies and no browser: the pages are built from the same JSON
// files the app reads, so there is nothing to install on Vercel.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE = 'https://piantasia.eu';

const articles = JSON.parse(readFileSync(join(ROOT, 'src/data/articles.json'), 'utf8'));
const products = JSON.parse(readFileSync(join(ROOT, 'src/data/products.json'), 'utf8'));
const template = readFileSync(join(DIST, 'index.html'), 'utf8');

const LANG_LABEL = { en: 'English', de: 'Deutsch', it: 'Italiano', fr: 'Français' };
const DEFAULT_DESCRIPTION =
  'Piantasia — Rethink the gesture. Tobacco free herbal blends designed to turn a habit into a ritual. Organic, hand-crafted botanical blends.';

// ---------- helpers ----------

const esc = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function inline(nodes = []) {
  return nodes
    .map((n) => {
      if (n.type === 'text') {
        let t = esc(n.text);
        if (n.bold) t = `<strong>${t}</strong>`;
        if (n.italic) t = `<em>${t}</em>`;
        return t;
      }
      if (n.type === 'link') return `<a href="${esc(n.url)}">${inline(n.children)}</a>`;
      return inline(n.children);
    })
    .join('');
}

function blocks(content = []) {
  return content
    .map((b) => {
      switch (b.type) {
        case 'heading': {
          const level = Math.min(Math.max(b.level ?? 2, 2), 6);
          return `<h${level}>${inline(b.children)}</h${level}>`;
        }
        case 'list': {
          const tag = b.format === 'ordered' ? 'ol' : 'ul';
          return `<${tag}>${b.children.map((li) => `<li>${inline(li.children)}</li>`).join('')}</${tag}>`;
        }
        case 'quote':
          return `<blockquote>${inline(b.children)}</blockquote>`;
        default:
          return `<p>${inline(b.children)}</p>`;
      }
    })
    .join('\n');
}

const nav = `<header><nav>
<a href="/">Piantasia</a> ·
${products.map((p) => `<a href="/product/${esc(p.id)}">${esc(p.name)}</a>`).join(' · ')} ·
<a href="/blog">Journal</a>
</nav></header>`;

const footer = `<footer><nav>
<a href="/shipping-policy">Shipping</a> · <a href="/return-policy">Returns</a> ·
<a href="/privacy">Privacy</a> · <a href="/terms-and-conditions">Terms</a> ·
<a href="/legal-notice">Legal notice</a>
</nav><p>Piantasia — tobacco-free, nicotine-free herbal blends, handmade in Berlin.</p></footer>`;

/**
 * Fill the template for one page and write it to dist/<path>/index.html.
 * `alternates` is a list of { lang, path } for hreflang.
 */
function writePage({ path, lang = 'en', title, description, body, alternates = [], type = 'website' }) {
  const url = SITE + (path === '/' ? '/' : path);
  const desc = description || DEFAULT_DESCRIPTION;

  const head = [
    `<link rel="canonical" href="${esc(url)}" />`,
    ...alternates.map((a) => `<link rel="alternate" hreflang="${esc(a.lang)}" href="${esc(SITE + a.path)}" />`),
    `<meta property="og:url" content="${esc(url)}" />`,
    // Hide the static copy for visitors with JavaScript — React renders the
    // real page into #root a moment later. Crawlers without JS ignore this.
    `<script>document.documentElement.classList.add('js')</script>`,
    `<style>html.js #root > .prerendered{display:none}</style>`,
  ].join('\n    ');

  let html = template
    .replace(/<html lang="[^"]*">/, `<html lang="${esc(lang)}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(desc)}" />`)
    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`)
    .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(desc)}" />`)
    .replace(/<meta property="og:type" content="[^"]*" \/>/, `<meta property="og:type" content="${esc(type)}" />`)
    .replace('</head>', `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"><div class="prerendered">\n${nav}\n<main>\n${body}\n</main>\n${footer}\n</div></div>`);

  for (const marker of ['<html lang=', '<title>', 'name="description"', 'class="prerendered"']) {
    if (!html.includes(marker)) throw new Error(`prerender: template changed, could not set ${marker} for ${path}`);
  }

  const file = path === '/' ? join(DIST, 'index.html') : join(DIST, path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  return url;
}

// ---------- pages ----------

const sitemap = []; // { path, alternates, lastmod }

const versionsOf = (a) =>
  a.translationKey ? articles.filter((x) => x.translationKey === a.translationKey) : [a];

function hreflangFor(a) {
  const versions = versionsOf(a);
  if (versions.length < 2) return [];
  const list = versions.map((v) => ({ lang: v.language, path: `/blog/${v.id}` }));
  const en = versions.find((v) => v.language === 'en');
  if (en) list.push({ lang: 'x-default', path: `/blog/${en.id}` });
  return list;
}

// Articles
for (const a of articles) {
  const path = `/blog/${a.id}`;
  const others = versionsOf(a).filter((v) => v.id !== a.id);
  const date = (a.publishedAt || '').slice(0, 10);
  const body = [
    `<article lang="${esc(a.language)}">`,
    `<p>${esc(a.category || '')}${date ? ` · <time datetime="${esc(date)}">${esc(date)}</time>` : ''}${a.author ? ` · ${esc(a.author)}` : ''}</p>`,
    `<h1>${esc(a.title)}</h1>`,
    a.excerpt ? `<p><em>${esc(a.excerpt)}</em></p>` : '',
    others.length
      ? `<p>${others.map((v) => `<a href="/blog/${esc(v.id)}" hreflang="${esc(v.language)}">${esc(LANG_LABEL[v.language] || v.language)}</a>`).join(' · ')}</p>`
      : '',
    blocks(a.content),
    `</article>`,
  ].join('\n');

  const alternates = hreflangFor(a);
  writePage({
    path,
    lang: a.language || 'en',
    title: a.seoTitle || `${a.title} | Piantasia`,
    description: a.metaDescription || a.excerpt,
    body,
    alternates,
    type: 'article',
  });
  sitemap.push({ path, alternates, lastmod: date });
}

// Journal index — every article in every language, so crawlers find them all.
{
  const byLang = {};
  for (const a of articles) (byLang[a.language] ||= []).push(a);
  const body = [
    `<h1>The journal</h1>`,
    `<p>Notes on rituals, botanicals and slow moments.</p>`,
    ...Object.keys(LANG_LABEL)
      .filter((l) => byLang[l])
      .map(
        (l) =>
          `<section lang="${l}"><h2>${LANG_LABEL[l]}</h2><ul>${byLang[l]
            .map((a) => `<li><a href="/blog/${esc(a.id)}">${esc(a.title)}</a>${a.excerpt ? ` — ${esc(a.excerpt)}` : ''}</li>`)
            .join('')}</ul></section>`
      ),
  ].join('\n');
  writePage({
    path: '/blog',
    title: 'Journal — Rituals, Botanicals and Harm Reduction | Piantasia',
    description:
      'Guides and personal stories about tobacco-free, nicotine-free herbal blends — in English, Deutsch, Italiano and Français.',
    body,
  });
  sitemap.push({ path: '/blog' });
}

// Products
const productBody = (p) =>
  [
    `<h1>${esc(p.name)}</h1>`,
    p.descriptor ? `<p>${esc(p.descriptor)}</p>` : '',
    p.price ? `<p>${esc(p.price)}</p>` : '',
    ...(p.description || '').split(/\n\n+/).filter(Boolean).map((t) => `<p>${esc(t)}</p>`),
    p.ingredients?.length ? `<h2>Ingredients</h2><ul>${p.ingredients.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : '',
    p.tastingNotes ? `<p>Tasting notes: ${esc(p.tastingNotes)}</p>` : '',
    p.weight ? `<p>${esc(p.weight)}${p.portions ? ` · ${esc(p.portions)}` : ''}</p>` : '',
    p.origin ? `<p>${esc(p.origin)}</p>` : '',
    p.disclaimer ? `<p><small>${esc(p.disclaimer)}</small></p>` : '',
  ].join('\n');

for (const p of products) {
  const path = `/product/${p.id}`;
  writePage({
    path,
    title: `${p.name} — Tobacco-Free Herbal Blend | Piantasia`,
    description: [p.descriptor || p.tagline, 'Tobacco-free, nicotine-free, organic herbs, handmade in Berlin.']
      .filter(Boolean)
      .join(' '),
    body: productBody(p),
    type: 'product',
  });
  sitemap.push({ path });
}

// Home (overwrites dist/index.html, which is also the fallback for every
// other route — so its static copy is the brand overview, nothing page-specific).
{
  const body = [
    `<h1>Piantasia — Rethink the gesture</h1>`,
    `<p>Tobacco-free, nicotine-free herbal blends designed to turn a habit into a ritual. Organic herbs, handmade in small batches in Berlin.</p>`,
    `<h2>Our blends</h2>`,
    `<ul>${products
      .map((p) => `<li><a href="/product/${esc(p.id)}">${esc(p.name)}</a> — ${esc(p.descriptor || p.tagline || '')} ${esc(p.price || '')}</li>`)
      .join('')}</ul>`,
    `<h2>Journal</h2>`,
    `<ul>${articles
      .filter((a) => a.language === 'en')
      .map((a) => `<li><a href="/blog/${esc(a.id)}">${esc(a.title)}</a></li>`)
      .join('')}</ul>`,
  ].join('\n');
  writePage({ path: '/', title: 'Piantasia | Rethink the gesture', body });
  sitemap.push({ path: '/' });
}

// ---------- sitemap.xml & robots.txt ----------

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...sitemap.map(({ path, alternates = [], lastmod }) =>
    [
      '  <url>',
      `    <loc>${esc(SITE + path)}</loc>`,
      lastmod ? `    <lastmod>${esc(lastmod)}</lastmod>` : '',
      ...alternates.map((a) => `    <xhtml:link rel="alternate" hreflang="${esc(a.lang)}" href="${esc(SITE + a.path)}" />`),
      '  </url>',
    ]
      .filter(Boolean)
      .join('\n')
  ),
  '</urlset>',
  '',
].join('\n');
writeFileSync(join(DIST, 'sitemap.xml'), xml);

writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

console.log(`prerender: ${sitemap.length} pages, sitemap.xml and robots.txt written`);
