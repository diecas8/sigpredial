-- 89 · Paquete SIG para descargar desde el tablero (dic 2026)
-- Devuelve en GeoJSON (WGS84) las capas para trabajar en ArcGIS Pro o QGIS, con los datos del momento:
--   predios_delimitados (estado frente a la ZAP: Dentro / Parcial / Fuera, % dentro, vereda ZAP principal,
--   vereda más cercana y distancia, % en traslape, vereda de la Visita 1, distancia al punto del Humboldt),
--   predios_sin_limite, gps_visita1, punto_humboldt (solo para quien tiene ese permiso), veredas_zap y traslapes.
-- Sin datos personales: códigos, municipios, veredas, áreas y distancias.
-- La pueden usar el administrador y quien hace seguimiento (coordinación y consulta), cada quien con sus predios.

create or replace function productores.paquete_sig(p_dpto text default null)
returns jsonb language plpgsql stable security definer set search_path to productores, extensions, public as $$
declare
  v jsonb;
  fc constant text := 'FeatureCollection';
begin
  if not (es_admin() or es_seguimiento()) then
    raise exception 'Solo el administrador y el seguimiento pueden descargar el paquete SIG';
  end if;

  with
  pr as (
    select p.*, m.nombre municipio, left(p.cod_mpio, 2) dpto, v.nombre vereda_portal
      from predio p join municipio m using (cod_mpio) left join vereda v on v.id = p.vereda_id
     where not p.es_prueba and ve_predio(p.id) and (p_dpto is null or left(p.cod_mpio, 2) = p_dpto)),
  zv as (select nombre, cod_mpio, st_union(geom) g from zap_vereda
          where p_dpto is null or left(cod_mpio, 2) = p_dpto group by nombre, cod_mpio),
  tr as (
    select a.nombre va, b.nombre vb, a.cod_mpio, st_union(st_collectionextract(st_intersection(a.geom, b.geom), 3)) g
      from zap_vereda a join zap_vereda b on a.geom && b.geom and a.cod_mpio = b.cod_mpio and a.nombre < b.nombre
           and st_intersects(a.geom, b.geom)
     where p_dpto is null or left(a.cod_mpio, 2) = p_dpto
     group by 1, 2, 3),
  tr2 as (select *, st_area(st_transform(g, 9377)) / 1e4 ha from tr where not st_isempty(g)),
  tr3 as (select * from tr2 where ha >= 1),
  ut as (select st_union(g) g from tr3),
  vis as (
    select distinct on (c.predio_id) c.predio_id,
           case when c.datos->>'vereda_ok' = 'no' then coalesce(nullif(c.datos->>'vereda_otra', ''), nullif(c.datos->>'vereda_nombre', ''), c.datos->>'vereda_correcta') || ' (corregida en la visita)'
                when c.datos->>'vereda_ok' = 'si' then c.datos->>'p_vereda' || ' (confirmada)'
                else coalesce(nullif(c.datos->>'vereda_nombre', ''), c.datos->>'p_vereda') end vereda_visita1
      from caracterizacion c join pr on pr.id = c.predio_id
     where c.proyecto in ('zap2_visita1', 'zap2_reemplazo') and c.estado = 'procesada'
     order by c.predio_id, c.recibido_en desc),
  hum as (
    select pr.id, (select x.punto from (
        select r.punto, 1 o from respaldo.predio_20261121 r where r.id = pr.id and r.punto is not null
        union all select r.punto, 2 from respaldo.predio_meta_20261123 r where r.id = pr.id and r.punto is not null
        union all select st_setsrid(st_point((c.linea->>'lon')::float8, (c.linea->>'lat')::float8), 4326), 3
          from respaldo.carga_meta_20261123 c where c.linea->>'cod' = pr.cod_predio and c.linea->>'lat' is not null
      ) x order by o limit 1) punto
      from pr where ve_humboldt()),
  del as (
    select pr.*, vis.vereda_visita1, hum.punto hpunto,
           (select st_union(z.geom) from zap_vereda z where z.geom && pr.geom and st_intersects(z.geom, pr.geom)) zi,
           (select z.nombre || '|' || round(st_distance(z.geom::geography, pr.geom::geography)) from zap_vereda z
             order by z.geom <-> pr.geom limit 1) cerca
      from pr left join vis on vis.predio_id = pr.id left join hum on hum.id = pr.id where pr.geom is not null),
  del2 as (
    select d.*, coalesce(round((st_area(st_transform(st_intersection(d.geom, d.zi), 9377)) / nullif(st_area(st_transform(d.geom, 9377)), 0) * 100)::numeric, 1), 0) pct,
           (select z.nombre from zv z where st_intersects(z.g, d.geom)
             order by st_area(st_intersection(z.g, d.geom)) desc limit 1) principal,
           (select string_agg(distinct z.nombre, ', ') from zap_vereda z where z.geom && d.geom and st_intersects(z.geom, d.geom)) toca
      from del d)
  select jsonb_build_object(
    'generado', now(),
    'predios_delimitados', jsonb_build_object('type', fc, 'features', coalesce((select jsonb_agg(jsonb_build_object('type', 'Feature',
        'geometry', st_asgeojson(d.geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', d.cod_predio, 'cod_humboldt', d.cod_humboldt, 'municipio', d.municipio, 'cod_mpio', d.cod_mpio,
          'departamento', case d.dpto when '18' then 'Caquetá' when '50' then 'Meta' end,
          'vereda_portal', d.vereda_portal, 'vereda_visita1', d.vereda_visita1,
          'area_sig_ha', round(d.area_sig_ha, 2), 'area_declarada_ha', round(d.area_declarada_ha, 2),
          'estado_zap', case when d.pct = 0 then 'Fuera' when d.pct < 95 then 'Parcial' else 'Dentro' end,
          'pct_dentro_zap', d.pct, 'vereda_zap_principal', d.principal, 'veredas_zap_que_toca', d.toca,
          'vereda_zap_cercana', split_part(d.cerca, '|', 1),
          'dist_vereda_zap_m', case when d.pct > 0 then 0 else split_part(d.cerca, '|', 2)::numeric end,
          'pct_en_traslape', coalesce((select round((st_area(st_transform(st_intersection(d.geom, ut.g), 9377)) / st_area(st_transform(d.geom, 9377)) * 100)::numeric, 1)
                                        from ut where ut.g is not null and st_intersects(ut.g, d.geom)), 0),
          'dist_punto_humboldt_m', case when d.hpunto is not null then round(st_distance(d.geom::geography, d.hpunto::geography)) end,
          'delimitado_en', d.delimitado_en::date)))
        from del2 d), '[]'::jsonb)),
    'predios_sin_limite', jsonb_build_object('type', fc, 'features', coalesce((select jsonb_agg(jsonb_build_object('type', 'Feature',
        'geometry', st_asgeojson(pr.punto, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', pr.cod_predio, 'cod_humboldt', pr.cod_humboldt, 'municipio', pr.municipio, 'cod_mpio', pr.cod_mpio,
          'vereda_portal', pr.vereda_portal, 'dentro_zap', case when z.dentro then 'Sí' else 'No' end,
          'vereda_zap', case when z.dentro then z.nombre end, 'vereda_zap_cercana', z.nombre,
          'dist_vereda_zap_m', case when z.dentro then 0 else z.dist end)))
        from pr cross join lateral (
          select zz.nombre, round(st_distance(zz.geom::geography, pr.punto::geography)) dist,
                 st_intersects(zz.geom, pr.punto) dentro
            from zap_vereda zz order by zz.geom <-> pr.punto limit 1) z
       where pr.geom is null and pr.punto is not null), '[]'::jsonb)),
    'gps_visita1', jsonb_build_object('type', fc, 'features', coalesce((select jsonb_agg(jsonb_build_object('type', 'Feature',
        'geometry', st_asgeojson(pr.punto_visita, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', pr.cod_predio, 'cod_humboldt', pr.cod_humboldt, 'municipio', pr.municipio,
          'vereda_visita1', vis.vereda_visita1, 'precision_m', pr.gps_precision_m,
          'referencia', case when pr.geom is not null then 'límite del predio' else 'punto del predio' end,
          'dist_referencia_m', round(st_distance(coalesce(pr.geom, pr.punto)::geography, pr.punto_visita::geography)),
          'alerta', case when st_distance(coalesce(pr.geom, pr.punto)::geography, pr.punto_visita::geography) > 300 then 'Sí' else 'No' end,
          'dentro_zap', case when exists (select 1 from zap_vereda z where st_intersects(z.geom, pr.punto_visita)) then 'Sí' else 'No' end)))
        from pr join vis on vis.predio_id = pr.id where pr.punto_visita is not null), '[]'::jsonb)),
    'punto_humboldt', case when ve_humboldt() then jsonb_build_object('type', fc, 'features', coalesce((select jsonb_agg(jsonb_build_object('type', 'Feature',
        'geometry', st_asgeojson(h.punto, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', pr.cod_predio, 'cod_humboldt', pr.cod_humboldt, 'municipio', pr.municipio,
          'delimitado', case when pr.geom is not null then 'Sí' else 'No' end,
          'dist_limite_m', case when pr.geom is not null then round(st_distance(pr.geom::geography, h.punto::geography)) end,
          'dentro_zap', case when exists (select 1 from zap_vereda z where st_intersects(z.geom, h.punto)) then 'Sí' else 'No' end)))
        from pr join hum h on h.id = pr.id where h.punto is not null), '[]'::jsonb)) end,
    'veredas_zap', jsonb_build_object('type', fc, 'features', coalesce((select jsonb_agg(jsonb_build_object('type', 'Feature',
        'geometry', st_asgeojson(st_multi(z.g), 6)::jsonb, 'properties', jsonb_build_object(
          'vereda', z.nombre, 'municipio', m.nombre, 'cod_mpio', z.cod_mpio,
          'departamento', case left(z.cod_mpio, 2) when '18' then 'Caquetá' when '50' then 'Meta' end,
          'area_ha', round((st_area(st_transform(z.g, 9377)) / 1e4)::numeric, 2),
          'sin_nombre', case when lower(z.nombre) like 'sin inform%' then 'Sí' else 'No' end)))
        from zv z join municipio m using (cod_mpio)), '[]'::jsonb)),
    'traslapes', jsonb_build_object('type', fc, 'features', coalesce((select jsonb_agg(jsonb_build_object('type', 'Feature',
        'geometry', st_asgeojson(st_multi(t.g), 6)::jsonb, 'properties', jsonb_build_object(
          'vereda_a', t.va, 'vereda_b', t.vb, 'municipio', m.nombre, 'cod_mpio', t.cod_mpio, 'area_ha', round(t.ha::numeric, 2))))
        from tr3 t join municipio m using (cod_mpio)), '[]'::jsonb))
  ) into v;
  return v;
end $$;
revoke all on function productores.paquete_sig(text) from public, anon;
grant execute on function productores.paquete_sig(text) to authenticated;
