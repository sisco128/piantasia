// Pre-rendering: after `vite build`, write one ready-made HTML file per page.
//
// Why: the site is a React SPA, so the HTML Vercel sends is an empty
// <div id="root">. Google runs JavaScript, but ChatGPT, Perplexity, Claude and
// most other crawlers don't: they saw no text at all. Each page now arrives
// with its text already in the HTML, plus its own title, description,
// canonical URL, language links and structured data (JSON-LD). In the browser
// nothing changes: main.tsx renders the app over it as before.
//
// Runs automatically at the end of every `vite build` (plugin in
// vite.config.ts), so new articles and products are picked up with no extra
// step. Output, inside dist/:
//   index.html               home page
//   blog.html, blog/<id>.html, product/<id>.html, privacy.html, ...
//                            served at /blog, /blog/<id>, ... (cleanUrls in vercel.json)
//   spa.html                 the plain app shell, for every other URL
//   sitemap.xml              every page above, for search engines

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SITE = 'https://piantasia.eu';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const SSR_OUT = path.join(ROOT, 'node_modules', '.prerender');

const HOME_TITLE = 'Piantasia | Tobacco-Free Herbal Blends — Rethink the gesture';
const BLOG_TITLE = 'Journal — Rituals, Botanicals and Harm Reduction | Piantasia';
const BLOG_DESCRIPTION =
  'Notes on rituals, botanicals and slow moments: guides and personal stories about tobacco-free, nicotine-free herbal blends, in English, German, Italian and French.';

// Same titles the pages set in the browser (useDocumentTitle).
const LEGAL_PAGES = [
  ['/privacy', 'Privacy Policy | Piantasia'],
  ['/cookie-policy', 'Cookie Policy | Piantasia'],
  ['/return-policy', 'Return Policy | Piantasia'],
  ['/shipping-policy', 'Shipping Policy | Piantasia'],
  ['/terms-and-conditions', 'Terms and Conditions | Piantasia'],
  ['/legal-notice', 'Legal Notice | Piantasia'],
];

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// JSON-LD lives in a <script>, so only "</" needs neutralising.
const jsonLd = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/<\//g, '<\\/')}</script>`;

const absolute = (url) => (url ? new URL(url, SITE).href : undefined);

/** First sentences of `text`, cut on a word boundary to fit a meta description. */
function summarise(text, max = 160) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${SITE}/#organization`,
  name: 'Piantasia',
  url: `${SITE}/`,
  logo: `${SITE}/logo-piantasia.png`,
  email: 'hello@piantasia.eu',
  sameAs: ['https://www.instagram.com/piantasia.eu/'],
};

