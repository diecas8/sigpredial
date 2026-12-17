-- sql/95: el contador de códigos de predio quedó atrás en Mapiripán, Puerto Concordia y Puerto Rico
-- (predios cargados con código ya puesto). Se pone al día con el mayor código usado, incluida la papelera.
-- Se detectó al procesar el predio de reemplazo del Meta (17 dic 2026): el código 50325-0032 ya existía.
insert into productores.contador_predio (cod_mpio, ultimo)
select cod_mpio, max(n) from (
  select cod_mpio, split_part(cod_predio, '-', 2)::int n from productores.predio where split_part(cod_predio, '-', 2) ~ '^\d+$'
  union all
  select left(cod, 5), split_part(cod, '-', 2)::int from productores.papelera where tabla = 'predio' and cod ~ '^\d{5}-\d+$'
) x where cod_mpio in (select cod_mpio from productores.municipio) group by cod_mpio
on conflict (cod_mpio) do update set ultimo = greatest(productores.contador_predio.ultimo, excluded.ultimo);
