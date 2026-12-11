-- 79 · Punto original del Humboldt: también la última carga del Meta
-- Los 33 predios del Meta que se crearon después del respaldo del 23 nov (p. ej. 50450-0002)
-- tienen la coordenada original en respaldo.carga_meta_20261123. Con esto quedan los 120 del Meta.

create or replace function productores.punto_humboldt(p_predio uuid)
 returns table(lat double precision, lon double precision, fuente text)
 language sql stable security definer set search_path = productores, extensions, public as $$
  select st_y(x.punto), st_x(x.punto), x.fuente
  from (select punto, 'respaldo 21 nov 2026'::text fuente, 1 orden from respaldo.predio_20261121 where id = p_predio and punto is not null
        union all
        select punto, 'respaldo Meta 23 nov 2026', 2 from respaldo.predio_meta_20261123 where id = p_predio and punto is not null
        union all
        select st_setsrid(st_point((c.linea->>'lon')::float8, (c.linea->>'lat')::float8), 4326), 'carga Meta 23 nov 2026', 3
          from respaldo.carga_meta_20261123 c join productores.predio p on p.cod_predio = c.linea->>'cod'
         where p.id = p_predio and c.linea->>'lat' is not null) x
  where productores.es_admin()
  order by x.orden limit 1
$$;
