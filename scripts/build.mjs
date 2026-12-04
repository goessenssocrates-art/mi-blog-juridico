// Generador estático de "Derecho & Criterio".
// Lee los artículos de _posts/ (los que crea el Panel Editor) y produce en _site/:
//   - index.html con los artículos ya incluidos (sin depender de la API de GitHub)
//   - una página propia por artículo en /articulos/<slug>/ (indexable y con vista previa al compartir)
//   - feed.xml (RSS), sitemap.xml, robots.txt y 404.html
import { readFile, writeFile, mkdir, readdir, cp, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';
import markedFootnote from 'marked-footnote';
import YAML from 'yaml';

marked.use({ gfm: true });
marked.use(markedFootnote({ description: 'Notas', backRefLabel: 'Volver a la referencia {0}' }));

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '_site');
const POSTS_DIR = path.join(ROOT, '_posts');
const SEMBLANZA_FILE = path.join(ROOT, '_data', 'semblanza.yml');
const NEWSLETTER_FILE = path.join(ROOT, '_data', 'newsletter.yml');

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
const MATERIAS_INFO = {
  inmobiliario: { sub: 'Registro, deslindes y regularización', desc: 'Sistema Torrens, registro inmobiliario, saneamiento y litis sobre derechos registrados.', icon: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>' },
  civil: { sub: 'Contratos y obligaciones', desc: 'Obligaciones, contratos, responsabilidad civil y procedimiento civil.', icon: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4"/><path d="M10 12h6M10 16h6"/>' },
  constitucional: { sub: 'Garantías y jurisprudencia', desc: 'Derechos fundamentales, garantías constitucionales y precedentes del Tribunal Constitucional.', icon: '<path d="M3 21h18"/><path d="M4 9h16"/><path d="M12 3 4 9h16z"/><path d="M6 9v9M10 9v9M14 9v9M18 9v9"/><path d="M4 18h16"/>' },
  laboral: { sub: 'Normativa y procedimientos', desc: 'Relaciones de trabajo, derechos del trabajador y proceso laboral.', icon: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/>' },
  otros: { sub: 'Administrativo, tributario y misceláneos', desc: 'Derecho administrativo y su procedimiento, tributario y otras ramas.', icon: '<path d="M12 3v18"/><path d="M5 21h14"/><path d="M4 7h16"/><path d="m4 7-2.5 6a3 3 0 0 0 5 0z"/><path d="m20 7-2.5 6a3 3 0 0 0 5 0z"/>' }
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

// El editor visual puede escapar las referencias de notas al pie ([^1] → \[^1])
function fixFootnotes(md) {
  return md.replace(/\\\[\^([^\]\\\s]+)\\?\]/g, '[^$1]').replace(/\[\\\^/g, '[^');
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
    const imagen = String(data.imagen || '').trim();
    posts.push({
      imagen,
      alineacion: data.alineacion === 'izquierda' ? 'izquierda' : 'justificado',
      slug,
      file: file.replace(/\.md$/i, ''),
      url: `/articulos/${slug}/`,
      title: String(data.title || slug).trim(),
      materia: materiaOf(data.category || ''),
      dateObj: date && !isNaN(date) ? date.getTime() : 0,
      summary: summary || excerpt(text),
      minutes: Math.max(1, Math.round((text ? text.split(' ').length : 0) / 200)),
      body: fixFootnotes(body),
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
            <nav class="header-links" aria-label="Principal">
                <a href="/#articulos">Artículos</a>
                <a href="/#semblanza">Semblanza</a>
                <a href="/#contacto">Contacto</a>
            </nav>
        </div>
    </header>`;

const FOOTER = `<footer class="site-footer">
        <div class="wrap">
            <p class="disclaimer">Los artículos publicados en este portal tienen fines exclusivamente académicos e informativos y no constituyen asesoría legal. Para la evaluación de un caso concreto, consulte a un profesional del derecho.</p>
            <p>&copy; ${new Date().getFullYear()} ${AUTHOR}. Todos los derechos reservados. · <a href="https://www.instagram.com/socratesgoessens/" target="_blank" rel="noopener">Instagram</a> · <a href="/feed.xml">RSS</a></p>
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
    ...(post.imagen && { image: abs(post.imagen) }),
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
    <meta name="twitter:card" content="${post.imagen ? 'summary_large_image' : 'summary'}">
    <link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="/feed.xml">
    ${FAVICON}
    ${FONTS}
    <link rel="stylesheet" href="/assets/css/articulo.css">
    <link rel="stylesheet" href="/assets/css/contenido.css">
    ${post.imagen ? `<meta property="og:image" content="${abs(post.imagen)}">` : ''}
    <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
</head>
<body>
    <div class="progress" id="progress" aria-hidden="true"></div>
    ${HEADER}
    <main class="wrap article-wrap">
        <article>
            <header class="article-header">
                <p class="meta"><a class="tag" href="/#materia-${post.materia}">${materia}</a> <span>${fmtDate(post.dateObj)}</span> <span>· ${post.minutes} min de lectura</span></p>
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
            ${post.imagen ? `<figure class="cover"><img src="${escapeHtml(post.imagen)}" alt=""></figure>` : ''}
            <div class="prose${post.alineacion === 'izquierda' ? ' alinear-izquierda' : ''}">
${marked.parse(post.body)}
            </div>
            <aside class="cite">
                <strong>Cómo citar este artículo</strong>
                <p>${AUTHOR_CITE} (${yearOf(post.dateObj)}). <em>${escapeHtml(post.title.replace(/\.$/, ''))}</em>. ${SITE_NAME}.${SITE_URL ? ` ${url}` : ''}</p>
            </aside>
        </article>
        ${newsletterHtml(NL, { variant: 'articulo' })}
        ${related.length ? `<section class="related">
            <h2>Otros artículos</h2>
            <div class="related-grid">
                ${related.map((p) => `<a class="related-card" href="${p.url}">
                    ${p.imagen ? `<img src="${escapeHtml(p.imagen)}" alt="" loading="lazy">` : ''}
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
        <p><a class="btn" href="/#articulos">Ver el catálogo de artículos</a></p>
    </main>
    ${FOOTER}
</body>
</html>
`;
}

function rss(posts) {
  const cdata = (html) => `<![CDATA[${html.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>`;
  const items = posts.slice(0, 30).map((p) => {
    const link = abs(p.url);
    const img = p.imagen ? abs(p.imagen) : '';
    const content = `${img ? `<p><img src="${escapeHtml(img)}" alt="" style="max-width:100%;height:auto"></p>` : ''}
<p><strong>${escapeHtml(MATERIAS[p.materia])}</strong> · ${fmtDate(p.dateObj)} · ${p.minutes} min de lectura</p>
<p>${escapeHtml(p.summary)}</p>
<p><a href="${escapeHtml(link)}">Leer el artículo completo →</a></p>`;
    return `    <item>
      <title>${escapeHtml(p.title)}</title>
      <link>${link}</link>
      <guid isPermaLink="${SITE_URL ? 'true' : 'false'}">${link}</guid>
      ${p.dateObj ? `<pubDate>${new Date(p.dateObj).toUTCString()}</pubDate>` : ''}
      <dc:creator>${escapeHtml(AUTHOR)}</dc:creator>
      <category>${MATERIAS[p.materia]}</category>
      <description>${escapeHtml(p.summary)}</description>
      <content:encoded>${cdata(content)}</content:encoded>
      ${img ? `<media:content url="${escapeHtml(img)}" medium="image"/>` : ''}
    </item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeHtml(SITE_NAME)}</title>
    <link>${abs('/')}</link>
    ${SITE_URL ? `<atom:link href="${abs('/feed.xml')}" rel="self" type="application/rss+xml"/>` : ''}
    <description>Análisis y doctrina jurídica por ${AUTHOR}</description>
    <language>es</language>
    ${posts[0]?.dateObj ? `<lastBuildDate>${new Date(posts[0].dateObj).toUTCString()}</lastBuildDate>` : ''}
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

async function loadNewsletter() {
  const d = { form_action: '', titulo: 'Reciba los nuevos artículos en su correo', texto: '', boton: 'Suscribirme' };
  if (await exists(NEWSLETTER_FILE)) Object.assign(d, YAML.parse(await readFile(NEWSLETTER_FILE, 'utf8')) || {});
  d.form_action = String(d.form_action || '').trim();
  // Solo direcciones https (evita formularios rotos o inseguros)
  if (d.form_action && !/^https:\/\/[^\s"'<>]+$/.test(d.form_action)) {
    console.warn('⚠ La dirección del formulario de newsletter no es válida (debe empezar por https://); se omite.');
    d.form_action = '';
  }
  return d;
}

const MAIL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';

function newsletterHtml(nl, { variant = 'home' } = {}) {
  if (!nl.form_action) return '';
  const id = `nl-email-${variant}`;
  return `<aside class="newsletter newsletter-${variant}" aria-labelledby="${id}-t">
            <div class="newsletter-icon">${MAIL_ICON}</div>
            <div class="newsletter-copy">
                <h2 id="${id}-t">${escapeHtml(nl.titulo)}</h2>
                ${nl.texto ? `<p>${escapeHtml(nl.texto)}</p>` : ''}
            </div>
            <form class="newsletter-form" action="${escapeHtml(nl.form_action)}" method="post" target="_blank" rel="noopener">
                <label class="visually-hidden" for="${id}">Correo electrónico</label>
                <input id="${id}" type="email" name="email" placeholder="su.correo@ejemplo.com" required autocomplete="email">
                <button type="submit">${escapeHtml(nl.boton || 'Suscribirme')}</button>
            </form>
            <p class="newsletter-powered">Servicio de suscripción ofrecido por <a href="https://follow.it" target="_blank" rel="noopener">follow.it</a></p>
        </aside>`;
}

async function loadSemblanza() {
  const defaults = { nombre: AUTHOR, cargo: '', foto: '', texto: '', formacion: [], idiomas: [], experiencia: '' };
  if (!(await exists(SEMBLANZA_FILE))) return defaults;
  const data = { ...defaults, ...(YAML.parse(await readFile(SEMBLANZA_FILE, 'utf8')) || {}) };
  // Si la foto indicada todavía no se ha subido, se usa el monograma.
  if (data.foto && data.foto.startsWith('/') && !(await exists(path.join(ROOT, data.foto)))) {
    console.warn(`⚠ La foto ${data.foto} no existe todavía; se muestra el monograma.`);
    data.foto = '';
  }
  return data;
}

const initials = (name) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).filter((c, i, a) => i === 0 || i === a.length - 2).join('').toUpperCase() || 'SG';

function portraitHtml(sem, { badge = true } = {}) {
  const img = sem.foto
    ? `<img src="${escapeHtml(sem.foto)}" alt="Fotografía de ${escapeHtml(sem.nombre)}" ${badge ? 'fetchpriority="high"' : 'loading="lazy"'}>`
    : `<div class="portrait-monogram" aria-hidden="true">${escapeHtml(initials(sem.nombre))}</div>`;
  return img;
}

function heroPhoto(sem) {
  return `<div class="portrait">
                <div class="portrait-frame">${portraitHtml(sem)}</div>
                <div class="portrait-badge">
                    <strong>${escapeHtml(sem.nombre)}</strong>
                    ${sem.experiencia ? `<span>${escapeHtml(sem.experiencia)}</span>` : sem.cargo ? `<span>${escapeHtml(sem.cargo)}</span>` : ''}
                </div>
            </div>`;
}

const ICON = {
  formacion: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/></svg>',
  idiomas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"/></svg>',
  experiencia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 3v18M5 21h14M4 7h16"/><path d="m4 7-2.5 6a3 3 0 0 0 5 0zM20 7l-2.5 6a3 3 0 0 0 5 0z"/></svg>'
};

function semblanzaHtml(sem) {
  const list = (a) => (Array.isArray(a) ? a : []).map((x) => String(typeof x === 'object' && x ? x.item ?? '' : x).trim()).filter(Boolean);
  const formacion = list(sem.formacion);
  const idiomas = list(sem.idiomas);
  return `<div class="semblanza-grid">
                <figure class="semblanza-photo reveal">
                    <div class="portrait-frame">${portraitHtml(sem, { badge: false })}</div>
                    <figcaption><strong>${escapeHtml(sem.nombre)}</strong>${sem.cargo ? `<span>${escapeHtml(sem.cargo)}</span>` : ''}</figcaption>
                </figure>
                <div class="reveal">
                    <div class="semblanza-text">${marked.parse(String(sem.texto || ''))}</div>
                    <div class="semblanza-facts">
                        ${formacion.length ? `<div class="fact"><h3>${ICON.formacion}Formación</h3><ul>${formacion.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></div>` : ''}
                        ${idiomas.length ? `<div class="fact"><h3>${ICON.idiomas}Idiomas</h3><div class="chips">${idiomas.map((i) => `<span>${escapeHtml(i)}</span>`).join('')}</div></div>` : ''}
                        ${sem.experiencia ? `<div class="fact"><h3>${ICON.experiencia}Experiencia</h3><p>${escapeHtml(sem.experiencia)}</p></div>` : ''}
                    </div>
                </div>
            </div>`;
}

function areasHtml(posts) {
  return Object.keys(MATERIAS).map((id) => {
    const n = posts.filter((p) => p.materia === id).length;
    return `<a class="area-tile" href="#materia-${id}">
                    <span class="area-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MATERIAS_INFO[id].icon}</svg></span>
                    <h3>${MATERIAS[id]}</h3>
                    <p>${MATERIAS_INFO[id].desc}</p>
                    <span class="area-count">${n ? `${n} ${n === 1 ? 'artículo' : 'artículos'}` : 'Próximamente'}</span>
                </a>`;
  }).join('\n                ');
}

function cardHtml(p) {
  return `<a class="article-card" href="${p.url}" data-slug="${escapeHtml(p.slug)}">
                            ${p.imagen ? `<div class="card-cover"><img src="${escapeHtml(p.imagen)}" alt="" loading="lazy"></div>` : ''}
                            <div class="card-body">
                                <div class="card-header"><span>${fmtDate(p.dateObj)}</span><span>${p.minutes} min de lectura</span></div>
                                <h3 class="card-title">${escapeHtml(p.title)}</h3>
                                <p class="card-summary">${escapeHtml(p.summary)}</p>
                                <span class="read-more">Leer análisis completo &rarr;</span>
                            </div>
                        </a>`;
}

function seccionesHtml(posts) {
  return Object.keys(MATERIAS).map((id, i) => {
    const list = posts.filter((p) => p.materia === id);
    return `<section class="materia-section reveal" id="materia-${id}" aria-labelledby="h-${id}">
                    <div class="materia-head">
                        <div><span class="num">${String(i + 1).padStart(2, '0')}</span><h2 id="h-${id}">${MATERIAS[id]}</h2></div>
                        <span class="sub">${MATERIAS_INFO[id].sub}</span>
                    </div>
                    <div class="articles-grid">
                        ${list.length ? list.map(cardHtml).join('\n                        ') : '<p class="empty-msg">Próximamente nuevas publicaciones en esta sección.</p>'}
                    </div>
                </section>`;
  }).join('\n                ');
}

function buildIndex(html, posts, sem) {
  const search = { posts: posts.map((p) => ({ slug: p.slug, file: p.file, url: p.url, title: p.title, summary: p.summary, text: p.text })) };
  const ogImage = sem.foto || posts.find((p) => p.imagen)?.imagen;
  const head = [
    '<link rel="alternate" type="application/rss+xml" title="Derecho &amp; Criterio" href="/feed.xml">',
    SITE_URL && `<link rel="canonical" href="${SITE_URL}/">`,
    SITE_URL && `<meta property="og:url" content="${SITE_URL}/">`,
    ogImage && `<meta property="og:image" content="${abs(ogImage)}">`,
    sem.foto && `<link rel="preload" as="image" href="${escapeHtml(sem.foto)}">`
  ].filter(Boolean).join('\n    ');
  const parts = {
    '<!--HEAD_EXTRA-->': head,
    '<!--HERO_FOTO-->': heroPhoto(sem),
    '<!--AREAS-->': areasHtml(posts),
    '<!--SECCIONES-->': seccionesHtml(posts),
    '<!--SEMBLANZA-->': semblanzaHtml(sem),
    '<!--NEWSLETTER-->': NL.form_action ? `<div class="wrap newsletter-wrap">${newsletterHtml(NL, { variant: 'home' })}</div>` : '',
    '<!--BUSQUEDA-->': JSON.stringify(search).replace(/</g, '\\u003c')
  };
  let out = html;
  for (const [marker, value] of Object.entries(parts)) {
    if (!out.includes(marker)) throw new Error(`Falta el marcador ${marker} en index.html`);
    out = out.replace(marker, () => value);
  }
  return out.replace(/<!--NOMBRE-->[\s\S]*?<!--\/NOMBRE-->/, () => escapeHtml(sem.nombre));
}

// ---------- build ----------
let NL = { form_action: '' };
async function main() {
  const posts = await loadPosts();
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  for (const item of ['admin', 'assets', '_redirects']) {
    if (await exists(path.join(ROOT, item))) await cp(path.join(ROOT, item), path.join(OUT, item), { recursive: true });
  }

  NL = await loadNewsletter();
  const sem = await loadSemblanza();
  const index = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  await writeFile(path.join(OUT, 'index.html'), buildIndex(index, posts, sem));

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
