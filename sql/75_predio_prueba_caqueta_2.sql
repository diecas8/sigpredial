-- 75 · Segundo predio de prueba en el Caquetá, para un usuario de consulta (dic 2026)
-- A 1,6 km del primero, en la misma zona de paisaje productivo de Florencia. Arranca sin límite.
insert into productores.predio (cod_predio, productor_id, nombre, cod_mpio, vereda_id, creado_por, es_prueba, punto)
select '18001-PRUEBA2', p.productor_id,
       'PREDIO DE PRUEBA · ' || (select split_part(a.nombre, ' ', 1) from productores.usuario_app a
                                  where a.rol = 'consulta' and a.cod_dpto = '18' and not a.seguimiento and a.activo
                                    and a.nombre ilike 'Fredy%' limit 1),
       '18001',
       (select q.vereda_id from productores.predio q where q.cod_mpio = '18001' and not q.es_prueba and q.vereda_id is not null
         order by coalesce(q.geom, q.punto) <-> ST_SetSRID(ST_MakePoint(-75.646699, 1.556080), 4326) limit 1),
       null, true, ST_SetSRID(ST_MakePoint(-75.646699, 1.556080), 4326)
  from productores.predio p where p.cod_predio = '18001-PRUEBA'
on conflict (cod_predio) do nothing;
