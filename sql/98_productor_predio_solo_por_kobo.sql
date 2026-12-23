-- 98 · Productores y predios nuevos solo desde la encuesta de Kobo
-- Los técnicos y coordinadores ya no pueden crear productores ni predios a mano en el portal:
-- se crean al cargar la encuesta de Kobo (Visita 1 o Predio de reemplazo). El administrador sí puede.
-- La carga de Kobo (función kobo-recibir con la clave de servicio) no trae usuario, así que no se bloquea.

create or replace function productores.tg_solo_por_kobo()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if productores.usuario_actual() is null or productores.es_admin() then
    return new;
  end if;
  if tg_table_name = 'predio' then
    if coalesce(new.es_prueba, false) then return new; end if;   -- predios de prueba
  end if;
  raise exception 'Primero haga la encuesta de Kobo. No se pueden crear % a mano en Sigpredial: llene la encuesta (Visita 1 o Predio de reemplazo) y avísele a Diego para cargarla.',
    case tg_table_name when 'productor' then 'productores' else 'predios' end
    using errcode = '42501';
end $$;

drop trigger if exists t01_productor_solo_kobo on productores.productor;
create trigger t01_productor_solo_kobo before insert on productores.productor
  for each row execute function productores.tg_solo_por_kobo();

drop trigger if exists t01_predio_solo_kobo on productores.predio;
create trigger t01_predio_solo_kobo before insert on productores.predio
  for each row execute function productores.tg_solo_por_kobo();
