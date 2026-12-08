-- =========================================================================
--  68 · Nuevo tipo de elemento lineal: «Cerca eléctrica» (pedido de Diego, 8 dic 2026).
--  Va en el grupo Infraestructura, como la cerca muerta. Sirve para el mapa actual y para
--  la finca soñada (por ejemplo, la rotación de potreros), y se puede ligar a las acciones
--  del plan como cualquier otra línea. En el mapa: línea amarilla con rayos.
-- =========================================================================
insert into productores.tipo_elemento (nombre, geometria, grupo)
select 'Cerca eléctrica', 'linea', 'Infraestructura'
 where not exists (select 1 from productores.tipo_elemento where nombre = 'Cerca eléctrica');
