-- 85 · Veredas ZAP: se reemplaza la capa por «Veredas_Focalizadas» (Instituto Humboldt, 12-12-2026)
-- Caquetá: 429 veredas (antes 389). Meta: 65 veredas de los 4 municipios del proyecto (antes no había).
-- Respaldo de la capa anterior: respaldo.zap_vereda_20261212 (389 veredas del Caquetá).
-- Archivos del portal: capas/caqueta/veredas_zap.geojson y capas/meta/veredas_zap.geojson
--   (geometrías corregidas, simplificadas a 3 m; municipio asignado con «Area_focalizada»).
-- Carga: select net.http_get('https://diecas8.github.io/sigpredial/capas/caqueta/veredas_zap.geojson'); -- y la del Meta
--        select * from productores.cargar_veredas_zap(<id>);  -- una vez por archivo

-- La carga ahora reemplaza solo los municipios que trae el archivo (así se cargan Caquetá y Meta por separado)
create or replace function productores.cargar_veredas_zap(p_respuesta bigint)
 returns table(cod_mpio text, veredas bigint)
 language plpgsql security definer set search_path = productores, extensions, public as $$
declare gj jsonb; cods text[];
begin
  if not (productores.es_admin() or current_user in ('postgres', 'supabase_admin')) then
    raise exception 'Solo el administrador carga las veredas ZAP';
  end if;
  select r.content::jsonb into gj from net._http_response r where r.id = p_respuesta and r.status_code = 200;
  if gj is null then raise exception 'La descarga % no está lista o falló', p_respuesta; end if;
  select array_agg(distinct f->'properties'->>'cod_mpio') into cods from jsonb_array_elements(gj->'features') f;
  delete from productores.zap_vereda z where z.cod_mpio = any (cods);
  insert into productores.zap_vereda (cod_mpio, nombre, nucleo, fuente, geom)
  select f->'properties'->>'cod_mpio', f->'properties'->>'nombre', f->'properties'->>'nucleo',
         'Instituto Humboldt · Veredas_Focalizadas (12-12-2026)',
         ST_Multi(ST_CollectionExtract(ST_MakeValid(s.g), 3))
    from jsonb_array_elements(gj->'features') f
   cross join lateral ST_Subdivide(ST_MakeValid(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(f->>'geometry'), 4326))), 128) s(g)
   where not ST_IsEmpty(ST_CollectionExtract(ST_MakeValid(s.g), 3));
  return query select z.cod_mpio, count(distinct z.nombre) from productores.zap_vereda z
                where z.cod_mpio = any (cods) group by 1 order by 1;
end $$;
revoke all on function productores.cargar_veredas_zap(bigint) from public, anon, authenticated;

-- La alerta ya aplica a los dos departamentos
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('productores.alertas_datos'::regproc);
  n := replace(d, 'que compartió el Instituto Humboldt (por ahora solo Caquetá).', 'focalizadas que compartió el Instituto Humboldt (Caquetá y Meta).');
  if n = d then raise exception 'No se encontró el texto de la regla'; end if;
  execute n;
end $$;
