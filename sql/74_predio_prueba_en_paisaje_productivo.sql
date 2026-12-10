-- 74 · Los predios de prueba se mueven a zonas de paisaje productivo (dic 2026)
-- Puntos a ~500 m de predios reales, fuera de bosque natural remanente, con potreros, cultivos,
-- cercas y quebradas alrededor, para que el ejercicio de alinderar tenga elementos que dibujar.
-- La vereda pasa a ser la del predio real más cercano.
update productores.predio p set punto = v.pt,
       vereda_id = (select q.vereda_id from productores.predio q where q.cod_mpio = p.cod_mpio and not q.es_prueba and q.vereda_id is not null
                     order by coalesce(q.geom, q.punto) <-> v.pt limit 1)
  from (values ('18001-PRUEBA',  ST_SetSRID(ST_MakePoint(-75.659958, 1.561543), 4326)),
               ('50590-PRUEBA',  ST_SetSRID(ST_MakePoint(-73.221262, 3.003783), 4326)),
               ('50590-PRUEBA2', ST_SetSRID(ST_MakePoint(-73.220579, 2.986349), 4326))) v(cod, pt)
 where p.cod_predio = v.cod and p.es_prueba and p.geom is null;
