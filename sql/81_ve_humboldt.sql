-- 81 · Punto original del Humboldt: también para las coordinaciones y el equipo de seguimiento
-- Permiso explícito por usuario (usuario_app.ve_humboldt). Lo tienen Luisa, Helena, Adriana,
-- Fredy y Jorge; el administrador siempre. Cada quien solo ve los predios que ya puede ver
-- (ve_predio: su departamento). Solo el administrador puede cambiar este permiso.

alter table productores.usuario_app add column if not exists ve_humboldt boolean not null default false;
comment on column productores.usuario_app.ve_humboldt is 'Ve la coordenada original del Humboldt de cada predio';

update productores.usuario_app set ve_humboldt = true
 where activo and rol = 'consulta'
   and nombre in ('Luisa Fernanda López Osorio', 'Helena Grosso Rodríguez', 'Adriana Lucía Arcos Dorado',
                  'Fredy Ochoa', 'Jorge Lotero');

create or replace function productores.ve_humboldt()
 returns boolean language sql stable security definer set search_path = productores, public as $$
  select productores.es_admin() or exists (select 1 from productores.usuario_app u
    where u.user_id = (select auth.uid()) and u.activo and u.ve_humboldt)
$$;
grant execute on function productores.ve_humboldt() to authenticated;

create or replace function productores.punto_humboldt(p_predio uuid)
 returns table(lat double precision, lon double precision, fuente text, dist_limite_m double precision)
 language sql stable security definer set search_path = productores, extensions, public as $$
  select st_y(x.punto), st_x(x.punto), x.fuente,
         case when pr.geom is null then null else st_distance(pr.geom::geography, x.punto::geography) end
  from (select punto, 'respaldo 21 nov 2026'::text fuente, 1 orden from respaldo.predio_20261121 where id = p_predio and punto is not null
        union all
        select punto, 'respaldo Meta 23 nov 2026', 2 from respaldo.predio_meta_20261123 where id = p_predio and punto is not null
        union all
        select st_setsrid(st_point((c.linea->>'lon')::float8, (c.linea->>'lat')::float8), 4326), 'carga Meta 23 nov 2026', 3
          from respaldo.carga_meta_20261123 c join productores.predio p on p.cod_predio = c.linea->>'cod'
         where p.id = p_predio and c.linea->>'lat' is not null) x
  join productores.predio pr on pr.id = p_predio
  where productores.ve_humboldt() and (productores.es_admin() or productores.ve_predio(p_predio))
  order by x.orden limit 1
$$;
