-- 80 · Punto original del Humboldt: distancia al límite dibujado (0 = dentro). Solo administrador.
drop function productores.punto_humboldt(uuid);
create function productores.punto_humboldt(p_predio uuid)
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
  where productores.es_admin()
  order by x.orden limit 1
$$;
revoke all on function productores.punto_humboldt(uuid) from public, anon;
grant execute on function productores.punto_humboldt(uuid) to authenticated;
