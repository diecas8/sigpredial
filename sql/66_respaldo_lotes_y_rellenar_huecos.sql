-- 66 · Rellenar huecos entre lotes en todos los predios (8 dic 2026, con visto bueno de Diego)
-- Pasa una sola vez la regla que ya corre al guardar un lote (rellenar_huecos): cada hueco de hasta
-- 500 m², o franja de menos de 6 m de ancho, se suma al lote vecino con el que comparte más borde.
-- Ensayo previo (con rollback): 455 huecos, 193 lotes, 51 predios, +2,14 ha; ningún lote pierde área.
-- Respaldo de los lotes antes del cambio: respaldo.lote_20261208.
create table respaldo.lote_20261208 as select * from productores.lote;
alter table respaldo.lote_20261208 enable row level security;
create table respaldo.rellenar_huecos_20261208 as
select predio_id, escenario, productores.rellenar_huecos(predio_id, escenario) huecos
  from (select distinct predio_id, escenario from productores.lote where geom is not null) s;
alter table respaldo.rellenar_huecos_20261208 enable row level security;
-- Para devolver un lote: update productores.lote l set geom = r.geom from respaldo.lote_20261208 r where r.id = l.id and l.id = '<id>';
