-- 84 · Alerta «Predio por fuera de la ZAP» (pedido de Diego, 12-12-2026)
-- Capa: veredas ZAP que compartió el Instituto Humboldt (capas/caqueta/veredas_zap.geojson, 389 veredas, solo Caquetá).
-- La alerta salta cuando TODO el límite del predio queda por fuera de esas veredas (no toca ninguna).
-- Carga: select net.http_get('https://diecas8.github.io/sigpredial/capas/caqueta/veredas_zap.geojson');
--        select productores.cargar_veredas_zap(<id de la respuesta>);

create table if not exists productores.zap_vereda (
  id serial primary key,
  cod_mpio text not null,
  nombre text,
  nucleo text,
  fuente text not null default 'Instituto Humboldt · veredas ZAP compartidas',
  geom geometry(MultiPolygon, 4326) not null
);
create index if not exists zap_vereda_geom_idx on productores.zap_vereda using gist (geom);
alter table productores.zap_vereda enable row level security;
drop policy if exists zap_vereda_ver on productores.zap_vereda;
create policy zap_vereda_ver on productores.zap_vereda for select to authenticated using (true);
grant select on productores.zap_vereda to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'arcgis_lector') then
    execute 'grant select on productores.zap_vereda to arcgis_lector';
  end if;
end $$;

create or replace function productores.cargar_veredas_zap(p_respuesta bigint)
 returns table(cod_mpio text, veredas bigint)
 language plpgsql security definer set search_path = productores, extensions, public as $$
declare gj jsonb;
begin
  if not (productores.es_admin() or current_user in ('postgres', 'supabase_admin')) then
    raise exception 'Solo el administrador carga las veredas ZAP';
  end if;
  select r.content::jsonb into gj from net._http_response r where r.id = p_respuesta and r.status_code = 200;
  if gj is null then raise exception 'La descarga % no está lista o falló', p_respuesta; end if;
  delete from productores.zap_vereda;
  -- Cada vereda se guarda en pedazos pequeños (ST_Subdivide) para que el cruce con los predios sea rápido
  insert into productores.zap_vereda (cod_mpio, nombre, nucleo, geom)
  select f->'properties'->>'cod_mpio', f->'properties'->>'nombre', f->'properties'->>'nucleo',
         ST_Multi(ST_CollectionExtract(ST_MakeValid(s.g), 3))
    from jsonb_array_elements(gj->'features') f
   cross join lateral ST_Subdivide(ST_MakeValid(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(f->>'geometry'), 4326))), 128) s(g)
   where not ST_IsEmpty(ST_CollectionExtract(ST_MakeValid(s.g), 3));
  return query select z.cod_mpio, count(distinct z.nombre) from productores.zap_vereda z group by 1 order by 1;
end $$;
revoke all on function productores.cargar_veredas_zap(bigint) from public, anon, authenticated;

-- Regla nueva en las alertas de calidad de datos
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('productores.alertas_datos'::regproc);
  n := replace(d, $a$'Complete los 7 párrafos de la visión.')
  ),$a$, $a$'Complete los 7 párrafos de la visión.'),
    (22, 'Predio por fuera de la ZAP', 'Predio', 'Alta', 'Todo el límite del predio queda por fuera de las veredas ZAP que compartió el Instituto Humboldt (por ahora solo Caquetá).', 'Confirme con el técnico que el límite sea de la finca seleccionada. Si el predio está bien ubicado, avise a la coordinación para reportarlo al Humboldt.')
  ),$a$);
  if n = d then raise exception 'No se encontró la lista de reglas'; end if; d := n;
  n := replace(d, 'pr.area_sig_ha, pr.area_declarada_ha, pr.dif_area_motivo, pr.geom is not null delim,',
                  'pr.area_sig_ha, pr.area_declarada_ha, pr.dif_area_motivo, pr.geom is not null delim, pr.geom,');
  if n = d then raise exception 'No se encontró la lista de columnas del predio'; end if; d := n;
  n := replace(d, $a$from p where n_vision between 1 and 6
  )$a$, $a$from p where n_vision between 1 and 6
    union all
    select p.id, 'Predio por fuera de la ZAP', null, null, null,
           'El predio (' || num_es(area_sig_ha) || ' ha) no toca ninguna vereda ZAP; la más cercana queda a ' ||
           num_es(round((select min(st_distance(q.geom::geography, p.geom::geography))
                           from (select z.geom from productores.zap_vereda z where left(z.cod_mpio, 2) = p.dpto
                                  order by z.geom <-> p.geom limit 20) q)::numeric)) || ' m'
      from p where delim and exists (select 1 from productores.zap_vereda z where left(z.cod_mpio, 2) = p.dpto)
       and not exists (select 1 from productores.zap_vereda z where z.geom && p.geom and st_intersects(z.geom, p.geom))
  )$a$);
  if n = d then raise exception 'No se encontró el final de las alertas'; end if;
  execute n;
end $$;
