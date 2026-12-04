// Generador estático de "Derecho & Criterio".
// Lee los artículos de _posts/ (los que crea el Panel Editor) y produce en _site/:
//   - index.html con los artículos ya incluidos (sin depender de la API de GitHub)
//   - una página propia por artículo en /articulos/<slug>/ (indexable y con vista previa al compartir)
//   - feed.xml (RSS), sitemap.xml, robots.txt y 404.html
import { readFile, writeFile, mkdir, readdir, cp, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_site');
const POSTS_DIR = path.join(ROOT, '_posts');

// Netlify define URL con el dominio principal del sitio durante el build.
const SITE_URL = (process.env.SITE_URL || process.env.URL || '').replace(/\/$/, '');
const SITE_NAME = 'Derecho & Criterio';
const AUTHOR = 'Socrates Wim Goessens Zapata';
const AUTHOR_CITE = 'Goessens Zapata, S. W.';
const TZ = 'America/Santo_Domingo';

const MATERIAS = {
  inmobiliario: 'Derecho Inmobiliario',
  civil: 'Derecho Civil',
  constitucional: 'Derecho Constitucional',
  laboral: 'Derecho Laboral',
  otros: 'Otras Materias'
};

// ---------- utilidades ----------
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normalize = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const abs = (p) => (SITE_URL ? SITE_URL + p : p);

function slugify(fileName) {
  return normalize(fileName.replace(/\.md$/i, '').replace(/^\d{4}-\d{2}-\d{2}-/, ''))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90)
    .replace(/-+$/, '') || 'articulo';
}

function decodeYamlValue(raw) {
  const v = raw.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

function parseFrontMatter(content) {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text.trim() };
  const data = {};
  const lines = m[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, val] = kv;
    if (/^[>|][-+]?$/.test(val.trim())) {
      const folded = val.trim().startsWith('>');
      const block = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1] === '')) block.push(lines[++i].replace(/^\s+/, ''));
      data[key] = block.join(folded ? ' ' : '\n').trim();
    } else {
      data[key] = decodeYamlValue(val);
    }
  }
  return { data, body: m[2].replace(/\u00a0/g, ' ').trim() };
}

