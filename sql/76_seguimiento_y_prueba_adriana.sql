-- 76 · Vista de seguimiento y predio de prueba para otro usuario de consulta (dic 2026)
update productores.usuario_app set seguimiento = true where nombre ilike 'Adriana Luc%' and rol = 'consulta';
insert into productores.predio (cod_predio, productor_id, nombre, cod_mpio, vereda_id, creado_por, es_prueba, punto)
select '18001-PRUEBA3', p.productor_id,
       'PREDIO DE PRUEBA · ' || (select split_part(a.nombre, ' ', 1) from productores.usuario_app a where a.nombre ilike 'Adriana Luc%' limit 1),
       '18001',
       (select q.vereda_id from productores.predio q where q.cod_mpio = '18001' and not q.es_prueba and q.vereda_id is not null
         order by coalesce(q.geom, q.punto) <-> ST_SetSRID(ST_MakePoint(-75.659942, 1.548885), 4326) limit 1),
       null, true, ST_SetSRID(ST_MakePoint(-75.659942, 1.548885), 4326)
  from productores.predio p where p.cod_predio = '18001-PRUEBA'
on conflict (cod_predio) do nothing;
