-- =========================================================================
--  71 · Predios de prueba y descarga de determinantes y zonificación (dic 2026)
--
--   a) predio.es_prueba: predios para ensayar el plan predial sin miedo a dañar nada.
--      - Los ven el administrador y los usuarios de consulta (coordinaciones y seguimiento);
--        los técnicos y ArcGIS no los ven.
--      - Un usuario de consulta SÍ puede editar un predio de prueba (lotes, elementos, plan,
--        finca soñada); fuera de esos predios sigue siendo solo lectura.
--      - No cuentan en el tablero, las alertas ni los reportes (rep_*, r_*, mapa9377_*).
--   b) productores.determinantes_resumen(p_dpto): determinantes y zonificación ambiental de
--      todos los predios que el usuario puede ver, con hectáreas y % del predio.
-- =========================================================================

-- a) Predios de prueba ------------------------------------------------------------------
alter table productores.predio add column if not exists es_prueba boolean not null default false;

create or replace function productores.ve_pruebas()
 returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from productores.usuario_app
                  where user_id = (select auth.uid()) and activo and rol in ('admin', 'consulta'))
$$;
grant execute on function productores.ve_pruebas() to authenticated;

create or replace function productores.es_predio_prueba(p_predio uuid)
 returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select es_prueba from productores.predio where id = p_predio), false)
$$;
grant execute on function productores.es_predio_prueba(uuid) to authenticated, arcgis_lector;

-- Ver un predio: el de siempre, y si es de prueba solo administrador y consulta
create or replace function productores.ve_predio(p_predio uuid)
 returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select productores.ve_mpio(p.cod_mpio) and (not p.es_prueba or productores.ve_pruebas())
                     from productores.predio p where p.id = p_predio), false)
$$;

drop policy if exists predio_prueba_oculto on productores.predio;
create policy predio_prueba_oculto on productores.predio as restrictive for select
  to authenticated, arcgis_lector using (not es_prueba or productores.ve_pruebas());