function plainText(md) {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`#>|\\]/g, '')
    .replace(/^\s*-{3,}\s*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function excerpt(text, max = 220) {
  const t = text.replace(/^[-–—\s]+/, '');
  return t.length <= max ? t : t.slice(0, t.lastIndexOf(' ', max)) + '…';
}

function materiaOf(category) {
  const c = normalize(category);
  return Object.keys(MATERIAS).find((k) => k !== 'otros' && c.includes(k)) || 'otros';
}

const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }) : '');
const yearOf = (ms) => (ms ? new Date(ms).toLocaleDateString('es-ES', { year: 'numeric', timeZone: TZ }) : 's. f.');

async function exists(p) { try { await stat(p); return true; } catch { return false; } }

// ---------- artículos ----------
async function loadPosts() {
  const files = (await readdir(POSTS_DIR)).filter((f) => /\.md$/i.test(f));
  const used = new Set();
  const posts = [];
  for (const file of files) {
    const { data, body } = parseFrontMatter(await readFile(path.join(POSTS_DIR, file), 'utf8'));
    if (String(data.draft) === 'true') continue;
    let slug = slugify(file);
    for (let n = 2; used.has(slug); n++) slug = `${slugify(file)}-${n}`;
    used.add(slug);
    const text = plainText(body);
    const date = data.date ? new Date(data.date) : null;
    const summary = String(data.summary || '').trim();
    posts.push({
      slug,
      file: file.replace(/\.md$/i, ''),
      url: `/articulos/${slug}/`,
      title: String(data.title || slug).trim(),
      materia: materiaOf(data.category || ''),
      dateObj: date && !isNaN(date) ? date.getTime() : 0,
      summary: summary || excerpt(text),
      minutes: Math.max(1, Math.round((text ? text.split(' ').length : 0) / 200)),
      body,
      text
    });
  }
  return posts.sort((a, b) => b.dateObj - a.dateObj);
}

// ---------- plantillas ----------
const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@300;400;500;600;700&display=swap" rel="stylesheet">`;
const FAVICON = `<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='18' fill='%230f172a'/><text x='50' y='68' font-size='58' text-anchor='middle' font-family='Georgia,serif' fill='%23c5a059'>§</text></svg>">`;

const HEADER = `<header class="site-header">
        <div class="wrap header-inner">
            <a href="/" class="logo">Derecho <span>&amp;</span> Criterio</a>
            <a href="/#catalogo" class="back">&larr; Todos los artículos</a>
        </div>
    </header>`;

const FOOTER = `<footer class="site-footer">
        <div class="wrap">
            <p class="disclaimer">Los artículos publicados en este portal tienen fines exclusivamente académicos e informativos y no constituyen asesoría legal. Para la evaluación de un caso concreto, consulte a un profesional del derecho.</p>
            <p>&copy; ${new Date().getFullYear()} ${AUTHOR}. Todos los derechos reservados. · <a href="/feed.xml">RSS</a></p>
        </div>
    </footer>`;

function articlePage(post, posts) {
  const materia = MATERIAS[post.materia];
  const url = abs(post.url);
  const related = [
    ...posts.filter((p) => p !== post && p.materia === post.materia),
    ...posts.filter((p) => p !== post && p.materia !== post.materia)
  ].slice(0, 3);
  const iso = post.dateObj ? new Date(post.dateObj).toISOString() : '';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.summary,
    author: { '@type': 'Person', name: AUTHOR },
    publisher: { '@type': 'Person', name: AUTHOR },
    inLanguage: 'es',
    articleSection: materia,
    ...(iso && { datePublished: iso }),
    ...(SITE_URL && { mainEntityOfPage: url, url })
  };
  const shareText = encodeURIComponent(`${post.title} — ${SITE_NAME}`);
  const shareUrl = encodeURIComponent(url);

  return `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(post.title)} | ${SITE_NAME}</title>
    <meta name="description" content="${escapeHtml(post.summary)}">
    <meta name="author" content="${AUTHOR}">
    <meta name="theme-color" content="#0f172a">
    ${SITE_URL ? `<link rel="canonical" href="${url}">` : ''}
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="${SITE_NAME}">
    <meta property="og:title" content="${escapeHtml(post.title)}">
    <meta property="og:description" content="${escapeHtml(post.summary)}">
    ${SITE_URL ? `<meta property="og:url" content="${url}">` : ''}
    <meta property="og:locale" content="es_DO">
    ${iso ? `<meta property="article:published_time" content="${iso}">` : ''}
    <meta property="article:section" content="${materia}">
    <meta name="twitter:card" content="summary">
    <link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="/feed.xml">
    ${FAVICON}
    ${FONTS}
    <link rel="stylesheet" href="/assets/css/articulo.css">
    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
</head>
<body>
    <div class="progress" id="progress" aria-hidden="true"></div>
    ${HEADER}
    <main class="wrap article-wrap">
        <article>
            <header class="article-header">
                <p class="meta"><a class="tag" href="/#catalogo">${materia}</a> <span>${fmtDate(post.dateObj)}</span> <span>· ${post.minutes} min de lectura</span></p>
                <h1>${escapeHtml(post.title)}</h1>
                <p class="byline">Por <strong>${AUTHOR}</strong></p>
                <div class="share" aria-label="Compartir">
                    <a href="https://wa.me/?text=${shareText}%20${shareUrl}" target="_blank" rel="noopener">WhatsApp</a>
                    <a href="https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}" target="_blank" rel="noopener">LinkedIn</a>
                    <a href="https://x.com/intent/post?text=${shareText}&amp;url=${shareUrl}" target="_blank" rel="noopener">X</a>
                    <button type="button" data-copy>Copiar enlace</button>
                    <button type="button" data-print>Imprimir / PDF</button>
                </div>
            </header>
            <div class="prose">
${marked.parse(post.body)}
            </div>
            <aside class="cite">
                <strong>Cómo citar este artículo</strong>
                <p>${AUTHOR_CITE} (${yearOf(post.dateObj)}). <em>${escapeHtml(post.title.replace(/\.$/, ''))}</em>. ${SITE_NAME}.${SITE_URL ? ` ${url}` : ''}</p>
            </aside>
        </article>
        ${related.length ? `<section class="related">
            <h2>Otros artículos</h2>
            <div class="related-grid">
                ${related.map((p) => `<a class="related-card" href="${p.url}">
                    <span class="tag">${MATERIAS[p.materia]}</span>
                    <strong>${escapeHtml(p.title)}</strong>
                    <span class="date">${fmtDate(p.dateObj)} · ${p.minutes} min</span>
                </a>`).join('\n                ')}
            </div>
        </section>` : ''}
    </main>
    ${FOOTER}
    <div class="toast" id="toast" role="status" aria-live="polite"></div>
    <script>
        (function () {
            var bar = document.getElementById('progress');
            function upd() {
                var h = document.documentElement, max = h.scrollHeight - h.clientHeight;
                bar.style.width = (max > 0 ? h.scrollTop / max * 100 : 100) + '%';
            }
            addEventListener('scroll', upd, { passive: true }); upd();
            document.querySelectorAll('.prose a[href^="http"]').forEach(function (a) { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
            var toast = document.getElementById('toast');
            function show(m) { toast.textContent = m; toast.classList.add('show'); setTimeout(function () { toast.classList.remove('show'); }, 2200); }
            document.querySelector('[data-print]').addEventListener('click', function () { print(); });
            document.querySelector('[data-copy]').addEventListener('click', function () {
                var u = location.href.split('#')[0];
                if (navigator.share) { navigator.share({ title: document.title, url: u }).catch(function () {}); return; }
                navigator.clipboard.writeText(u).then(function () { show('Enlace copiado al portapapeles'); }, function () { prompt('Copie el enlace:', u); });
            });
        })();
    </script>
</body>
</html>
`;
}

