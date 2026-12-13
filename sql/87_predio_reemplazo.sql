-- 87 · Predio de reemplazo (formulario Kobo «Predio de reemplazo · ZAP II», proyecto zap2_reemplazo) (dic 2026)
-- Una familia nueva entra al proyecto en lugar de un predio de la lista que sale.
-- Al llegar la encuesta:
--   · crea el productor nuevo (o usa el que ya exista con esa cédula en el departamento);
--   · crea el predio nuevo con su código Sigpredial, el punto GPS de la visita y la encuesta inicial
--     (condiciones y criterios de selección; el puntaje lo calcula la base), «pendiente de delimitar»;
--   · pasa el predio que sale a la papelera, con el motivo y el código del predio que lo reemplaza
--     (se puede recuperar). Su productor y su encuesta de línea base se conservan.
--   · Si el predio que sale ya tiene límite, lotes, elementos o plan, NO lo borra: la encuesta queda
--     con error para que el administrador lo revise.
-- La encuesta se ve en la pestaña Caracterización del predio nuevo como su Visita 1.
-- Reprocesar la misma encuesta actualiza el predio que ya creó (no crea otro).

create or replace function productores.procesar_reemplazo(v_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_mpio text; v_dpto text; v_user uuid;
  sale productores.predio%rowtype; v_sale_cod text; v_sale_prod uuid;
  v_prev jsonb; v_pred uuid; v_cod text; v_prod uuid; v_pdpto text;
  v_doc text; v_tdoc text; v_sexo text; v_nom text; v_ver uuid; v_vnom text;
  v_gps text[]; v_punto extensions.geometry; v_alt int; v_acc numeric; v_area numeric;
  v_ten int; v_hum text; v_ca numeric; v_ct numeric; v_cm numeric;
  si_no constant jsonb := '{"si": true, "no": false}';
begin
  update productores.caracterizacion set
    fecha_visita = coalesce(nullif(p->>'fecha_encuesta', '')::date, nullif(p->>'today', '')::date),
    tecnico      = nullif(trim(p->>'encuestador'), '')
  where id = v_id;
  if coalesce(p->>'acepta', '') <> 'si' then
    update productores.caracterizacion set estado = 'sin_consentimiento', procesado_en = now() where id = v_id;
    return jsonb_build_object('id', v_id, 'estado', 'sin_consentimiento');
  end if;

  v_mpio := p->>'municipio';
  if v_mpio is null or not exists (select 1 from productores.municipio where cod_mpio = v_mpio) then
    raise exception 'Municipio no reconocido: «%»', coalesce(v_mpio, 'vacío');
  end if;
  v_dpto := left(v_mpio, 2);
  if nullif(p->>'cod_dpto', '') is not null and p->>'cod_dpto' <> v_dpto then
    raise exception 'El municipio % no pertenece al departamento del formulario (%)', v_mpio, p->>'cod_dpto';
  end if;
  update productores.caracterizacion set cod_dpto = v_dpto where id = v_id;
  select u.user_id into v_user from productores.usuario_app u
   where u.activo and lower(u.kobo_usuario) = lower(coalesce(p->>'_submitted_by', p->>'username'));

  -- Reproceso: si esta encuesta ya creó su predio, se actualiza ese
  select predio_id, previo into v_pred, v_prev from productores.caracterizacion where id = v_id;
  if v_pred is not null and not exists (select 1 from productores.predio where id = v_pred) then v_pred := null; end if;

  -- Predio que sale
  v_sale_cod := nullif(trim(coalesce(p->>'reemplaza', '')), '');
  if v_sale_cod is null then raise exception 'La encuesta no dice a qué predio reemplaza'; end if;
  select * into sale from productores.predio where cod_predio = v_sale_cod;
  if sale.id is null then
    if v_prev #>> '{reemplazo,sale}' is distinct from v_sale_cod then
      raise exception 'El predio que sale (%) no existe en Sigpredial', v_sale_cod;
    end if;
  else
    if sale.cod_mpio <> v_mpio then
      raise exception 'El predio que sale (%) no es del municipio %', v_sale_cod, v_mpio;
    end if;
    if sale.es_prueba then raise exception 'El predio % es de prueba', v_sale_cod; end if;
    if sale.geom is not null
       or exists (select 1 from productores.lote where predio_id = sale.id)
       or exists (select 1 from productores.elemento_punto where predio_id = sale.id)
       or exists (select 1 from productores.elemento_linea where predio_id = sale.id)
       or exists (select 1 from productores.elemento_area where predio_id = sale.id)
       or exists (select 1 from productores.plan_accion where predio_id = sale.id) then
      raise exception 'El predio que sale (%) ya tiene límite, lotes, elementos o plan; el administrador debe revisarlo antes del reemplazo', v_sale_cod;
    end if;
  end if;
  v_sale_prod := coalesce(sale.productor_id, (v_prev #>> '{reemplazo,sale_productor_id}')::uuid);

  -- Productor nuevo (por documento)
  v_doc := upper(regexp_replace(coalesce(p->>'num_doc', ''), '[\s\.\-]', '', 'g'));
  if v_doc = '' then raise exception 'La encuesta no trae número de documento'; end if;
  v_tdoc := case p->>'tipo_doc' when 'cc' then 'CC' when 'ti' then 'TI' when 'ce' then 'CE' when 'pa' then 'PAS' end;
  v_sexo := case p->>'prop_sexo' when 'masculino' then 'Hombre' when 'femenino' then 'Mujer' end;
  v_nom  := regexp_replace(trim(coalesce(p->>'prop_nombre', '')), '\s+', ' ', 'g');
  select id, cod_dpto into v_prod, v_pdpto from productores.productor where num_doc = v_doc;
  if v_prod is null then
    insert into productores.productor (cod_dpto, tipo_doc, num_doc, nombres, sexo, telefono, correo, creado_por)
    values (v_dpto, v_tdoc, v_doc, coalesce(nullif(v_nom, ''), 'Sin nombre'), v_sexo,
            nullif(trim(p->>'celular'), ''), nullif(lower(trim(p->>'correo')), ''), v_user)
    returning id into v_prod;
  else
    if v_pdpto is distinct from v_dpto then
      raise exception 'El productor con documento % ya está registrado en otro departamento (%)', v_doc, v_pdpto;
    end if;
    if v_prod = v_sale_prod then
      raise exception 'El productor nuevo es el mismo del predio que sale (%)', v_sale_cod;
    end if;
    update productores.productor set
      tipo_doc = coalesce(tipo_doc, v_tdoc), sexo = coalesce(sexo, v_sexo),
      telefono = coalesce(nullif(telefono, ''), nullif(trim(p->>'celular'), '')),
      correo   = coalesce(nullif(correo, ''), nullif(lower(trim(p->>'correo')), ''))
    where id = v_prod;
  end if;

  -- Vereda
  if p->>'vereda_correcta' = 'otra' then
    v_vnom := regexp_replace(trim(coalesce(p->>'vereda_otra', '')), '\s+', ' ', 'g');
    if v_vnom <> '' then
      select id into v_ver from productores.vereda
       where cod_mpio = v_mpio and productores.f_normalizar(nombre) = productores.f_normalizar(v_vnom)
       order by validada desc limit 1;
      if v_ver is null then
        insert into productores.vereda (nombre, cod_mpio, origen, validada)
        values (v_vnom, v_mpio, 'campo', false) returning id into v_ver;
      end if;
    end if;
  elsif nullif(p->>'vereda_correcta', '') is not null then
    select id into v_ver from productores.vereda where cod_vereda = p->>'vereda_correcta' and cod_mpio = v_mpio;
    if v_ver is null and nullif(trim(p->>'vereda_nombre'), '') is not null then
      v_vnom := regexp_replace(trim(p->>'vereda_nombre'), '\s+', ' ', 'g');
      select id into v_ver from productores.vereda
       where cod_mpio = v_mpio
         and replace(productores.f_normalizar(nombre), ' ', '') = replace(productores.f_normalizar(v_vnom), ' ', '')
       order by validada desc, (cod_vereda is not null) desc limit 1;
      if v_ver is null then
        insert into productores.vereda (nombre, cod_mpio, origen, validada)
        values (v_vnom, v_mpio, 'campo', false) returning id into v_ver;
      end if;
    end if;
    if v_ver is null then
      raise exception 'La vereda % no corresponde al municipio %', p->>'vereda_correcta', v_mpio;
    end if;
  end if;

  -- Punto GPS de la visita
  v_gps := regexp_split_to_array(trim(coalesce(p->>'punto', '')), '\s+');
  if array_length(v_gps, 1) >= 2 and v_gps[1] ~ '^-?[0-9.]+$' and v_gps[2] ~ '^-?[0-9.]+$' then
    v_punto := extensions.st_setsrid(extensions.st_makepoint(v_gps[2]::float8, v_gps[1]::float8), 4326);
    if array_length(v_gps, 1) >= 3 and v_gps[3] ~ '^-?[0-9.]+$' and v_gps[3]::numeric between 0 and 5800 then
      v_alt := round(v_gps[3]::numeric);
    end if;
    if array_length(v_gps, 1) >= 4 and v_gps[4] ~ '^[0-9.]+$' and v_gps[4]::numeric > 0 then
      v_acc := round(v_gps[4]::numeric, 1);
    end if;
  end if;

  v_ten := (select id from productores.tenencia where codigo = case p->>'tenencia'
             when 'propia_titulo' then 'propietario' when 'propia_sin_titulo' then 'poseedor'
             when 'ocupacion' then 'ocupante' when 'usufructo' then 'usufructo'
             when 'arriendo' then 'arrendatario' when 'comodato' then 'comodato' end);
  -- Kobo pide los criterios ya ponderados (0-35, 0-35, 0-30); Sigpredial los guarda de 0 a 100
  -- y el puntaje (35 % + 35 % + 30 %) se calcula solo: da el mismo total que en Kobo.
  v_ca := round(nullif(p->>'crit_ambiental', '')::numeric * 100 / 35, 2);
  v_ct := round(nullif(p->>'crit_territorio', '')::numeric * 100 / 35, 2);
  v_cm := round(nullif(p->>'crit_mejora', '')::numeric * 100 / 30, 2);
  v_area := nullif(p->>'area_total', '')::numeric;
  if v_area <= 0 then v_area := null; end if;
  v_hum := nullif(upper(trim(coalesce(p->>'cod_humboldt_nuevo', ''))), '');
  if v_hum is not null and exists (select 1 from productores.predio where cod_humboldt = v_hum and id is distinct from v_pred) then
    raise exception 'El código Humboldt % ya está en otro predio', v_hum;
  end if;

  -- Predio nuevo
  if v_pred is null then
    insert into productores.predio
      (productor_id, nombre, cod_mpio, vereda_id, tenencia_id, area_declarada_ha, altitud_msnm, cod_humboldt,
       punto, punto_visita, gps_precision_m, creado_por,
       crit_ambiental, crit_territorio, crit_mejora, hab_voluntaria, hab_arraigo, hab_acceso, hab_jac)
    values
      (v_prod, coalesce(nullif(regexp_replace(trim(coalesce(p->>'nombre_predio', '')), '\s+', ' ', 'g'), ''), 'Sin nombre'),
       v_mpio, v_ver, v_ten, v_area, v_alt, v_hum, v_punto, v_punto, v_acc, v_user,
       v_ca, v_ct, v_cm,
       (si_no->>(p->>'hab_voluntaria'))::boolean, (si_no->>(p->>'hab_arraigo'))::boolean,
       (si_no->>(p->>'hab_acceso'))::boolean, (si_no->>(p->>'hab_jac'))::boolean)
    returning id, cod_predio into v_pred, v_cod;
  else
    update productores.predio set
      productor_id = v_prod,
      nombre = coalesce(nullif(regexp_replace(trim(coalesce(p->>'nombre_predio', '')), '\s+', ' ', 'g'), ''), nombre),
      vereda_id = coalesce(v_ver, vereda_id), tenencia_id = coalesce(v_ten, tenencia_id),
      area_declarada_ha = coalesce(v_area, area_declarada_ha), altitud_msnm = coalesce(v_alt, altitud_msnm),
      cod_humboldt = coalesce(v_hum, cod_humboldt),
      punto = case when geom is null then coalesce(v_punto, punto) else punto end,
      punto_visita = coalesce(v_punto, punto_visita), gps_precision_m = coalesce(v_acc, gps_precision_m),
      crit_ambiental = coalesce(v_ca, crit_ambiental),
      crit_territorio = coalesce(v_ct, crit_territorio),
      crit_mejora = coalesce(v_cm, crit_mejora),
      hab_voluntaria = coalesce((si_no->>(p->>'hab_voluntaria'))::boolean, hab_voluntaria),
      hab_arraigo = coalesce((si_no->>(p->>'hab_arraigo'))::boolean, hab_arraigo),
      hab_acceso = coalesce((si_no->>(p->>'hab_acceso'))::boolean, hab_acceso),
      hab_jac = coalesce((si_no->>(p->>'hab_jac'))::boolean, hab_jac)
    where id = v_pred returning cod_predio into v_cod;
  end if;

  -- El predio que sale pasa a la papelera, con el motivo
  if sale.id is not null then
    delete from productores.predio where id = sale.id;
    update productores.papelera set datos = datos || jsonb_build_object(
        'motivo_salida', p->>'motivo_reemplazo', 'motivo_salida_detalle', nullif(p->>'motivo_reemplazo_det', ''),
        'reemplazado_por', v_cod, 'caracterizacion_reemplazo', v_id)
     where id = (select max(id) from productores.papelera where tabla = 'predio' and registro_id = sale.id);
  end if;

  update productores.caracterizacion set
    estado = 'procesada', procesado_en = now(), predio_id = v_pred, productor_id = v_prod,
    previo = coalesce(previo, '{}'::jsonb) || jsonb_build_object('reemplazo', jsonb_build_object(
      'sale', v_sale_cod, 'sale_humboldt', nullif(p->>'reemplaza_humboldt', ''), 'sale_productor_id', v_sale_prod,
      'motivo', p->>'motivo_reemplazo', 'motivo_detalle', nullif(p->>'motivo_reemplazo_det', ''), 'predio_nuevo', v_cod))
  where id = v_id;
  return jsonb_build_object('id', v_id, 'estado', 'procesada', 'predio_id', v_pred, 'cod_predio', v_cod,
                            'productor_id', v_prod, 'sale', v_sale_cod);
end $$;
revoke all on function productores.procesar_reemplazo(uuid, jsonb) from public, anon, authenticated;

-- procesar_kobo: las encuestas del proyecto zap2_reemplazo van a procesar_reemplazo
do $$
declare f text := pg_get_functiondef('productores.procesar_kobo(jsonb,jsonb,text)'::regprocedure);
begin
  if position('zap2_reemplazo' in f) = 0 then
    f := replace(f, $x$    if p->>'proyecto' = 'zap2_visita1' then$x$,
$x$    -- Predio de reemplazo: familia nueva en lugar de un predio que sale (sql/87)
    if p->>'proyecto' = 'zap2_reemplazo' then
      v_res := productores.procesar_reemplazo(v_id, p);
      return v_res;
    end if;
    if p->>'proyecto' = 'zap2_visita1' then$x$);
    if position('zap2_reemplazo' in f) = 0 then raise exception 'No se encontró dónde enlazar el reemplazo'; end if;
    execute f;
  end if;
end $$;
