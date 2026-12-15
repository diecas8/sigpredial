-- sql/91: «Corregir punto con mi GPS» queda solo para el administrador (por ahora).
do $$
declare d text;
begin
  select pg_get_functiondef('productores.corregir_punto_gps(uuid,double precision,double precision,numeric,text)'::regprocedure) into d;
  d := replace(d, $r$if u.user_id is null or u.rol = 'consulta' then
    raise exception 'Su usuario no puede corregir puntos';$r$,
               $r$if u.user_id is null or not productores.es_admin() then -- sql/91
    raise exception 'Por ahora solo el administrador puede corregir el punto con el GPS';$r$);
  if position('sql/91' in d) = 0 then raise exception 'No se encontró el texto a cambiar'; end if;
  execute d;
end $$;
