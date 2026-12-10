-- 72 · Lo que las coordinaciones veían por ser «coordinador» lo siguen viendo como «consulta · seguimiento»
--      (productores de su departamento, equipo y municipios asignados, papelera). Solo lectura.
--      Además, el productor ficticio del predio de prueba no aparece a los técnicos.
create or replace function productores.ve_productor(p_id uuid)
 returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from productores.productor pr where pr.id = p_id and productores.ve_dpto(pr.cod_dpto::text)
    and (productores.es_seguimiento() or pr.creado_por = (select auth.uid())
         or exists (select 1 from productores.predio p where p.productor_id = pr.id and productores.ve_predio(p.id))))
$$;

alter policy usuario_ver on productores.usuario_app
  using ((user_id = (select auth.uid())) or (productores.es_seguimiento() and productores.ve_dpto(cod_dpto::text)));
alter policy usuario_municipio_ver on productores.usuario_municipio
  using ((user_id = (select auth.uid())) or productores.es_seguimiento());
alter policy papelera_ver on productores.papelera
  using (productores.es_admin() or productores.es_seguimiento());
