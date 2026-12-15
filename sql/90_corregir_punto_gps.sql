-- 90 · Corregir el punto del predio con el GPS del celular, desde el portal (dic 2026)
-- Kobo no avisa cuando se edita una encuesta ya enviada. Para corregir un punto mal tomado,
-- el técnico abre el predio en el portal estando en la finca y toca «Corregir punto con mi GPS».
--   · Se guarda como GPS de la visita del predio (punto_visita y precisión).
--   · Si el predio no tiene límite: se crea una corrección de punto pendiente, que la coordinación
--     aprueba o rechaza en «Correcciones por aprobar». Las pendientes anteriores de punto de ese
--     predio quedan como «reemplazadas».
--   · Si el predio ya tiene límite, el punto lo define el límite: solo se guarda el GPS de la visita
--     y se informa a qué distancia del límite quedó.
-- Las correcciones del portal no vienen de una encuesta: caracterizacion_id queda vacío.

alter table productores.correccion_predio alter column caracterizacion_id drop not null;

-- La vista de correcciones también muestra las que vienen del portal (sin encuesta)
do $$
declare v text := pg_get_viewdef('productores.r_correcciones'::regclass);
begin
  if position('LEFT JOIN productores.caracterizacion k' in v) = 0 then
    v := replace(v, 'JOIN productores.caracterizacion k ON', 'LEFT JOIN productores.caracterizacion k ON');
    v := replace(v, '    k.fecha_visita,', '    COALESCE(k.fecha_visita, ((c.dato ->> ''fecha''::text))::date) AS fecha_visita,');
    v := replace(v, '    k.tecnico,', '    COALESCE(k.tecnico, (c.dato ->> ''tecnico''::text)) AS tecnico,');
    execute 'create or replace view productores.r_correcciones as ' || v;
  end if;
end $$;

create or replace function productores.corregir_punto_gps(p_predio uuid, p_lat double precision, p_lon double precision,
                                                         p_precision numeric default null, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  pr productores.predio%rowtype;
  u productores.usuario_app%rowtype;
  v_g extensions.geometry;
  v_dist numeric; v_lim numeric; v_id uuid; v_acc numeric := round(p_precision, 1);
begin
  select * into u from productores.usuario_app where user_id = auth.uid() and activo;
  if u.user_id is null or u.rol = 'consulta' then
    raise exception 'Su usuario no puede corregir puntos';
  end if;
  select * into pr from productores.predio where id = p_predio;
  if pr.id is null or not productores.ve_predio(pr.id) then raise exception 'No tiene acceso a este predio'; end if;
  if p_lat is null or p_lon is null or p_lat not between -5 and 14 or p_lon not between -82 and -66 then
    raise exception 'La coordenada no está en Colombia';
  end if;
  v_g := extensions.st_setsrid(extensions.st_makepoint(p_lon, p_lat), 4326);
  if pr.punto is not null then
    v_dist := round(extensions.st_distance(pr.punto::extensions.geography, v_g::extensions.geography)::numeric);
  end if;

  update productores.predio set punto_visita = v_g, gps_precision_m = coalesce(v_acc, gps_precision_m) where id = pr.id;

  if pr.geom is not null then
    v_lim := round(extensions.st_distance(pr.geom::extensions.geography, v_g::extensions.geography)::numeric);
    return jsonb_build_object('resultado', 'con_limite', 'dist_limite_m', v_lim, 'cod_predio', pr.cod_predio);
  end if;

  update productores.correccion_predio set estado = 'reemplazada'
   where predio_id = pr.id and campo = 'punto' and estado = 'pendiente';
  insert into productores.correccion_predio (caracterizacion_id, predio_id, campo, valor_actual, valor_nuevo, dato)
  values (null, pr.id, 'punto',
          case when pr.punto is not null then
            round(extensions.st_y(pr.punto)::numeric, 6) || ', ' || round(extensions.st_x(pr.punto)::numeric, 6) end,
          round(p_lat::numeric, 6) || ', ' || round(p_lon::numeric, 6),
          jsonb_build_object('lat', p_lat, 'lon', p_lon, 'precision_m', v_acc, 'distancia_m', v_dist,
                             'origen', 'portal', 'motivo', 'Punto tomado en la finca con el GPS del celular (portal)',
                             'observacion', nullif(trim(p_nota), ''), 'tecnico', u.nombre, 'fecha', current_date))
  returning id into v_id;
  return jsonb_build_object('resultado', 'pendiente', 'id', v_id, 'distancia_m', v_dist, 'cod_predio', pr.cod_predio);
end $$;
revoke all on function productores.corregir_punto_gps(uuid, double precision, double precision, numeric, text) from public, anon;
grant execute on function productores.corregir_punto_gps(uuid, double precision, double precision, numeric, text) to authenticated;

-- Paquete SIG: solo el administrador (decisión de Diego, 15 dic)
do $$
declare f text := pg_get_functiondef('productores.paquete_sig(text)'::regprocedure);
begin
  if position('if not (es_admin() or es_seguimiento()) then' in f) > 0 then
    f := replace(f, 'if not (es_admin() or es_seguimiento()) then', 'if not es_admin() then');
    f := replace(f, 'Solo el administrador y el seguimiento pueden descargar el paquete SIG', 'Solo el administrador puede descargar el paquete SIG');
    execute f;
  end if;
end $$;
