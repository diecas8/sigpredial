-- sql/94: Paquete SIG por departamento (solo administrador). Capas: predios, usos del suelo (lotes de hoy),
-- mapa futuro (lotes de la finca soñada) y elementos (líneas, puntos y áreas, de hoy y de la finca soñada).
-- Municipios y departamento salen de las capas del portal. Sin datos personales. GeoJSON en WGS84.
create or replace function productores.paquete_sig_dpto(p_dpto text)
returns jsonb language plpgsql stable security definer set search_path to productores, extensions, public as $$
declare v jsonb;
begin
  if not es_admin() then raise exception 'Solo el administrador puede descargar el paquete SIG'; end if;
  if p_dpto is null or p_dpto not in ('18', '50') then raise exception 'Departamento no válido'; end if;

  with
  pr as (
    select p.*, m.nombre municipio, v.nombre vereda
      from predio p join municipio m using (cod_mpio) left join vereda v on v.id = p.vereda_id
     where not p.es_prueba and left(p.cod_mpio, 2) = p_dpto),
  lt as (
    select l.*, pr.cod_predio, pr.cod_humboldt, pr.municipio,
           (case l.escenario when 'propuesto' then 'P' else 'L' end) || lpad(l.num_lote::text, 2, '0') lote_cod,
           nombre_otro(c.nombre, l.cual_otro) uso, c.tipo tipo_uso, z.nombre zona
      from lote l join pr on pr.id = l.predio_id
      left join cultivo c on c.id = l.cultivo_id left join zona_pps z on z.id = l.zona_pps_id
     where l.geom is not null),
  el as (
    select 'linea' g, e.geom, e.tipo_id, e.cual_otro, e.nombre, e.estado, e.permanencia, e.escenario, e.longitud_m med, e.predio_id from elemento_linea e
    union all select 'punto', e.geom, e.tipo_id, e.cual_otro, e.nombre, e.estado, e.permanencia, e.escenario, null, e.predio_id from elemento_punto e
    union all select 'area', e.geom, e.tipo_id, e.cual_otro, e.nombre, e.estado, e.permanencia, e.escenario, e.area_ha, e.predio_id from elemento_area e),
  el2 as (
    select el.*, pr.cod_predio, pr.cod_humboldt, pr.municipio, nombre_otro(t.nombre, el.cual_otro) tipo, t.grupo
      from el join pr on pr.id = el.predio_id left join tipo_elemento t on t.id = el.tipo_id
     where el.geom is not null)
  select jsonb_build_object(
    'predios', jsonb_build_object('type', 'FeatureCollection', 'features', coalesce((select jsonb_agg(jsonb_build_object(
        'type', 'Feature', 'geometry', st_asgeojson(pr.geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', pr.cod_predio, 'cod_humboldt', pr.cod_humboldt, 'finca', pr.nombre, 'municipio', pr.municipio,
          'vereda', pr.vereda, 'area_sig_ha', round(pr.area_sig_ha, 4), 'area_declarada_ha', pr.area_declarada_ha,
          'delimitado', to_char(pr.delimitado_en, 'YYYY-MM-DD'))) order by pr.cod_predio)
        from pr where pr.geom is not null), '[]'::jsonb)),
    'usos_suelo', jsonb_build_object('type', 'FeatureCollection', 'features', coalesce((select jsonb_agg(jsonb_build_object(
        'type', 'Feature', 'geometry', st_asgeojson(lt.geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', lt.cod_predio, 'cod_humboldt', lt.cod_humboldt, 'municipio', lt.municipio, 'lote', lt.lote_cod,
          'uso', lt.uso, 'tipo_uso', lt.tipo_uso, 'cobertura_clc', lt.cobertura_clc, 'variedad', lt.variedad,
          'fecha_siembra', lt.fecha_siembra, 'area_ha', round(lt.area_sig_ha, 4))) order by lt.cod_predio, lt.num_lote)
        from lt where lt.escenario = 'actual'), '[]'::jsonb)),
    'mapa_futuro', jsonb_build_object('type', 'FeatureCollection', 'features', coalesce((select jsonb_agg(jsonb_build_object(
        'type', 'Feature', 'geometry', st_asgeojson(lt.geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', lt.cod_predio, 'cod_humboldt', lt.cod_humboldt, 'municipio', lt.municipio, 'lote', lt.lote_cod,
          'uso', lt.uso, 'tipo_uso', lt.tipo_uso, 'zona_pps', coalesce(lt.zona, 'Sin zona'), 'area_ha', round(lt.area_sig_ha, 4)))
          order by lt.cod_predio, lt.num_lote)
        from lt where lt.escenario = 'propuesto'), '[]'::jsonb)),
    'elementos_lineas', (select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(f), '[]'::jsonb)) from (
        select jsonb_build_object('type', 'Feature', 'geometry', st_asgeojson(geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', cod_predio, 'cod_humboldt', cod_humboldt, 'municipio', municipio, 'tipo', tipo, 'grupo', grupo, 'nombre', nombre,
          'escenario', case escenario when 'propuesto' then 'Finca soñada' else 'Hoy' end, 'estado', estado, 'permanencia', permanencia,
          'longitud_m', round(med, 1))) f from el2 where g = 'linea' order by cod_predio) x),
    'elementos_puntos', (select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(f), '[]'::jsonb)) from (
        select jsonb_build_object('type', 'Feature', 'geometry', st_asgeojson(geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', cod_predio, 'cod_humboldt', cod_humboldt, 'municipio', municipio, 'tipo', tipo, 'grupo', grupo, 'nombre', nombre,
          'escenario', case escenario when 'propuesto' then 'Finca soñada' else 'Hoy' end, 'estado', estado, 'permanencia', permanencia)) f
        from el2 where g = 'punto' order by cod_predio) x),
    'elementos_areas', (select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(f), '[]'::jsonb)) from (
        select jsonb_build_object('type', 'Feature', 'geometry', st_asgeojson(geom, 7)::jsonb, 'properties', jsonb_build_object(
          'cod_predio', cod_predio, 'cod_humboldt', cod_humboldt, 'municipio', municipio, 'tipo', tipo, 'grupo', grupo, 'nombre', nombre,
          'escenario', case escenario when 'propuesto' then 'Finca soñada' else 'Hoy' end, 'estado', estado, 'area_ha', round(med, 4))) f
        from el2 where g = 'area' order by cod_predio) x))
  into v;
  return v;
end $$;
revoke all on function productores.paquete_sig_dpto(text) from public, anon;
grant execute on function productores.paquete_sig_dpto(text) to authenticated;
