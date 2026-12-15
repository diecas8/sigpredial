-- 88 · Traer ediciones de Kobo (dic 2026)
-- Kobo no reenvía por el servicio REST las encuestas que se editan después de enviadas.
-- La función de borde «kobo-ediciones» lee de la API de Kobo las encuestas editadas
-- (las que traen meta/rootUuid distinto de su _uuid) y llama aquí aplicar_edicion_kobo:
--   · busca la encuesta original en Sigpredial por su uuid raíz;
--   · compara campo por campo y guarda en kobo_edicion qué cambió (antes y después);
--   · reemplaza los datos de la encuesta y la vuelve a procesar (Visita 1 o reemplazo),
--     así las correcciones pendientes quedan calculadas con los datos nuevos;
--   · si el reproceso no se puede (por ejemplo, ya hay correcciones aprobadas del mismo campo),
--     deja los datos nuevos, actualiza solo el GPS de la visita y la corrección de punto pendiente,
--     y lo anota para que el administrador lo revise.
-- Si la encuesta original nunca llegó a Sigpredial, la procesa como nueva.

create table if not exists productores.kobo_edicion (
  id bigint generated always as identity primary key,
  caracterizacion_id uuid references productores.caracterizacion (id) on delete cascade,
  predio_id uuid,
  uuid_raiz text not null,
  uuid_edicion text not null,
  campos text[],
  antes jsonb,
  despues jsonb,
  resultado text,
  aplicada_en timestamptz not null default now()
);
create index if not exists kobo_edicion_carac_idx on productores.kobo_edicion (caracterizacion_id, aplicada_en desc);
alter table productores.kobo_edicion enable row level security;
drop policy if exists kobo_edicion_admin on productores.kobo_edicion;
create policy kobo_edicion_admin on productores.kobo_edicion for select to authenticated using (productores.es_admin());
revoke all on productores.kobo_edicion from anon, authenticated;
grant select on productores.kobo_edicion to authenticated;

-- procesar_visita1 se puede volver a correr sin chocar con correcciones ya revisadas:
-- cada propuesta de corrección usa «on conflict do nothing» (la revisada se respeta).
do $$
declare f text := pg_get_functiondef('productores.procesar_visita1(uuid,jsonb)'::regprocedure);
begin
  if position('do nothing; -- sql/88' in f) = 0 then
    f := regexp_replace(f, '\s+on conflict \(caracterizacion_id, campo\) do nothing;', ';', 'g');
    f := regexp_replace(f, '(insert into productores\.correccion_predio[^;]*?);', '\1 on conflict (caracterizacion_id, campo) do nothing; -- sql/88', 'g');
    execute f;
  end if;
end $$;

