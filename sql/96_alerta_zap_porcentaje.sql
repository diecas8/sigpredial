-- 96 · Alerta por porcentaje del predio fuera de las veredas ZAP (pedido de Diego, 20-12-2026)
-- Complementa sql/84 (que solo avisa cuando TODO el predio queda por fuera).
--   · calc_fuera_zap: hectáreas y % del límite que quedan por fuera de las veredas ZAP del departamento.
--     Usa solo las veredas ZAP que tocan el predio, ajustadas a una grilla de 1e-7°, para que los
--     bordes compartidos entre veredas no dejen rendijas (método del informe del 17-12-2026).
--   · fuera_zap(p_predio): lo que ve el técnico al guardar el límite y el área fuera que pinta el mapa.
--     Niveles: «alto» si sale más del 5 % · «medio» si sale menos del 5 % pero 0,1 ha o más.
--     Los bordes de menos de 0,1 ha no alertan (diferencias de dibujo).
--   · alertas_datos: reglas 23 y 24 para que el administrador vea la lista en «Calidad de datos».
-- Solo avisa: no impide guardar el límite.

create or replace function productores.calc_fuera_zap(g extensions.geometry, p_dpto text)
returns table (ha_total numeric, ha_fuera numeric, pct numeric, geom_fuera extensions.geometry)
language sql stable set search_path to '' as $$
  with z as (
    select extensions.st_union(extensions.st_snaptogrid(z.geom, 1e-7)) u
      from productores.zap_vereda z
     where left(z.cod_mpio, 2) = p_dpto and extensions.st_intersects(z.geom, g)
  ), f as (
    select case when z.u is null then g
                else extensions.st_collectionextract(extensions.st_makevalid(
                       extensions.st_difference(extensions.st_makevalid(extensions.st_snaptogrid(g, 1e-7)), z.u)), 3)
           end gf
      from z
  ), a as (
    select extensions.st_area(extensions.st_transform(g, 9377)) at,
           coalesce(extensions.st_area(extensions.st_transform(f.gf, 9377)), 0) af, f.gf
      from f
  )
  select round((at / 10000)::numeric, 4), round((af / 10000)::numeric, 4),
         round((100 * af / nullif(at, 0))::numeric, 1),
         case when af > 0 then gf end
    from a
$$;
revoke all on function productores.calc_fuera_zap(extensions.geometry, text) from public, anon;
grant execute on function productores.calc_fuera_zap(extensions.geometry, text) to authenticated;

-- Lo corre quien abre el predio, con sus permisos (solo ve sus predios)
create or replace function productores.fuera_zap(p_predio uuid)
returns jsonb language plpgsql stable set search_path to '' as $$
declare
  pr record; c record; v_nivel text; v_tocadas text; v_cerca text; v_dist numeric;
begin
  select p.id, p.geom, left(p.cod_mpio, 2) dpto into pr from productores.predio p where p.id = p_predio;
  if pr.id is null or pr.geom is null then return jsonb_build_object('aplica', false); end if;
  if not exists (select 1 from productores.zap_vereda z where left(z.cod_mpio, 2) = pr.dpto) then
    return jsonb_build_object('aplica', false, 'motivo', 'Sin capa de veredas ZAP para este departamento');
  end if;
  select * into c from productores.calc_fuera_zap(pr.geom, pr.dpto);
  v_nivel := case when c.pct > 5 then 'alto' when c.ha_fuera >= 0.1 then 'medio' end;
  select string_agg(distinct z.nombre, ', ') into v_tocadas
    from productores.zap_vereda z
   where left(z.cod_mpio, 2) = pr.dpto and extensions.st_intersects(z.geom, pr.geom);
  if v_tocadas is null then
    select q.nombre, round(q.d::numeric) into v_cerca, v_dist
      from (select z.nombre, extensions.st_distance(z.geom::extensions.geography, pr.geom::extensions.geography) d
              from productores.zap_vereda z
             where left(z.cod_mpio, 2) = pr.dpto
             order by z.geom operator(extensions.<->) pr.geom limit 20) q
     order by q.d limit 1;
  end if;
  return jsonb_build_object(
    'aplica', true, 'predio', pr.id, 'ha_total', c.ha_total, 'ha_fuera', c.ha_fuera, 'pct', coalesce(c.pct, 0),
    'nivel', v_nivel, 'total', v_tocadas is null,
    'veredas_zap', v_tocadas, 'vereda_cercana', v_cerca, 'dist_m', v_dist,
    'fuera', case when c.ha_fuera > 0 then extensions.st_asgeojson(c.geom_fuera, 7)::jsonb end);
end $$;
revoke all on function productores.fuera_zap(uuid) from public, anon;
grant execute on function productores.fuera_zap(uuid) to authenticated;

-- Reglas 23 y 24 en «Calidad de datos» (la 22 sigue para los que quedan totalmente por fuera)
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('productores.alertas_datos'::regproc);
  if position('Predio parcialmente fuera de la ZAP' in d) > 0 then return; end if;
  n := regexp_replace(d, $a$(\(22, 'Predio por fuera de la ZAP'[^\n]*'\))\n  \),$a$,
    E'\\1,\n    (23, ''Predio parcialmente fuera de la ZAP'', ''Predio'', ''Media'', ''Más del 5 % del límite del predio queda por fuera de las veredas ZAP.'', ''Revise con el técnico si el límite está bien dibujado o si la finca se sale de la vereda ZAP; si está bien, avise a la coordinación.''),\n    (24, ''Borde del predio fuera de la ZAP'', ''Predio'', ''Baja'', ''Menos del 5 % del predio, pero 0,1 ha o más, queda por fuera de las veredas ZAP.'', ''Revise el borde del límite contra la capa de veredas ZAP; suele ser un ajuste del dibujo.'')\n  ),');
  if n = d then raise exception 'No se encontró la regla 22'; end if; d := n;
  n := replace(d, $a$and not exists (select 1 from productores.zap_vereda z where z.geom && p.geom and st_intersects(z.geom, p.geom))
  )$a$, $a$and not exists (select 1 from productores.zap_vereda z where z.geom && p.geom and st_intersects(z.geom, p.geom))
    union all
    select p.id, case when f.pct > 5 then 'Predio parcialmente fuera de la ZAP' else 'Borde del predio fuera de la ZAP' end,
           null, null, null,
           num_es(f.ha_fuera) || ' ha (' || num_es(f.pct) || ' %) del predio quedan por fuera de las veredas ZAP'
      from p cross join lateral productores.calc_fuera_zap(p.geom, p.dpto) f
     where delim and exists (select 1 from productores.zap_vereda z where left(z.cod_mpio, 2) = p.dpto
                               and z.geom && p.geom and st_intersects(z.geom, p.geom))
       and (f.pct > 5 or f.ha_fuera >= 0.1)
  )$a$);
  if n = d then raise exception 'No se encontró el final de la regla 22'; end if;
  execute n;
end $$;
