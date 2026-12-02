/* =====================================================================
   Sigpredial · CBS — Mapas del plan predial (finca hoy y finca soñada)
   Hoja A4 horizontal: el predio ocupa el mapa y los elementos del mapa
   (rótulo, ubicación departamento → municipio, leyenda, norte y escala)
   se acomodan solos en las partes del mapa donde no hay formas dibujadas.
   Se imprime, se guarda en PDF o se descarga como imagen.
   ===================================================================== */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n, d = 2) => (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) ? '—'
    : Number(n).toLocaleString('es-CO', { maximumFractionDigits: d });

  // Hoja A4 horizontal a 96 ppp (297 × 210 mm)
  const PW = 1123, PH = 794;
  const MARGEN = 18, BANDA = 24;                       // margen blanco y franja de coordenadas
  const MX = MARGEN + BANDA, MY = MARGEN + BANDA;       // esquina del mapa en la hoja
  const W = PW - 2 * MX, H = PH - 2 * MY;              // tamaño del mapa
  const MM_POR_PX = 297 / PW;

  const DPTO = { '18': ['Caquetá', 'caqueta'], '50': ['Meta', 'meta'] };
  const ON = '+proj=tmerc +lat_0=4 +lon_0=-73 +k=0.9992 +x_0=5000000 +y_0=2000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';

  // ---------------- Geometría ----------------
  function anillos(g) {
    if (!g) return [];
    if (g.type === 'Polygon') return [g.coordinates];
    if (g.type === 'MultiPolygon') return g.coordinates;
    return [];
  }
  function lineasDe(g) {
    if (!g) return [];
    if (g.type === 'LineString') return [g.coordinates];
    if (g.type === 'MultiLineString') return g.coordinates;
    return [];
  }
  function coords(g) {
    const out = [];
    const rec = (c) => { if (typeof c[0] === 'number') out.push(c); else c.forEach(rec); };
    if (g && g.coordinates) rec(g.coordinates);
    return out;
  }
  // Web Mercator a zoom 0 (0..256) y su inversa
  function mundo(lon, lat) {
    const s = Math.sin(lat * Math.PI / 180);
    return [(lon + 180) / 360 * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256];
  }
  function lonlat(x, y) {
    return [x / 256 * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 256))) * 180 / Math.PI];
  }
  function centroAnillo(r) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < r.length - 1; i++) {
      const f = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      a += f; cx += (r[i][0] + r[i + 1][0]) * f; cy += (r[i][1] + r[i + 1][1]) * f;
    }
    if (Math.abs(a) < 1e-14) return r[0];
    return [cx / (3 * a), cy / (3 * a)];
  }
  function enAnillo(pt, r) {
    let dentro = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  }
  function enGeom(pt, g) {
    return anillos(g).some((p) => p.length && enAnillo(pt, p[0]) && !p.slice(1).some((h) => enAnillo(pt, h)));
  }
  // Lote más grande de una geometría (para la etiqueta)
  function anilloMayor(g) {
    let mejor = null, area = -1;
    anillos(g).forEach((p) => {
      const r = p[0]; if (!r) return;
      let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      if (Math.abs(a) > area) { area = Math.abs(a); mejor = r; }
    });
    return mejor;
  }

  // ---------------- Capas de referencia (departamento y municipio) ----------------
  const cache = {};
  function capa(url) {
    if (!cache[url]) {
      cache[url] = fetch(url).then((r) => { if (!r.ok) throw new Error('capa ' + r.status); return r.json(); })
        .catch((e) => { delete cache[url]; throw e; });
    }
    return cache[url];
  }
  async function aDataURL(url) {
    try {
      const b = await (await fetch(url)).blob();
      return await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(b); });
    } catch (e) { return url; }
  }

  // ---------------- Vista del mapa principal ----------------
  function vista(caja, f) {
    const [bx0, by0, bx1, by1] = caja;
    const bw = Math.max(bx1 - bx0, 1e-9), bh = Math.max(by1 - by0, 1e-9);
    let S = Math.min(W * f / bw, H * f / bh);
    S = Math.min(S, Math.pow(2, 19.6));                 // predios muy pequeños: sin pasar de ~1:500
    const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    const x0 = cx - W / (2 * S), y0 = cy - H / (2 * S);
    const P = (lon, lat) => { const [x, y] = mundo(lon, lat); return [(x - x0) * S, (y - y0) * S]; };
    return { S, x0, y0, P };
  }

  // Máscara de lo dibujado (para no tapar formas con los recuadros), en celdas de 4 px
  const CELDA = 4;
  function mascara(v, capas) {
    const mw = Math.ceil(W / CELDA), mh = Math.ceil(H / CELDA);
    const c = document.createElement('canvas'); c.width = mw; c.height = mh;
    const ctx = c.getContext('2d');
    ctx.scale(1 / CELDA, 1 / CELDA);
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const trazo = (r) => { r.forEach(([lon, lat], i) => { const [x, y] = v.P(lon, lat); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); };
    capas.forEach((g) => {
      if (!g) return;
      const an = anillos(g);
      if (an.length) {
        ctx.beginPath(); an.forEach((p) => p.forEach(trazo)); ctx.fill('evenodd');
        ctx.lineWidth = 14; ctx.stroke();
      }
      lineasDe(g).forEach((ln) => { ctx.beginPath(); trazo(ln); ctx.lineWidth = 12; ctx.stroke(); });
      if (g.type === 'Point') { const [x, y] = v.P(...g.coordinates); ctx.beginPath(); ctx.arc(x, y, 10, 0, 7); ctx.fill(); }
    });
    const d = ctx.getImageData(0, 0, mw, mh).data;
    // Suma acumulada para contar celdas ocupadas en cualquier rectángulo
    const I = new Float64Array((mw + 1) * (mh + 1));
    for (let y = 0; y < mh; y++) {
      let fila = 0;
      for (let x = 0; x < mw; x++) {
        fila += d[(y * mw + x) * 4 + 3] > 20 ? 1 : 0;
        I[(y + 1) * (mw + 1) + x + 1] = I[y * (mw + 1) + x + 1] + fila;
      }
    }
    return (x, y, w, h) => {
      const a = Math.max(0, Math.floor(x / CELDA)), b = Math.max(0, Math.floor(y / CELDA));
      const e = Math.min(mw, Math.ceil((x + w) / CELDA)), f = Math.min(mh, Math.ceil((y + h) / CELDA));
      if (e <= a || f <= b) return 0;
      return I[f * (mw + 1) + e] - I[b * (mw + 1) + e] - I[f * (mw + 1) + a] + I[b * (mw + 1) + a];
    };
  }

  // Acomoda los recuadros (del más grande al más pequeño) pegados al borde del mapa,
  // donde tapen menos formas y sin montarse entre sí. Prefiere las esquinas.
  function acomodar(suma, cajas) {
    const m = 12, paso = 12, sep = 10, puestos = [];
    let tapado = 0;
    cajas.forEach((c) => {
      const cand = [];
      for (let x = m; x <= W - c.w - m; x += paso) { cand.push([x, m]); cand.push([x, H - c.h - m]); }
      for (let y = m; y <= H - c.h - m; y += paso) { cand.push([m, y]); cand.push([W - c.w - m, y]); }
      cand.push([W - c.w - m, m], [W - c.w - m, H - c.h - m], [m, H - c.h - m]);
      let mejor = null, costo = Infinity;
      cand.forEach(([x, y]) => {
        let choque = 0;
        puestos.forEach((q) => {
          const ox = Math.min(x + c.w + sep, q.x + q.w) - Math.max(x - sep, q.x);
          const oy = Math.min(y + c.h + sep, q.y + q.h) - Math.max(y - sep, q.y);
          if (ox > 0 && oy > 0) choque += ox * oy;
        });
        const esquina = Math.min(Math.hypot(x, y), Math.hypot(W - x - c.w, y), Math.hypot(x, H - y - c.h), Math.hypot(W - x - c.w, H - y - c.h));
        const k = suma(x - 4, y - 4, c.w + 8, c.h + 8) * 10 + choque * 1000 + esquina * 0.01;
        if (k < costo) { costo = k; mejor = { x, y, w: c.w, h: c.h, id: c.id }; }
      });
      puestos.push(mejor);
      tapado += Math.floor(costo / 10);
    });
    return { puestos, tapado };
  }

  // ---------------- Dibujo del mapa principal ----------------
  function teselas(v) {
    const z = Math.max(1, Math.min(18, Math.ceil(Math.log2(v.S * 1.25))));
    const k = Math.pow(2, z);                     // mundo → píxeles de tesela
    const lado = 256 * v.S / k;                   // lado de la tesela en la hoja
    const tx0 = Math.floor(v.x0 * k / 256), tx1 = Math.floor((v.x0 + W / v.S) * k / 256);
    const ty0 = Math.floor(v.y0 * k / 256), ty1 = Math.floor((v.y0 + H / v.S) * k / 256);
    let html = '';
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const left = (tx * 256 / k - v.x0) * v.S, top = (ty * 256 / k - v.y0) * v.S;
        html += `<img crossorigin="anonymous" onerror="this.onerror=null;this.removeAttribute('crossorigin');this.src=this.src" ` +
          `src="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}" ` +
          `style="left:${left.toFixed(2)}px;top:${top.toFixed(2)}px;width:${(lado + 0.6).toFixed(2)}px;height:${(lado + 0.6).toFixed(2)}px" alt="">`;
      }
    }
    return html;
  }

  function formas(v, predio, lotes, elementos, colorDe, colorEl, prefijo) {
    const ruta = (g) => anillos(g).map((p) => p.map((r) =>
      'M' + r.map(([lon, lat]) => v.P(lon, lat).map((n) => n.toFixed(1)).join(',')).join('L') + 'Z').join('')).join('');
    let svg = '';
    lotes.forEach((l) => {
      if (!l.geojson) return;
      svg += `<path d="${ruta(l.geojson)}" fill="${colorDe(l)}" fill-opacity=".58" stroke="#fff" stroke-width="1.6" fill-rule="evenodd"/>`;
    });
    elementos.forEach((e) => {
      if (!e.geojson) return;
      const col = colorEl(e);
      if (e.geometria === 'area') {
        svg += `<path d="${ruta(e.geojson)}" fill="${col}" fill-opacity=".3" stroke="${col}" stroke-width="2" stroke-dasharray="6 4" fill-rule="evenodd"/>`;
        return;
      }
      lineasDe(e.geojson).forEach((ln) => {
        const d = 'M' + ln.map(([lon, lat]) => v.P(lon, lat).map((n) => n.toFixed(1)).join(',')).join('L');
        svg += `<path d="${d}" fill="none" stroke="#fff" stroke-width="5" stroke-opacity=".85"/>`;
        svg += `<path d="${d}" fill="none" stroke="${col}" stroke-width="3"${e.grupo === 'Vial' ? ' stroke-dasharray="7 4"' : ''}/>`;
      });
      if (e.geojson.type === 'Point') {
        const [x, y] = v.P(...e.geojson.coordinates);
        svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" fill="${col}" stroke="#fff" stroke-width="2"/>`;
      }
    });
    if (predio.geojson) {
      svg += `<path d="${ruta(predio.geojson)}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="6.5" fill-rule="evenodd"/>`;
      svg += `<path d="${ruta(predio.geojson)}" fill="none" stroke="#E1CC11" stroke-width="3.4" fill-rule="evenodd"/>`;
    }
    lotes.forEach((l) => {
      const r = l.geojson && anilloMayor(l.geojson);
      if (!r) return;
      const [x, y] = v.P(...centroAnillo(r));
      const t = prefijo + String(l.num_lote).padStart(2, '0');
      svg += `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
        <rect x="-17" y="-9" width="34" height="18" rx="4" fill="#fff" fill-opacity=".92" stroke="#2c4527" stroke-width="1.1"/>
        <text text-anchor="middle" dy="4.3" font-size="11.5" font-weight="700" fill="#2c4527">${t}</text></g>`;
    });
    return svg;
  }

  // Cuadrícula en Origen Nacional (EPSG:9377) con rótulos en la franja del marco
  function cuadricula(v) {
    if (!window.proj4) return { lineas: '', rotulos: '' };
    let fw, inv;
    try { const t = window.proj4('EPSG:4326', ON); fw = (p) => t.forward(p); inv = (p) => t.inverse(p); } catch (e) { return { lineas: '', rotulos: '' }; }
    const esq = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => fw(lonlat(v.x0 + x / v.S, v.y0 + y / v.S)));
    const e0 = Math.min(...esq.map((p) => p[0])), e1 = Math.max(...esq.map((p) => p[0]));
    const n0 = Math.min(...esq.map((p) => p[1])), n1 = Math.max(...esq.map((p) => p[1]));
    const pasos = [25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000];
    const paso = pasos.find((s) => (e1 - e0) / s <= 6) || 100000;
    const aPx = (e, n) => { const [lon, lat] = inv([e, n]); return v.P(lon, lat); };
    const cruce = (pts, eje, val) => {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1][eje], b = pts[i][eje];
        if ((a - val) * (b - val) <= 0 && a !== b) { const t = (val - a) / (b - a); return pts[i - 1][1 - eje] + t * (pts[i][1 - eje] - pts[i - 1][1 - eje]); }
      }
      return null;
    };
    const fmt = (n) => num(n, 0);
    let lineas = '', rotulos = '';
    const M = 12;
    for (let e = Math.ceil(e0 / paso) * paso; e <= e1; e += paso) {
      const pts = []; for (let i = 0; i <= M; i++) pts.push(aPx(e, n0 - paso + (n1 - n0 + 2 * paso) * i / M));
      lineas += `<polyline points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')}"/>`;
      const xa = cruce(pts, 1, 0), xb = cruce(pts, 1, H);
      if (xa != null && xa > 30 && xa < W - 30) rotulos += `<text x="${(MX + xa).toFixed(1)}" y="${MY - 8}" text-anchor="middle">${fmt(e)} E</text>`;
      if (xb != null && xb > 30 && xb < W - 30) rotulos += `<text x="${(MX + xb).toFixed(1)}" y="${MY + H + 16}" text-anchor="middle">${fmt(e)} E</text>`;
    }
    for (let n = Math.ceil(n0 / paso) * paso; n <= n1; n += paso) {
      const pts = []; for (let i = 0; i <= M; i++) pts.push(aPx(e0 - paso + (e1 - e0 + 2 * paso) * i / M, n));
      lineas += `<polyline points="${pts.map((p) => p.map((q) => q.toFixed(1)).join(',')).join(' ')}"/>`;
      const ya = cruce(pts, 0, 0), yb = cruce(pts, 0, W);
      if (ya != null && ya > 30 && ya < H - 30) rotulos += `<text transform="translate(${MX - 9},${(MY + ya).toFixed(1)}) rotate(-90)" text-anchor="middle">${fmt(n)} N</text>`;
      if (yb != null && yb > 30 && yb < H - 30) rotulos += `<text transform="translate(${MX + W + 9},${(MY + yb).toFixed(1)}) rotate(90)" text-anchor="middle">${fmt(n)} N</text>`;
    }
    return { lineas, rotulos };
  }

  // ---------------- Mapas de ubicación (departamento y municipio) ----------------
  function mini(geoms, caja, w, h, pinta) {
    // Proyección sencilla (lon·cos(lat), lat) ajustada al recuadro con margen
    const [a, b, c, d] = caja;
    const k = Math.cos(((b + d) / 2) * Math.PI / 180);
    const ancho = Math.max((c - a) * k, 1e-9), alto = Math.max(d - b, 1e-9);
    const s = Math.min((w - 16) / ancho, (h - 16) / alto);
    const ox = (w - ancho * s) / 2, oy = (h - alto * s) / 2;
    const P = (lon, lat) => [ox + (lon - a) * k * s, oy + (d - lat) * s];
    const ruta = (g) => anillos(g).map((p) => p.map((r) => {
      let out = '', ux = null, uy = null;
      r.forEach(([lon, lat], i) => {
        const [x, y] = P(lon, lat);
        if (i && Math.abs(x - ux) < 0.7 && Math.abs(y - uy) < 0.7 && i < r.length - 1) return;
        out += (out ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1); ux = x; uy = y;
      });
      return out + 'Z';
    }).join('')).join('');
    return pinta(ruta, P);
  }
  function cajaDe(geoms) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    geoms.forEach((g) => coords(g).forEach(([x, y]) => { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }));
    return [a, b, c, d];
  }

  function ubicacion(ctx, wIn, hIn) {
    const { municipios, veredas, codMpio, punto, nomDpto, nomMpio, nomVereda } = ctx;
    if (!municipios) return '<p class="sin-capa">No se pudo cargar la cartografía de referencia.</p>';
    const mpios = municipios.features.filter((f) => f.geometry);
    const sel = mpios.find((f) => String(f.properties.cod_mpio) === String(codMpio));
    const dpto = mini(mpios.map((f) => f.geometry), cajaDe(mpios.map((f) => f.geometry)), wIn, hIn, (ruta, P) => {
      let s = mpios.map((f) => `<path d="${ruta(f.geometry)}" fill="${f === sel ? '#E1CC11' : '#f3f0e4'}" stroke="${f === sel ? '#2c4527' : '#9c9886'}" stroke-width="${f === sel ? 1.3 : 0.6}" fill-rule="evenodd"/>`).join('');
      if (sel) s += mpios.filter((f) => f === sel).map((f) => `<path d="${ruta(f.geometry)}" fill="none" stroke="#2c4527" stroke-width="1.3"/>`).join('');
      if (punto) { const [x, y] = P(...punto); s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="#c62828" stroke="#fff" stroke-width="1.2"/>`; }
      return s;
    });
    let mpio = '<p class="sin-capa">Municipio sin cartografía de referencia.</p>';
    if (sel) {
      const ver = (veredas ? veredas.features : []).filter((f) => f.geometry && String(f.properties.cod_mpio) === String(codMpio));
      const verSel = punto ? ver.find((f) => enGeom(punto, f.geometry)) : null;
      mpio = mini([sel.geometry], cajaDe([sel.geometry]), wIn, hIn, (ruta, P) => {
        let s = `<path d="${ruta(sel.geometry)}" fill="#f3f0e4" stroke="none" fill-rule="evenodd"/>`;
        s += ver.map((f) => `<path d="${ruta(f.geometry)}" fill="${f === verSel ? '#bfdca2' : 'none'}" stroke="#b9b4a0" stroke-width=".5" fill-rule="evenodd"/>`).join('');
        if (verSel) s += `<path d="${ruta(verSel.geometry)}" fill="none" stroke="#456A3E" stroke-width="1.1" fill-rule="evenodd"/>`;
        s += `<path d="${ruta(sel.geometry)}" fill="none" stroke="#2c4527" stroke-width="1.3" fill-rule="evenodd"/>`;
        if (punto) {
          const [x, y] = P(...punto);
          s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="none" stroke="#c62828" stroke-width="1.6"/>
            <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="#c62828" stroke="#fff" stroke-width="1.2"/>`;
        }
        return s;
      });
    }
    const svg = (body) => `<svg width="${wIn}" height="${hIn}" viewBox="0 0 ${wIn} ${hIn}">${body}</svg>`;
    return `<div class="ub-t">1. Departamento del ${esc(nomDpto)}</div>
      <div class="ub-m">${dpto.startsWith('<p class') ? dpto : svg(dpto)}</div>
      <div class="ub-n"><i class="cuad" style="background:#E1CC11"></i>Municipio de ${esc(nomMpio)}</div>
      <div class="ub-t">2. Municipio de ${esc(nomMpio)}</div>
      <div class="ub-m">${mpio.startsWith('<p class') ? mpio : svg(mpio)}</div>
      <div class="ub-n"><i class="punto"></i>Predio${nomVereda ? ` · <i class="cuad" style="background:#bfdca2"></i>${/^vereda/i.test(nomVereda) ? '' : 'Vereda '}${esc(nomVereda)}` : ''}</div>`;
  }

  // ---------------- Una hoja de mapa ----------------
  function hoja(cfg) {
    const { v, puestos, titulo, sub, predio: p, lotes, elementos, colorDe, colorEl, prefijo, ubic, logo, tecnico, nomDpto } = cfg;
    const pos = {}; puestos.forEach((q) => { pos[q.id] = q; });
    const caja = (id, cont, clase) => { const q = pos[id]; return q ? `<div class="caja ${clase || ''}" style="left:${q.x}px;top:${q.y}px;width:${q.w}px;height:${q.h}px">${cont}</div>` : ''; };
    const hoy = new Date().toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' });
    const area = (l) => Number(l.area_sig_ha != null ? l.area_sig_ha : (l.area_declarada_ha || 0)) || 0;

    // Rótulo
    const rotulo = `<img class="logo" src="${esc(logo)}" alt="Corporación Biocomercio Sostenible">
      <div class="r-tit">${esc(titulo)}</div>
      <div class="r-sub">${esc(sub)}</div>
      <table class="r-dat">
        <tr><th>Predio</th><td>${esc(p.nombre || '—')}</td></tr>
        <tr><th>Código</th><td>${esc(p.cod_predio || '—')}${p.cod_humboldt ? ' · Humboldt ' + esc(p.cod_humboldt) : ''}</td></tr>
        <tr><th>Ubicación</th><td>${esc(nomDpto)} · ${esc(p.municipio || '—')} · ${esc(p.vereda || '—')}</td></tr>
        <tr><th>Área SIG</th><td>${num(p.area_sig_ha, 2)} ha</td></tr>
      </table>
      <div class="r-pie">Planificación Predial Sostenible · ZAP II<br>
        MAGNA-SIRGAS 2018 / Origen Nacional (EPSG:9377)<br>
        Imagen: Esri World Imagery · ${tecnico ? 'Elaboró: ' + esc(tecnico) + ' · ' : ''}${esc(hoy)}</div>`;

    // Leyenda: usos con hectáreas y elementos
    const usos = {};
    lotes.forEach((l) => { if (!l.geojson) return; const k = l.cultivo || 'Sin uso definido'; (usos[k] = usos[k] || { col: colorDe(l), ha: 0 }).ha += area(l); });
    const els = {};
    elementos.forEach((e) => { if (e.geojson && !els[e.tipo]) els[e.tipo] = [colorEl(e), e.geometria, e.grupo]; });
    const items = [`<span class="ley"><i class="lim"></i>Límite del predio</span>`]
      .concat(Object.entries(usos).sort((a, b) => b[1].ha - a[1].ha).map(([u, x]) => `<span class="ley"><i style="background:${x.col}"></i>${esc(u)} <em>${num(x.ha, 2)} ha</em></span>`))
      .concat(Object.entries(els).map(([t, [col, g, gr]]) => `<span class="ley"><i class="${g}${gr === 'Vial' ? ' vial' : ''}" style="${g === 'linea' ? (gr === 'Vial' ? 'border-top-color:' + col : 'background:' + col) : 'background:' + col}"></i>${esc(t)}</span>`));
    const leyenda = `<div class="c-tit">Convenciones</div><div class="ley-lista">${items.join('')}</div>
      <div class="ley-nota"><b>${prefijo}01</b> número de lote</div>`;

    // Norte y escala
    const latC = lonlat(v.x0 + W / (2 * v.S), v.y0 + H / (2 * v.S))[1];
    const mPorPx = 40075016.686 * Math.cos(latC * Math.PI / 180) / (256 * v.S);
    const opc = [5, 10, 20, 25, 50, 100, 150, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000];
    let largo = opc[0]; opc.forEach((o) => { if (o / mPorPx <= 120) largo = o; });
    const px = largo / mPorPx;
    const etq = (m) => m >= 1000 ? num(m / 1000, 2) + ' km' : num(m, 0) + ' m';
    const den = mPorPx / (MM_POR_PX / 1000);
    const redondo = [100, 200, 250, 500, 1000, 2000, 2500, 5000].reduce((r, s) => (den >= s * 4 ? s : r), 100);
    const escNum = Math.round(den / redondo) * redondo;
    const nesc = `<svg width="56" height="62" viewBox="-28 -32 56 62" class="norte">
        <path d="M0,-26 L10,10 L0,4 L-10,10 Z" fill="#2c4527"/><path d="M0,-26 L0,4 L-10,10 Z" fill="#6b8f45"/>
        <text y="26" text-anchor="middle" font-size="13" font-weight="700" fill="#2c4527">N</text></svg>
      <div class="esc"><svg width="${Math.ceil(px + 22)}" height="30">
        <g transform="translate(6,8)">
          <rect x="0" y="6" width="${(px / 2).toFixed(1)}" height="6" fill="#2c4527"/>
          <rect x="${(px / 2).toFixed(1)}" y="6" width="${(px / 2).toFixed(1)}" height="6" fill="#fff" stroke="#2c4527" stroke-width=".8"/>
          <rect x="0" y="6" width="${px.toFixed(1)}" height="6" fill="none" stroke="#2c4527" stroke-width=".8"/>
          <text x="0" y="2" font-size="10" fill="#2c4527" text-anchor="middle">0</text>
          <text x="${(px / 2).toFixed(1)}" y="2" font-size="10" fill="#2c4527" text-anchor="middle">${etq(largo / 2)}</text>
          <text x="${px.toFixed(1)}" y="2" font-size="10" fill="#2c4527" text-anchor="middle">${etq(largo)}</text>
        </g></svg>
        <div class="esc-num">Escala 1:${num(escNum, 0)} <small>(impreso en A4)</small></div></div>`;

    const grid = cuadricula(v);
    return `<div class="pagina">
      <svg class="marco" width="${PW}" height="${PH}" viewBox="0 0 ${PW} ${PH}">
        <rect x="${MARGEN}" y="${MARGEN}" width="${PW - 2 * MARGEN}" height="${PH - 2 * MARGEN}" fill="none" stroke="#2c4527" stroke-width="1.6"/>
        <rect x="${MX}" y="${MY}" width="${W}" height="${H}" fill="none" stroke="#2c4527" stroke-width="1"/>
        <g class="coord">${grid.rotulos}</g>
      </svg>
      <div class="mapa" style="left:${MX}px;top:${MY}px;width:${W}px;height:${H}px">
        <div class="teselas">${teselas(v)}</div>
        <svg class="capa" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
          <g fill="none" stroke="#fff" stroke-opacity=".5" stroke-width=".8">${grid.lineas}</g>
          ${formas(v, p, lotes, elementos, colorDe, colorEl, prefijo)}
        </svg>
        ${caja('rotulo', rotulo, 'rotulo')}
        ${caja('ubic', ubic, 'ubic')}
        ${caja('leyenda', leyenda, 'leyenda')}
        ${caja('nesc', nesc, 'nesc')}
      </div>
    </div>`;
  }

  // ---------------- Documento ----------------
  const ESTILO = `
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9e5da; font-family: "Source Sans 3", "Segoe UI", Arial, sans-serif; color: #1d2a1d; }
  .barra { position: sticky; top: 0; z-index: 9; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; padding: 10px; background: #2c4527; }
  .barra button { font: inherit; font-weight: 700; padding: 7px 14px; border-radius: 6px; border: 0; cursor: pointer; background: #fff; color: #2c4527; }
  .barra button.pri { background: #E1CC11; color: #2a1d00; }
  .barra button:disabled { opacity: .6; cursor: wait; }
  .barra .estado { color: #fff; font-size: 13px; }
  .pagina { position: relative; width: ${PW}px; height: ${PH}px; margin: 14px auto; background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.18); overflow: hidden; }
  .marco { position: absolute; left: 0; top: 0; }
  .coord text { font-size: 9.5px; fill: #2c4527; }
  .mapa { position: absolute; overflow: hidden; background: #d9dfd2; }
  .mapa .teselas img { position: absolute; display: block; }
  .mapa svg.capa { position: absolute; left: 0; top: 0; }
  .caja { position: absolute; background: rgba(255,255,255,.94); border: 1px solid #2c4527; border-radius: 4px; padding: 9px 11px; box-shadow: 0 1px 6px rgba(0,0,0,.25); overflow: hidden; }
  .rotulo .logo { display: block; height: 62px; margin: 0 auto 6px; }
  .r-tit { font-size: 17px; font-weight: 800; color: #2c4527; letter-spacing: .03em; text-align: center; line-height: 1.15; }
  .r-sub { font-size: 11.5px; color: #5b665a; text-align: center; margin: 2px 0 7px; }
  .r-dat { width: 100%; border-collapse: collapse; font-size: 11px; }
  .r-dat th { text-align: left; color: #5b665a; font-weight: 600; padding: 2px 6px 2px 0; width: 64px; vertical-align: top; }
  .r-dat td { padding: 2px 0; border-bottom: 1px dotted #d8d2c2; font-weight: 600; }
  .r-pie { margin-top: 7px; font-size: 9.2px; color: #5b665a; line-height: 1.35; text-align: center; }
  .ubic { padding: 7px 9px; }
  .ub-t { font-size: 11px; font-weight: 800; color: #2c4527; text-transform: uppercase; letter-spacing: .04em; }
  .ub-m { margin: 3px 0 2px; border: 1px solid #d8d2c2; background: #fbfaf6; }
  .ub-m svg { display: block; }
  .ub-n { font-size: 9.5px; color: #5b665a; margin-bottom: 7px; }
  .ub-n i, .ley i { display: inline-block; vertical-align: -1px; margin-right: 4px; }
  .ub-n i.cuad { width: 10px; height: 8px; border: 1px solid #2c4527; }
  .ub-n i.punto { width: 8px; height: 8px; border-radius: 50%; background: #c62828; border: 1px solid #fff; box-shadow: 0 0 0 1px #c62828; }
  .sin-capa { font-size: 11px; color: #5b665a; padding: 20px 6px; text-align: center; }
  .c-tit { font-size: 11px; font-weight: 800; color: #2c4527; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 5px; }
  .ley-lista { display: grid; grid-template-columns: 1fr; gap: 3px 12px; font-size: 10.5px; }
  .leyenda.dos .ley-lista { grid-template-columns: 1fr 1fr; }
  .ley { display: block; line-height: 1.25; }
  .ley em { font-style: normal; color: #5b665a; }
  .ley i { width: 15px; height: 10px; border: 1px solid rgba(0,0,0,.3); }
  .ley i.lim { background: transparent; border: 3px solid #E1CC11; box-shadow: 0 0 0 1px rgba(0,0,0,.35); height: 11px; }
  .ley i.linea { height: 4px; border: 0; vertical-align: 2px; }
  .ley i.linea.vial { height: 0; border-top: 3px dashed; background: none !important; }
  .ley i.area { opacity: .65; border: 1px dashed #555; }
  .ley i.punto { width: 10px; height: 10px; border-radius: 50%; }
  .ley-nota { font-size: 9.5px; color: #5b665a; margin-top: 5px; }
  .ley-nota b { border: 1px solid #2c4527; border-radius: 3px; padding: 0 3px; color: #2c4527; }
  .nesc { display: flex; align-items: center; gap: 8px; padding: 6px 10px; }
  .esc-num { font-size: 10.5px; font-weight: 700; color: #2c4527; }
  .esc-num small { font-weight: 400; color: #5b665a; }
  .aviso-p { text-align: center; padding: 30px; color: #5b665a; font-size: 15px; }
  @media print {
    body { background: #fff; }
    .barra { display: none; }
    .pagina { margin: 0; box-shadow: none; break-after: page; }
    .pagina:last-child { break-after: auto; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }`;

  const SCRIPT = `
  function cargar(src) {
    return new Promise(function (ok, mal) {
      var s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = function () { mal(new Error('No cargaron las herramientas de descarga. Revise la conexión.')); };
      document.head.appendChild(s);
    });
  }
  async function herramientas() {
    if (!window.html2canvas) await cargar('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js');
    if (!window.jspdf) await cargar('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js');
  }
  async function lienzo(pag) {
    var tes = function (el) { return el.tagName === 'IMG' && el.closest && el.closest('.teselas'); };
    var op = function (fondo) { return { scale: 2.2, useCORS: true, imageTimeout: 10000, backgroundColor: '#ffffff',
      ignoreElements: function (el) { return tes(el) && (!fondo || !(el.complete && el.naturalWidth > 0)); } }; };
    try { var c = await html2canvas(pag, op(true)); c.toDataURL('image/jpeg'); return [c, false]; }
    catch (e) { return [await html2canvas(pag, op(false)), true]; }
  }
  function estado(t) { document.getElementById('estado').textContent = t || ''; }
  async function descargarPDF(b) {
    var txt = b.textContent; b.disabled = true; b.textContent = 'Generando PDF…'; estado('');
    try {
      await herramientas();
      var pags = document.querySelectorAll('.pagina'), pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' }), sin = false;
      for (var i = 0; i < pags.length; i++) {
        var r = await lienzo(pags[i]); sin = sin || r[1];
        if (i) pdf.addPage();
        pdf.addImage(r[0].toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 297, 210);
      }
      pdf.save(document.body.dataset.archivo + '.pdf');
      estado(sin ? 'La imagen satelital no se pudo incluir: el mapa va sin fondo.' : '');
    } catch (e) { alert('No se pudo generar el PDF: ' + (e && e.message ? e.message : e)); }
    b.disabled = false; b.textContent = txt;
  }
  async function descargarPNG(b, n) {
    var txt = b.textContent; b.disabled = true; b.textContent = 'Generando imagen…'; estado('');
    try {
      await herramientas();
      var pag = document.querySelectorAll('.pagina')[n], r = await lienzo(pag);
      var a = document.createElement('a'); a.download = pag.dataset.archivo + '.png'; a.href = r[0].toDataURL('image/png'); a.click();
      estado(r[1] ? 'La imagen satelital no se pudo incluir: el mapa va sin fondo.' : '');
    } catch (e) { alert('No se pudo generar la imagen: ' + (e && e.message ? e.message : e)); }
    b.disabled = false; b.textContent = txt;
  }`;

  // ---------------- Armado ----------------
  async function construir(d) {
    const p = d.predio;
    const cod = String(p.cod_mpio || '').slice(0, 2);
    const [nomDpto, carpeta] = DPTO[cod] || ['—', null];
    const base = d.base || '';
    const [municipios, veredas, logo] = await Promise.all([
      carpeta ? capa(base + 'capas/' + carpeta + '/municipios.geojson').catch(() => null) : null,
      carpeta ? capa(base + 'capas/' + carpeta + '/veredas.geojson').catch(() => null) : null,
      aDataURL(base + 'img/logo-cbs-horizontal.png')]);

    const conGeom = (x) => (x || []).filter((e) => e.geojson);
    const lotes = conGeom(d.lotes), lotesP = conGeom(d.lotesProp);
    const elementos = conGeom(d.elementos), elementosP = conGeom(d.elementosProp);
    const pags = [];
    if (d.cual !== 'futuro') pags.push({ id: 'actual', titulo: 'MAPA DE LA FINCA HOY', sub: 'Usos actuales del suelo', lotes, elementos, prefijo: 'L' });
    if (d.cual !== 'actual' && (lotesP.length || elementosP.length)) {
      pags.push({ id: 'futuro', titulo: 'MAPA DE LA FINCA SOÑADA', sub: 'Usos propuestos a 10 años', lotes: lotesP, elementos: elementosP, prefijo: 'P' });
    }
    if (!p.geojson && !lotes.length && !lotesP.length) return { pags: [], aviso: 'El predio aún no tiene límite ni lotes dibujados: no hay qué mapear.' };
    if (!pags.length) return { pags: [], aviso: 'El predio aún no tiene finca soñada dibujada.' };

    // Misma extensión en las dos hojas, para que se puedan comparar
    const todas = [p.geojson].concat(lotes.concat(lotesP, elementos, elementosP).map((x) => x.geojson)).filter(Boolean);
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    todas.forEach((g) => coords(g).forEach(([lon, lat]) => {
      const [x, y] = mundo(lon, lat); bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
    }));
    const caja = [bx0, by0, bx1, by1];

    // Punto del predio para la ubicación
    let punto = (p.longitud != null && p.latitud != null) ? [Number(p.longitud), Number(p.latitud)] : null;
    if (!punto) { const [lo, la] = lonlat((bx0 + bx1) / 2, (by0 + by1) / 2); punto = [lo, la]; }
    const ver = veredas && punto ? veredas.features.find((f) => f.geometry && String(f.properties.cod_mpio) === String(p.cod_mpio) && enGeom(punto, f.geometry)) : null;
    const ubic = ubicacion({ municipios, veredas, codMpio: p.cod_mpio, punto, nomDpto, nomMpio: p.municipio || '—',
      nomVereda: p.vereda || (ver && ver.properties.nombre) || '' }, 230, 176);

    // Tamaño de los recuadros
    const nLey = (pg) => {
      const u = new Set(pg.lotes.map((l) => l.cultivo || 'Sin uso definido')).size;
      const e = new Set(pg.elementos.map((x) => x.tipo)).size;
      return 1 + u + e;
    };
    const cajas = (pg) => {
      const n = nLey(pg), dos = n > 12, filas = dos ? Math.ceil(n / 2) : n;
      pg.leyDos = dos;
      return [{ id: 'ubic', w: 252, h: 462 }, { id: 'rotulo', w: 300, h: 262 },
        { id: 'leyenda', w: dos ? 420 : 232, h: 52 + filas * 16.5 }, { id: 'nesc', w: 300, h: 70 }];
    };

    // El predio tan grande como se pueda sin que los recuadros tapen formas
    const escalas = [0.9, 0.82, 0.75, 0.68, 0.62, 0.56, 0.5, 0.45, 0.4, 0.35, 0.3];
    let elegido = null;
    for (const f of escalas) {
      const v = vista(caja, f);
      const res = pags.map((pg) => acomodar(mascara(v, [p.geojson].concat(pg.lotes.map((l) => l.geojson), pg.elementos.map((e) => e.geojson))), cajas(pg)));
      const tapado = res.reduce((t, r) => t + r.tapado, 0);
      if (!elegido || tapado < elegido.tapado) elegido = { v, res, tapado };
      if (tapado === 0) break;
    }
    const nomArch = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_');
    const html = pags.map((pg, i) => hoja({ v: elegido.v, puestos: elegido.res[i].puestos, titulo: pg.titulo, sub: pg.sub, predio: p,
      lotes: pg.lotes, elementos: pg.elementos, colorDe: d.colorDe, colorEl: d.colorElemento || (() => '#1e88e5'), prefijo: pg.prefijo,
      ubic, logo, tecnico: d.tecnico, nomDpto })
      .replace('<div class="pagina">', `<div class="pagina" data-archivo="Mapa_${pg.id === 'actual' ? 'finca_hoy' : 'finca_sonada'}_${nomArch(p.cod_predio)}">`)
      .replace('class="caja leyenda"', pg.leyDos ? 'class="caja leyenda dos"' : 'class="caja leyenda"'));
    return { pags, html, archivo: 'Mapas_' + nomArch(p.cod_predio) };
  }

  async function abrir(d) {
    const w = window.open('', '_blank');
    if (!w) { alert('El navegador bloqueó la ventana de los mapas. Permita las ventanas emergentes para este sitio.'); return null; }
    w.document.open();
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Mapas ${esc(d.predio.cod_predio)}</title>
      <style>${ESTILO}</style></head><body><div class="barra"><span class="estado">Preparando los mapas…</span></div></body></html>`);
    w.document.close();
    try {
      const r = await construir(d);
      const botones = r.pags.length
        ? `<button class="pri" onclick="descargarPDF(this)">Descargar PDF${r.pags.length > 1 ? ' (los 2 mapas)' : ''}</button>` +
          r.pags.map((pg, i) => `<button onclick="descargarPNG(this, ${i})">Imagen: ${pg.id === 'actual' ? 'finca hoy' : 'finca soñada'}</button>`).join('') +
          '<button onclick="window.print()">Imprimir</button>' : '';
      w.document.open();
      w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Mapas ${esc(d.predio.cod_predio)}</title>
        <style>${ESTILO}</style></head><body data-archivo="${esc(r.archivo || 'Mapas')}">
        <div class="barra">${botones}<button onclick="window.close()">Cerrar</button><span id="estado" class="estado"></span></div>
        ${r.pags.length ? r.html.join('') : `<div class="pagina"><p class="aviso-p">${esc(r.aviso)}</p></div>`}
        <script>${SCRIPT}<\/script></body></html>`);
      w.document.close();
    } catch (e) {
      w.document.body.innerHTML = `<p class="aviso-p">No se pudieron preparar los mapas: ${esc(e.message || e)}</p>`;
    }
    return w;
  }

  window.SIP_MAPAS = { abrir, construir };
})();
