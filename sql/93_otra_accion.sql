-- sql/93: «Otra acción» en el plan de acción. Una por cada tipo de acción, para que el técnico
-- escriba la que acordó con la familia cuando no está en el catálogo. En reportes sale «Otra: lo escrito».

alter table productores.plan_accion add column if not exists accion_otra text;
comment on column productores.plan_accion.accion_otra is 'Acción que no está en el catálogo (cuando se elige «Otra acción …»)';

insert into productores.catalogo_accion (nombre, tipo, unidad)
select x.nombre, x.tipo, '' from (values
  ('Otra acción de conservación', 'Conservación'),
  ('Otra acción de restauración', 'Restauración'),
  ('Otra acción de producción sostenible', 'Producción sostenible'),
  ('Otra acción de diversificación', 'Diversificación'),
  ('Otra acción de vivienda y saneamiento', 'Vivienda y saneamiento')) x(nombre, tipo)
where not exists (select 1 from productores.catalogo_accion c where c.nombre = x.nombre);

-- Si la acción es «Otra …», hay que escribir cuál; si no lo es, el texto se borra
create or replace function productores.tg_plan_accion_otra()
 returns trigger language plpgsql set search_path to '' as $$
begin
  if exists (select 1 from productores.catalogo_accion c where c.id = new.accion_id and c.nombre ~* '^otra acci') then
    new.accion_otra := nullif(btrim(new.accion_otra), '');
    if new.accion_otra is null then
      raise exception 'Eligió «Otra acción»: escriba cuál es.';
    end if;
  else
    new.accion_otra := null;
  end if;
  return new;
end $$;
drop trigger if exists plan_accion_otra on productores.plan_accion;
create trigger plan_accion_otra before insert or update on productores.plan_accion
  for each row execute function productores.tg_plan_accion_otra();

-- Reporte del plan de acción: «Otra: lo escrito»
do $$
declare r record; d text; n text;
begin
  select c.oid, c.reloptions into r from pg_class c
   where c.relnamespace = 'productores'::regnamespace and c.relname = 'rep_plan_accion' and c.relkind = 'v';
  d := pg_get_viewdef(r.oid);
  n := replace(d, 'ca.nombre AS accion,',
    'CASE WHEN ca.nombre ~* ''^otra acci''::text AND a.accion_otra IS NOT NULL THEN ''Otra: ''::text || a.accion_otra ELSE ca.nombre END AS accion,');
  if n = d then raise exception 'rep_plan_accion: no se encontró ca.nombre AS accion'; end if;
  execute format('create or replace view productores.rep_plan_accion %s as %s',
                 case when r.reloptions is not null then 'with (' || array_to_string(r.reloptions, ', ') || ')' else '' end, n);
end $$;
