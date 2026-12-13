-- 86 · Registro de uso: quién abre las alertas de calidad y el tablero (dic 2026)
-- Cada vez que un usuario abre «Alertas» o «Tablero» queda anotado quién y cuándo.
-- Solo el administrador ve el resumen (tarjeta «Uso del tablero y las alertas» en el tablero).
-- No toca los datos de los predios.

create table if not exists productores.registro_uso (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid(),
  seccion text not null check (seccion in ('alertas', 'tablero')),
  en timestamptz not null default now()
);
create index if not exists registro_uso_user_idx on productores.registro_uso (user_id, seccion, en desc);
alter table productores.registro_uso enable row level security;

drop policy if exists registro_uso_admin on productores.registro_uso;
create policy registro_uso_admin on productores.registro_uso for select to authenticated using (productores.es_admin());
-- Nadie escribe directo: se anota con registrar_uso()
revoke all on productores.registro_uso from anon, authenticated;
grant select on productores.registro_uso to authenticated;

create or replace function productores.registrar_uso(p_seccion text)
 returns void language plpgsql volatile security definer set search_path = productores, public as $$
begin
  if auth.uid() is null or p_seccion not in ('alertas', 'tablero') then return; end if;
  -- Si la misma persona vuelve a abrir la misma sección en menos de 2 minutos, no se repite
  if exists (select 1 from productores.registro_uso r where r.user_id = auth.uid() and r.seccion = p_seccion
               and r.en > now() - interval '2 minutes') then return; end if;
  insert into productores.registro_uso (user_id, seccion) values (auth.uid(), p_seccion);
end $$;
revoke all on function productores.registrar_uso(text) from public, anon;
grant execute on function productores.registrar_uso(text) to authenticated;

-- Resumen por persona (solo administrador): veces y última vez que abrió cada sección,
-- y su último inicio de sesión en el portal.
create or replace function productores.resumen_uso()
 returns table(nombre text, rol text, cod_dpto text, ultimo_ingreso timestamptz,
               alertas_veces bigint, alertas_ultima timestamptz, tablero_veces bigint, tablero_ultima timestamptz)
 language sql stable security definer set search_path = productores, public as $$
  select u.nombre, u.rol, u.cod_dpto::text, au.last_sign_in_at,
         count(*) filter (where r.seccion = 'alertas'), max(r.en) filter (where r.seccion = 'alertas'),
         count(*) filter (where r.seccion = 'tablero'), max(r.en) filter (where r.seccion = 'tablero')
    from productores.usuario_app u
    left join auth.users au on au.id = u.user_id
    left join productores.registro_uso r on r.user_id = u.user_id
   where productores.es_admin() and u.activo and u.rol <> 'admin'
   group by u.user_id, u.nombre, u.rol, u.cod_dpto, au.last_sign_in_at
   order by u.cod_dpto nulls first, u.rol, u.nombre
$$;
revoke all on function productores.resumen_uso() from public, anon;
grant execute on function productores.resumen_uso() to authenticated;
