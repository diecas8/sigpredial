-- 64 · Tablero: finca soñada y visión
-- Pedido de la coordinación (7 dic 2026): ver en el tablero cuántos predios ya tienen
-- la finca soñada dibujada y cuántos tienen escritos los párrafos de la visión.
--   · Finca soñada completa: los lotes propuestos cubren el 98 % o más del predio
--     (mismo criterio de la tabla de seguimiento). En curso: tiene lotes propuestos
--     pero cubren menos del 98 %.
--   · Visión escrita: los 7 párrafos de la visión llenos (finca soñada, ambiental,
--     productiva, alimentación, infraestructura, cambios y capacidades).
--     En curso: tiene entre 1 y 6 párrafos.
-- Solo agrega campos al JSON; lo demás queda igual.

create or replace function productores.tablero(p_dpto text default null::text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'productores', 'extensions', 'public'
as $function$
declare
  r jsonb;
begin
  if not productores.usuario_activo() then
    raise exception 'Usuario no habilitado';
  end if;
  with pr0 as (
    select p.*, left(p.cod_mpio, 2) as cod_dpto, m.nombre as municipio,
           productores.revision_predio(p.id) as pendientes,
           exists (select 1 from productores.caracterizacion c where c.predio_id = p.id and c.estado = 'procesada') as caracterizado,
           exists (select 1 from productores.ficha_predial f where f.predio_id = p.id) as con_ficha,
           coalesce((select sum(st_area(l.geom::geography)) from productores.lote l
                      where l.predio_id = p.id and l.escenario = 'propuesto' and l.geom is not null), 0) / 10000 as ha_sonada,
           (select count(*) from unnest(array[p.vision_familia, p.vision_ambiental, p.vision_productiva, p.vision_alimentacion,
                                              p.vision_infraestructura, p.vision_cambios, p.vision_capacidades]) v
             where nullif(trim(v), '') is not null) as n_vision,
           coalesce((select string_agg(ua.nombre, ', ' order by ua.nombre) from productores.usuario_municipio um
                       join productores.usuario_app ua on ua.user_id = um.user_id
                      where um.cod_mpio = p.cod_mpio and ua.rol = 'tecnico' and ua.activo),
                    u.nombre,
                    (select c.tecnico from productores.caracterizacion c
                      where c.predio_id = p.id and c.tecnico is not null
                      order by c.fecha_visita desc nulls last limit 1),
                    'Sin asignar') as tecnico
      from productores.predio p
      join productores.municipio m on m.cod_mpio = p.cod_mpio
      left join productores.usuario_app u on u.user_id = p.creado_por
     where productores.ve_mpio(p.cod_mpio)
       and (p_dpto is null or left(p.cod_mpio, 2) = p_dpto)
  ),
  pr as (
    select pr0.*,
           (pr0.geom is not null and pr0.area_sig_ha > 0 and pr0.ha_sonada >= 0.98 * pr0.area_sig_ha) as sonada,
           (pr0.ha_sonada > 0 and not (pr0.geom is not null and pr0.area_sig_ha > 0 and pr0.ha_sonada >= 0.98 * pr0.area_sig_ha)) as sonada_curso,
           pr0.n_vision = 7 as vision,
           pr0.n_vision between 1 and 6 as vision_curso
      from pr0
  ),
  pc as (select pr.*, productores.nivel_calidad(pr.pendientes) as calidad from pr),
  lo as (
    select l.*, c.nombre as cultivo, coalesce(c.tipo, 'Otro') as tipo
      from productores.lote l join pc on pc.id = l.predio_id
      left join productores.cultivo c on c.id = l.cultivo_id where l.escenario = 'actual'
  ),
  dptos as (
    select d.cod_dpto, d.nombre from productores.departamento d
     where productores.ve_dpto(d.cod_dpto::text) and (p_dpto is null or d.cod_dpto = p_dpto)
       and (exists (select 1 from pc where pc.cod_dpto = d.cod_dpto)
            or exists (select 1 from productores.meta_departamento md where md.cod_dpto = d.cod_dpto and (md.predios > 0 or md.hectareas > 0))
            or d.cod_dpto = productores.dpto_usuario())
  ),
  semanas as (
    select generate_series(date_trunc('week', now() - interval '11 weeks'), date_trunc('week', now()), interval '1 week')::date as semana
  )
  select jsonb_build_object(
    'generado_en', now(),
    'totales', (select jsonb_build_object(
        'productores', count(distinct productor_id), 'predios', count(*),
        'caracterizados', count(*) filter (where caracterizado), 'delimitados', count(*) filter (where geom is not null),
        'con_ficha', count(*) filter (where con_ficha), 'ha_sig', coalesce(round(sum(area_sig_ha), 2), 0),
        'finca_sonada', count(*) filter (where sonada), 'finca_sonada_curso', count(*) filter (where sonada_curso),
        'vision', count(*) filter (where vision), 'vision_curso', count(*) filter (where vision_curso),
        'verde', count(*) filter (where calidad = 'verde'), 'amarillo', count(*) filter (where calidad = 'amarillo'),
        'rojo', count(*) filter (where calidad = 'rojo'), 'lotes', (select count(*) from lo),
        'ha_lotes', (select coalesce(round(sum(coalesce(area_sig_ha, area_declarada_ha)), 2), 0) from lo)) from pc),
    'departamentos', coalesce((select jsonb_agg(jsonb_build_object(
        'cod_dpto', d.cod_dpto, 'nombre', d.nombre,
        'predios', (select count(*) from pc where pc.cod_dpto = d.cod_dpto),
        'caracterizados', (select count(*) from pc where pc.cod_dpto = d.cod_dpto and pc.caracterizado),
        'delimitados', (select count(*) from pc where pc.cod_dpto = d.cod_dpto and pc.geom is not null),
        'con_ficha', (select count(*) from pc where pc.cod_dpto = d.cod_dpto and pc.con_ficha),
        'finca_sonada', (select count(*) from pc where pc.cod_dpto = d.cod_dpto and pc.sonada),
        'vision', (select count(*) from pc where pc.cod_dpto = d.cod_dpto and pc.vision),
        'ha_sig', (select coalesce(round(sum(pc.area_sig_ha), 2), 0) from pc where pc.cod_dpto = d.cod_dpto),
        'meta_predios', md.predios, 'meta_hectareas', md.hectareas) order by d.nombre)
        from dptos d left join productores.meta_departamento md on md.cod_dpto = d.cod_dpto), '[]'),
    'municipios', coalesce((select jsonb_agg(x order by x->>'departamento', x->>'municipio') from (
        select jsonb_build_object('cod_mpio', cod_mpio, 'municipio', municipio,
          'departamento', (select nombre from productores.departamento where cod_dpto = pc.cod_dpto),
          'predios', count(*), 'caracterizados', count(*) filter (where caracterizado),
          'delimitados', count(*) filter (where geom is not null), 'con_ficha', count(*) filter (where con_ficha),
          'finca_sonada', count(*) filter (where sonada), 'finca_sonada_curso', count(*) filter (where sonada_curso),
          'vision', count(*) filter (where vision), 'vision_curso', count(*) filter (where vision_curso),
          'rojo', count(*) filter (where calidad = 'rojo'), 'amarillo', count(*) filter (where calidad = 'amarillo'),
          'ha_sig', coalesce(round(sum(area_sig_ha), 2), 0)) as x
          from pc group by cod_dpto, cod_mpio, municipio) s), '[]'),
    'tecnicos', coalesce((select jsonb_agg(x order by (x->>'predios')::int desc, x->>'tecnico') from (
        select jsonb_build_object('tecnico', tecnico, 'predios', count(*), 'caracterizados', count(*) filter (where caracterizado),
          'delimitados', count(*) filter (where geom is not null), 'con_ficha', count(*) filter (where con_ficha),
          'finca_sonada', count(*) filter (where sonada), 'vision', count(*) filter (where vision),
          'por_corregir', count(*) filter (where calidad <> 'verde')) as x from pc group by tecnico) s), '[]'),
    'cultivos', coalesce((select jsonb_agg(x order by (x->>'ha')::numeric desc) from (
        select jsonb_build_object('cultivo', coalesce(cultivo, 'Sin cultivo'), 'tipo', tipo,
          'lotes', count(*), 'ha', round(sum(coalesce(area_sig_ha, area_declarada_ha, 0)), 2)) as x
          from lo group by cultivo, tipo) s), '[]'),
    'pendientes', coalesce((select jsonb_agg(x order by (x->>'predios')::int desc) from (
        select jsonb_build_object('pendiente', substr(t, 3), 'nivel', case when t like 'R:%' then 'rojo' else 'amarillo' end,
          'predios', count(*)) as x from pc, unnest(pc.pendientes) t group by t) s), '[]'),
    'semanas', (select jsonb_agg(jsonb_build_object('semana', s.semana,
        'caracterizados', (select count(distinct c.predio_id) from productores.caracterizacion c join pc on pc.id = c.predio_id
                            where c.estado = 'procesada' and date_trunc('week', c.fecha_visita)::date = s.semana),
        'delimitados', (select count(*) from pc where date_trunc('week', pc.delimitado_en at time zone 'America/Bogota')::date = s.semana)
      ) order by s.semana) from semanas s)
  ) into r;
  return r;
end $function$;
