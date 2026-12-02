/* =====================================================================
   Sigpredial · CBS — Mapas del plan predial (finca hoy y finca soñada)
   Plancha A4 horizontal con el mismo diseño del atlas de ZAP 1: franja de
   título, mapa del predio en fondo blanco con cuadrícula en Origen Nacional,
   columna con la localización (departamento → municipio) y las convenciones,
   y franja de logos. Se imprime, se guarda en PDF o se descarga como imagen.
   ===================================================================== */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Números en formato colombiano: 4.705.200 · 60,98
  const num = (n, d = 2, fijo) => (n === null || n === undefined || n === '' || Number.isNaN(Number(n))) ? '—'
    : Number(n).toLocaleString('es-CO', { maximumFractionDigits: d, minimumFractionDigits: fijo ? d : 0 });
  // Reparte las áreas redondeadas para que sumen exactamente el total (método del mayor residuo)
  function repartir(valores, total, dec = 2) {
    const k = Math.pow(10, dec), T = Math.round(total * k);
    const base = valores.map((v) => Math.floor(v * k)), resto = T - base.reduce((a, b) => a + b, 0);
    const orden = valores.map((v, i) => [v * k - Math.floor(v * k), i]).sort((a, b) => b[0] - a[0]);
    for (let j = 0; j < Math.abs(resto) && orden.length; j++) base[orden[j % orden.length][1]] += Math.sign(resto);
    return base.map((b) => b / k);
  }

  // ---------------- Plancha A4 horizontal a 96 ppp (297 × 210 mm) ----------------
  const PW = 1123, PH = 794;
  const MAPA = { x: 52, y: 118, w: 716, h: 562 };          // mapa principal
  const COL = { x: 800, w: 300 };                          // columna derecha
  const MM_POR_PX = 297 / PW;
  const VERDE = '#1f3a2b', ORO = '#c9a93a';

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
  function anilloMayor(g) {
    let mejor = null, area = -1;
    anillos(g).forEach((p) => {
      const r = p[0]; if (!r) return;
      let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      if (Math.abs(a) > area) { area = Math.abs(a); mejor = r; }
    });
    return mejor;
  }
  function cajaDe(geoms) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    geoms.forEach((g) => coords(g).forEach(([x, y]) => { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }));
    return [a, b, c, d];
  }
  const cruzaCaja = (g, [a, b, c, d]) => { const [x0, y0, x1, y1] = cajaDe([g]); return x1 >= a && x0 <= c && y1 >= b && y0 <= d; };

  // ---------------- Capas de referencia ----------------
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

  // ---------------- Vista del mapa principal (Web Mercator) ----------------
  function vista(caja, f) {
    const [bx0, by0, bx1, by1] = caja;
    const bw = Math.max(bx1 - bx0, 1e-9), bh = Math.max(by1 - by0, 1e-9);
    let S = Math.min(MAPA.w * f / bw, MAPA.h * f / bh);
    S = Math.min(S, Math.pow(2, 19.6));                  // predios muy pequeños: sin pasar de ~1:500
    const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    const x0 = cx - MAPA.w / (2 * S), y0 = cy - MAPA.h / (2 * S);
    const P = (lon, lat) => { const [x, y] = mundo(lon, lat); return [(x - x0) * S, (y - y0) * S]; };
    const [lo0, la1] = lonlat(x0, y0), [lo1, la0] = lonlat(x0 + MAPA.w / S, y0 + MAPA.h / S);
    return { S, x0, y0, P, ll: [lo0, la0, lo1, la1] };
  }
  const txt = (n) => n.toFixed(1);
  const rutaPol = (P) => (g) => anillos(g).map((p) => p.map((r) =>
    'M' + r.map(([lon, lat]) => P(lon, lat).map(txt).join(',')).join('L') + 'Z').join('')).join('');
  const rutaLin = (P) => (ln) => 'M' + ln.map(([lon, lat]) => P(lon, lat).map(txt).join(',')).join('L');

  // Patrón rayado de los vecinos (como los municipios vecinos del atlas de ZAP 1)
  const RAYADO = (id) => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)">
      <rect width="9" height="9" fill="#fff"/><line x1="0" y1="0" x2="0" y2="9" stroke="#9e9a8c" stroke-width="1"/></pattern>`;

  // Contexto: veredas (la del predio en blanco, las demás rayadas), ríos y vías
  function contexto(v, ref) {
    const ruta = rutaPol(v.P), lin = rutaLin(v.P);
    let fondo = '', bordes = '', lineas = '', rotulos = '';
    const caja = v.ll;
    (ref.veredasVista || []).forEach((f) => {
      const d = ruta(f.geometry);
      if (f !== ref.verSel) fondo += `<path d="${d}" fill="url(#rayM)" fill-rule="evenodd"/>`;
      bordes += `<path d="${d}" fill="none" stroke="#7d796c" stroke-width="1" fill-rule="evenodd"/>`;
    });
    if (ref.mpioSel && cruzaCaja(ref.mpioSel.geometry, caja)) {
      bordes += `<path d="${ruta(ref.mpioSel.geometry)}" fill="none" stroke="#333" stroke-width="2.2" fill-rule="evenodd"/>`;
    }
    (ref.viasVista || []).forEach((f) => lineasDe(f.geometry).forEach((ln) => {
      lineas += `<path d="${lin(ln)}" fill="none" stroke="#fff" stroke-width="3.4"/><path d="${lin(ln)}" fill="none" stroke="#8d8577" stroke-width="1.6"/>`;
    }));
    (ref.riosVista || []).forEach((f) => lineasDe(f.geometry).forEach((ln) => {
      lineas += `<path d="${lin(ln)}" fill="none" stroke="#5b9bd5" stroke-width="${f.properties && f.properties.c <= 1 ? 2.2 : 1.4}"/>`;
    }));
    (ref.veredasVista || []).forEach((f) => {
      const pr = f.properties || {};
      if (pr.lx == null || pr.ly == null) return;
      const [x, y] = v.P(pr.lx, pr.ly);
      if (x < 40 || x > MAPA.w - 40 || y < 16 || y > MAPA.h - 16) return;
      rotulos += `<text x="${txt(x)}" y="${txt(y)}" text-anchor="middle" class="r-vereda">${esc(String(pr.nombre || '').toUpperCase())}</text>`;
    });
    return { fondo, bordes, lineas, rotulos };
  }

  function formas(v, predio, lotes, elementos, colorDe, colorEl, prefijo) {
    const ruta = rutaPol(v.P), lin = rutaLin(v.P);
    let svg = '';
    lotes.forEach((l) => {
      if (!l.geojson) return;
      svg += `<path d="${ruta(l.geojson)}" fill="${colorDe(l)}" fill-opacity=".78" stroke="#fff" stroke-width="1.3" fill-rule="evenodd"/>`;
      if (esRastrojo(l)) svg += `<path d="${ruta(l.geojson)}" fill="url(#rayR)" fill-rule="evenodd"/>`;
    });
    elementos.forEach((e) => {
      if (!e.geojson) return;
      const col = colorEl(e);
      if (e.geometria === 'area') {
        svg += `<path d="${ruta(e.geojson)}" fill="${col}" fill-opacity=".3" stroke="${col}" stroke-width="1.8" stroke-dasharray="6 4" fill-rule="evenodd"/>`;
        return;
      }
      lineasDe(e.geojson).forEach((ln) => {
        svg += `<path d="${lin(ln)}" fill="none" stroke="#fff" stroke-width="4.5"/>`;
        svg += `<path d="${lin(ln)}" fill="none" stroke="${col}" stroke-width="2.6"${e.grupo === 'Vial' ? ' stroke-dasharray="7 4"' : ''}/>`;
      });
      if (e.geojson.type === 'Point') {
        const [x, y] = v.P(...e.geojson.coordinates);
        svg += `<circle cx="${txt(x)}" cy="${txt(y)}" r="5.5" fill="${col}" stroke="#fff" stroke-width="1.8"/>`;
      }
    });
    if (predio.geojson) {
      svg += `<path d="${ruta(predio.geojson)}" fill="none" stroke="#fff" stroke-width="5.5" fill-rule="evenodd"/>`;
      svg += `<path d="${ruta(predio.geojson)}" fill="none" stroke="#111" stroke-width="2.6" fill-rule="evenodd"/>`;
    }
    lotes.forEach((l) => {
      const r = l.geojson && anilloMayor(l.geojson);
      if (!r) return;
      const [x, y] = v.P(...centroAnillo(r));
      svg += `<circle cx="${txt(x)}" cy="${txt(y)}" r="9" fill="#fff" stroke="#222" stroke-width="1.3"/>` +
        `<text x="${txt(x)}" y="${txt(y + 3.8)}" text-anchor="middle" class="r-lote">${l.num_lote}</text>`;
    });
    return svg;
  }

  const esRastrojo = (l) => /rastrojo/i.test(l.cultivo || '');
  const RAYADO_R = '<pattern id="rayR" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="#4f7a2a" stroke-width="2"/></pattern>';
  // Colores de la propuesta de leyenda del equipo para los usos más comunes (los demás, los del portal)
  const PALETA = { 'Pastos y forrajes': '#d9cf5a', 'Piscicultura': '#35b6c4', 'Agricultura campesina (patio productivo)': '#d9826a',
    'Bosque / forestal': '#2e6b2f', 'Bosque de galería': '#16401c', 'Rastrojo (regeneración natural)': '#9cc56b', 'Humedal': '#3d6fc4' };
  const NATURAL = ['Conservación', 'Forestal', 'Descanso'];
  // Nombre corto y explicación sencilla del uso para la leyenda
  const DESC_USO = { 'Bosque de galería': 'monte a la orilla de quebradas y caños', 'Bosque / forestal': ['Bosque', ''],
    'Piscicultura': ['Piscicultura (estanques)', ''], 'Rastrojo (regeneración natural)': ['Rastrojo', 'monte que se está recuperando solo'],
    'Agricultura campesina (patio productivo)': ['Patio productivo', 'agricultura campesina'], 'Humedal': 'zona que se encharca o inunda' };
  function nombreUso(u) {
    const d = DESC_USO[u];
    if (Array.isArray(d)) return d;
    if (d) return [u, d];
    const m = /^(.*?)\s*\((.*)\)\s*$/.exec(u);
    return m ? [m[1], m[2]] : [u, ''];
  }
  const listaNum = (ns) => { const a = [...new Set(ns)].sort((x, y) => x - y); return a.length > 1 ? a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1] : String(a[0]); };

  // Cuadrícula en Origen Nacional: cruces, marco ajedrezado y coordenadas
  function cuadricula(v) {
    const vacio = { cruces: '', marco: '', rotulos: '' };
    if (!window.proj4) return vacio;
    let fw, inv;
    try { const t = window.proj4('EPSG:4326', ON); fw = (p) => t.forward(p); inv = (p) => t.inverse(p); } catch (e) { return vacio; }
    const W = MAPA.w, H = MAPA.h;
    const esq = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => fw(lonlat(v.x0 + x / v.S, v.y0 + y / v.S)));
    const e0 = Math.min(...esq.map((p) => p[0])), e1 = Math.max(...esq.map((p) => p[0]));
    const n0 = Math.min(...esq.map((p) => p[1])), n1 = Math.max(...esq.map((p) => p[1]));
    const pasos = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000];
    const paso = pasos.find((s) => (e1 - e0) / s <= 9) || 100000;
    const aPx = (e, n) => { const [lon, lat] = inv([e, n]); return v.P(lon, lat); };
    const fmt = (n) => Math.round(n).toLocaleString('es-CO');
    let cruces = '', rotulos = '';
    const xs = [], ys = [];
    for (let e = Math.ceil(e0 / paso) * paso; e <= e1; e += paso) {
      const [xa] = aPx(e, n1), [xb] = aPx(e, n0);
      const xm = (xa + xb) / 2;
      if (xm < 0 || xm > W) continue;
      xs.push(xm);
      if (xm > 30 && xm < W - 30) {
        rotulos += `<text x="${txt(MAPA.x + xa)}" y="${MAPA.y - 11}" text-anchor="middle">${fmt(e)} E</text>`;
        rotulos += `<text x="${txt(MAPA.x + xb)}" y="${MAPA.y + H + 19}" text-anchor="middle">${fmt(e)} E</text>`;
      }
      for (let n = Math.ceil(n0 / paso) * paso; n <= n1; n += paso) {
        const [x, y] = aPx(e, n);
        if (x > 6 && x < W - 6 && y > 6 && y < H - 6) cruces += `M${txt(x - 6)},${txt(y)}h12M${txt(x)},${txt(y - 6)}v12`;
      }
    }
    for (let n = Math.ceil(n0 / paso) * paso; n <= n1; n += paso) {
      const [, ya] = aPx(e0, n), [, yb] = aPx(e1, n);
      const ym = (ya + yb) / 2;
      if (ym < 0 || ym > H) continue;
      ys.push(ym);
      if (ym > 40 && ym < H - 40) {
        rotulos += `<text transform="translate(${MAPA.x - 12},${txt(MAPA.y + ya)}) rotate(-90)" text-anchor="middle">${fmt(n)} N</text>`;
        rotulos += `<text transform="translate(${MAPA.x + W + 15},${txt(MAPA.y + yb)}) rotate(90)" text-anchor="middle">${fmt(n)} N</text>`;
      }
    }
    // Marco ajedrezado: tramos negros y blancos que cambian en cada línea de la cuadrícula
    const B = 5;
    const tramos = (cortes, largo) => { const c = [0].concat(cortes.filter((x) => x > 0 && x < largo).sort((a, b) => a - b), [largo]); return c.slice(1).map((x, i) => [c[i], x, i % 2]); };
    let marco = '';
    tramos(xs, W).forEach(([a, b, k]) => {
      marco += `<i style="left:${txt(MAPA.x + a)}px;top:${MAPA.y - B}px;width:${txt(b - a)}px;height:${B}px;background:${k ? '#fff' : '#111'}"></i>`;
      marco += `<i style="left:${txt(MAPA.x + a)}px;top:${MAPA.y + H}px;width:${txt(b - a)}px;height:${B}px;background:${k ? '#fff' : '#111'}"></i>`;
    });
    tramos(ys, H).forEach(([a, b, k]) => {
      marco += `<i style="left:${MAPA.x - B}px;top:${txt(MAPA.y + a)}px;width:${B}px;height:${txt(b - a)}px;background:${k ? '#fff' : '#111'}"></i>`;
      marco += `<i style="left:${MAPA.x + W}px;top:${txt(MAPA.y + a)}px;width:${B}px;height:${txt(b - a)}px;background:${k ? '#fff' : '#111'}"></i>`;
    });
    marco += `<i style="left:${MAPA.x - B}px;top:${MAPA.y - B}px;width:${W + 2 * B}px;height:${H + 2 * B}px;border:.8px solid #111"></i>`;
    return { cruces: cruces ? `<path d="${cruces}" stroke="#6f6f6f" stroke-width=".9" fill="none"/>` : '', marco, rotulos };
  }

  // ---------------- Mapas de localización ----------------
  function proyMini(caja, w, h, pad) {
    const [a, b, c, d] = caja;
    const k = Math.cos(((b + d) / 2) * Math.PI / 180);
    const ancho = Math.max((c - a) * k, 1e-9), alto = Math.max(d - b, 1e-9);
    const s = Math.min((w - 2 * pad) / ancho, (h - 2 * pad) / alto);
    const ox = (w - ancho * s) / 2, oy = (h - alto * s) / 2;
    return (lon, lat) => [ox + (lon - a) * k * s, oy + (d - lat) * s];
  }
  function rutaMini(P) {
    return (g) => anillos(g).map((p) => p.map((r) => {
      let out = '', ux = null, uy = null;
      r.forEach(([lon, lat], i) => {
        const [x, y] = P(lon, lat);
        if (i && Math.abs(x - ux) < 0.6 && Math.abs(y - uy) < 0.6 && i < r.length - 1) return;
        out += (out ? 'L' : 'M') + txt(x) + ',' + txt(y); ux = x; uy = y;
      });
      return out + 'Z';
    }).join('')).join('');
  }
  const halo = (x, y, t, cls) => `<text x="${txt(x)}" y="${txt(y)}" text-anchor="middle" class="${cls}">${esc(t)}</text>`;

  function insetDpto(ref, w, h) {
    const mpios = ref.mpios;
    const P = proyMini(cajaDe(mpios.map((f) => f.geometry)), w, h, 8), ruta = rutaMini(P);
    let s = mpios.map((f) => `<path d="${ruta(f.geometry)}" fill="${f === ref.mpioSel ? '#d9512c' : '#f2f0ea'}" stroke="${f === ref.mpioSel ? '#7a2a12' : '#a8a495'}" stroke-width="${f === ref.mpioSel ? 1 : 0.6}" fill-rule="evenodd"/>`).join('');
    if (ref.mpioSel) {
      const pr = ref.mpioSel.properties || {};
      const c = pr.lx != null ? [pr.lx, pr.ly] : centroAnillo(anilloMayor(ref.mpioSel.geometry));
      const [x, y] = P(...c);
      s += halo(x, y - 9, pr.nombre || '', 'r-mini');
    }
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
  }

  function insetMpio(ref, w, h, cajaPredio) {
    if (!ref.mpioSel) return '<p class="sin-capa">Municipio sin cartografía de referencia.</p>';
    const [a, b, c, d] = cajaDe([ref.mpioSel.geometry]);
    const mx = (c - a) * 0.14, my = (d - b) * 0.14;
    const P = proyMini([a - mx, b - my, c + mx, d + my], w, h, 0), ruta = rutaMini(P);
    let s = `<defs>${RAYADO('rayP')}</defs><rect width="${w}" height="${h}" fill="#fff"/>`;
    ref.mpios.forEach((f) => { if (f !== ref.mpioSel) s += `<path d="${ruta(f.geometry)}" fill="url(#rayP)" stroke="#6f6b5f" stroke-width=".9" fill-rule="evenodd"/>`; });
    s += `<path d="${ruta(ref.mpioSel.geometry)}" fill="#fff" stroke="none" fill-rule="evenodd"/>`;
    (ref.veredasMpio || []).forEach((f) => {
      s += `<path d="${ruta(f.geometry)}" fill="${f === ref.verSel ? '#dfe9cf' : 'none'}" stroke="#c9c4b5" stroke-width=".5" fill-rule="evenodd"/>`;
    });
    s += `<path d="${ruta(ref.mpioSel.geometry)}" fill="none" stroke="#111" stroke-width="1.8" fill-rule="evenodd"/>`;
    // Vecinos con su nombre, como en el atlas (sin que los nombres se monten entre sí)
    const puestos = [];
    ref.mpios.forEach((f) => {
      if (f === ref.mpioSel) return;
      const pr = f.properties || {};
      if (pr.lx == null) return;
      let [x, y] = P(pr.lx, pr.ly);
      if (x < -60 || x > w + 60 || y < -20 || y > h + 20) return;
      const t = String(pr.nombre || '').toUpperCase(), mw = t.length * 2.6 + 3;
      x = Math.max(mw, Math.min(w - mw, x)); y = Math.max(10, Math.min(h - 5, y));
      if (puestos.some(([px, py, pw]) => Math.abs(px - x) < pw + mw && Math.abs(py - y) < 10)) return;
      puestos.push([x, y, mw]);
      s += halo(x, y, t, 'r-vecino');
    });
    // Extensión de la plancha y punto del predio
    const [x0, y0] = P(cajaPredio[0], cajaPredio[3]), [x1, y1] = P(cajaPredio[2], cajaPredio[1]);
    if (x1 - x0 > 6) s += `<rect x="${txt(x0)}" y="${txt(y0)}" width="${txt(x1 - x0)}" height="${txt(y1 - y0)}" fill="none" stroke="#111" stroke-width="1"/>`;
    if (ref.punto) {
      const [x, y] = P(...ref.punto);
      s += `<circle cx="${txt(x)}" cy="${txt(y)}" r="3.6" fill="#c62828" stroke="#fff" stroke-width="1.1"/>`;
    }
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
  }

  // ---------------- Una plancha ----------------
  function plancha(cfg) {
    const { v, ref, titulo, sub, predio: p, lotes, elementos, colorDe, colorEl, prefijo, logos, tecnico, nomDpto, cajaPredio } = cfg;
    const area = (l) => Number(l.area_sig_ha != null ? l.area_sig_ha : (l.area_declarada_ha || 0)) || 0;
    const mes = new Date().toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
    const ctx = contexto(v, ref), grid = cuadricula(v);

    // Leyenda: cada uso con su color, los lotes donde está y el área (las áreas suman exacto el área del predio)
    const usos = {};
    lotes.forEach((l) => { if (!l.geojson) return; const k = l.cultivo || 'Sin uso definido';
      const u = usos[k] = usos[k] || { col: colorDe(l), ha: 0, nums: [], rastrojo: esRastrojo(l), galeria: /galer/i.test(k),
        natural: NATURAL.includes(l.tipo_cobertura) || /bosque|rastrojo|humedal|sabana natural \(herbazal\)/i.test(k) }; u.ha += area(l); u.nums.push(l.num_lote); });
    // Primero los usos productivos y después las coberturas naturales, cada grupo de mayor a menor área
    const lista = Object.entries(usos).sort((a, b) => (a[1].natural - b[1].natural) || (b[1].ha - a[1].ha));
    const total = Number(p.area_sig_ha) || lista.reduce((t, [, x]) => t + x.ha, 0);
    const suma = lista.reduce((t, [, x]) => t + x.ha, 0);
    const hueco = total - suma >= 0.005 ? total - suma : 0;
    // Si los lotes suman más que el predio (no debería pasar), no se fuerza el cuadre
    const rep = repartir(lista.map(([, x]) => x.ha).concat(hueco ? [hueco] : []), suma - total > 0.02 ? suma : total);
    const filaUso = ([u, x], i) => {
      const [nom, desc] = nombreUso(u);
      const fondo = x.rastrojo ? `background:repeating-linear-gradient(45deg, ${x.col} 0 3px, #4f7a2a 3px 4.5px)`
        : `background:${x.col}${x.galeria ? ';border:1.6px solid #000' : ''}`;
      const salto = i > 0 && x.natural && !lista[i - 1][1].natural ? ' lu-grupo' : '';
      return `<div class="lu${salto}"><i class="s-caja" style="${fondo}"></i><div class="lu-t"><b>${esc(nom)}</b> <span>(lote${x.nums.length > 1 ? 's' : ''} ${listaNum(x.nums)})</span>${desc ? `<small>${esc(desc)}</small>` : ''}</div><em>${num(rep[i], 2, true)} ha</em></div>`;
    };
    const filasUso = lista.map(filaUso).join('') + (hueco ? `<div class="lu"><i class="s-caja" style="background:#fff;border:1px dashed #999"></i><div class="lu-t"><b>Área sin lote</b></div><em>${num(rep[rep.length - 1], 2, true)} ha</em></div>` : '');
    const els = {};
    elementos.forEach((e) => { if (e.geojson && !els[e.tipo]) els[e.tipo] = [colorEl(e), e.geometria, e.grupo]; });
    const item = (simb, t) => `<div class="cv">${simb}<span>${t}</span></div>`;
    const caja = (estilo) => `<i class="s-caja" style="${estilo}"></i>`;
    const otros = [item(caja('border:2.4px solid #111;background:#fff'), 'Límite del predio')]
      .concat(Object.entries(els).map(([t, [col, g, gr]]) => item(g === 'punto' ? `<i class="s-punto" style="background:${col}"></i>`
        : g === 'area' ? caja(`background:${col};opacity:.45;border:1px dashed ${col}`)
          : `<i class="s-linea" style="${gr === 'Vial' ? 'border-top:3px dashed ' + col : 'border-top:3px solid ' + col}"></i>`, esc(t))))
      .concat((ref.riosVista || []).length ? [item('<i class="s-linea" style="border-top:2px solid #5b9bd5"></i>', 'Ríos y quebradas')] : [])
      .concat((ref.viasVista || []).length ? [item('<i class="s-linea" style="border-top:2px solid #8d8577"></i>', 'Vías')] : [])
      .concat(ref.verSel ? [item(caja('border:1px solid #7d796c;background:#fff'), 'Vereda del predio')] : [])
      .concat((ref.veredasVista || []).length > (ref.verSel ? 1 : 0) ? [item(`<i class="s-caja rayado"></i>`, 'Vereda vecina')] : [])
      .concat([item('<i class="s-num">8</i>', 'Número de lote')]);
    // Alto de los mapas de localización según lo que ocupe la leyenda (la columna no puede pisar los logos)
    const altoLey = lista.reduce((t, [u]) => t + (nombreUso(u)[1] ? 24 : 14.5), 0) + (hueco ? 14.5 : 0) + Math.ceil(otros.length / 2) * 15.5;
    const altoMini = Math.max(80, Math.min(150, Math.floor(600 - 285 - altoLey)));
    const anchoMini = Math.floor((COL.w - 8) / 2) - 2;
    const leyenda = `<div class="ley-cab"><span>Leyenda – usos del predio</span><span>Área total: ${num(total, 2, true)} ha</span></div>
      <div class="lu-col"><span>Uso y lotes donde está</span><span>Área</span></div>
      <div class="lus">${filasUso}</div>
      <div class="ley-sub">Otros elementos del mapa</div>
      <div class="cvs">${otros.join('')}</div>`;

    // Escala (barra de 4 tramos, como en el atlas)
    const latC = lonlat(v.x0 + MAPA.w / (2 * v.S), v.y0 + MAPA.h / (2 * v.S))[1];
    const mPorPx = 40075016.686 * Math.cos(latC * Math.PI / 180) / (256 * v.S);
    const opc = [20, 40, 50, 100, 200, 250, 400, 500, 1000, 2000, 2500, 4000, 5000, 10000, 20000, 40000];
    let largo = opc[0]; opc.forEach((o) => { if (o / mPorPx <= 150) largo = o; });
    const px = largo / mPorPx, km = largo >= 1000;
    const etq = (m) => km ? num(m / 1000, 2) : num(m, 0);
    let barra = '';
    for (let i = 0; i < 4; i++) {
      barra += `<rect x="${txt(i * px / 4)}" y="12" width="${txt(px / 4)}" height="5" fill="${i % 2 ? '#fff' : '#111'}" stroke="#111" stroke-width=".7"/>`;
      barra += `<text x="${txt(i * px / 4)}" y="8" text-anchor="middle">${etq(i * largo / 4)}</text>`;
    }
    barra += `<text x="${txt(px)}" y="8" text-anchor="middle">${etq(largo)}</text><text x="${txt(px + 8)}" y="8">${km ? 'km' : 'm'}</text>`;
    const den = mPorPx / (MM_POR_PX / 1000);
    const escNum = Math.round(den / 100) * 100 || Math.round(den);

    return `<div class="pagina">
      <div class="cab">
        <div class="cab-p">Plan de Zonificación Ambiental</div>
        <div class="cab-t">${esc(titulo)} – ${esc(String(p.nombre || p.cod_predio || '').toUpperCase())}</div>
        <div class="cab-s">${esc(sub)}</div>
        <img class="cab-logo" src="${esc(logos.zap)}" alt="ZAP · Zonificación Ambiental Participativa"></div>
      <div class="ajedrez">${grid.marco}</div>
      <svg class="marco" width="${PW}" height="${PH}" viewBox="0 0 ${PW} ${PH}"><g class="coord">${grid.rotulos}</g></svg>
      <div class="mapa" style="left:${MAPA.x}px;top:${MAPA.y}px;width:${MAPA.w}px;height:${MAPA.h}px">
        <svg width="${MAPA.w}" height="${MAPA.h}" viewBox="0 0 ${MAPA.w} ${MAPA.h}">
          <defs>${RAYADO('rayM')}${RAYADO_R}</defs>
          <rect width="${MAPA.w}" height="${MAPA.h}" fill="#fff"/>
          ${ctx.fondo}${grid.cruces}${ctx.bordes}${ctx.lineas}${ctx.rotulos}
          ${formas(v, p, lotes, elementos, colorDe, colorEl, prefijo)}
        </svg>
      </div>
      <div class="col" style="left:${COL.x}px;width:${COL.w}px">
        <div class="pan-t">Localización</div>
        <div class="ubic2">
          <div><div class="pan-m">${ref.mpios.length ? insetDpto(ref, anchoMini, altoMini) : '<p class="sin-capa">Sin cartografía de referencia.</p>'}</div>
            <div class="pan-c">Departamento del ${esc(nomDpto)}</div></div>
          <div><div class="pan-m">${insetMpio(ref, anchoMini, altoMini, cajaPredio)}</div>
            <div class="pan-c">Municipio de ${esc(p.municipio || '—')}</div></div>
        </div>
        ${leyenda}
        <div class="ne">
          <div class="norte"><svg width="40" height="58" viewBox="-20 -30 40 58">
            <defs><pattern id="rayN" patternUnits="userSpaceOnUse" width="3" height="3" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="3" stroke="#111" stroke-width="1"/></pattern></defs>
            <path d="M0,-26 L0,10 L-12,22 Z" fill="url(#rayN)" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/>
            <path d="M0,-26 L12,22 L0,10 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg></div>
          <div class="esc"><svg width="${Math.ceil(px + 26)}" height="20" class="barra"><g transform="translate(6,0)">${barra}</g></svg>
            <b>Escala 1:${num(escNum, 0)}</b>
            <small>Impresión en A4 horizontal (297 × 210 mm)<br>MAGNA-SIRGAS / Origen Nacional (EPSG:9377)</small></div>
        </div>
        <div class="fuentes">Fuentes: predio, lotes y elementos – Sigpredial (CBS), levantados en campo con la familia; veredas, municipios, ríos y vías – capas base Sigpredial.<br>
          ${tecnico ? 'Elaboró: ' + esc(tecnico) + '<br>' : ''}Corporación Biocomercio Sostenible · ${esc(mes)}</div>
      </div>
      <div class="pie">
        <img class="l-cbs" src="${esc(logos.cbs)}" alt="Corporación Biocomercio Sostenible">
        <img class="l-inst" src="${esc(logos.inst)}" alt="Fondo para la Vida y la Biodiversidad · Ministerio de Ambiente · Instituto Humboldt">
      </div>
    </div>`;
  }

  // ---------------- Documento ----------------
  const ESTILO = `
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9e5da; font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; color: #1d2a1d; }
  .barra-acc { position: sticky; top: 0; z-index: 9; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; padding: 10px; background: ${VERDE}; }
  .barra-acc button { font: inherit; font-weight: 700; padding: 7px 14px; border-radius: 6px; border: 0; cursor: pointer; background: #fff; color: ${VERDE}; }
  .barra-acc button.pri { background: ${ORO}; color: #2a1d00; }
  .barra-acc button:disabled { opacity: .6; cursor: wait; }
  .barra-acc .estado { color: #fff; font-size: 13px; }
  .pagina { position: relative; width: ${PW}px; height: ${PH}px; margin: 14px auto; background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.18); overflow: hidden;
    border: 2px solid ${VERDE}; }
  .cab { position: absolute; left: 0; top: 0; width: 100%; height: 84px; background: ${VERDE}; border-bottom: 5px solid ${ORO}; padding: 8px 22px 0; color: #fff; }
  .cab { padding-right: 200px; }
  .cab-logo { position: absolute; right: 18px; top: 12px; height: 58px; }
  .cab-p { font-size: 13px; font-weight: 700; color: #9cc56b; margin-bottom: 3px; }
  .cab-t { font-size: 23px; font-weight: 700; letter-spacing: .01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cab-s { font-size: 11.5px; color: #dfe8d8; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .marco { position: absolute; left: -2px; top: -2px; }
  .ajedrez i { position: absolute; display: block; margin: -2px 0 0 -2px; }
  .coord text { font-size: 8.2px; fill: #333; }
  .mapa { position: absolute; overflow: hidden; background: #fff; }
  .mapa svg { display: block; }
  .r-vereda { font-size: 10px; font-weight: 700; fill: #6f6b5f; letter-spacing: .06em; paint-order: stroke; stroke: #fff; stroke-width: 3px; }
  .r-lote { font-size: 10px; font-weight: 700; fill: #111; }
  .col { position: absolute; top: 108px; }
  .pan-t { background: ${VERDE}; color: #fff; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .03em;
    padding: 5px 8px 4px; border-bottom: 2.5px solid ${ORO}; }
  .pan-m { border: 1px solid #555; margin: 4px 0 9px; background: #fff; }
  .pan-m svg { display: block; }
  .ubic2 { display: flex; gap: 8px; margin-bottom: 8px; }
  .ubic2 .pan-m { margin: 4px 0 2px; }
  .pan-c { font-size: 8.8px; font-weight: 700; color: #333; text-align: center; }
  .r-mini { font-size: 8.5px; fill: #222; paint-order: stroke; stroke: #fff; stroke-width: 2.5px; }
  .r-vecino { font-size: 7px; font-weight: 700; fill: #555; paint-order: stroke; stroke: #fff; stroke-width: 2.5px; }
  .sin-capa { font-size: 11px; color: #5b665a; padding: 34px 6px; text-align: center; margin: 0; }
  .ley-cab { display: flex; justify-content: space-between; background: ${VERDE}; color: #fff; font-size: 10.5px; font-weight: 700; padding: 5px 8px 4px;
    border-bottom: 2.5px solid ${ORO}; text-transform: uppercase; letter-spacing: .02em; }
  .ley-cab span:last-child { text-transform: none; font-weight: 600; }
  .lus { margin: 5px 0 4px; }
  .lu { display: flex; align-items: flex-start; gap: 6px; font-size: 9.5px; line-height: 1.2; padding: 1.5px 0; }
  .lu .s-caja { margin-top: 1px; border: .8px solid #555; }
  .lu-grupo { margin-top: 6px; }
  .lu-col { display: flex; justify-content: space-between; font-size: 8px; color: #777; margin: 4px 0 0; padding-left: 24px; }
  .lu-t { flex: 1; min-width: 0; }
  .lu-t span { color: #666; }
  .lu-t small { display: block; color: #666; font-size: 8.3px; }
  .lu em { font-style: normal; white-space: nowrap; }
  .ley-sub { background: #ececec; color: #444; font-size: 9px; font-weight: 700; text-transform: uppercase; padding: 3px 6px; border-radius: 3px; margin-top: 3px; }
  .s-num { flex: none; display: inline-block; width: 15px; height: 15px; border: 1.2px solid #222; border-radius: 50%; text-align: center; font-style: normal;
    font-weight: 700; font-size: 8.5px; line-height: 13px; margin: 0 1.5px; }
  .cvs { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; margin: 5px 0 4px; font-size: 9px; line-height: 1.15; }
  .cv { display: flex; align-items: center; gap: 5px; min-width: 0; }
  .cv span { min-width: 0; }
  .cv em { font-style: normal; color: #666; }
  .s-caja { flex: none; display: inline-block; width: 18px; height: 11px; }
  .s-caja.rayado { border: 1px solid #7d796c; background: repeating-linear-gradient(45deg, #fff 0 2.5px, #9e9a8c 2.5px 3.5px); }
  .s-linea { flex: none; display: inline-block; width: 18px; height: 0; }
  .s-punto { flex: none; display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin: 0 4.5px; box-shadow: 0 0 0 1px #fff, 0 0 0 1.6px #999; }
  .s-lote { flex: none; font-style: normal; font-weight: 700; font-size: 8.5px; width: 18px; text-align: center; }
  .ne { display: flex; gap: 8px; align-items: center; margin-top: 4px; }
  .norte { border: 1px solid #555; padding: 3px 6px; }
  .esc { font-size: 9px; }
  .esc b { display: block; font-size: 10.5px; margin: 3px 0 2px; }
  .esc small { display: block; font-size: 7.6px; color: #444; line-height: 1.3; }
  .barra text { font-size: 8px; fill: #111; }
  .fuentes { font-size: 7.4px; color: #444; line-height: 1.35; margin-top: 7px; }
  .pie { position: absolute; left: 22px; right: 22px; bottom: 6px; height: 74px; border-top: 2px solid ${ORO}; display: flex; align-items: center; justify-content: space-between; }
  .pie { justify-content: space-between; padding: 0 10px; }
  .l-inst { height: 66px; }
  .l-cbs { height: 50px; }
  .l-col { display: flex; align-items: center; gap: 12px; color: #3e6b2f; font-size: 15px; }
  .l-col img { height: 50px; }
  .aviso-p { text-align: center; padding: 120px 30px; color: #5b665a; font-size: 15px; }
  @media print {
    body { background: #fff; }
    .barra-acc { display: none; }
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
  // Si la columna derecha no cabe sobre los logos, se reduce un poco para que nunca se monte
  function ajustarColumnas() {
    document.querySelectorAll('.pagina').forEach(function (pg) {
      var col = pg.querySelector('.col'), pie = pg.querySelector('.pie');
      if (!col || !pie) return;
      var w = Number(col.dataset.ancho || (col.dataset.ancho = col.offsetWidth));
      col.style.transform = ''; col.style.width = w + 'px';
      var lim = pie.offsetTop - 8, alto = col.offsetHeight;
      if (col.offsetTop + alto > lim) {
        var k = (lim - col.offsetTop) / alto;
        col.style.transformOrigin = 'top left'; col.style.transform = 'scale(' + k.toFixed(3) + ')'; col.style.width = (w / k).toFixed(1) + 'px';
      }
    });
  }
  ajustarColumnas();
  window.addEventListener('load', ajustarColumnas);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustarColumnas);
  function lienzo(pag) { return html2canvas(pag, { scale: 2.5, backgroundColor: '#ffffff' }); }
  function estado(t) { document.getElementById('estado').textContent = t || ''; }
  async function descargarPDF(b) {
    var txt = b.textContent; b.disabled = true; b.textContent = 'Generando PDF…'; estado('');
    try {
      await herramientas();
      var pags = document.querySelectorAll('.pagina'), pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
      for (var i = 0; i < pags.length; i++) {
        var c = await lienzo(pags[i]);
        if (i) pdf.addPage();
        pdf.addImage(c.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, 297, 210);
      }
      pdf.save(document.body.dataset.archivo + '.pdf');
    } catch (e) { alert('No se pudo generar el PDF: ' + (e && e.message ? e.message : e)); }
    b.disabled = false; b.textContent = txt;
  }
  async function descargarPNG(b, n) {
    var txt = b.textContent; b.disabled = true; b.textContent = 'Generando imagen…'; estado('');
    try {
      await herramientas();
      var pag = document.querySelectorAll('.pagina')[n], c = await lienzo(pag);
      var a = document.createElement('a'); a.download = pag.dataset.archivo + '.png'; a.href = c.toDataURL('image/png'); a.click();
    } catch (e) { alert('No se pudo generar la imagen: ' + (e && e.message ? e.message : e)); }
    b.disabled = false; b.textContent = txt;
  }`;

  // ---------------- Armado ----------------
  async function construir(d) {
    const p = d.predio;
    const cod = String(p.cod_mpio || '').slice(0, 2);
    const [nomDpto, carpeta] = DPTO[cod] || ['—', null];
    const base = d.base || '';
    const ruta = (n) => base + 'capas/' + carpeta + '/' + n + '.geojson';
    const [municipios, veredas, rios, vias, zap, inst, cbs] = await Promise.all([
      carpeta ? capa(ruta('municipios')).catch(() => null) : null,
      carpeta ? capa(ruta('veredas')).catch(() => null) : null,
      carpeta ? capa(ruta('rios')).catch(() => null) : null,
      carpeta ? capa(ruta('vias')).catch(() => null) : null,
      aDataURL(base + 'img/logo-zap-blanco.png'), aDataURL(base + 'img/logos-socios-zap.png'), aDataURL(base + 'img/logo-cbs-horizontal.png')]);

    const conGeom = (x) => (x || []).filter((e) => e.geojson);
    const lotes = conGeom(d.lotes), lotesP = conGeom(d.lotesProp);
    const elementos = conGeom(d.elementos), elementosP = conGeom(d.elementosProp);
    if (!p.geojson && !lotes.length && !lotesP.length) return { pags: [], aviso: 'El predio aún no tiene límite ni lotes dibujados: no hay qué mapear.' };
    const pags = [];
    if (d.cual !== 'futuro') pags.push({ id: 'actual', titulo: 'MAPA ACTUAL DEL PREDIO', lotes, elementos, prefijo: 'L' });
    if (d.cual !== 'actual' && (lotesP.length || elementosP.length)) {
      pags.push({ id: 'futuro', titulo: 'MAPA FUTURO DEL PREDIO', lotes: lotesP, elementos: elementosP, prefijo: 'P' });
    }
    if (!pags.length) return { pags: [], aviso: 'El predio aún no tiene finca soñada dibujada.' };

    // Misma extensión en las dos planchas, para compararlas
    const todas = [p.geojson].concat(lotes.concat(lotesP, elementos, elementosP).map((x) => x.geojson)).filter(Boolean);
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    todas.forEach((g) => coords(g).forEach(([lon, lat]) => {
      const [x, y] = mundo(lon, lat); bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
    }));
    const v = vista([bx0, by0, bx1, by1], 0.8);

    // Referencias: municipio, vereda, ríos y vías que caen en la plancha
    let punto = (p.longitud != null && p.latitud != null) ? [Number(p.longitud), Number(p.latitud)] : null;
    if (!punto) punto = lonlat((bx0 + bx1) / 2, (by0 + by1) / 2);
    const mpios = municipios ? municipios.features.filter((f) => f.geometry) : [];
    const mpioSel = mpios.find((f) => String(f.properties.cod_mpio) === String(p.cod_mpio)) || null;
    const veredasMpio = veredas ? veredas.features.filter((f) => f.geometry && String(f.properties.cod_mpio) === String(p.cod_mpio)) : [];
    const verSel = veredasMpio.find((f) => enGeom(punto, f.geometry)) || null;
    const [la0, lb0, la1, lb1] = v.ll;
    const dentro = (g) => coords(g).some(([x, y]) => x >= la0 && x <= la1 && y >= lb0 && y <= lb1);
    const enVista = (fc) => (fc ? fc.features.filter((f) => f.geometry && cruzaCaja(f.geometry, v.ll) && dentro(f.geometry)) : []);
    const ref = { mpios, mpioSel, veredasMpio, verSel, punto,
      veredasVista: enVista(veredas), riosVista: enVista(rios), viasVista: enVista(vias) };

    const nomVereda = p.vereda || (verSel && verSel.properties.nombre) || '';
    const sub = [`Departamento del ${nomDpto}`, `Municipio de ${p.municipio || '—'}`, nomVereda ? (/^vereda/i.test(nomVereda) ? nomVereda : 'Vereda ' + nomVereda) : null,
      `Código ${p.cod_predio}`, p.cod_humboldt ? `Código Humboldt ${p.cod_humboldt}` : null, p.area_sig_ha != null ? `${num(p.area_sig_ha, 2, true)} ha` : null].filter(Boolean).join('  ·  ');
    const nomArch = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_');
    const html = pags.map((pg) => plancha({ v, ref, titulo: pg.titulo, sub, predio: p, lotes: pg.lotes, elementos: pg.elementos,
      colorDe: (l) => PALETA[l.cultivo] || d.colorDe(l), colorEl: d.colorElemento || (() => '#1e88e5'), prefijo: pg.prefijo, logos: { zap, inst, cbs }, tecnico: d.tecnico, nomDpto, cajaPredio: v.ll })
      .replace('<div class="pagina">', `<div class="pagina" data-archivo="Mapa_${pg.id === 'actual' ? 'finca_hoy' : 'finca_sonada'}_${nomArch(p.cod_predio)}">`));
    return { pags, html, archivo: 'Mapas_' + nomArch(p.cod_predio) };
  }

  async function abrir(d) {
    const w = window.open('', '_blank');
    if (!w) { alert('El navegador bloqueó la ventana de los mapas. Permita las ventanas emergentes para este sitio.'); return null; }
    w.document.open();
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Mapas ${esc(d.predio.cod_predio)}</title>
      <style>${ESTILO}</style></head><body><div class="barra-acc"><span class="estado">Preparando los mapas…</span></div></body></html>`);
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
        <div class="barra-acc">${botones}<button onclick="window.close()">Cerrar</button><span id="estado" class="estado"></span></div>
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
