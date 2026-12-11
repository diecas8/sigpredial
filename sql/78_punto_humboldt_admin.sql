-- 78 · Punto original del Humboldt (solo administrador)
-- Al delimitar, el punto del predio pasa a ser el centro del límite y la coordenada
-- original se pierde. Se lee de los respaldos tomados antes de delimitar
-- (respaldo.predio_20261121 y respaldo.predio_meta_20261123). Solo la ve el administrador.

create or replace function productores.punto_humboldt(p_predio uuid)
 returns table(lat double precision, lon double precision, fuente text)
 language sql stable security definer set search_path = productores, extensions, public as $$
  select st_y(x.punto), st_x(x.punto), x.fuente
  from (select punto, 'respaldo 21 nov 2026'::text fuente, 1 orden from respaldo.predio_20261121 where id = p_predio and punto is not null
        union all
        select punto, 'respaldo Meta 23 nov 2026', 2 from respaldo.predio_meta_20261123 where id = p_predio and punto is not null) x
  where productores.es_admin()
  order by x.orden limit 1
$$;
revoke all on function productores.punto_humboldt(uuid) from public, anon;
grant execute on function productores.punto_humboldt(uuid) to authenticated;
