-- sql/92: el administrador corrige el GPS que quedó en la encuesta de Kobo (Visita 1 o reemplazo)
-- cuando el técnico la llenó en otro sitio y no en el predio. Guarda el GPS original de Kobo,
-- actualiza el GPS de la visita del predio y rehace la corrección de punto pendiente.
create or replace function productores.corregir_gps_encuesta(p_carac uuid, p_x double precision, p_y double precision,
                                                            p_srid int default 4326, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  c productores.caracterizacion%rowtype;
  pr productores.predio%rowtype;
  k productores.correccion_predio%rowtype;
  v_g extensions.geometry; v_lat float8; v_lon float8;
  v_dist numeric; v_lim numeric; v_ultima boolean; v_corr text := 'ninguna'; v_por text;
begin
  if not productores.es_admin() then
    raise exception 'Solo el administrador puede corregir el GPS de la encuesta';
  end if;
  if p_srid not in (4326, 9377) then raise exception 'Sistema de coordenadas no válido'; end if;
  select * into c from productores.caracterizacion where id = p_carac;
  if c.id is null or c.proyecto not like 'zap2%' then raise exception 'La encuesta no es de la Visita 1 ni de reemplazo'; end if;
  select * into pr from productores.predio where id = c.predio_id;
  if pr.id is null then raise exception 'La encuesta no tiene predio'; end if;

  v_g := extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(p_x, p_y), p_srid), 4326);
  v_lat := extensions.st_y(v_g); v_lon := extensions.st_x(v_g);
  if v_lat not between -5 and 14 or v_lon not between -82 and -66 then
    raise exception 'La coordenada no está en Colombia';
  end if;
  select email into v_por from auth.users where id = auth.uid();

  update productores.caracterizacion set datos = datos
    || jsonb_build_object('punto', round(v_lat::numeric, 7) || ' ' || round(v_lon::numeric, 7))
    || jsonb_build_object('punto_kobo_original', coalesce(datos -> 'punto_kobo_original', datos -> 'punto'))
    || jsonb_build_object('punto_corregido', jsonb_build_object('fecha', now(), 'por', v_por, 'nota', nullif(trim(p_nota), '')))
  where id = c.id;

  -- GPS de la visita del predio: solo si esta es la encuesta más reciente del predio
  select not exists (select 1 from productores.caracterizacion o
                      where o.predio_id = pr.id and o.id <> c.id and o.proyecto like 'zap2%' and o.datos ? 'punto'
                        and coalesce(o.fecha_visita, o.recibido_en::date) > coalesce(c.fecha_visita, c.recibido_en::date))
    into v_ultima;
  if v_ultima then
    update productores.predio set punto_visita = v_g, gps_precision_m = null where id = pr.id;
  end if;

  if pr.punto is not null then
    v_dist := round(extensions.st_distance(pr.punto::extensions.geography, v_g::extensions.geography)::numeric);
  end if;
  if pr.geom is not null then
    v_lim := round(extensions.st_distance(pr.geom::extensions.geography, v_g::extensions.geography)::numeric);
  end if;

  -- Corrección de punto de esta encuesta (misma regla de procesar_visita1: sin punto o a más de 300 m)
  select * into k from productores.correccion_predio where caracterizacion_id = c.id and campo = 'punto';
  if k.id is not null and k.estado <> 'pendiente' then
    v_corr := 'ya_' || k.estado;
  elsif pr.punto is null or v_dist > 300 then
    if k.id is null then
      insert into productores.correccion_predio (caracterizacion_id, predio_id, campo, valor_actual, valor_nuevo, dato)
      values (c.id, pr.id, 'punto',
              case when pr.punto is not null then
                round(extensions.st_y(pr.punto)::numeric, 6) || ', ' || round(extensions.st_x(pr.punto)::numeric, 6) end,
              round(v_lat::numeric, 6) || ', ' || round(v_lon::numeric, 6),
              jsonb_build_object('lat', v_lat, 'lon', v_lon, 'distancia_m', v_dist, 'corregido_admin', true,
                                 'observacion', nullif(trim(p_nota), '')));
      v_corr := 'creada';
    else
      update productores.correccion_predio set
        valor_nuevo = round(v_lat::numeric, 6) || ', ' || round(v_lon::numeric, 6),
        dato = coalesce(dato, '{}'::jsonb) - 'precision_m'
               || jsonb_build_object('lat', v_lat, 'lon', v_lon, 'distancia_m', v_dist, 'corregido_admin', true)
      where id = k.id;
      v_corr := 'actualizada';
    end if;
  elsif k.id is not null then
    update productores.correccion_predio set estado = 'rechazada', revisado_por = auth.uid(), revisado_en = now(),
      nota = 'GPS de la encuesta corregido: queda a menos de 300 m del punto del predio'
    where id = k.id;
    v_corr := 'cerrada';
  end if;

  return jsonb_build_object('cod_predio', pr.cod_predio, 'lat', v_lat, 'lon', v_lon, 'dist_punto_m', v_dist,
                            'dist_limite_m', v_lim, 'gps_visita_actualizado', v_ultima, 'correccion', v_corr);
end $$;
revoke all on function productores.corregir_gps_encuesta(uuid, double precision, double precision, int, text) from public, anon;
grant execute on function productores.corregir_gps_encuesta(uuid, double precision, double precision, int, text) to authenticated;
