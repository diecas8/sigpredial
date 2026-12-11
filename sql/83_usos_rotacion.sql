-- 83 · Usos «Cultivos en rotación» y «Potreros en rotación» (pedido de Diego, 11-12-2026)
-- Para dibujar en la finca soñada los lotes que la familia quiere manejar en rotación.
-- Potreros en rotación lleva la acción «Rotación de potreros» (ya en el catálogo).
insert into productores.cultivo (nombre, tipo, codigo)
values ('Cultivos en rotación', 'Transitorio', 'cultivos_rotacion'),
       ('Potreros en rotación', 'Pecuario', 'potreros_rotacion')
on conflict (nombre) do nothing;

insert into productores.regla_manejo (cultivo_id, clave, posibilidad, accion_id, linea_hoy, linea_prop, cede_franja)
select c.id, 'pancoger', 'Rotación de cultivos transitorios para recuperar el suelo y cortar plagas', null,
       'Agricultura campesina, familiar y comunitaria', 'Agricultura campesina, familiar y comunitaria', true
  from productores.cultivo c where c.codigo = 'cultivos_rotacion'
union all
select c.id, 'silvo', 'Potreros divididos con pastoreo rotacional y descanso del pasto',
       (select id from productores.catalogo_accion where nombre = 'Rotación de potreros'),
       'Ganadería bovina', 'Ganadería bovina', true
  from productores.cultivo c where c.codigo = 'potreros_rotacion'
on conflict (cultivo_id) do update set clave = excluded.clave, posibilidad = excluded.posibilidad,
  accion_id = excluded.accion_id, linea_hoy = excluded.linea_hoy, linea_prop = excluded.linea_prop;
