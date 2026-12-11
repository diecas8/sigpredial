-- 82 · Punto original del Humboldt también para los técnicos, cada uno en sus predios
-- (punto_humboldt ya exige ve_predio). En el portal cada usuario lo muestra u oculta con un botón;
-- para los técnicos arranca oculto.
create or replace function productores.ve_humboldt()
 returns boolean language sql stable security definer set search_path = productores, public as $$
  select productores.es_admin() or exists (select 1 from productores.usuario_app u
    where u.user_id = (select auth.uid()) and u.activo and (u.ve_humboldt or u.rol = 'tecnico'))
$$;