function notFoundPage() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Página no encontrada | ${SITE_NAME}</title>
    <meta name="robots" content="noindex">
    ${FAVICON}
    ${FONTS}
    <link rel="stylesheet" href="/assets/css/articulo.css">
</head>
<body>
    ${HEADER}
    <main class="wrap article-wrap notfound">
        <p class="tag">Error 404</p>
        <h1>Página no encontrada</h1>
        <p>El contenido que busca no existe o fue trasladado.</p>
        <p><a class="btn" href="/#catalogo">Ver el catálogo de artículos</a></p>
    </main>
    ${FOOTER}
</body>
</html>
`;
}

function rss(posts) {
  const items = posts.map((p) => `    <item>
      <title>${escapeHtml(p.title)}</title>
      <link>${abs(p.url)}</link>
      <guid isPermaLink="${SITE_URL ? 'true' : 'false'}">${abs(p.url)}</guid>
      ${p.dateObj ? `<pubDate>${new Date(p.dateObj).toUTCString()}</pubDate>` : ''}
      <category>${MATERIAS[p.materia]}</category>
      <description>${escapeHtml(p.summary)}</description>
    </item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${SITE_NAME}</title>
    <link>${abs('/')}</link>
    <description>Análisis y doctrina jurídica por ${AUTHOR}</description>
    <language>es</language>
${items}
  </channel>
</rss>
`;
}

function sitemap(posts) {
  const urls = [{ loc: abs('/'), lastmod: posts[0]?.dateObj }, ...posts.map((p) => ({ loc: abs(p.url), lastmod: p.dateObj }))];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
}

function buildIndex(html, posts) {
  // Datos de los artículos incrustados: la portada ya no necesita consultar la API de GitHub.
  const json = JSON.stringify(posts).replace(/</g, '\\u003c');
  const noscript = `<noscript><ul class="noscript-list">${posts.map((p) => `<li><a href="${p.url}">${escapeHtml(p.title)}</a></li>`).join('')}</ul></noscript>`;
  let out = html
    .replace('<div id="sections"></div>', `<div id="sections"></div>\n        ${noscript}`)
    .replace('<script>\n        const REPO', `<script id="posts-data" type="application/json">${json}</script>\n    <script>\n        const REPO`);
  const head = [
    '<link rel="alternate" type="application/rss+xml" title="Derecho &amp; Criterio" href="/feed.xml">',
    SITE_URL && `<link rel="canonical" href="${SITE_URL}/">`,
    SITE_URL && `<meta property="og:url" content="${SITE_URL}/">`
  ].filter(Boolean).join('\n    ');
  out = out.replace('</head>', `    ${head}\n</head>`);
  if (!out.includes('id="posts-data"')) throw new Error('No se pudo incrustar los artículos en index.html');
  return out;
}

// ---------- build ----------
async function main() {
  const posts = await loadPosts();
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  for (const item of ['admin', 'assets', '_redirects']) {
    if (await exists(path.join(ROOT, item))) await cp(path.join(ROOT, item), path.join(OUT, item), { recursive: true });
  }

  const index = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  await writeFile(path.join(OUT, 'index.html'), buildIndex(index, posts));

  for (const post of posts) {
    const dir = path.join(OUT, 'articulos', post.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), articlePage(post, posts));
  }

  await writeFile(path.join(OUT, '404.html'), notFoundPage());
  await writeFile(path.join(OUT, 'feed.xml'), rss(posts));
  await writeFile(path.join(OUT, 'robots.txt'), `User-agent: *\nDisallow: /admin/\n${SITE_URL ? `Sitemap: ${SITE_URL}/sitemap.xml\n` : ''}`);
  if (SITE_URL) await writeFile(path.join(OUT, 'sitemap.xml'), sitemap(posts));

  console.log(`✔ ${posts.length} artículo(s) generados en _site/${SITE_URL ? ` para ${SITE_URL}` : ' (sin SITE_URL: se omite sitemap.xml)'}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
