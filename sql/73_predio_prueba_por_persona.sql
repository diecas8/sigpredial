-- 73 · Un predio de prueba por cada usuario de seguimiento, sin límite (dic 2026)
-- Para que cada coordinación haga el ejercicio completo: alinderar el predio, lotes de hoy,
-- finca soñada, elementos y plan. Arrancan solo con el punto GPS, lejos de los predios reales.
-- El nombre lleva el primer nombre del usuario (se toma de usuario_app al aplicar; no queda en el repositorio).
do $$
declare
  u record;
  n int := 0;
  prod uuid;
  mpio text;
  base geometry;
  cod text;
begin
  -- Los dos predios compartidos quedan sin límite y se reparten primero
  update productores.predio set geom = null where es_prueba and geom is not null;
  for u in select a.user_id, a.cod_dpto, split_part(a.nombre, ' ', 1) as nombre,
                  row_number() over (partition by a.cod_dpto order by a.nombre) as k
             from productores.usuario_app a
            where a.activo and a.rol = 'consulta' and a.seguimiento and a.cod_dpto in ('18', '50') loop
    mpio := case u.cod_dpto when '18' then '18001' else '50590' end;
    base := case u.cod_dpto when '18' then ST_SetSRID(ST_MakePoint(-75.767064, 1.641108), 4326)
                            else ST_SetSRID(ST_MakePoint(-72.888633, 2.768067), 4326) end;
    cod := mpio || '-PRUEBA' || case when u.k = 1 then '' else u.k::text end;
    if exists (select 1 from productores.predio where cod_predio = cod) then
      update productores.predio set nombre = 'PREDIO DE PRUEBA · ' || u.nombre where cod_predio = cod;
    else
      select productor_id into prod from productores.predio where cod_predio = mpio || '-PRUEBA';
      -- Cada predio nuevo a 1,5 km del anterior, hacia el oriente
      insert into productores.predio (cod_predio, productor_id, nombre, cod_mpio, vereda_id, creado_por, es_prueba, punto)
      select cod, prod, 'PREDIO DE PRUEBA · ' || u.nombre, mpio, p.vereda_id, null, true,
             ST_Transform(ST_Translate(ST_Transform(base, 9377), 1500 * (u.k - 1), 0), 4326)
        from productores.predio p where p.cod_predio = mpio || '-PRUEBA';
    end if;
  end loop;
  -- El punto de los compartidos queda en el centro
  update productores.predio set punto = ST_SetSRID(ST_MakePoint(-75.767064, 1.641108), 4326) where cod_predio = '18001-PRUEBA';
  update productores.predio set punto = ST_SetSRID(ST_MakePoint(-72.888633, 2.768067), 4326) where cod_predio = '50590-PRUEBA';
end $$;