create or replace function productores.aplicar_edicion_kobo(p jsonb, crudo jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_raiz text := replace(coalesce(p->>'rootUuid', crudo->>'meta/rootUuid', ''), 'uuid:', '');
  v_nuevo text := replace(coalesce(p->>'_uuid', p->>'instanceID', ''), 'uuid:', '');
  c productores.caracterizacion%rowtype;
  v_campos text[]; v_antes jsonb; v_despues jsonb; v_datos jsonb; v_res jsonb; v_resultado text;
  v_revisar text[]; v_gps text[]; v_lat float8; v_lon float8; v_acc numeric; v_g extensions.geometry; v_ppunto extensions.geometry;
  ignorar constant text[] := array['end', 'start', 'today', 'deviceid', 'username', 'instanceID', 'deprecatedID',
    'rootUuid', 'uuid', '__version__', 'uuid_edicion_kobo', 'editada_en_kobo', 'punto_antes_edicion',
    'coordenada_editada_en'];
begin
  if v_raiz = '' or v_nuevo = '' or v_raiz = v_nuevo then
    return jsonb_build_object('resultado', 'sin_edicion');
  end if;
  select * into c from productores.caracterizacion where kobo_uuid in (v_raiz, v_nuevo) order by (kobo_uuid = v_raiz) desc limit 1;
  if c.id is null then
    -- La original no llegó: se procesa como encuesta nueva con el uuid raíz
    v_res := productores.procesar_kobo(p || jsonb_build_object('_uuid', v_raiz, 'uuid_edicion_kobo', v_nuevo), crudo,
                                       (select valor from privado.config where clave = 'kobo_clave'));
    insert into productores.kobo_edicion (caracterizacion_id, predio_id, uuid_raiz, uuid_edicion, resultado)
    values ((v_res->>'id')::uuid, (v_res->>'predio_id')::uuid, v_raiz, v_nuevo, 'nueva: ' || coalesce(v_res->>'estado', ''));
    return jsonb_build_object('resultado', 'nueva', 'estado', v_res->>'estado');
  end if;
  if c.datos->>'uuid_edicion_kobo' = v_nuevo then
    return jsonb_build_object('resultado', 'ya_aplicada');
  end if;

  select array_agg(k order by k), jsonb_object_agg(k, c.datos->k), jsonb_object_agg(k, p->k)
    into v_campos, v_antes, v_despues
    from (select jsonb_object_keys(p) k union select jsonb_object_keys(c.datos)) s
   where k <> all (ignorar) and left(k, 1) <> '_' and (p->k) is distinct from (c.datos->k);

  v_datos := p || jsonb_build_object('_uuid', coalesce(c.datos->>'_uuid', v_raiz), 'uuid_edicion_kobo', v_nuevo,
                                     'editada_en_kobo', now());
  if v_campos is null then
    update productores.caracterizacion set datos = datos || jsonb_build_object('uuid_edicion_kobo', v_nuevo) where id = c.id;
    insert into productores.kobo_edicion (caracterizacion_id, predio_id, uuid_raiz, uuid_edicion, resultado)
    values (c.id, c.predio_id, v_raiz, v_nuevo, 'sin cambios en las respuestas');
    return jsonb_build_object('resultado', 'sin_cambios');
  end if;
  if 'punto' = any (v_campos) then
    v_datos := v_datos || jsonb_build_object('punto_antes_edicion', c.datos->>'punto');
  end if;
  update productores.caracterizacion set datos = v_datos, crudo = aplicar_edicion_kobo.crudo where id = c.id;

  begin
    if c.proyecto = 'zap2_visita1' then
      v_res := productores.procesar_visita1(c.id, v_datos);
    elsif c.proyecto = 'zap2_reemplazo' then
      v_res := productores.procesar_reemplazo(c.id, v_datos);
    end if;
    v_resultado := 'reprocesada';
    -- Cambios en datos que ya tenían una corrección aprobada o rechazada: no se proponen de nuevo
    select array_agg(distinct cp.campo) into v_revisar
      from productores.correccion_predio cp
     where cp.caracterizacion_id = c.id and cp.estado in ('aprobada', 'rechazada')
       and cp.campo = any (select case k when 'punto' then 'punto' when 'vereda_correcta' then 'vereda'
                                         when 'vereda_otra' then 'vereda' when 'num_doc' then 'num_doc'
                                         when 'prop_nombre' then 'nombre_productor' when 'prop_sexo' then 'sexo'
                                         when 'nombre_predio' then 'nombre_predio' when 'area_total' then 'area' end
                             from unnest(v_campos) k);
    if v_revisar is not null then
      v_resultado := 'reprocesada; revisar a mano (ya tenían corrección revisada): ' || array_to_string(v_revisar, ', ');
    end if;
  exception when others then
    v_resultado := 'datos actualizados; revisar: ' || sqlerrm;
    -- Solo el GPS: punto de la visita y la corrección de punto pendiente
    v_gps := regexp_split_to_array(trim(coalesce(v_datos->>'punto', '')), '\s+');
    if 'punto' = any (v_campos) and c.predio_id is not null and array_length(v_gps, 1) >= 2
       and v_gps[1] ~ '^-?[0-9.]+$' and v_gps[2] ~ '^-?[0-9.]+$' then
      v_lat := v_gps[1]::float8; v_lon := v_gps[2]::float8;
      if array_length(v_gps, 1) >= 4 and v_gps[4] ~ '^[0-9.]+$' and v_gps[4]::numeric > 0 then
        v_acc := round(v_gps[4]::numeric, 1);
      end if;
      v_g := extensions.st_setsrid(extensions.st_makepoint(v_lon, v_lat), 4326);
      update productores.predio set punto_visita = v_g, gps_precision_m = coalesce(v_acc, gps_precision_m)
       where id = c.predio_id returning punto into v_ppunto;
      update productores.correccion_predio cp set
          valor_nuevo = round(v_lat::numeric, 6) || ', ' || round(v_lon::numeric, 6),
          dato = cp.dato || jsonb_build_object('lat', v_lat, 'lon', v_lon, 'precision_m', v_acc,
                 'distancia_m', round(extensions.st_distance(v_ppunto::extensions.geography, v_g::extensions.geography)::numeric),
                 'coordenada_editada_en_kobo', true)
       where cp.caracterizacion_id = c.id and cp.campo = 'punto' and cp.estado = 'pendiente';
    end if;
  end;

  insert into productores.kobo_edicion (caracterizacion_id, predio_id, uuid_raiz, uuid_edicion, campos, antes, despues, resultado)
  values (c.id, c.predio_id, v_raiz, v_nuevo, v_campos, v_antes, v_despues, v_resultado);
  return jsonb_build_object('resultado', v_resultado, 'campos', v_campos);
end $$;
revoke all on function productores.aplicar_edicion_kobo(jsonb, jsonb) from public, anon, authenticated;
grant execute on function productores.aplicar_edicion_kobo(jsonb, jsonb) to service_role;

-- Lista para el tablero (solo administrador)
create or replace function productores.ediciones_kobo(p_limite int default 100)
returns table (aplicada_en timestamptz, cod_predio text, cod_humboldt text, municipio text, tecnico text,
               campos text[], antes jsonb, despues jsonb, resultado text)
language sql stable security definer set search_path to '' as $$
  select e.aplicada_en, p.cod_predio, p.cod_humboldt, m.nombre, c.tecnico, e.campos, e.antes, e.despues, e.resultado
    from productores.kobo_edicion e
    left join productores.caracterizacion c on c.id = e.caracterizacion_id
    left join productores.predio p on p.id = coalesce(e.predio_id, c.predio_id)
    left join productores.municipio m on m.cod_mpio = p.cod_mpio
   where productores.es_admin()
   order by e.aplicada_en desc
   limit greatest(1, least(coalesce(p_limite, 100), 500))
$$;
revoke all on function productores.ediciones_kobo(int) from public, anon;
grant execute on function productores.ediciones_kobo(int) to authenticated;

-- Las 15 encuestas que se actualizaron a mano el 14 dic quedan registradas
insert into productores.kobo_edicion (caracterizacion_id, predio_id, uuid_raiz, uuid_edicion, campos, antes, despues, resultado, aplicada_en)
select c.id, c.predio_id, c.kobo_uuid, c.datos->>'uuid_edicion_kobo', array['punto'],
       jsonb_build_object('punto', c.datos->>'punto_antes_edicion'), jsonb_build_object('punto', c.datos->>'punto'),
       'coordenada actualizada a mano desde el Excel de Kobo', '2026-12-14 23:30:00+00'
  from productores.caracterizacion c
 where c.datos ? 'uuid_edicion_kobo' and c.datos ? 'punto_antes_edicion'
   and not exists (select 1 from productores.kobo_edicion e where e.caracterizacion_id = c.id);