export async function prerender({ build }) {
  // 1. Build a Node version of the app that can render a URL to HTML.
  process.env.PIANTASIA_PRERENDER_INNER = '1';
  try {
    await build({
      configFile: path.join(ROOT, 'vite.config.ts'),
      logLevel: 'warn',
      build: {
        ssr: path.join(ROOT, 'src/entry-server.tsx'),
        outDir: SSR_OUT,
        emptyOutDir: true,
        copyPublicDir: false,
      },
    });
  } finally {
    delete process.env.PIANTASIA_PRERENDER_INNER;
  }
  const app = await import(
    `${pathToFileURL(path.join(SSR_OUT, 'entry-server.js')).href}?t=${Date.now()}`
  );

  // 2. The app shell from the browser build is the template for every page.
  const template = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  if (!template.includes('<div id="root"></div>')) {
    throw new Error('prerender: <div id="root"></div> not found in dist/index.html');
  }
  fs.writeFileSync(path.join(DIST, 'spa.html'), template);

  const pages = [];

  pages.push({
    url: '/',
    file: 'index.html',
    title: HOME_TITLE,
    jsonLd: [
      { '@context': 'https://schema.org', ...ORGANIZATION },
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Piantasia',
        url: `${SITE}/`,
        publisher: { '@id': ORGANIZATION['@id'] },
      },
    ],
  });

  // Shipping and returns, shared by every product offer. Rates come from
  // src/data/shipping.ts (grouped by price); the return terms mirror the
  // Return Policy page: 14 days, by mail, return shipping paid by the customer.
  const shippingCountries = app.SHIPPING_COUNTRIES.map((c) => c.code);
  const byRate = new Map();
  for (const c of app.SHIPPING_COUNTRIES) {
    byRate.set(c.amountCents, [...(byRate.get(c.amountCents) ?? []), c.code]);
  }
  // Mirrors the Shipping Policy page: shipped within 2–5 working days,
  // delivered within 5 working days of dispatch.
  const deliveryTime = {
    '@type': 'ShippingDeliveryTime',
    handlingTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 5, unitCode: 'DAY' },
    transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 5, unitCode: 'DAY' },
    businessDays: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(
        (d) => `https://schema.org/${d}`
      ),
    },
  };
  const shippingDetails = [...byRate].map(([cents, codes]) => ({
    '@type': 'OfferShippingDetails',
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: (cents / 100).toFixed(2),
      currency: 'EUR',
    },
    shippingDestination: codes.map((code) => ({
      '@type': 'DefinedRegion',
      addressCountry: code,
    })),
    deliveryTime,
  }));
  const returnPolicy = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: shippingCountries,
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 14,
    returnMethod: 'https://schema.org/ReturnByMail',
    returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
    merchantReturnLink: `${SITE}/return-policy`,
  };

  for (const product of app.products) {
    const description = summarise(
      [product.descriptor || product.tagline, product.description?.split('\n\n')[0]]
        .filter(Boolean)
        .join(' ')
    );
    const price = String(product.price).replace(/[^\d.,]/g, '').replace(',', '.');
    pages.push({
      url: `/product/${product.id}`,
      file: `product/${product.id}.html`,
      title: `${product.name} — Tobacco-Free Herbal Blend | Piantasia`,
      description,
      image: product.images?.[0],
      ogType: 'product',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: `Piantasia ${product.name}`,
          description,
          image: (product.images ?? []).map(absolute),
          url: `${SITE}/product/${product.id}`,
          sku: product.id,
          brand: { '@type': 'Brand', name: 'Piantasia' },
          ...(product.ingredients?.length && {
            material: product.ingredients.join(', '),
          }),
          offers: {
            '@type': 'Offer',
            url: `${SITE}/product/${product.id}`,
            priceCurrency: 'EUR',
            price,
            availability: 'https://schema.org/InStock',
            seller: { '@id': ORGANIZATION['@id'] },
            shippingDetails,
            hasMerchantReturnPolicy: returnPolicy,
          },
        },
      ],
    });
  }

  pages.push({
    url: '/blog',
    file: 'blog.html',
    title: BLOG_TITLE,
    description: BLOG_DESCRIPTION,
  });

  for (const article of app.articles) {
    const versions = app.translationsOf(article);
    const alternates =
      versions.length > 1
        ? [
            ...versions.map((v) => [v.language, `/blog/${v.id}`]),
            ...versions
              .filter((v) => v.language === app.DEFAULT_LANGUAGE)
              .map((v) => ['x-default', `/blog/${v.id}`]),
          ]
        : [];
    const description = article.metaDescription || summarise(article.excerpt);
    pages.push({
      url: `/blog/${article.id}`,
      file: `blog/${article.id}.html`,
      lang: article.language || app.DEFAULT_LANGUAGE,
      title: article.seoTitle ?? `${article.title} | Piantasia`,
      description,
      image: article.cover,
      ogType: 'article',
      alternates,
      lastmod: article.publishedAt,
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: article.title,
          description,
          inLanguage: article.language || app.DEFAULT_LANGUAGE,
          datePublished: article.publishedAt,
          ...(article.cover && { image: absolute(article.cover) }),
          ...(article.author && { author: { '@type': 'Person', name: article.author } }),
          ...(article.tags?.length && { keywords: article.tags.join(', ') }),
          publisher: { '@id': ORGANIZATION['@id'] },
          mainEntityOfPage: `${SITE}/blog/${article.id}`,
        },
      ],
    });
  }

  for (const [url, title] of LEGAL_PAGES) {
    pages.push({ url, file: `${url.slice(1)}.html`, title });
  }

  // 3. Render each page into its own copy of the template.
  for (const page of pages) {
    const body = app.render(page.url);
    if (!body || body.length < 200) {
      throw new Error(`prerender: ${page.url} rendered almost nothing`);
    }
    const html = fillTemplate(template, page, body);
    const target = path.join(DIST, page.file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, html);
  }

  // 4. Sitemap, regenerated on every build so it never goes stale.
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map((p) =>
      [
        '  <url>',
        `    <loc>${SITE}${p.url === '/' ? '/' : p.url}</loc>`,
        p.lastmod ? `    <lastmod>${p.lastmod.slice(0, 10)}</lastmod>` : null,
        '  </url>',
      ]
        .filter(Boolean)
        .join('\n')
    ),
    '</urlset>',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap);

  fs.rmSync(SSR_OUT, { recursive: true, force: true });
  console.log(`prerender: ${pages.length} pages + sitemap.xml written to dist/`);
}

function fillTemplate(template, page, body) {
  const url = `${SITE}${page.url === '/' ? '/' : page.url}`;
  let html = template;

  html = html.replace('<html lang="en">', `<html lang="${escapeHtml(page.lang ?? 'en')}">`);
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(page.title)}</title>`);
  if (page.description) {
    html = html.replace(
      /<meta name="description" content="[^"]*" \/>/,
      `<meta name="description" content="${escapeHtml(page.description)}" />`
    );
    html = html.replace(
      /<meta property="og:description" content="[^"]*" \/>/,
      `<meta property="og:description" content="${escapeHtml(page.description)}" />`
    );
  }
  html = html.replace(
    /<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${escapeHtml(page.title)}" />`
  );
  if (page.ogType) {
    html = html.replace(
      '<meta property="og:type" content="website" />',
      `<meta property="og:type" content="${page.ogType}" />`
    );
  }

  const head = [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:site_name" content="Piantasia" />`,
    `<meta property="og:image" content="${absolute(page.image ?? '/logo-piantasia.png')}" />`,
    ...(page.alternates ?? []).map(
      ([lang, href]) => `<link rel="alternate" hreflang="${lang}" href="${SITE}${href}" />`
    ),
    ...(page.jsonLd ?? []).map(jsonLd),
  ];
  html = html.replace('</head>', `    ${head.join('\n    ')}\n  </head>`);

  return html.replace('<div id="root"></div>', `<div id="root">${body}</div>`);
}
