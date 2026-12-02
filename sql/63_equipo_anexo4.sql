-- 63 · Equipo del Anexo 4 (plan predial)
-- Marca a las personas del equipo que arma el documento del plan predial (Anexo 4).
-- Solo ellas ven el apartado «Anexo 4» del predio y pueden generar su Excel.
-- La marca solo la cambia el administrador (la tabla usuario_app no deja que cada
-- usuario edite su propia fila).

alter table productores.usuario_app add column if not exists equipo_anexo4 boolean not null default false;

update productores.usuario_app set equipo_anexo4 = true
 where nombre in ('Diego Castaño Parra', 'Luisa Fernanda López Osorio', 'Helena Grosso Rodríguez',
                  'Fredy Ochoa', 'Jorge Lotero', 'Adriana Lucía Arcos Dorado');

create or replace function productores.soy_equipo_anexo4()
returns boolean
language sql stable security definer
set search_path to ''
as $$
  select coalesce((select u.equipo_anexo4 and u.activo is not false from productores.usuario_app u
                    where u.user_id = (select auth.uid())), false)
$$;
revoke all on function productores.soy_equipo_anexo4() from public, anon;
grant execute on function productores.soy_equipo_anexo4() to authenticated;
