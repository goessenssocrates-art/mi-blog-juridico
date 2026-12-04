/* Bloques adicionales del editor de artículos (Decap CMS).
   Aparecen en el botón «+» de la barra del editor. Cada bloque se guarda como HTML
   sencillo dentro del Markdown, y el sitio lo muestra con /assets/css/contenido.css. */
(function () {
  if (!window.CMS) return;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function unesc(s) {
    return String(s == null ? '' : s)
      .replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  }
  function oneLine(s) { return String(s || '').replace(/\r?\n/g, ' ').trim(); }

  // ---------- Imagen con pie de foto, alineación y tamaño ----------
  CMS.registerEditorComponent({
    id: 'imagen',
    label: 'Imagen',
    fields: [
      { name: 'src', label: 'Imagen', widget: 'image', media_library: { allow_multiple: false } },
      { name: 'alt', label: 'Descripción de la imagen (para accesibilidad y buscadores)', widget: 'string', required: false },
      { name: 'pie', label: 'Pie de foto / fuente', widget: 'string', required: false },
      {
        name: 'alineacion', label: 'Posición', widget: 'select', default: 'centro',
        options: [
          { label: 'Centrada', value: 'centro' },
          { label: 'A la izquierda (texto alrededor)', value: 'izquierda' },
          { label: 'A la derecha (texto alrededor)', value: 'derecha' }
        ]
      },
      {
        name: 'ancho', label: 'Tamaño', widget: 'select', default: '100',
        options: [
          { label: 'Ancho completo', value: '100' },
          { label: 'Grande (75 %)', value: '75' },
          { label: 'Mediana (50 %)', value: '50' },
          { label: 'Pequeña (33 %)', value: '33' }
        ]
      }
    ],
    pattern: /^<figure class="imagen imagen-(\w+) ancho-(\d+)"><img src="([^"]*)" alt="([^"]*)" loading="lazy">(?:<figcaption>([\s\S]*?)<\/figcaption>)?<\/figure>$/m,
    fromBlock: function (m) {
      return { alineacion: m[1], ancho: m[2], src: unesc(m[3]), alt: unesc(m[4]), pie: unesc(m[5] || '') };
    },
    toBlock: function (d) {
      var pie = oneLine(d.pie);
      return '<figure class="imagen imagen-' + (d.alineacion || 'centro') + ' ancho-' + (d.ancho || '100') + '">' +
        '<img src="' + esc(d.src) + '" alt="' + esc(oneLine(d.alt)) + '" loading="lazy">' +
        (pie ? '<figcaption>' + esc(pie) + '</figcaption>' : '') + '</figure>';
    },
    toPreview: function (d, getAsset, fields) {
      var src = d.src || '';
      try {
        var field = fields && fields.find && fields.find(function (f) { return f.get('widget') === 'image'; });
        var asset = getAsset && getAsset(d.src, field);
        if (asset) src = String(asset);
      } catch (e) {}
      var pie = oneLine(d.pie);
      return '<figure class="imagen imagen-' + (d.alineacion || 'centro') + ' ancho-' + (d.ancho || '100') + '">' +
        '<img src="' + esc(src) + '" alt="' + esc(d.alt) + '">' + (pie ? '<figcaption>' + esc(pie) + '</figcaption>' : '') + '</figure>';
    }
  });

  // ---------- Texto con alineación (justificado, centrado, derecha) ----------
  CMS.registerEditorComponent({
    id: 'alinear',
    label: 'Texto alineado',
    fields: [
      {
        name: 'alineacion', label: 'Alineación', widget: 'select', default: 'centro',
        options: [
          { label: 'Justificado', value: 'justificar' },
          { label: 'Centrado', value: 'centro' },
          { label: 'A la derecha', value: 'derecha' },
          { label: 'A la izquierda', value: 'izquierda' }
        ]
      },
      { name: 'contenido', label: 'Texto', widget: 'markdown', buttons: ['bold', 'italic', 'link'], editor_components: [] }
    ],
    pattern: /^<div class="alinear-(\w+)">\n\n([\s\S]*?)\n\n<\/div>$/m,
    fromBlock: function (m) { return { alineacion: m[1], contenido: m[2] }; },
    toBlock: function (d) { return '<div class="alinear-' + (d.alineacion || 'centro') + '">\n\n' + (d.contenido || '').trim() + '\n\n</div>'; },
    toPreview: function (d) { return '<div class="alinear-' + (d.alineacion || 'centro') + '"><p>' + esc(d.contenido).replace(/\n/g, '<br>') + '</p></div>'; }
  });

  // ---------- Recuadro (nota, artículo de ley, jurisprudencia, importante) ----------
  CMS.registerEditorComponent({
    id: 'recuadro',
    label: 'Recuadro / Nota',
    fields: [
      {
        name: 'tipo', label: 'Tipo', widget: 'select', default: 'nota',
        options: [
          { label: 'Nota', value: 'nota' },
          { label: 'Texto de ley / artículo', value: 'ley' },
          { label: 'Jurisprudencia', value: 'jurisprudencia' },
          { label: 'Importante', value: 'importante' }
        ]
      },
      { name: 'titulo', label: 'Título (ej. «Art. 90, Ley 108-05»)', widget: 'string', required: false },
      { name: 'contenido', label: 'Contenido', widget: 'markdown', buttons: ['bold', 'italic', 'link', 'bulleted-list', 'numbered-list'], editor_components: [] }
    ],
    pattern: /^<div class="recuadro recuadro-(\w+)">\n<p class="recuadro-titulo">([^\n]*?)<\/p>\n\n([\s\S]*?)\n\n<\/div>$/m,
    fromBlock: function (m) { return { tipo: m[1], titulo: unesc(m[2]), contenido: m[3] }; },
    toBlock: function (d) {
      var etiquetas = { nota: 'Nota', ley: 'Texto legal', jurisprudencia: 'Jurisprudencia', importante: 'Importante' };
      var titulo = oneLine(d.titulo) || etiquetas[d.tipo || 'nota'];
      return '<div class="recuadro recuadro-' + (d.tipo || 'nota') + '">\n<p class="recuadro-titulo">' + esc(titulo) + '</p>\n\n' + (d.contenido || '').trim() + '\n\n</div>';
    },
    toPreview: function (d) {
      return '<div class="recuadro recuadro-' + (d.tipo || 'nota') + '"><p class="recuadro-titulo">' + esc(d.titulo || d.tipo) + '</p><p>' + esc(d.contenido).replace(/\n/g, '<br>') + '</p></div>';
    }
  });

  // ---------- Cita destacada ----------
  CMS.registerEditorComponent({
    id: 'cita-destacada',
    label: 'Cita destacada',
    fields: [
      { name: 'texto', label: 'Cita', widget: 'text' },
      { name: 'fuente', label: 'Autor o fuente', widget: 'string', required: false }
    ],
    pattern: /^<blockquote class="cita-destacada"><p>([\s\S]*?)<\/p>(?:<cite>([\s\S]*?)<\/cite>)?<\/blockquote>$/m,
    fromBlock: function (m) { return { texto: unesc(m[1].replace(/<br>/g, '\n')), fuente: unesc(m[2] || '') }; },
    toBlock: function (d) {
      var fuente = oneLine(d.fuente);
      return '<blockquote class="cita-destacada"><p>' + esc((d.texto || '').trim()).replace(/\r?\n/g, '<br>') + '</p>' +
        (fuente ? '<cite>' + esc(fuente) + '</cite>' : '') + '</blockquote>';
    },
    toPreview: function (d) {
      return '<blockquote class="cita-destacada"><p>' + esc(d.texto).replace(/\n/g, '<br>') + '</p>' + (d.fuente ? '<cite>' + esc(d.fuente) + '</cite>' : '') + '</blockquote>';
    }
  });

  // ---------- Tabla ----------
  function tableHtml(d) {
    var rows = String(d.contenido || '').split(/\r?\n/).map(function (r) { return r.trim(); }).filter(Boolean);
    if (!rows.length) return '';
    var cells = rows.map(function (r) { return r.replace(/^\||\|$/g, '').split('|').map(function (c) { return esc(c.trim()); }); });
    var head = cells.shift();
    var titulo = oneLine(d.titulo);
    return '<div class="tabla-wrap"><table>' + (titulo ? '<caption>' + esc(titulo) + '</caption>' : '') +
      '<thead><tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead>' +
      '<tbody>' + cells.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }
  CMS.registerEditorComponent({
    id: 'tabla',
    label: 'Tabla',
    fields: [
      { name: 'titulo', label: 'Título de la tabla (opcional)', widget: 'string', required: false },
      {
        name: 'contenido', label: 'Contenido', widget: 'text',
        hint: 'Una fila por línea; separe las columnas con el signo |. La primera fila es el encabezado. Ejemplo:\nLey | Año | Materia\n1542 | 1947 | Registro de Tierras'
      }
    ],
    pattern: /^<div class="tabla-wrap"><table>([\s\S]*?)<\/table><\/div>$/m,
    fromBlock: function (m) {
      var inner = m[1];
      var cap = inner.match(/<caption>([\s\S]*?)<\/caption>/);
      var rows = (inner.match(/<tr>[\s\S]*?<\/tr>/g) || []).map(function (tr) {
        return (tr.match(/<t[hd]>([\s\S]*?)<\/t[hd]>/g) || []).map(function (c) { return unesc(c.replace(/<\/?t[hd]>/g, '')); }).join(' | ');
      });
      return { titulo: cap ? unesc(cap[1]) : '', contenido: rows.join('\n') };
    },
    toBlock: tableHtml,
    toPreview: tableHtml
  });

  // ---------- Nota al pie ----------
  CMS.registerEditorComponent({
    id: 'nota-pie',
    label: 'Nota al pie',
    fields: [
      { name: 'numero', label: 'Número de la nota', widget: 'string', hint: 'En el texto, escriba la referencia así: [^1] (con el mismo número). La nota aparecerá al final del artículo.' },
      { name: 'texto', label: 'Texto de la nota', widget: 'text' }
    ],
    pattern: /^\[\^([^\]\s]+)\]:[ \t]+([^\n]*)$/m,
    fromBlock: function (m) { return { numero: m[1], texto: m[2] }; },
    toBlock: function (d) { return '[^' + oneLine(d.numero || '1').replace(/[\[\]\^\s]/g, '') + ']: ' + oneLine(d.texto); },
    toPreview: function (d) { return '<p style="font-size:0.85em;color:#64748b"><sup>' + esc(d.numero) + '</sup> ' + esc(d.texto) + '</p>'; }
  });

  // ---------- Video de YouTube ----------
  function youtubeId(url) {
    var m = String(url || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
    return m ? m[1] : String(url || '').trim();
  }
  CMS.registerEditorComponent({
    id: 'video',
    label: 'Video de YouTube',
    fields: [{ name: 'url', label: 'Enlace del video de YouTube', widget: 'string' }],
    pattern: /^<div class="video"><iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/([\w-]+)"[^>]*><\/iframe><\/div>$/m,
    fromBlock: function (m) { return { url: 'https://www.youtube.com/watch?v=' + m[1] }; },
    toBlock: function (d) {
      return '<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/' + youtubeId(d.url) + '" title="Video" loading="lazy" allowfullscreen></iframe></div>';
    },
    toPreview: function (d) {
      return '<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/' + youtubeId(d.url) + '" title="Video" allowfullscreen></iframe></div>';
    }
  });

  // ---------- Separador ornamental ----------
  CMS.registerEditorComponent({
    id: 'ornamento',
    label: 'Separador decorativo (§)',
    fields: [{ name: 'estilo', label: 'Estilo', widget: 'hidden', default: 'parrafo' }],
    pattern: /^<hr class="ornamento">$/m,
    fromBlock: function () { return { estilo: 'parrafo' }; },
    toBlock: function () { return '<hr class="ornamento">'; },
    toPreview: function () { return '<hr class="ornamento">'; }
  });

  // ---------- Vista previa con el aspecto del sitio ----------
  CMS.registerPreviewStyle('/assets/css/contenido.css');
  CMS.registerPreviewStyle('/admin/preview.css');

  if (window.createClass && window.h) {
    var ArticlePreview = createClass({
      render: function () {
        var entry = this.props.entry;
        var data = entry.getIn(['data']);
        var imagen = data.get('imagen');
        var asset = imagen ? this.props.getAsset(imagen) : null;
        var fecha = data.get('date');
        var fechaTxt = '';
        try { fechaTxt = fecha ? new Date(fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; } catch (e) {}
        var alin = data.get('alineacion') === 'izquierda' ? ' alinear-izquierda' : '';
        return h('div', { className: 'preview-articulo' },
          h('p', { className: 'preview-meta' }, (data.get('category') || '') + (fechaTxt ? ' · ' + fechaTxt : '')),
          h('h1', {}, data.get('title') || 'Título del artículo'),
          asset ? h('img', { className: 'preview-portada', src: asset.toString(), alt: '' }) : null,
          h('div', { className: 'prose' + alin }, this.props.widgetFor('body'))
        );
      }
    });
    CMS.registerPreviewTemplate('posts', ArticlePreview);
  }
})();
