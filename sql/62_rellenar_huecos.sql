-- 62 · Rellenar huecos pequeños entre los lotes al guardar
-- Al guardar un lote, los huecos PEQUEÑOS que quedan dentro del predio sin lote
-- (por no cerrar bien los bordes al dibujar) se pegan al lote vecino con el que
-- comparten más borde. Solo dentro del mismo escenario (hoy o finca soñada).
--   Hueco pequeño: hasta 500 m², o una franja delgada (menos de 6 m de ancho)
--   de hasta el 1 % del área del predio.
-- Los huecos grandes no se tocan: son partes que faltan por dibujar y su uso
-- lo define el técnico con la familia. Tampoco se rellena lo que el técnico
-- acaba de quitar al recortar un lote.

create or replace function productores.rellenar_huecos(p_predio uuid, p_escenario text, p_libre geometry default null)
returns integer
language plpgsql security definer
set search_path to 'productores', 'extensions', 'public'
as $$
declare v_pg geometry; v_lg geometry; v_libre geometry; v_ap float; n integer := 0; r record;
begin
  select ST_MakeValid(ST_Transform(geom, 9377)) into v_pg from productores.predio where id = p_predio;
  if v_pg is null then return 0; end if;
  select ST_MakeValid(ST_Transform(ST_Union(geom), 9377)) into v_lg
    from productores.lote where predio_id = p_predio and escenario = p_escenario and geom is not null;
  if v_lg is null then return 0; end if;
  v_ap := ST_Area(v_pg);
  if p_libre is not null and not ST_IsEmpty(p_libre) then v_libre := ST_MakeValid(ST_Transform(p_libre, 9377)); end if;
  for r in
    with h as (
      select d.path[1] k, d.geom g from ST_Dump(ST_CollectionExtract(ST_Difference(v_pg, v_lg), 3)) d),
    peq as (
      select k, g from h
       where ST_Area(g) >= 0.01
         and (ST_Area(g) <= 500 or (ST_IsEmpty(ST_Buffer(g, -3)) and ST_Area(g) <= 0.01 * v_ap))
         and (v_libre is null or ST_Area(ST_Intersection(g, v_libre)) < 0.5)),
    cand as (
      select peq.k, peq.g, l.id lote_id,
             row_number() over (partition by peq.k order by
               ST_Length(ST_Intersection(ST_Boundary(peq.g), ST_Buffer(ST_Transform(l.geom, 9377), 0.3))) desc) o
        from peq join productores.lote l
          on l.predio_id = p_predio and l.escenario = p_escenario and l.geom is not null
         and ST_DWithin(ST_Transform(l.geom, 9377), peq.g, 0.3))
    select lote_id, ST_Transform(ST_Buffer(ST_Union(g), 0.05), 4326) g, count(*) n
      from cand where o = 1 group by lote_id
  loop
    -- El trigger del lote recorta lo que sobre contra el predio y los demás lotes
    update productores.lote set geom = ST_Multi(ST_CollectionExtract(ST_Union(geom, r.g), 3)) where id = r.lote_id;
    n := n + r.n;
  end loop;
  return n;
end $$;

create or replace function productores.tg_lote_rellenar()
returns trigger
language plpgsql security definer
set search_path to 'productores', 'extensions', 'public'
as $$
begin
  -- Solo para lo que guarda el técnico (no para los ajustes que hace la propia base)
  if pg_trigger_depth() > 1 or new.geom is null then return null; end if;
  if tg_op = 'UPDATE' and old.geom is not null and ST_Equals(old.geom, new.geom) then return null; end if;
  begin
    perform productores.rellenar_huecos(new.predio_id, new.escenario,
      case when tg_op = 'UPDATE' and old.geom is not null then ST_Difference(old.geom, new.geom) end);
  exception when others then
    raise warning 'rellenar_huecos(%): %', new.predio_id, sqlerrm;   -- nunca impide guardar el lote
  end;
  return null;
end $$;

drop trigger if exists t40_lote_rellenar on productores.lote;
create trigger t40_lote_rellenar after insert or update of geom on productores.lote
  for each row execute function productores.tg_lote_rellenar();

revoke all on function productores.rellenar_huecos(uuid, text, geometry) from public, anon, authenticated;
