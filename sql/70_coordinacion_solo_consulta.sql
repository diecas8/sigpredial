-- 70 · Las coordinaciones pasan a solo consulta con vista de seguimiento (dic 2026)
-- Ven lo mismo que antes (alertas, correcciones, encuestas con error, selección del predio),
-- pero ya no editan. Aprobar correcciones y validar veredas queda en manos del administrador.
update productores.usuario_app set rol = 'consulta', seguimiento = true where rol = 'coordinador';
