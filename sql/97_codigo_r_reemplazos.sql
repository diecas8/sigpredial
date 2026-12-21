-- 97 · Códigos Humboldt con R para los predios de reemplazo
-- Los predios que entran por reemplazo llevan el código «PREFIJO - R NN» (ej. CSV - R 31): el prefijo del municipio
-- y el siguiente número después de los 30 originales (o del último reemplazo). Se asigna solo al procesar la encuesta.

create or replace function productores.siguiente_cod_r(p_mpio text, p_pref text default null)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare v_pref text := upper(nullif(trim(p_pref), '')); v_max int;
begin
  -- Si no viene el prefijo, se toma el más usado en los códigos Humboldt del municipio (CFL, CSV, MMP...).
  if v_pref is null then
    select substring(cod_humboldt from '^([A-Z]+) ') into v_pref
      from productores.predio where cod_mpio = p_mpio and cod_humboldt ~ '^[A-Z]+ [0-9]+$'
     group by 1 order by count(*) desc limit 1;
  end if;
  if v_pref is null then return null; end if;
  -- Siguiente número: el mayor entre los códigos originales (CFL 30) y los de reemplazo (CFL - R 31),
  -- contando también los predios que están en la papelera.
  select max(n) into v_max from (
    select substring(c from '([0-9]+)$')::int n
      from (select cod_humboldt c from productores.predio where cod_humboldt is not null
            union all
            select datos->>'cod_humboldt' from productores.papelera where tabla = 'predio' and datos->>'cod_humboldt' is not null) t
     where c ~ ('^' || v_pref || ' [0-9]+$') or c ~ ('^' || v_pref || ' - R [0-9]+$')
  ) x;
  return v_pref || ' - R ' || lpad((coalesce(v_max, 0) + 1)::text, 2, '0');
end $$;
revoke all on function productores.siguiente_cod_r(text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION productores.procesar_reemplazo(v_id uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  select predio_id, previo into v_pred, v_prev from productores.caracterizacion where id = v_id;
  if v_pred is not null and not exists (select 1 from productores.predio where id = v_pred) then v_pred := null; end if;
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
  v_ca := round(nullif(p->>'crit_ambiental', '')::numeric * 100 / 35, 2);
  v_ct := round(nullif(p->>'crit_territorio', '')::numeric * 100 / 35, 2);
  v_cm := round(nullif(p->>'crit_mejora', '')::numeric * 100 / 30, 2);
  v_area := nullif(p->>'area_total', '')::numeric;
  if v_area <= 0 then v_area := null; end if;
  -- Código Humboldt del reemplazo: siempre «PREFIJO - R NN», con el siguiente número del municipio (sql/97).
  -- Si la encuesta se vuelve a procesar sobre un predio que ya existe, se conserva su código.
  if v_pred is null then
    v_hum := productores.siguiente_cod_r(v_mpio,
               nullif(substring(upper(coalesce(sale.cod_humboldt, p->>'reemplaza_humboldt', '')) from '^([A-Z]+)'), ''));
  else
    v_hum := null;
  end if;
  if v_hum is not null and exists (select 1 from productores.predio where cod_humboldt = v_hum and id is distinct from v_pred) then
    raise exception 'El código Humboldt % ya está en otro predio', v_hum;
  end if;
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
end $function$;

-- Arreglo del 21 dic: Bello Diamante quedó dos veces (18001-0032 creado a mano por el técnico, con límite y lotes,
-- y 18001-0033 creado al cargar la encuesta). Se deja el 18001-0032 con la encuesta y el 18001-0033 va a la papelera.
do $$
declare v_bueno uuid; v_dup uuid;
begin
  select id into v_bueno from productores.predio where cod_predio = '18001-0032';
  select id into v_dup from productores.predio where cod_predio = '18001-0033';
  if v_bueno is null or v_dup is null then raise notice 'Arreglo de Bello Diamante ya hecho'; return; end if;
  update productores.predio b set
    crit_ambiental = coalesce(b.crit_ambiental, d.crit_ambiental), crit_territorio = coalesce(b.crit_territorio, d.crit_territorio),
    crit_mejora = coalesce(b.crit_mejora, d.crit_mejora), hab_voluntaria = coalesce(b.hab_voluntaria, d.hab_voluntaria),
    hab_arraigo = coalesce(b.hab_arraigo, d.hab_arraigo), hab_acceso = coalesce(b.hab_acceso, d.hab_acceso),
    hab_jac = coalesce(b.hab_jac, d.hab_jac), punto_visita = coalesce(b.punto_visita, d.punto_visita),
    gps_precision_m = coalesce(b.gps_precision_m, d.gps_precision_m), area_declarada_ha = coalesce(b.area_declarada_ha, d.area_declarada_ha)
  from productores.predio d where b.id = v_bueno and d.id = v_dup;
  update productores.caracterizacion set predio_id = v_bueno,
    previo = jsonb_set(previo, '{reemplazo,predio_nuevo}', '"18001-0032"')
   where predio_id = v_dup;
  update productores.correccion_predio set predio_id = v_bueno where predio_id = v_dup;
  delete from productores.predio where id = v_dup;
  update productores.papelera set datos = datos || '{"motivo_salida": "duplicado", "motivo_salida_detalle": "Duplicado de 18001-0032 (Bello Diamante), creado al cargar la encuesta de reemplazo"}'::jsonb
   where id = (select max(id) from productores.papelera where tabla = 'predio' and registro_id = v_dup);
  update productores.papelera set datos = jsonb_set(datos, '{reemplazado_por}', '"18001-0032"')
   where tabla = 'predio' and cod = '18001-0030';
end $$;

-- Códigos con R para los reemplazos que ya estaban (en el orden en que entraron en cada municipio).
update productores.predio p set cod_humboldt = v.hum
  from (values ('18001-0031', 'CFL - R 31'), ('18001-0032', 'CFL - R 32'), ('18094-0032', 'CBA - R 31'),
               ('18753-0031', 'CSV - R 31'), ('50325-0033', 'MMP - R 31')) v(cod, hum)
 where p.cod_predio = v.cod and p.cod_humboldt is null;
