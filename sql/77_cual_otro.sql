-- 77 · «Otro»: escribir cuál es
-- Cuando el técnico elige «Otro» en una lista (uso o cobertura del lote, tipo de elemento,
-- tenencia, sistema productivo principal o tipo de documento), el portal pide escribir cuál es.
-- En las vistas y reportes se muestra «Otro: <lo que escribió>».

alter table productores.lote           add column if not exists cual_otro text;
alter table productores.elemento_linea add column if not exists cual_otro text;
alter table productores.elemento_punto add column if not exists cual_otro text;
alter table productores.elemento_area  add column if not exists cual_otro text;
alter table productores.predio         add column if not exists tenencia_otra text;
alter table productores.predio         add column if not exists sistema_otro text;
alter table productores.productor      add column if not exists tipo_doc_otro text;

comment on column productores.lote.cual_otro is 'Uso o cobertura que no está en la lista (cuando el cultivo es «Otro»)';
comment on column productores.elemento_linea.cual_otro is 'Elemento que no está en la lista (cuando el tipo es «Otro»)';
comment on column productores.elemento_punto.cual_otro is 'Elemento que no está en la lista (cuando el tipo es «Otro»)';
comment on column productores.elemento_area.cual_otro is 'Elemento que no está en la lista (cuando el tipo es «Otro»)';
comment on column productores.predio.tenencia_otra is 'Tenencia que no está en la lista (cuando la tenencia es «Otro»)';
comment on column productores.predio.sistema_otro is 'Sistema productivo principal que no está en la lista';
comment on column productores.productor.tipo_doc_otro is 'Tipo de documento que no está en la lista';

-- «Otro» + lo escrito → «Otro: lo escrito»; cualquier otro nombre queda igual
create or replace function productores.nombre_otro(p_nombre text, p_cual text)
 returns text language sql immutable as $$
  select case when p_nombre ~* '^otro' and nullif(btrim(p_cual), '') is not null
              then 'Otro: ' || btrim(p_cual) else p_nombre end
$$;
grant execute on function productores.nombre_otro(text, text) to authenticated, anon, arcgis_lector;

-- Vistas del portal y reportes: se cambia cada definición y se verifica que el cambio se hizo
do $$
declare
  r record;
  d text;
  n text;
  cambios constant text[][] := array[
    -- vista, patrón, reemplazo
    ['v_lote', 'l_1\.cobertura_clc(\s+)FROM productores\.lote l_1', 'l_1.cobertura_clc, l_1.cual_otro\1FROM productores.lote l_1'],
    ['v_lote', 'c\.nombre AS cultivo', 'productores.nombre_otro(c.nombre, l.cual_otro) AS cultivo'],
    ['v_lote', 'l\.cobertura_clc(\s+)FROM \(\(\(base l', 'l.cobertura_clc, l.cual_otro\1FROM (((base l'],
    ['v_elemento_linea', 't\.nombre AS tipo', 'productores.nombre_otro(t.nombre, e.cual_otro) AS tipo'],
    ['v_elemento_linea', 'e\.escenario(\s+)FROM', 'e.escenario, e.cual_otro\1FROM'],
    ['v_elemento_punto', 't\.nombre AS tipo', 'productores.nombre_otro(t.nombre, e.cual_otro) AS tipo'],
    ['v_elemento_punto', 'e\.escenario(\s+)FROM', 'e.escenario, e.cual_otro\1FROM'],
    ['v_elemento_area', 't\.nombre AS tipo', 'productores.nombre_otro(t.nombre, e.cual_otro) AS tipo'],
    ['v_elemento_area', 'e\.escenario(\s+)FROM', 'e.escenario, e.cual_otro\1FROM'],
    ['v_predio', 't\.nombre AS tenencia', 'productores.nombre_otro(t.nombre, p.tenencia_otra) AS tenencia'],
    ['v_predio', 'p\.es_prueba(\s+)FROM', 'p.es_prueba, p.tenencia_otra, p.sistema_otro\1FROM'],
    ['rep_lotes', 'c\.nombre AS uso', 'productores.nombre_otro(c.nombre, l.cual_otro) AS uso'],
    ['r_resumen_cultivos', 'COALESCE\(c\.nombre, ''Sin cultivo''::text\)', 'COALESCE(productores.nombre_otro(c.nombre, l.cual_otro), ''Sin cultivo''::text)'],
    ['r_elementos', 't\.nombre AS tipo', 'productores.nombre_otro(t.nombre, e.cual_otro) AS tipo'],
    ['rep_elementos', 'l\.escenario(\s+)FROM productores\.elemento_linea l', 'l.escenario, l.cual_otro\1FROM productores.elemento_linea l'],
    ['rep_elementos', 'q\.escenario(\s+)FROM productores\.elemento_punto q', 'q.escenario, q.cual_otro\1FROM productores.elemento_punto q'],
    ['rep_elementos', 't\.nombre AS tipo', 'productores.nombre_otro(t.nombre, e.cual_otro) AS tipo'],
    ['r_predios', 'predio\.es_prueba(\s+)FROM productores\.predio', 'predio.es_prueba, predio.tenencia_otra\1FROM productores.predio'],
    ['r_predios', 't\.nombre AS tenencia', 'productores.nombre_otro(t.nombre, p.tenencia_otra) AS tenencia'],
    ['rep_predios', 'predio\.es_prueba(\s+)FROM productores\.predio', 'predio.es_prueba, predio.tenencia_otra\1FROM productores.predio'],
    ['rep_predios', 't\.nombre AS tenencia', 'productores.nombre_otro(t.nombre, p.tenencia_otra) AS tenencia']];
  vistas text[] := array['v_lote', 'v_elemento_linea', 'v_elemento_punto', 'v_elemento_area', 'v_predio',
                         'rep_lotes', 'r_resumen_cultivos', 'r_elementos', 'rep_elementos', 'r_predios', 'rep_predios'];
  v text;
  i int;
begin
  foreach v in array vistas loop
    select c.oid, c.reloptions into r from pg_class c
     where c.relnamespace = 'productores'::regnamespace and c.relname = v and c.relkind = 'v';
    if not found then raise exception 'No existe la vista %', v; end if;
    d := pg_get_viewdef(r.oid);
    for i in 1 .. array_length(cambios, 1) loop
      continue when cambios[i][1] <> v;
      n := regexp_replace(d, cambios[i][2], cambios[i][3], 'g');
      if n = d then raise exception 'Vista %: no se encontró «%»', v, cambios[i][2]; end if;
      d := n;
    end loop;
    execute format('create or replace view productores.%I %s as %s', v,
                   case when r.reloptions is not null then 'with (' || array_to_string(r.reloptions, ', ') || ')' else '' end, d);
  end loop;
end $$;
