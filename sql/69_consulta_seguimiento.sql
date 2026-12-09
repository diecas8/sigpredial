-- 69 · Usuario de consulta con vista de seguimiento (dic 2026)
-- Un usuario «consulta» con seguimiento = true ve lo mismo que un coordinador (alertas de todo el proyecto,
-- encuestas Kobo con error, correcciones por aprobar, selección del predio), pero sigue sin poder editar:
-- todas las funciones de escritura siguen exigiendo coordinador, técnico o administrador.

alter table productores.usuario_app add column if not exists seguimiento boolean not null default false;

create or replace function productores.es_seguimiento()
 returns boolean language sql stable security definer set search_path to 'productores', 'public'
as $function$
  select exists (select 1 from productores.usuario_app
                  where user_id = auth.uid() and activo
                    and (rol in ('coordinador', 'admin') or (rol = 'consulta' and seguimiento)))
$function$;
grant execute on function productores.es_seguimiento() to authenticated;

-- Alertas: el filtro de coordinadores pasa a es_seguimiento()
do $do$
declare d text;
begin
  d := pg_get_functiondef('productores.alertas_datos(text)'::regprocedure);
  if position('productores.es_coordinador() or productores.ve_mpio(pr.cod_mpio)' in d) = 0 then
    raise exception 'alertas_datos no tiene el filtro esperado';
  end if;
  execute replace(d, 'productores.es_coordinador() or productores.ve_mpio(pr.cod_mpio)',
                     'productores.es_seguimiento() or productores.ve_mpio(pr.cod_mpio)');
end $do$;

-- Encuestas sin predio (las que fallaron): también para seguimiento, solo lectura
drop policy if exists caracterizacion_ver on productores.caracterizacion;
create policy caracterizacion_ver on productores.caracterizacion for select to authenticated using (
  case when predio_id is not null then productores.ve_predio(predio_id)
       else (productores.es_seguimiento() and productores.ve_dpto(cod_dpto::text)) end);

update productores.usuario_app set seguimiento = true
 where rol = 'consulta' and cod_dpto = '50' and nombre ilike 'Jorge%';