do $$
declare t text;
begin
  foreach t in array array['lote', 'plan_accion', 'elemento_linea', 'elemento_punto', 'elemento_area', 'ficha_predial'] loop
    execute format('drop policy if exists %1$s_prueba_oculto on productores.%1$I', t);
    execute format('create policy %1$s_prueba_oculto on productores.%1$I as restrictive for select to arcgis_lector
                    using (not productores.es_predio_prueba(predio_id))', t);
  end loop;
  -- En un predio de prueba cualquiera que lo vea puede cambiar o borrar lo que hay (no solo lo suyo)
  foreach t in array array['lote', 'plan_accion', 'elemento_linea', 'elemento_punto', 'elemento_area'] loop
    execute format('drop policy if exists %1$s_prueba_editar on productores.%1$I', t);
    execute format('create policy %1$s_prueba_editar on productores.%1$I for update to authenticated
                    using (productores.es_predio_prueba(predio_id) and productores.ve_predio(predio_id))
                    with check (productores.es_predio_prueba(predio_id) and productores.ve_predio(predio_id))', t);
    execute format('drop policy if exists %1$s_prueba_borrar on productores.%1$I', t);
    execute format('create policy %1$s_prueba_borrar on productores.%1$I for delete to authenticated
                    using (productores.es_predio_prueba(predio_id) and productores.ve_predio(predio_id))', t);
  end loop;
end $$;

-- Consulta: solo lectura, salvo en los predios de prueba
create or replace function productores.bloquear_consulta()
 returns trigger language plpgsql security definer set search_path to '' as $$
declare
  fila jsonb;
  pid  uuid;
  ok   boolean := true;
begin
  if not productores.es_consulta() then
    return coalesce(new, old);
  end if;
  -- ¿Todo lo que toca esta fila (antes y después) es de un predio de prueba?
  foreach fila in array array[case when tg_op <> 'INSERT' then to_jsonb(old) end,
                              case when tg_op <> 'DELETE' then to_jsonb(new) end] loop
    continue when fila is null;
    if tg_table_name = 'predio' then
      ok := ok and coalesce((fila->>'es_prueba')::boolean, false) and tg_op = 'UPDATE';
    else
      pid := nullif(coalesce(fila->>'predio_id', fila->'datos'->>'predio_id'), '')::uuid;
      ok := ok and pid is not null and productores.es_predio_prueba(pid);
    end if;
  end loop;
  if ok and tg_table_name in ('predio', 'lote', 'plan_accion', 'elemento_linea', 'elemento_punto', 'elemento_area',
                              'ficha_predial', 'papelera') then
    return coalesce(new, old);
  end if;
  raise exception 'Su usuario es solo de consulta: no puede crear, cambiar ni borrar información.'
    using errcode = '42501';
end $$;

-- El portal necesita saber si el predio abierto es de prueba
create or replace view productores.v_predio with (security_invoker = true) as
 SELECT p.id, p.cod_predio, p.productor_id, p.nombre, p.num_predial, p.matricula, p.tenencia_id, t.nombre AS tenencia,
    p.area_declarada_ha, p.area_sig_ha, p.cod_mpio, m.nombre AS municipio, p.vereda_id, v.nombre AS vereda,
    p.altitud_msnm, p.como_llegar, st_y(p.punto) AS latitud, st_x(p.punto) AS longitud,
    (st_asgeojson(p.geom, 7))::json AS geojson, pr.num_doc,
    TRIM(BOTH FROM ((pr.nombres || ' '::text) || COALESCE(pr.apellidos, ''::text))) AS productor,
    ( SELECT count(*) FROM productores.lote l WHERE l.predio_id = p.id AND l.escenario = 'actual') AS n_lotes,
    ( SELECT sum(COALESCE(l.area_sig_ha, l.area_declarada_ha)) FROM productores.lote l
       WHERE l.predio_id = p.id AND l.escenario = 'actual') AS area_lotes_ha,
    p.creado_por, p.creado_en, p.editado_en,
    CASE WHEN p.geom IS NULL THEN 'Pendiente de delimitar'::text ELSE 'Delimitado'::text END AS estado_limite,
    v.validada AS vereda_validada, p.cod_humboldt, productores.nivel_calidad(rv.pendientes) AS calidad, rv.pendientes,
    p.dif_area_motivo, p.dif_area_nota, p.delimitado_en,
    CASE WHEN p.delimitado_por IS NOT NULL THEN productores.delimitador_del_predio(p.id) ELSE NULL::text END AS delimitado_por,
    p.acuerdo_conservacion,
    p.es_prueba
   FROM productores.predio p
     JOIN productores.productor pr ON pr.id = p.productor_id
     JOIN productores.municipio m ON m.cod_mpio = p.cod_mpio
     LEFT JOIN productores.vereda v ON v.id = p.vereda_id
     LEFT JOIN productores.tenencia t ON t.id = p.tenencia_id
     CROSS JOIN LATERAL ( SELECT productores.revision_predio(p.id) AS pendientes) rv;

-- Tablero, alertas y reportes: sin predios de prueba. Se cambia «productores.predio p» por
-- «(select * from productores.predio where not es_prueba) p» en cada definición.
do $$
declare
  r record;
  d text;
  q text := '(select * from productores.predio where not es_prueba)';
begin
  for r in select c.oid, c.relname, c.reloptions from pg_class c
            where c.relnamespace = 'productores'::regnamespace and c.relkind = 'v'
              and (c.relname ~ '^(rep_|r_)' or c.relname in ('mapa9377_predios', 'mapa9377_ubicacion_predios')) loop
    d := pg_get_viewdef(r.oid);
    continue when d !~ 'productores\.predio\s+p\M';
    d := regexp_replace(d, 'productores\.predio(\s+)p\M', q || '\1p', 'g');
    execute format('create or replace view productores.%I %s as %s', r.relname,
                   case when r.reloptions is not null then 'with (' || array_to_string(r.reloptions, ', ') || ')' else '' end, d);
  end loop;
  for r in select p.oid, p.proname from pg_proc p
            where p.pronamespace = 'productores'::regnamespace and p.proname in ('tablero', 'alertas_datos') loop
    d := pg_get_functiondef(r.oid);
    if d !~ 'productores\.predio\s+(p|pr)\M' then
      raise exception 'La función % no tiene el predio esperado', r.proname;
    end if;
    execute regexp_replace(d, 'productores\.predio(\s+)(p|pr)\M', q || '\1\2', 'g');
  end loop;
end $$;

-- b) Determinantes y zonificación de todos los predios ------------------------------------
create or replace function productores.determinantes_resumen(p_dpto text default null)
 returns table(departamento text, municipio text, vereda text, cod_predio text, finca text, estado_limite text,
               area_predio_ha numeric, tipo text, grupo text, categoria text, nivel text, area_ha numeric,
               pct_predio numeric, fuente text)
 language sql stable security definer set search_path to 'productores', 'extensions', 'public' as $$
  with p as (
    select p.id, p.cod_predio, p.nombre, p.cod_mpio, p.geom, p.punto, p.area_sig_ha,
           m.nombre as mpio, d.nombre as dpto, v.nombre as ver
      from productores.predio p
      join productores.municipio m on m.cod_mpio = p.cod_mpio
      join productores.departamento d on d.cod_dpto = m.cod_dpto
      left join productores.vereda v on v.id = p.vereda_id
     where not p.es_prueba and productores.ve_mpio(p.cod_mpio)
       and (p_dpto is null or m.cod_dpto::text = p_dpto)
  ),
  con_limite as (
    select p.id, d.grupo, d.categoria, d.nivel, d.fuente,
           productores.area_ha(ST_Union(ST_CollectionExtract(ST_Intersection(d.geom, p.geom), 3))) as ha
      from p join productores.determinante d
        on d.cod_mpio = p.cod_mpio and d.geom && p.geom and ST_Intersects(d.geom, p.geom)
     where p.geom is not null
     group by 1, 2, 3, 4, 5
  ),
  en_punto as (
    select distinct p.id, d.grupo, d.categoria, d.nivel, d.fuente
      from p join productores.determinante d
        on d.cod_mpio = p.cod_mpio and ST_Intersects(d.geom, p.punto)
     where p.geom is null and p.punto is not null
  ),
  x as (
    select id, grupo, categoria, nivel, fuente, ha from con_limite where ha >= 0.01
    union all
    select id, grupo, categoria, nivel, fuente, null::numeric from en_punto
  )
  select p.dpto, p.mpio, p.ver, p.cod_predio, p.nombre,
         case when p.geom is null then 'Pendiente de delimitar' else 'Delimitado' end,
         round(p.area_sig_ha, 2),
         case when x.grupo in ('Zonificación ambiental PDET (MADS, 2021)', 'Zonificación ambiental (bases técnicas MADS)')
              then 'Zonificación' else 'Determinante' end,
         x.grupo, x.categoria,
         case x.nivel when 1 then 'Restricción' when 2 then 'Manejo' when 3 then 'Precaución' end,
         round(x.ha, 2),
         round(least(100 * x.ha / nullif(p.area_sig_ha, 0), 100), 1),
         x.fuente
    from p join x on x.id = p.id
   order by p.cod_predio, 8, x.ha desc nulls last
$$;
grant execute on function productores.determinantes_resumen(text) to authenticated;

-- c) Los dos predios de prueba (Caquetá y Meta), lejos de los predios reales ----------------
do $$
declare
  r record;
  prod uuid;
  c geometry;
begin
  for r in select * from (values ('18', '18001', '18001-PRUEBA', -75.767064::float8, 1.641108::float8),
                                 ('50', '50590', '50590-PRUEBA', -72.888633::float8, 2.768067::float8))
                         v(dpto, mpio, cod, lon, lat) loop
    continue when exists (select 1 from productores.predio where cod_predio = r.cod);
    insert into productores.productor (num_doc, nombres, apellidos, cod_dpto, observaciones)
    values ('PRUEBA-' || r.dpto, 'Productor', 'de prueba', r.dpto,
            'Productor ficticio para el predio de prueba. No es una persona real.')
    returning id into prod;
    -- Polígono irregular de unas 20 ha alrededor del punto (en metros, Origen Nacional)
    c := ST_Transform(ST_SetSRID(ST_MakePoint(r.lon, r.lat), 4326), 9377);
    insert into productores.predio (cod_predio, productor_id, nombre, cod_mpio, vereda_id, creado_por, es_prueba, geom)
    values (r.cod, prod, 'PREDIO DE PRUEBA', r.mpio,
            (select v.id from productores.vereda v where v.cod_mpio = r.mpio and v.validada is not false order by v.nombre limit 1),
            null, true,
            ST_Multi(ST_Transform(ST_SetSRID(ST_MakePolygon(ST_MakeLine(array[
              ST_Translate(c, -260, -180), ST_Translate(c, 40, -250), ST_Translate(c, 270, -90),
              ST_Translate(c, 220, 200), ST_Translate(c, -60, 260), ST_Translate(c, -280, 90),
              ST_Translate(c, -260, -180)])), 9377), 4326)));
  end loop;
end $$;
