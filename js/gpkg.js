// =====================================================================
// gpkg.js · Arma un GeoPackage (.gpkg) en el navegador con sql.js
// ---------------------------------------------------------------------
// GeoPackage es una base SQLite con unas tablas de catálogo y la geometría
// en «GeoPackage Binary» (encabezado GP + WKB). ArcGIS Pro y QGIS lo abren
// directamente. Se usa para el paquete SIG del tablero (sql/89).
// =====================================================================
(function () {
  'use strict';
  const SQLJS = 'https://cdn.jsdelivr.net/npm/sql.js@1.10.3/dist/';
  const WKT_9377 = 'PROJCS["MAGNA-SIRGAS 2018 / Origen-Nacional",GEOGCS["MAGNA-SIRGAS 2018",DATUM["Marco_Geocentrico_Nacional_de_Referencia_2018",SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],AUTHORITY["EPSG","1329"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","20046"]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",4],PARAMETER["central_meridian",-73],PARAMETER["scale_factor",0.9992],PARAMETER["false_easting",5000000],PARAMETER["false_northing",2000000],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AUTHORITY["EPSG","9377"]]';
  const WKT_4326 = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]]';

  let sqlPromesa = null;
  function cargarSqlJs() {
    if (sqlPromesa) return sqlPromesa;
    sqlPromesa = new Promise((ok, mal) => {
      if (typeof window !== 'undefined' && window.initSqlJs) return ok(window.initSqlJs);
      const s = document.createElement('script');
      s.src = SQLJS + 'sql-wasm.js';
      s.onload = () => ok(window.initSqlJs);
      s.onerror = () => mal(new Error('No se pudo cargar sql.js'));
      document.head.appendChild(s);
    }).then((init) => init({ locateFile: (f) => SQLJS + f }));
    return sqlPromesa;
  }

  // ---------- WKB (little endian) ----------
  class Escritor {
    constructor() { this.partes = []; this.n = 0; }
    u8(v) { const b = new Uint8Array([v]); this.partes.push(b); this.n += 1; }
    u32(v) { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v, true); this.partes.push(new Uint8Array(b.buffer)); this.n += 4; }
    i32(v) { const b = new DataView(new ArrayBuffer(4)); b.setInt32(0, v, true); this.partes.push(new Uint8Array(b.buffer)); this.n += 4; }
    f64(v) { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, v, true); this.partes.push(new Uint8Array(b.buffer)); this.n += 8; }
    bytes(u) { this.partes.push(u); this.n += u.length; }
    fin() { const r = new Uint8Array(this.n); let o = 0; for (const p of this.partes) { r.set(p, o); o += p.length; } return r; }
  }
  function wkbPoligono(w, anillos) {
    w.u8(1); w.u32(3); w.u32(anillos.length);
    for (const a of anillos) { w.u32(a.length); for (const [x, y] of a) { w.f64(x); w.f64(y); } }
  }
  function wkbLinea(w, pts) {
    w.u8(1); w.u32(2); w.u32(pts.length);
    for (const [x, y] of pts) { w.f64(x); w.f64(y); }
  }
  function wkb(g) {
    const w = new Escritor();
    if (g.type === 'Point') { w.u8(1); w.u32(1); w.f64(g.coordinates[0]); w.f64(g.coordinates[1]); }
    else if (g.type === 'LineString') { w.u8(1); w.u32(5); w.u32(1); wkbLinea(w, g.coordinates); }
    else if (g.type === 'MultiLineString') { w.u8(1); w.u32(5); w.u32(g.coordinates.length); g.coordinates.forEach((l) => wkbLinea(w, l)); }
    else if (g.type === 'Polygon') { w.u8(1); w.u32(6); w.u32(1); wkbPoligono(w, g.coordinates); }
    else if (g.type === 'MultiPolygon') { w.u8(1); w.u32(6); w.u32(g.coordinates.length); g.coordinates.forEach((p) => wkbPoligono(w, p)); }
    else throw new Error('Geometría no soportada: ' + g.type);
    return w.fin();
  }
  function caja(g) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const rec = (c) => { if (typeof c[0] === 'number') { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); } else c.forEach(rec); };
    rec(g.coordinates);
    return [x0, y0, x1, y1];
  }
  // GeoPackage Binary: «GP», versión 0, banderas (little endian + caja XY), srs_id, caja, WKB
  function gpb(g, srs) {
    const w = new Escritor();
    const [x0, y0, x1, y1] = caja(g);
    w.u8(0x47); w.u8(0x50); w.u8(0); w.u8(0b00000011); w.i32(srs);
    w.f64(x0); w.f64(x1); w.f64(y0); w.f64(y1);
    w.bytes(wkb(g));
    return w.fin();
  }

  // capas: [{ nombre, descripcion, geom: 'MULTIPOLYGON'|'MULTILINESTRING'|'POINT', campos: [[nombre, 'TEXT'|'REAL'|'INTEGER']], features }]
  // Las coordenadas de las features deben venir ya en el sistema srs (9377 por defecto).
  async function crear(capas, srs = 9377) {
    const SQL = await cargarSqlJs();
    const db = new SQL.Database();
    db.run('PRAGMA application_id = 1196444487; PRAGMA user_version = 10300;');
    db.run(`CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY, organization TEXT NOT NULL,
      organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
      CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE,
      description TEXT DEFAULT '', last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER, CONSTRAINT fk_gc_r_srs_id FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id));
      CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL,
      srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL, CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name));`);
    const srsIns = db.prepare('INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)');
    srsIns.run(['Undefined cartesian SRS', -1, 'NONE', -1, 'undefined', '']);
    srsIns.run(['Undefined geographic SRS', 0, 'NONE', 0, 'undefined', '']);
    srsIns.run(['WGS 84 geodetic', 4326, 'EPSG', 4326, WKT_4326, '']);
    srsIns.run(['MAGNA-SIRGAS 2018 / Origen-Nacional', 9377, 'EPSG', 9377, WKT_9377, 'Origen Nacional']);
    srsIns.free();
    for (const c of capas) {
      const t = c.nombre.replace(/[^A-Za-z0-9_]/g, '_');
      const cols = c.campos.map(([n, tipo]) => `"${n}" ${tipo}`).join(', ');
      db.run(`CREATE TABLE "${t}" (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom ${c.geom}${cols ? ', ' + cols : ''})`);
      const ins = db.prepare(`INSERT INTO "${t}" (geom${c.campos.map(([n]) => ', "' + n + '"').join('')}) VALUES (?${c.campos.map(() => ',?').join('')})`);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      db.run('BEGIN');
      for (const f of c.features) {
        if (!f.geometry) continue;
        let g = f.geometry;
        if (c.geom === 'MULTIPOLYGON' && g.type === 'Polygon') g = { type: 'MultiPolygon', coordinates: [g.coordinates] };
        if (c.geom === 'MULTILINESTRING' && g.type === 'LineString') g = { type: 'MultiLineString', coordinates: [g.coordinates] };
        const [a, b, cc, d] = caja(g);
        x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, cc); y1 = Math.max(y1, d);
        const p = f.properties || {};
        ins.run([gpb(g, srs)].concat(c.campos.map(([n, tipo]) => {
          const v = p[n];
          if (v === null || v === undefined || v === '') return null;
          return tipo === 'TEXT' ? String(v) : Number(v);
        })));
      }
      db.run('COMMIT');
      ins.free();
      if (!isFinite(x0)) { x0 = y0 = x1 = y1 = 0; }
      db.run('INSERT INTO gpkg_contents (table_name, data_type, identifier, description, min_x, min_y, max_x, max_y, srs_id) VALUES (?,?,?,?,?,?,?,?,?)',
        [t, 'features', t, c.descripcion || '', x0, y0, x1, y1, srs]);
      db.run('INSERT INTO gpkg_geometry_columns VALUES (?,?,?,?,0,0)', [t, 'geom', c.geom, srs]);
    }
    const datos = db.export();
    db.close();
    return datos;
  }

  const api = { crear, cargarSqlJs };
  if (typeof window !== 'undefined') window.SIP_GPKG = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
