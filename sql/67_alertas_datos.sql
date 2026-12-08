-- 67 · Alertas de calidad de datos (tablero aparte en el portal)
-- Pedido de Diego (8 dic 2026): un tablero donde los técnicos vean los datos raros o que no
-- concuerdan (plan de acción, lotes y ficha del predio) para hacerles seguimiento y corregirlos.
-- Solo lee. Cada técnico ve las alertas de los municipios que tiene asignados (ve_mpio);
-- coordinadores y administrador ven todos los departamentos para hacer el seguimiento (pedido de Diego).

create or replace function productores.num_es(x numeric)
 returns text
 language sql
 immutable
as $function$
  -- 1234.5 -> '1.234,5' ; 525 -> '525'
  select case when x is null then null else
    rtrim(rtrim(replace(replace(replace(to_char(round(x, 2), 'FM999G999G990D00'), ',', '#'), '.', ','), '#', '.'), '0'), ',')
  end
$function$;

create or replace function productores.alertas_datos(p_dpto text default null::text)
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
  with reglas(orden, regla, categoria, gravedad, que_revisa, como_corregir) as (values
    (1, 'Hectáreas mayores que el lote', 'Plan de acción', 'Alta', 'La cantidad en hectáreas es mayor que el área del lote dibujado.', 'Revise si la cantidad está en otra unidad (metros, árboles) y corrija la unidad, o ponga el área real que se va a intervenir.'),
    (2, 'Hectáreas mayores que el predio', 'Plan de acción', 'Alta', 'La cantidad en hectáreas es mayor que todo el predio.', 'Corrija la cantidad o la unidad. Si son metros de cerca o de línea, cambie la unidad a m.'),
    (3, 'Cantidad exagerada para la unidad', 'Plan de acción', 'Alta', 'Más de 2 viviendas, 20 sistemas o 60 colmenas en una sola acción.', 'Revise la cantidad: puede que se haya escrito un área o un largo en vez del número de unidades.'),
    (4, 'Acción productiva en zona de preservación', 'Plan de acción', 'Alta', 'Acción de producción, diversificación o vivienda en un lote de zona de preservación.', 'Revise la zona del lote o mueva la acción a un lote de producción.'),
    (5, 'Cantidad vacía o en cero', 'Plan de acción', 'Media', 'La acción no tiene cantidad.', 'Escriba la cantidad en la unidad del catálogo (ha, m, árboles, sistemas, colmenas…).'),
    (6, 'Unidad distinta a la del catálogo', 'Plan de acción', 'Media', 'La unidad escrita no es la que usa el catálogo para esa acción.', 'Use la unidad del catálogo y convierta la cantidad si hace falta.'),
    (7, 'Hectáreas sobre un elemento lineal', 'Plan de acción', 'Media', 'La acción está sobre una línea (cerca, quebrada, división) y la cantidad está en hectáreas.', 'Pase la cantidad a metros de línea.'),
    (8, 'Metros mayores que la línea', 'Plan de acción', 'Media', 'Los metros de la acción superan el largo de la línea a la que está asociada.', 'Revise si la acción está ligada a la línea correcta o corrija los metros.'),
    (9, 'Cantidad con decimales en una unidad que se cuenta', 'Plan de acción', 'Media', 'Viviendas, sistemas, colmenas o árboles con decimales.', 'Ponga un número entero.'),
    (10, 'Acción repetida en el mismo lote', 'Plan de acción', 'Media', 'La misma acción aparece dos o más veces en el mismo lote.', 'Borre la repetida o deje una sola con la cantidad total.'),
    (11, 'Lote sin zona PPS', 'Mapas', 'Media', 'Lote de la finca soñada sin zona PPS asignada.', 'Asigne la zona en el lote (producción sostenible, preservación, restauración, recuperación o soberanía alimentaria).'),
    (12, 'Lote sin uso', 'Mapas', 'Media', 'Lote de la finca soñada sin uso del suelo.', 'Asigne el uso propuesto al lote.'),
    (13, 'Finca soñada sin plan de acción', 'Predio', 'Media', 'El predio tiene lotes de finca soñada pero ninguna acción.', 'Cargue las acciones acordadas con la familia.'),
    (14, 'Plan de acción sin finca soñada', 'Predio', 'Media', 'El predio tiene acciones pero no tiene lotes de finca soñada.', 'Dibuje la finca soñada y ubique las acciones en sus lotes.'),
    (15, 'Área SIG muy distinta a la declarada', 'Predio', 'Media', 'El área dibujada difiere más de 30 % de la declarada y no hay motivo registrado.', 'Revise el lindero o escriba el motivo de la diferencia en la ficha del predio.'),
    (16, 'Acción sin plazo', 'Plan de acción', 'Baja', 'La acción no tiene plazo.', 'Escoja corto, mediano o largo plazo.'),
    (17, 'Acción sin prioridad', 'Plan de acción', 'Baja', 'La acción no tiene prioridad.', 'Asigne la prioridad acordada con la familia.'),
    (18, 'Acción sin lote ni línea', 'Plan de acción', 'Baja', 'La acción está asignada a todo el predio.', 'Ubíquela en el lote o la línea donde se va a hacer.'),
    (19, 'Acción sobre el mapa actual', 'Plan de acción', 'Baja', 'La acción está en un lote del mapa actual y no de la finca soñada.', 'Muévala al lote equivalente de la finca soñada.'),
    (20, 'Pedazo de lote muy pequeño', 'Mapas', 'Baja', 'Lote de menos de 100 m² sin acciones; suele ser un sobrante del dibujo.', 'Únalo al lote vecino o bórrelo si no es un lote real.'),
    (21, 'Visión de finca incompleta', 'Predio', 'Baja', 'Faltan párrafos de la visión de finca.', 'Complete los 7 párrafos de la visión.')
  ),
  p as (
    select pr.id, pr.productor_id, pr.cod_predio, pr.nombre, pr.cod_mpio, m.nombre mpio, left(pr.cod_mpio, 2) dpto,
           pr.area_sig_ha, pr.area_declarada_ha, pr.dif_area_motivo, pr.geom is not null delim,
           (select count(*) from unnest(array[pr.vision_familia, pr.vision_ambiental, pr.vision_productiva, pr.vision_alimentacion,
                                              pr.vision_infraestructura, pr.vision_cambios, pr.vision_capacidades]) x
             where nullif(trim(x), '') is not null) n_vision,
           coalesce((select string_agg(ua.nombre, ', ' order by ua.nombre) from productores.usuario_municipio um
                       join productores.usuario_app ua on ua.user_id = um.user_id
                      where um.cod_mpio = pr.cod_mpio and ua.rol = 'tecnico' and ua.activo),
                    u.nombre, 'Sin asignar') tecnico
      from productores.predio pr
      join productores.municipio m on m.cod_mpio = pr.cod_mpio
      left join productores.usuario_app u on u.user_id = pr.creado_por
     where (productores.es_coordinador() or productores.ve_mpio(pr.cod_mpio))   -- coordinadores y admin: todo; técnicos: sus municipios
       and (p_dpto is null or left(pr.cod_mpio, 2) = p_dpto)
  ),
  l as (
    select lo.id, lo.predio_id, lo.num_lote, lo.escenario, lo.area_sig_ha, lo.zona_pps_id, z.codigo zona, z.nombre zona_nom,
           lo.cultivo_id, st_area(lo.geom::geography) m2
      from productores.lote lo
      join p on p.id = lo.predio_id
      left join productores.zona_pps z on z.id = lo.zona_pps_id
  ),
  a as (
    select pa.id, pa.predio_id, pa.lote_id, pa.elemento_linea_id, pa.cantidad, pa.unidad, lower(trim(pa.unidad)) u,
           pa.plazo, pa.prioridad, ca.nombre accion, ca.tipo, ca.unidad u_cat, l.num_lote, l.escenario,
           l.area_sig_ha lote_ha, l.zona, l.zona_nom, tl.nombre el_tipo, el.longitud_m
      from productores.plan_accion pa
      join p on p.id = pa.predio_id
      join productores.catalogo_accion ca on ca.id = pa.accion_id
      left join l on l.id = pa.lote_id
      left join productores.elemento_linea el on el.id = pa.elemento_linea_id
      left join productores.tipo_elemento tl on tl.id = el.tipo_id
  ),
  al(predio_id, regla, accion, num_lote, el_tipo, detalle) as (
    select predio_id, 'Hectáreas mayores que el lote', accion, num_lote, el_tipo,
           'Dice ' || num_es(cantidad) || ' ha y el lote mide ' || num_es(lote_ha) || ' ha'
      from a where u in ('ha', 'hectareas', 'hectáreas') and lote_ha is not null and cantidad > lote_ha * 1.2 + 0.1
    union all
    select a.predio_id, 'Hectáreas mayores que el predio', accion, num_lote, el_tipo,
           'Dice ' || num_es(cantidad) || ' ha y el predio mide ' || num_es(p.area_sig_ha) || ' ha'
      from a join p on p.id = a.predio_id
     where u in ('ha', 'hectareas', 'hectáreas') and a.lote_ha is null and p.area_sig_ha > 0 and cantidad > p.area_sig_ha * 1.05
    union all
    select predio_id, 'Cantidad exagerada para la unidad', accion, num_lote, el_tipo, num_es(cantidad) || ' ' || unidad
      from a where (u = 'viviendas' and cantidad > 2) or (u = 'sistemas' and cantidad > 20) or (u = 'colmenas' and cantidad > 60)
    union all
    select predio_id, 'Acción productiva en zona de preservación', accion, num_lote, el_tipo,
           'Lote en zona de ' || zona_nom || ' con una acción de ' || lower(tipo)
      from a where zona = 'preservacion' and tipo in ('Producción sostenible', 'Diversificación', 'Vivienda y saneamiento')
    union all
    select predio_id, 'Cantidad vacía o en cero', accion, num_lote, el_tipo, 'Falta la cantidad en ' || coalesce(unidad, '—')
      from a where coalesce(cantidad, 0) = 0
    union all
    select predio_id, 'Unidad distinta a la del catálogo', accion, num_lote, el_tipo,
           'Dice «' || coalesce(unidad, '') || '» y el catálogo usa «' || u_cat || '»'
      from a where u is distinct from lower(u_cat)
    union all
    select predio_id, 'Hectáreas sobre un elemento lineal', accion, num_lote, el_tipo,
           'La acción está sobre una línea (' || coalesce(el_tipo, 'elemento') || ', ' || num_es(round(longitud_m)) || ' m) y la cantidad está en hectáreas'
      from a where elemento_linea_id is not null and lote_id is null and u in ('ha', 'hectareas', 'hectáreas')
    union all
    select predio_id, 'Metros mayores que la línea', accion, num_lote, el_tipo,
           'Dice ' || num_es(cantidad) || ' m y la línea mide ' || num_es(round(longitud_m)) || ' m'
      from a where elemento_linea_id is not null and u in ('m', 'metros') and longitud_m > 0 and cantidad > longitud_m * 1.5 + 20
    union all
    select predio_id, 'Cantidad con decimales en una unidad que se cuenta', accion, num_lote, el_tipo, num_es(cantidad) || ' ' || unidad
      from a where u in ('viviendas', 'sistemas', 'colmenas', 'árboles', 'arboles') and cantidad <> trunc(cantidad)
    union all
    select predio_id, 'Acción repetida en el mismo lote', accion, num_lote, el_tipo, 'Aparece ' || n || ' veces'
      from (select predio_id, accion, num_lote, el_tipo, count(*) n from a
             where lote_id is not null or elemento_linea_id is not null
             group by predio_id, accion, lote_id, elemento_linea_id, num_lote, el_tipo having count(*) > 1) x
    union all
    select predio_id, 'Acción sin plazo', accion, num_lote, el_tipo, 'Falta el plazo (corto, mediano o largo)' from a where plazo is null
    union all
    select predio_id, 'Acción sin prioridad', accion, num_lote, el_tipo, 'Falta la prioridad' from a where prioridad is null
    union all
    select predio_id, 'Acción sin lote ni línea', accion, null, null, 'Está asignada a todo el predio'
      from a where lote_id is null and elemento_linea_id is null
    union all
    select predio_id, 'Acción sobre el mapa actual', accion, num_lote, el_tipo, 'Está sobre un lote del mapa actual y no de la finca soñada'
      from a where escenario = 'actual'
    union all
    select predio_id, 'Lote sin zona PPS', null, num_lote, null,
           'Lote de ' || case when m2 < 100 then 'menos de 0,01' else num_es((m2 / 10000)::numeric) end || ' ha sin zona asignada'
      from l where escenario = 'propuesto' and zona_pps_id is null
    union all
    select predio_id, 'Lote sin uso', null, num_lote, null,
           'Lote de ' || case when m2 < 100 then 'menos de 0,01' else num_es((m2 / 10000)::numeric) end || ' ha sin uso del suelo'
      from l where escenario = 'propuesto' and cultivo_id is null
    union all
    select l.predio_id, 'Pedazo de lote muy pequeño', null, num_lote, null,
           'Mide ' || round(m2) || ' m² (' || case when escenario = 'propuesto' then 'finca soñada' else 'mapa actual' end || ')'
      from l where m2 < 100 and not exists (select 1 from productores.plan_accion x where x.lote_id = l.id)
    union all
    select p.id, 'Finca soñada sin plan de acción', null, null, null,
           'Tiene ' || n || case when n = 1 then ' lote propuesto' else ' lotes propuestos' end || ' y ninguna acción'
      from p join (select predio_id, count(*) n from l where escenario = 'propuesto' group by predio_id) q on q.predio_id = p.id
     where not exists (select 1 from a where a.predio_id = p.id)
    union all
    select p.id, 'Plan de acción sin finca soñada', null, null, null,
           'Tiene ' || (select count(*) from a where a.predio_id = p.id) || ' acciones y no tiene lotes propuestos'
      from p where exists (select 1 from a where a.predio_id = p.id)
       and not exists (select 1 from l where l.predio_id = p.id and l.escenario = 'propuesto')
    union all
    select p.id, 'Área SIG muy distinta a la declarada', null, null, null,
           'SIG ' || num_es(area_sig_ha) || ' ha, declarada ' || num_es(area_declarada_ha) || ' ha, sin motivo registrado'
      from p where delim and area_declarada_ha > 0 and area_sig_ha > 0
       and abs(area_sig_ha - area_declarada_ha) / area_declarada_ha > 0.3 and nullif(trim(dif_area_motivo), '') is null
    union all
    select p.id, 'Visión de finca incompleta', null, null, null, 'Tiene ' || n_vision || ' de 7 párrafos escritos'
      from p where n_vision between 1 and 6
  )
  select jsonb_build_object(
    'generado', now(),
    'reglas', (select jsonb_agg(jsonb_build_object('regla', regla, 'categoria', categoria, 'gravedad', gravedad,
                 'que_revisa', que_revisa, 'como_corregir', como_corregir) order by orden) from reglas),
    'alertas', coalesce((select jsonb_agg(jsonb_build_object(
                 'predio_id', p.id, 'productor_id', p.productor_id, 'cod_predio', p.cod_predio, 'predio', p.nombre,
                 'cod_dpto', p.dpto, 'municipio', p.mpio, 'tecnico', p.tecnico,
                 'regla', al.regla, 'categoria', g.categoria, 'gravedad', g.gravedad,
                 'donde', coalesce('Lote ' || al.num_lote, al.el_tipo, ''), 'accion', coalesce(al.accion, ''), 'detalle', al.detalle)
               order by case g.gravedad when 'Alta' then 1 when 'Media' then 2 else 3 end, p.mpio, p.cod_predio, g.orden)
               from al join p on p.id = al.predio_id join reglas g on g.regla = al.regla), '[]')
  ) into r;
  return r;
end $function$;

grant execute on function productores.num_es(numeric) to authenticated;
grant execute on function productores.alertas_datos(text) to authenticated;
