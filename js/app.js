/* =====================================================================
   SIP · CBS — Aplicación
   Estructura tipo SICA:  Productor  →  Predios  →  Lotes / Elementos
   ===================================================================== */
(function () {
  'use strict';

  const C = window.SIP_CONFIG || {};
  const api = window.SIP_API;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n, d = 2) => (n === null || n === undefined || n === '') ? '—'
    : Number(n).toLocaleString('es-CO', { maximumFractionDigits: d });
  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const grabar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };

  // Colores de la marca (logo CBS)
  const VERDE = '#456A3E', LIMA = '#B8BE16', AMARILLO = '#E1CC11', NARANJA = '#F28C28';

  // ---------------------------------------------------------------- Estado
  const S = {
    user: null, perfil: null,
    cat: { departamentos: [], municipios: [], cultivos: [], tenencias: [], tiposElemento: [] },
    veredas: {},              // caché por municipio
    productor: null, predios: [], predio: null, lotes: [], lote: null,
    revision: null, mpioDelim: '',   // revisión uno a uno de la lista de delimitados (municipio elegido)
    lotesProp: [],            // lotes propuestos: la finca soñada (escenario «propuesto»)
    elementosProp: { lineas: [], puntos: [], areas: [] },   // líneas y puntos propuestos (cercas vivas, barreras…)
    pps: null,                // catálogos PPS (zonas, acciones, apoyos); null si la base aún no los tiene
    ppsPredio: {},            // prospectiva y selección del predio abierto
    plan: [], accion: null,   // plan de acción del predio abierto y acción seleccionada
    vistaMapa: 'actual',      // 'actual' | 'propuesto' | 'ambos'
    elementos: { lineas: [], puntos: [], areas: [] }, elemento: null,
    carac: [],                // encuestas de caracterización (Kobo) del predio abierto
    ficha: null,              // ficha predial guardada en PDF del predio abierto
    tab: null,                // 'productor' | 'predio' | 'lotes' | 'elementos'
    editando: null,           // 'productor' | 'predio' | 'lote' | 'elemento'
    geomLoteNueva: null,      // polígono dibujado para un lote aún no guardado
    geomElementoNueva: null,  // línea o punto dibujado para un elemento aún no guardado
    modoGeom: null,
    refs: []                  // capas cargadas desde archivos locales (no se guardan)
  };

  const ORDEN_COBERTURA = ['Agricultura campesina', 'Agroforestal', 'Permanente', 'Semipermanente', 'Transitorio', 'Pecuario', 'Forestal',
    'Conservación', 'Descanso', 'Otro'];
  const ordenGrupo = (g) => { const i = ORDEN_COBERTURA.indexOf(g); return i < 0 ? 99 : i; };

  function tiposDe(geometria) {
    return (S.cat.tiposElemento || []).filter((t) => t.geometria === geometria).map((t) => [t.id, t.nombre, t.grupo]);
  }

  // ------------------------------------------------------- Ayudas para el técnico
  // Texto corto bajo cada campo (solo mientras se edita) y guías por tarjeta.
  // Zonas del mapa futuro con la explicación sencilla del equipo (tabla 2)
  const ZONAS_AYUDA = () => ((S.pps && S.pps.zonas) || []).map((z) =>
    `${z.nombre}: «${(z.explicacion || '').toLowerCase()}»${z.ejemplos ? ' (' + z.ejemplos.replace(/\.$/, '') + ')' : ''}.`).join(' ');
  const AYUDA = {
    productor: {
      tipo_doc: 'Tal como aparece en el documento.',
      num_doc: 'Solo números, sin puntos ni espacios. Si empieza por PEND-, cámbielo por la cédula real.',
      nombres: 'Solo los nombres, como en la cédula.',
      apellidos: 'Los apellidos, separados de los nombres.',
      fecha_nac: 'Opcional.',
      telefono: 'Celular para coordinar la segunda visita.',
      asociacion: 'Asociación o JAC a la que pertenece, si aplica.'
    },
    predio: {
      nombre: 'Como lo llama la familia (ej.: Coralito).',
      vereda_id: 'Si no aparece, use «＋ Agregar vereda…»: quedará por validar.',
      tenencia_id: 'Relación de la familia con la tierra: propietario (con escritura), poseedor (sin título), arrendatario…',
      area_declarada_ha: 'Lo que dice la familia o el documento. No la cambie por el área SIG: las dos se comparan.',
      altitud_msnm: 'Metros sobre el nivel del mar (encuesta o GPS).',
      como_llegar: 'Desde la cabecera municipal: vía, distancia, tiempo y referencias (escuela, puente, tienda).'
    },
    lote: {
      cultivo_id: 'Lo que hay HOY en el lote: cultivo, pasto, bosque, humedal, rastrojo… Un solo uso por lote.',
      area_sig_ha: 'Sale sola del dibujo del lote en el mapa.',
      area_declarada_ha: 'Lo que dice la familia. El área SIG sale del dibujo.',
      dist_surcos_m: 'Metros entre surcos (calles). Con la distancia entre plantas se calcula la densidad.',
      dist_plantas_m: 'Metros entre plantas dentro del surco.',
      trazado: 'Cuadro (en filas) o tresbolillo (en triángulo).',
      num_plantas: 'Plantas vivas, contadas o estimadas. Opcional.'
    },
    loteprop: {
      zona_pps_id: ZONAS_AYUDA,
      cultivo_id: 'Qué habrá aquí en 10 años: cacao, forraje, bosque, regeneración natural…',
      cobertura_clc: 'Opcional: nombre o código Corine Land Cover, si el proyecto lo pide.',
      observaciones: 'Para qué es este lote, con las palabras de la familia (ej.: «banco de forraje para el ganado»).'
    },
    prospectiva: {
      vision_familia: 'Una o dos frases que resuman la finca que sueñan, con sus palabras. Llénelo al cerrar el taller, después de conversar las preguntas de abajo.',
      vision_cambios: 'Separe lo que quieren lograr en 3, en 6 y en 10 años.',
      fecha_taller: 'Día en que se conversó la visión (al cerrar la visita 1).',
      participantes_hombres: 'Solo el número de personas.',
      participantes_mujeres: 'Solo el número de personas.',
      participantes_jovenes: 'Jóvenes de 14 a 28 años. Solo el número.'
    },
    contexto: {
      sistema_principal_id: 'La actividad de la que más vive la familia: ganadería, café, cacao, piscicultura, caña…',
      microcuenca: 'La quebrada o río que recoge el agua del predio (ej.: microcuenca quebrada La Ceiba).',
      relacion_area_protegida: 'Si el predio está dentro, en la zona de amortiguación o cerca de un parque o reserva.',
      area_protegida: 'Ej.: Parque Nacional Natural Alto Fragua Indi Wasi.'
    },
    seleccion: {
      crit_ambiental: 'De 0 a 100, según la matriz de selección del proyecto.',
      crit_territorio: 'De 0 a 100, según la matriz de selección del proyecto.',
      crit_mejora: 'De 0 a 100, según la matriz de selección del proyecto.',
      hab_voluntaria: 'Según lo verificado en la visita.',
      hab_arraigo: 'Según lo verificado en la visita.',
      hab_acceso: 'Según lo verificado en la visita.',
      hab_jac: 'Según lo verificado en la visita.'
    },
    accion: {
      accion_id: 'Elija del catálogo lo que acordaron. Una acción por fila. Si eligió el lote, arriba salen las recomendadas para su cultivo. Si no está, elija «Otra acción…» del tipo que corresponda y escriba cuál.',
      accion_otra: 'Escriba la acción tal como la acordaron con la familia, en pocas palabras.',
      lote_id: 'Primero el lote donde se hará (vacío si es para toda la finca): así la lista de acciones muestra arriba las de su cultivo.',
      elemento_linea_id: 'Para cercas, barreras, aislamientos o divisiones: la línea propuesta. Si deja la cantidad vacía, se usa su longitud.',
      cantidad: 'Cuánto: hectáreas, metros, árboles, colmenas… según la unidad.',
      unidad: 'Se llena sola con la del catálogo. En «Otra acción» escríbala usted (m, ha, árboles…).',
      plazo: 'Como en la visión: corto, hasta 3 años; mediano, de 4 a 6; largo, de 7 a 10.',
      prioridad: '1 = lo primero que harían si llega el apoyo.',
      estado: '«Concertado» solo cuando la familia esté de acuerdo (visita 2).',
      apoyos: 'Lo que necesitarían para hacerlo. Marque todos los que apliquen.',
      responsable: 'Quién de la familia lo hace (sin nombres de menores de edad).'
    },
    elemento: {
      tipo_id: 'Qué es: quebrada, camino, nacimiento, vivienda, cerca muerta o eléctrica… En la finca soñada: cerca viva, cerca eléctrica, barrera viva, aislamiento, división de potreros.',
      nombre: 'Nombre local si tiene (ej.: quebrada La Ceiba).',
      permanencia: 'Para el agua: ¿corre todo el año (permanente) o solo en invierno (intermitente)?',
      estado: 'Cómo está hoy.'
    }
  };
  const GUIAS = {
    limite: ['Cómo delimitar el predio', [
      'Con la familia, señale el lindero sobre la imagen satelital; acérquese al máximo.',
      'Use «Dibujar límite» y haga clic en cada esquina; termine en el primer punto.',
      'Apóyese en cercas, quebradas y caminos que se ven en la imagen.',
      'Si tiene un archivo (GPS, KML, shapefile), cárguelo con el botón de carpeta del mapa.',
      'Confirme el área con la familia: si difiere mucho de la declarada, revise el dibujo.']],
    lotes: ['Cómo dibujar los lotes de hoy', [
      'Sistemas productivos: un lote por cada uno (ganadería, café, cacao, piscicultura, caña, maíz, frutales amazónicos, yuca, plátano, caucho) y el pancoger o la huerta.',
      'Agricultura campesina (patio productivo): un solo lote alrededor de la casa que agrupa vivienda, huerta, gallinas, cerdos o galpones, frutales y medicinales. Si algo es para vender (por ejemplo, un estanque o un cultivo comercial), se dibuja aparte con su uso.',
      'Sistema agroforestal (cultivos con árboles): cuando el cultivo está asociado con maderables o frutales amazónicos en el mismo lote (por ejemplo, cacao con abarco o copoazú con plátano y cedro).',
      'Áreas de conservación: bosque (monte) y rastrojo (regeneración natural) también son lotes.',
      'Dibújelos dentro del predio: lo que se salga se recorta solo y los lotes no se montan entre sí.',
      'Cubra todo el predio: «Total en lotes» debe quedar cerca del área del predio.',
      'Los lotes de hoy son la base de la finca soñada.']],
    elementos: ['Qué se ubica en el mapa actual', [
      'Infraestructura: vivienda, establos, sitio de procesamiento de leche, secaderos de café o cacao, estanques, trapiche, galpón (puntos) y vías de acceso (líneas).',
      'Recurso hídrico: nacimientos u ojos de agua (puntos) y quebradas, caños o ríos (líneas). La microcuenca va en la pestaña Predio.',
      'Zonas de riesgo: pendientes fuertes, zonas que se inundan, deslizamientos o agrietamientos (como punto, o como zona con «＋ Zona» si abarcan un área).',
      'Conflictos de uso: donde el uso no corresponde al terreno, por ejemplo ganado en el ojo de agua o en pendientes fuertes (punto o zona, y descríbalo en observaciones).']],
    vision: ['Cómo conversar la visión de futuro (al cerrar la visita 1)', [
      'Haga las preguntas de cada aspecto en orden: ambiental, productivo, alimentación, infraestructura y bienestar, cambios prioritarios, capacidades y apoyos.',
      'Escriba lo que dice la familia, con sus palabras, sin traducir a términos técnicos.',
      'En «cambios prioritarios» separe lo que quieren a 3, 6 y 10 años: así se ordena el plan de acción.',
      'Al final, resuma la finca soñada en una o dos frases.']],
    finca: ['Cómo dibujar la finca soñada (entre visitas)', [
      'Parta de la visión: cada respuesta de la familia debe verse en el mapa (un lote, una línea o un punto).',
      'Puede copiar los lotes de hoy y ajustarlos, o dibujar desde cero.',
      'Árboles dispersos en potrero: dibuje el potrero como lote propuesto y escoja el uso «Potrero con árboles dispersos». Si son árboles en hilera (cerca viva o división de potreros), van como línea.',
      'Rotación: el área que la familia quiere manejar rotando cultivos o potreros va como un lote propuesto con el uso «Cultivos en rotación» o «Potreros en rotación». Las divisiones de los potreros (cercas) van como líneas.',
      ZONAS_AYUDA,
      'Lo que la familia no mencionó queda como pregunta para la visita 2.']],
    lineasProp: ['Líneas de la finca soñada (herramientas de manejo del paisaje)', [
      'Cerca viva: árboles o arbustos sembrados como cerca, en linderos o alrededor de potreros.',
      'Barrera viva: hileras de plantas en curva de nivel, en pendientes, para frenar la erosión.',
      'Aislamiento de área de conservación: cerca que protege un bosque, nacimiento, humedal o ronda del ganado.',
      'División de potreros con árboles: cerca con árboles que divide un potrero grande para rotar el ganado.',
      'Dibuje cada tramo por donde iría; la longitud se calcula sola y sirve como cantidad en el plan de acción.']],
    plan: ['Cómo armar el plan de acción', [
      'Entre visitas: para cada lote propuesto, ¿qué hay que hacer para llegar ahí? Déjelo en borrador.',
      'En la visita 2: revíselo con la familia; ajuste cantidad, plazo y prioridad.',
      'Marque «Concertado» solo lo que la familia acepta hacer.',
      'Los apoyos son lo que necesitarían del proyecto o de aliados.']],
    seleccion: ['Cómo diligenciar la selección', [
      'Use la matriz de selección del proyecto para cada criterio, de 0 a 100.',
      'El puntaje se calcula solo: 35 % ambiental, 35 % territorio, 30 % mejora.',
      'Los habilitantes son condiciones para entrar: márquelos según lo verificado en la visita.']]
  };
  function guia(clave, abierta) {
    const g = GUIAS[clave];
    if (!g) return '';
    return `<details class="guia"${abierta ? ' open' : ''}><summary>💡 ${esc(g[0])}</summary>
      <ul>${g[1].map((t) => `<li>${esc(typeof t === 'function' ? t() : t)}</li>`).join('')}</ul></details>`;
  }

  // ------------------------------------------------------- Definición de campos
  const SI_NO = () => [['true', 'Sí'], ['false', 'No']];
  const TIPOS_ACCION = ['Conservación', 'Restauración', 'Producción sostenible', 'Diversificación', 'Vivienda y saneamiento'];
  // Res. 0083 de 2026 (Minambiente): actividades de bajo impacto en reservas forestales sin sustracción (sql/40)
  const ESTADO_0083 = { permitida: 'Permitida', con_condiciones: 'Con condiciones', por_revisar: 'Por revisar (jurídica)', no_aplica: 'No requiere' };
  const ley2Predio = (p) => (p && S.detPredio === p.id ? (S.determinantes || []).filter((d) => d.grupo === 'Reserva Forestal Ley 2ª') : []);
  const chip0083 = (c) => (c && c.res0083_estado
    ? `<span class="chip chip-0083 e-${c.res0083_estado}" title="${esc(c.res0083_nota || '')}">${c.res0083_num ? 'Res. 0083 num. ' + esc(c.res0083_num) + ' · ' : 'Res. 0083 · '}${esc(ESTADO_0083[c.res0083_estado] || '')}</span>` : '');
  const PLAZO = { corto: 'Corto', mediano: 'Mediano', largo: 'Largo' };
  const nomLote = (l) => (l.escenario === 'propuesto' ? 'P' : 'L') + String(l.num_lote).padStart(2, '0');
  // Lotes que puede usar una acción: primero los de la finca soñada, luego los actuales
  // Acciones del catálogo; las del sistema productivo (cultivo) del lote elegido van primero
  // «Otra acción …» del catálogo + lo escrito → se muestra «Otra: lo escrito» (sql/93)
  const esOtraAccion = (c) => /^otra acci/i.test(String((c && c.nombre) || ''));
  const conOtra = (c, a) => (a && a.accion_otra && esOtraAccion(c) ? Object.assign({}, c, { nombre: 'Otra: ' + a.accion_otra }) : c);
  function opcionesAccion(loteId) {
    const lote = loteId ? S.lotesProp.concat(S.lotes).find((l) => String(l.id) === String(loteId)) : null;
    const cult = lote && lote.cultivo_id != null ? Number(lote.cultivo_id) : null;
    const rec = cult != null ? `★ Recomendadas para ${lote.cultivo || 'este lote'}` : null;
    const dpto = S.predio ? String(S.predio.cod_mpio || '').slice(0, 2) : '';
    return ((S.pps && S.pps.acciones) || []).filter((a) => (a.activo && (!a.dptos || !a.dptos.length || a.dptos.includes(dpto)))
        || (S.accion && S.accion.accion_id === a.id))
      .map((a) => [a.id, a.nombre, rec && (a.cultivo_ids || []).map(Number).includes(cult) ? rec : a.tipo]);
  }
  function opcionesLotePlan() {
    return S.lotesProp.map((l) => [l.id, nomLote(l) + ' · ' + (l.zona_pps || 'sin zona') + (l.cultivo ? ' · ' + l.cultivo : ''), 'Finca soñada'])
      .concat(S.lotes.map((l) => [l.id, nomLote(l) + (l.cultivo ? ' · ' + l.cultivo : ''), 'Lotes actuales']));
  }
  const CAMPOS = {
    productor: [
      { k: 'cod_dpto', l: 'Departamento', t: 'select', req: true, soloNuevo: true,
        op: () => dptosPermitidos() },
      { k: 'tipo_doc', l: 'Tipo de documento', t: 'select', op: () => [['CC', 'CC · Cédula de ciudadanía'],
        ['TI', 'TI · Tarjeta de identidad'], ['CE', 'CE · Cédula de extranjería'], ['PPT', 'PPT · Permiso por Protección Temporal'],
        ['PAS', 'PAS · Pasaporte'], ['NIT', 'NIT · Persona jurídica'], ['Otro', 'Otro']] },
      { k: 'tipo_doc_otro', l: '¿Cuál tipo de documento?', otro: 'tipo_doc', ancho: 2 },
      { k: 'num_doc', l: 'Número de documento', req: true },
      { k: 'nombres', l: 'Nombres', req: true },
      { k: 'apellidos', l: 'Apellidos' },
      { k: 'sexo', l: 'Sexo', t: 'select', op: ['Mujer', 'Hombre', 'Intersexual'] },
      { k: 'fecha_nac', l: 'Fecha de nacimiento', t: 'date' },
      { k: 'telefono', l: 'Teléfono', t: 'tel' },
      { k: 'correo', l: 'Correo', t: 'email' },
      { k: 'asociacion', l: 'Asociación', ancho: 2 },
      { k: 'observaciones', l: 'Observaciones', t: 'textarea', ancho: 2 }
    ],
    predio: [
      { k: 'cod_predio', l: 'Código del predio', ro: true },
      { k: 'cod_humboldt', l: 'Código Humboldt (Kobo)', ro: true },
      { k: 'nombre', l: 'Nombre del predio', req: true },
      { k: 'cod_dpto', l: 'Departamento', t: 'select', req: true, virtual: true,
        op: () => dptosPermitidos(S.productor && S.productor.cod_dpto) },
      { k: 'cod_mpio', l: 'Municipio', t: 'select', req: true, op: 'municipios' },
      { k: 'vereda_id', l: 'Vereda', t: 'select', op: 'veredas' },
      { k: 'tenencia_id', l: 'Tenencia', t: 'select', n: true,
        op: () => S.cat.tenencias.map((x) => [x.id, x.nombre]) },
      { k: 'tenencia_otra', l: '¿Cuál tenencia?', otro: 'tenencia_id', ph: 'Escriba la forma de tenencia', ancho: 2 },
      { k: 'area_declarada_ha', l: 'Área declarada (ha)', t: 'number', step: '0.0001', sec: true },
      { k: 'area_sig_ha', l: 'Área SIG (ha)', ro: true, fmt: (v) => num(v, 4) },
      { k: 'altitud_msnm', l: 'Altitud (msnm)', t: 'number', step: '1' },
      { k: 'latitud', l: 'Latitud', ro: true, fmt: (v) => num(v, 6) },
      { k: 'longitud', l: 'Longitud', ro: true, fmt: (v) => num(v, 6) },
      { k: 'este_9377', l: 'Este (Origen Nacional)', ro: true, calc: (r) => en9377(r, 0), fmt: (v) => num(v, 1) },
      { k: 'norte_9377', l: 'Norte (Origen Nacional)', ro: true, calc: (r) => en9377(r, 1), fmt: (v) => num(v, 1) },
      { k: 'como_llegar', l: 'Cómo llegar', t: 'textarea', ancho: 2 }
    ],
    lote: [
      { k: 'cod_lote', l: 'Código del lote', ro: true },
      { k: 'cultivo_id', l: 'Cultivo / cobertura', t: 'select', req: true, n: true,
        op: () => S.cat.cultivos.map((x) => [x.id, x.nombre, x.tipo || 'Otro']) },
      { k: 'cual_otro', l: '¿Cuál uso o cobertura?', otro: 'cultivo_id', ph: 'No está en la lista: escriba cuál es (ej.: palma de aceite)', ancho: 2 },
      { k: 'area_sig_ha', l: 'Área (ha)', ro: true, fmt: (v) => num(v, 4) },
      // Distancias de siembra: solo para cultivos (ver aplicaSiembra)
      { k: 'dist_surcos_m', l: 'Distancia entre surcos (m)', t: 'number', step: '0.01', siembra: true },
      { k: 'dist_plantas_m', l: 'Distancia entre plantas (m)', t: 'number', step: '0.01', siembra: true },
      { k: 'trazado', l: 'Trazado', t: 'select', op: ['Cuadro / rectángulo', 'Tresbolillo'], siembra: true },
      { k: 'densidad_ha', l: 'Densidad (plantas/ha)', ro: true, vis: true, siembra: true, fmt: (v) => num(v, 0) },
      { k: 'num_plantas', l: 'Número de plantas', t: 'number', step: '1', siembra: true, sec: true },
      { k: 'sitios_estimados', l: 'Sitios estimados', ro: true, siembra: true, fmt: (v) => num(v, 0) },
      { k: 'ocupacion_pct', l: '% de ocupación', ro: true, siembra: true, fmt: (v) => v == null ? '—' : num(v, 1) + ' %' },
    ],
    // Lote de la finca soñada (escenario propuesto)
    loteprop: [
      { k: 'cod_lote', l: 'Código del lote', ro: true },
      { k: 'zona_pps_id', l: 'Zona PPS', t: 'select', req: true, n: true,
        op: () => ((S.pps && S.pps.zonas) || []).map((z) => [z.id, z.nombre + (z.explicacion ? ' — ' + z.explicacion.toLowerCase() : '')]) },
      { k: 'cultivo_id', l: 'Uso o cobertura propuesta', t: 'select', n: true,
        op: () => S.cat.cultivos.map((x) => [x.id, x.nombre, x.tipo || 'Otro']) },
      { k: 'cual_otro', l: '¿Cuál uso o cobertura?', otro: 'cultivo_id', ph: 'No está en la lista: escriba cuál es (ej.: palma de aceite)', ancho: 2 },
      { k: 'cobertura_clc', l: 'Cobertura Corine (CLC)' },
      { k: 'area_sig_ha', l: 'Área SIG (ha)', ro: true, fmt: (v) => num(v, 4) },
      { k: 'observaciones', l: 'Qué se quiere lograr aquí', t: 'textarea', ancho: 2 }
    ],
    prospectiva: [
      { k: 'vision_familia', l: 'En resumen: la finca soñada en pocas palabras', t: 'textarea', ancho: 2, ph: 'Ej.: Una finca con el agua protegida, bosque en la quebrada, ganado con árboles y cacao que produce, que le dé comida y sustento a la familia sin seguir tumbando monte.' },
      { k: 'vision_ambiental', l: 'Ambiental: ¿qué bosques, fuentes de agua y áreas naturales quiere conservar o recuperar la familia?', t: 'textarea', ancho: 2, ph: 'Ej.: Conservar el bosque de la parte alta y cercar el nacimiento que surte la casa. Sembrar árboles a lado y lado de la quebrada y dejar que el rastrojo del potrero de abajo se vuelva bosque.' },
      { k: 'vision_productiva', l: 'Productivo: ¿qué actividades quiere mantener, mejorar, transformar o incorporar?', t: 'textarea', ancho: 2, ph: 'Ej.: Mantener el ganado, pero con menos potrero y más árboles (silvopastoril). Mejorar el cacao con podas y renovación. Incorporar peces en el estanque viejo y una parcela con copoazú y maderables.' },
      { k: 'vision_alimentacion', l: 'Alimentación: ¿qué alimentos quisiera producir para el consumo de la familia?', t: 'textarea', ancho: 2, ph: 'Ej.: Huerta con plátano, yuca, maíz, fríjol y hortalizas; gallinas criollas para huevos y carne; pescado del estanque; frutales como arazá, naranja y cacay.' },
      { k: 'vision_infraestructura', l: 'Infraestructura y bienestar: ¿qué mejoras necesita la finca en vivienda, agua, energía, vías o infraestructura productiva?', t: 'textarea', ancho: 2, ph: 'Ej.: Tanque y manguera para llevar el agua del nacimiento a la casa, pozo séptico, panel solar para la luz y la cerca eléctrica, arreglar el camino que se daña en invierno y un secador para el cacao.' },
      { k: 'vision_cambios', l: 'Cambios prioritarios: ¿cuáles son los principales cambios que quisiera lograr en los próximos 3, 6 y 10 años?', t: 'textarea', ancho: 2, ph: 'Ej.: En 3 años: cercar el nacimiento y sembrar cercas vivas.\nEn 6 años: silvopastoril en dos potreros y el cacao renovado.\nEn 10 años: la finca produce más en menos área y la orilla de la quebrada tiene bosque otra vez.', phFilas: 4 },
      { k: 'vision_capacidades', l: 'Capacidades y apoyos: ¿con qué recursos y conocimientos cuenta la familia y qué apoyos necesitaría?', t: 'textarea', ancho: 2, ph: 'Ej.: La familia pone la mano de obra (papá e hijo), sabe manejar ganado y cacao y tiene semilla de plátano. Necesita asistencia técnica en silvopastoriles, alambre y postes, plántulas de maderables y apoyo para arreglar el estanque.' },
      { k: 'fecha_taller', l: 'Fecha del taller', t: 'date' },
      { k: 'participantes_hombres', l: 'Participantes hombres', t: 'number', step: '1' },
      { k: 'participantes_mujeres', l: 'Participantes mujeres', t: 'number', step: '1' },
      { k: 'participantes_jovenes', l: 'Participantes jóvenes', t: 'number', step: '1' }
    ],
    contexto: [
      { k: 'sistema_principal_id', l: 'Sistema productivo principal', t: 'select', n: true,
        op: () => S.cat.cultivos.map((x) => [x.id, x.nombre, x.tipo || 'Otro']) },
      { k: 'sistema_otro', l: '¿Cuál sistema productivo?', otro: 'sistema_principal_id', ph: 'No está en la lista: escriba cuál es', ancho: 2 },
      { k: 'microcuenca', l: 'Microcuenca a la que pertenece' },
      { k: 'relacion_area_protegida', l: 'Relación con un área protegida', t: 'select',
        op: () => ['Dentro del área protegida', 'En zona de amortiguación', 'Cerca', 'Ninguna'].map((x) => [x, x]) },
      { k: 'area_protegida', l: 'Nombre del área protegida' }
    ],
    seleccion: [
      { k: 'crit_ambiental', l: 'Criterio ambiental (0-100)', t: 'number', step: '0.01', max: 100 },
      { k: 'crit_territorio', l: 'Criterio territorio (0-100)', t: 'number', step: '0.01', max: 100 },
      { k: 'crit_mejora', l: 'Criterio mejora (0-100)', t: 'number', step: '0.01', max: 100 },
      { k: 'puntaje_seleccion', l: 'Puntaje (35/35/30)', ro: true,
        calc: (r) => (window.SIP_GEO ? window.SIP_GEO.puntaje(r) : r.puntaje_seleccion), fmt: (v) => num(v, 2) },
      { k: 'hab_voluntaria', l: 'Participa voluntariamente', t: 'select', b: true, op: SI_NO },
      { k: 'hab_arraigo', l: 'Arraigo en el territorio', t: 'select', b: true, op: SI_NO },
      { k: 'hab_acceso', l: 'Acceso al predio', t: 'select', b: true, op: SI_NO },
      { k: 'hab_jac', l: 'Aval de la JAC', t: 'select', b: true, op: SI_NO }
    ],
    accion: [
      // Primero el lote: así la lista de acciones pone arriba las de su sistema productivo
      { k: 'lote_id', l: 'Dónde (lote)', t: 'select', op: () => opcionesLotePlan() },
      { k: 'elemento_linea_id', l: 'Línea propuesta', t: 'select',
        op: () => S.elementosProp.lineas.map((e) => [e.id, `${e.tipo}${e.nombre ? ' · ' + e.nombre : ''} (${num(e.longitud_m, 0)} m)`]) },
      { k: 'accion_id', l: 'Acción', t: 'select', req: true, n: true, ancho: 2, orden: TIPOS_ACCION,
        op: () => opcionesAccion(S.accion && S.accion.lote_id) },
      { k: 'accion_otra', l: '¿Cuál acción?', otro: 'accion_id', ph: 'No está en la lista: escriba la acción que acordaron (ej.: siembra de guadua en la ronda)', ancho: 2 },
      { k: 'cantidad', l: 'Cantidad', t: 'number', step: '0.01' },
      { k: 'unidad', l: 'Unidad' },
      { k: 'plazo', l: 'Plazo', t: 'select', op: () => [['corto', 'Corto (hasta 3 años)'], ['mediano', 'Mediano (4 a 6 años)'], ['largo', 'Largo (7 a 10 años)']] },
      { k: 'prioridad', l: 'Prioridad', t: 'select', n: true, op: () => [[1, '1 · Alta'], [2, '2 · Media'], [3, '3 · Baja']] },
      { k: 'estado', l: 'Estado', t: 'select', req: true, op: () => [['borrador', 'Borrador'], ['concertado', 'Concertado con la familia']] },
      { k: 'apoyos', l: 'Apoyos que se requieren', t: 'checks', ancho: 2,
        op: () => ((S.pps && S.pps.apoyos) || []).filter((a) => a.activo).map((a) => [a.codigo, a.nombre]) },
      { k: 'responsable', l: 'Responsable', ancho: 2 },
      { k: 'observaciones', l: 'Observaciones', t: 'textarea', ancho: 2 }
    ],
    elemento: [
      { k: 'tipo_id', l: 'Tipo', t: 'select', req: true, n: true,
        orden: ['Paisaje (HMP)', 'Hídrico', 'Vial', 'Infraestructura', 'Riesgo', 'Conflicto de uso', 'Otro'],
        op: () => tiposDe(S.elemento && S.elemento.geometria) },
      { k: 'cual_otro', l: '¿Qué elemento es?', otro: 'tipo_id', ph: 'No está en la lista: escriba cuál es (ej.: trapiche)', ancho: 2 },
      { k: 'nombre', l: 'Nombre' },
      { k: 'estado', l: 'Estado', t: 'select', op: ['Bueno', 'Regular', 'Malo'] },
      { k: 'permanencia', l: 'Permanencia', t: 'select', op: ['Permanente', 'Intermitente'] },
      { k: 'longitud_m', l: 'Longitud (m)', ro: true, solo: 'linea', fmt: (v) => num(v, 1) },
      { k: 'area_ha', l: 'Área (ha)', ro: true, solo: 'area', fmt: (v) => num(v, 4) },
      { k: 'latitud', l: 'Latitud', ro: true, solo: 'punto', fmt: (v) => num(v, 6) },
      { k: 'longitud', l: 'Longitud', ro: true, solo: 'punto', fmt: (v) => num(v, 6) },
      { k: 'este_9377', l: 'Este (Origen Nacional)', ro: true, solo: 'punto', calc: (r) => en9377(r, 0), fmt: (v) => num(v, 1) },
      { k: 'norte_9377', l: 'Norte (Origen Nacional)', ro: true, solo: 'punto', calc: (r) => en9377(r, 1), fmt: (v) => num(v, 1) },
      { k: 'observaciones', l: 'Observaciones', t: 'textarea', ancho: 2 }
    ]
  };

  // Diferencia entre área SIG y declarada (más de 30 % → aviso informativo)
  function difArea(r) {
    if (!r) return null;
    const s = Number(r.area_sig_ha), d = Number(r.area_declarada_ha);
    if (!(s > 0 && d > 0)) return null;
    const pct = (s - d) / d * 100;
    return Math.abs(pct) > 30 ? pct : null;
  }
  const textoDif = (pct) => `${pct > 0 ? '+' : '−'}${num(Math.abs(pct), 0)} %`;
  function avisoArea(r, que) {
    const pct = difArea(r);
    if (pct === null) return;
    aviso(`⚠ ${que}: el área dibujada (${num(r.area_sig_ha, 2)} ha) difiere ${textoDif(pct)} del área declarada ` +
      `(${num(r.area_declarada_ha, 2)} ha). Revise el dibujo o confirme el dato con el productor. ` +
      'El área declarada no se modifica.', 'alerta');
  }
  const marcaDif = (r) => {
    const pct = difArea(r);
    return pct === null ? '' : `<span class="marca-alerta" title="Área SIG ${textoDif(pct)} frente a la declarada">⚠</span>`;
  };

  // ======================================================================
  //  MAPA
  // ======================================================================
  let map, capaGeneral, capaDeterminantes, capaSuelos, capaPosib, capaPredio, capaLotes, capaElementos, capaEdicion, capaUbicacion, capaMedida, capaRefs;
  let capaSimbolos, lineasConSimbolo = [];   // arbolitos y estacones sobre las cercas

  // ---------- Límites de referencia (municipios, veredas) definidos en config.js ----------
  // Se descargan solo la primera vez que se prenden. No reciben clics, así que no estorban
  // al dibujar ni al seleccionar predios. Los nombres aparecen desde el zoom configurado.
  let controlCapas = null, limitesAgregados = false;
  function agregarLimites() {
    if (limitesAgregados) return;
    limitesAgregados = true;
    // Solo las capas del departamento del usuario (el administrador ve todas)
    const dpto = S.perfil && S.perfil.cod_dpto;
    const lista = (C.CAPAS_REFERENCIA || []).filter((cfg) => !dpto || !cfg.dpto || cfg.dpto === dpto);
    if (!lista.length || !controlCapas) return;
    lista.forEach((cfg) => {
      if (cfg.tipo === 'vias' || cfg.tipo === 'rios') return capaContexto(cfg);
      const i = cfg.archivo;   // clave para recordar si estaba prendida
      const grupo = L.layerGroup(), etiquetas = L.layerGroup();
      const esMpio = cfg.tipo === 'municipio';
      const estilo = esMpio
        ? { color: '#ffffff', weight: 2.5, opacity: 0.95, fill: false }
        : { color: cfg.color || '#ffe066', weight: 1.2, opacity: 0.9, dashArray: '5 4', fill: false };
      let cargada = false, puntos = [];
      const pintarEtiquetas = () => {
        etiquetas.clearLayers();
        if (!map.hasLayer(grupo) || map.getZoom() < (cfg.etiquetas_desde || 12)) return;
        const vista = map.getBounds().pad(0.1);
        let n = 0;
        for (const p of puntos) {
          if (!vista.contains(p.ll)) continue;
          if (++n > 400) break;
          L.marker(p.ll, { pane: 'limites', interactive: false, keyboard: false,
            icon: L.divIcon({ className: 'etq-limite ' + (esMpio ? 'etq-mpio' : 'etq-vereda'),
              html: '<span' + (cfg.color ? ' style="color:' + cfg.color + '"' : '') + '>' + esc(p.nombre) + '</span>', iconSize: null }) }).addTo(etiquetas);
        }
      };
      grupo.on('add', async () => {
        etiquetas.addTo(map);
        grabar('sip_limite_' + i, '1');
        if (!cargada) {
          cargada = true;
          try {
            const gj = await (await fetch(cfg.archivo)).json();
            L.geoJSON(gj, { pane: 'limites', interactive: false, style: estilo }).addTo(grupo);
            puntos = gj.features.filter((f) => f.properties && f.properties.lx != null)
              .map((f) => ({ ll: L.latLng(f.properties.ly, f.properties.lx), nombre: f.properties.nombre || '' }));
          } catch (e) {
            cargada = false;
            aviso('No se pudo cargar la capa «' + cfg.nombre + '». Revise la conexión.', 'alerta');
            return;
          }
        }
        pintarEtiquetas();
      });
      grupo.on('remove', () => { map.removeLayer(etiquetas); grabar('sip_limite_' + i, '0'); });
      map.on('moveend', pintarEtiquetas);
      controlCapas.addOverlay(grupo, cfg.nombre);
      if (leer('sip_limite_' + i) === '1') grupo.addTo(map);   // recordar si estaba prendida
    });
  }

  // ---------- Vías y ríos de contexto: debajo de todo, discretos y por jerarquía
  // c = 1 principal / río · 2 secundaria / quebrada · 3 terciaria (carreteables y trochas)
  const ESTILO_CONTEXTO = {
    vias: {
      1: { color: '#d6d0c4', w: 3.2, op: 0.75, desde: 0 },
      2: { color: '#d6d0c4', w: 2.0, op: 0.65, desde: 9 },
      3: { color: '#d6d0c4', w: 1.0, op: 0.55, desde: 12 }
    },
    rios: {
      1: { color: '#3d9bff', w: 2.0, op: 0.8, desde: 0 },
      2: { color: '#3d9bff', w: 1.0, op: 0.6, desde: 12 }
    }
  };
  let rendererContexto = null;
  function capaContexto(cfg) {
    const i = cfg.archivo;
    const est = ESTILO_CONTEXTO[cfg.tipo];
    const grupo = L.layerGroup(), clases = {};
    let cargada = false;
    rendererContexto = rendererContexto || L.canvas({ pane: 'contexto', padding: 0.3 });
    const factor = () => { const z = map.getZoom(); return z < 10 ? 0.75 : (z < 14 ? 1 : 1.4); };
    const actualizar = () => {
      if (!map.hasLayer(grupo)) return;
      const z = map.getZoom(), f = factor();
      Object.entries(clases).forEach(([c, capa]) => {
        const e = est[c];
        if (z >= e.desde) {
          if (!grupo.hasLayer(capa)) grupo.addLayer(capa);
          capa.setStyle({ weight: e.w * f });
        } else if (grupo.hasLayer(capa)) grupo.removeLayer(capa);
      });
    };
    grupo.on('add', async () => {
      grabar('sip_limite_' + i, '1');
      if (!cargada) {
        cargada = true;
        try {
          const gj = await (await fetch(cfg.archivo)).json();
          Object.keys(est).forEach((c) => {
            const e = est[c];
            clases[c] = L.geoJSON({ type: 'FeatureCollection', features: gj.features.filter((x) => String(x.properties.c) === c) }, {
              pane: 'contexto', renderer: rendererContexto, interactive: false,
              style: { color: e.color, weight: e.w, opacity: e.op, lineCap: 'round', lineJoin: 'round' }
            });
          });
        } catch (e) {
          cargada = false;
          aviso('No se pudo cargar la capa «' + cfg.nombre + '». Revise la conexión.', 'alerta');
          return;
        }
      }
      actualizar();
    });
    grupo.on('remove', () => grabar('sip_limite_' + i, '0'));
    map.on('zoomend', actualizar);
    controlCapas.addOverlay(grupo, cfg.nombre);
    if (leer('sip_limite_' + i) === '1') grupo.addTo(map);
  }

  function iniciarMapa() {
    map = L.map('mapa', { zoomControl: true, maxZoom: 20 })
      .setView(C.CENTRO_MAPA || [4.25, -76.3], C.ZOOM_MAPA || 9);

    // ---------- Mapas base (todos gratuitos, sin clave) ----------
    const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
    const esri = (servicio, nativo, atrib) => L.tileLayer(ESRI + servicio + '/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 20, maxNativeZoom: nativo, attribution: atrib });
    const atribEsri = 'Imágenes © Esri, Maxar, Earthstar Geographics';
    const etiquetasEsri = () => esri('Reference/World_Boundaries_and_Places', 19, '© Esri');
    const viasEsri = () => esri('Reference/World_Transportation', 19, '© Esri');

    const BASES = {
      'Satélite (Esri)': esri('World_Imagery', 19, atribEsri),
      'Satélite con nombres y vías': L.layerGroup([esri('World_Imagery', 19, atribEsri), viasEsri(), etiquetasEsri()]),
      'Sentinel-2 sin nubes 2024 (EOX)': L.tileLayer(
        'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
        { maxZoom: 20, maxNativeZoom: 15,
          attribution: 'Sentinel-2 cloudless 2024 © <a href="https://s2maps.eu">EOX IT Services GmbH</a> (datos Copernicus Sentinel)' }),
      'Topográfico con curvas (OpenTopoMap)': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
        { maxZoom: 20, maxNativeZoom: 17,
          attribution: '© OpenStreetMap, SRTM · estilo © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' }),
      'Topográfico (Esri)': esri('World_Topo_Map', 19, '© Esri y colaboradores'),
      'Relieve sombreado (Esri)': L.layerGroup([esri('Elevation/World_Hillshade', 16, '© Esri'), etiquetasEsri()]),
      'Calles (OpenStreetMap)': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap' }),
      'Claro (CARTO)': L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
        { maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' }),
      'Oscuro (CARTO)': L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        { maxZoom: 20, subdomains: 'abcd', attribution: '© OpenStreetMap © CARTO' })
    };

    // Capas de Google (se pueden desactivar con GOOGLE_MAPAS: false en config.js)
    if (C.GOOGLE_MAPAS !== false) {
      const google = (lyrs) => L.tileLayer(`https://mt{s}.google.com/vt/lyrs=${lyrs}&x={x}&y={y}&z={z}&hl=es`,
        { maxZoom: 20, maxNativeZoom: 20, subdomains: '0123', attribution: 'Imágenes © Google' });
      BASES['Google Satélite'] = google('s');
      BASES['Google Híbrido'] = google('y');
      BASES['Google Mapa'] = google('m');
      BASES['Google Terreno'] = google('p');
    }

    // Recordar el último mapa base elegido en este navegador
    let baseInicial = 'Satélite (Esri)';
    const g = leer('sip_mapa_base'); if (g && BASES[g]) baseInicial = g;
    BASES[baseInicial].addTo(map);
    map.on('baselayerchange', (e) => grabar('sip_mapa_base', e.name));

    window.SIP_MAPA = map;   // útil para depurar desde la consola
    capaGeneral = L.featureGroup().addTo(map);
    // Capas cargadas desde archivos y mediciones: por encima de predios y lotes
    map.createPane('refs').style.zIndex = 450;
    map.createPane('medida').style.zIndex = 460;
    capaRefs = L.featureGroup().addTo(map);

    // Capas superpuestas que se pueden prender o apagar
    const SUPERPUESTAS = {
      'Todos los predios': capaGeneral,
      'Nombres y límites': etiquetasEsri(),
      'Vías': viasEsri()
    };
    map.createPane('limites').style.zIndex = 350;
    map.createPane('contexto').style.zIndex = 340;         // vías y ríos: debajo de los límites
    map.getPane('contexto').style.pointerEvents = 'none';          // límites de referencia: debajo de predios y lotes
    map.getPane('limites').style.pointerEvents = 'none';
    controlCapas = L.control.layers(BASES, SUPERPUESTAS, { position: 'topright', collapsed: true }).addTo(map);
    iniciarPlanchas(BASES);
    L.control.scale({ imperial: false }).addTo(map);

    capaDeterminantes = L.featureGroup().addTo(map);   // debajo del predio y los lotes: no recibe clics
    capaSuelos = L.featureGroup().addTo(map);          // suelos IGAC: solo cuando se pide ver en el mapa
    capaPosib = L.featureGroup().addTo(map);           // posibilidades de manejo: solo cuando se pide
    capaPredio = L.featureGroup().addTo(map);
    capaLotes = L.featureGroup().addTo(map);
    capaElementos = L.featureGroup().addTo(map);
    capaSimbolos = L.layerGroup().addTo(map);
    map.on('zoomend', pintarSimbolos);
    capaEdicion = L.featureGroup().addTo(map);
    capaUbicacion = L.featureGroup().addTo(map);
    capaMedida = L.featureGroup().addTo(map);

    // Herramientas: ubicación, medición, archivos y mapa completo
    const Herramientas = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const div = L.DomUtil.create('div', 'leaflet-bar control-mapa');
        const boton = (ico, titulo, fn) => {
          const a = L.DomUtil.create('a', '', div);
          a.href = '#'; a.innerHTML = ico; a.title = titulo;
          a.setAttribute('role', 'button'); a.setAttribute('aria-label', titulo);
          L.DomEvent.on(a, 'click', (e) => { L.DomEvent.stop(e); fn(); });
          return a;
        };
        boton('⌖', 'Mi ubicación', () => map.locate({ setView: true, maxZoom: 17 }));
        boton(ICO_XY, 'Ir a coordenadas: ubicar un punto y ver en qué sitio queda', abrirCoordenadas);
        boton(ICO_REGLA, 'Medir distancia', () => medir('linea'));
        boton(ICO_AREA, 'Medir área', () => medir('area'));
        boton(ICO_ARCHIVO, 'Cargar archivo (Shapefile .zip, KML/KMZ, GeoJSON, GPX)', () => $('#archivoLocal').click());
        boton(ICO_COMPLETO, 'Mapa completo', alternarMapaCompleto);
        L.DomEvent.disableClickPropagation(div);
        return div;
      }
    });
    map.addControl(new Herramientas());

    // Lista de capas cargadas desde archivos
    const ListaRefs = L.Control.extend({
      options: { position: 'bottomleft' },
      onAdd() {
        const div = L.DomUtil.create('div', 'refs-panel');
        div.id = 'refsPanel'; div.hidden = true;
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        return div;
      }
    });
    map.addControl(new ListaRefs());

    map.on('locationfound', (e) => {
      capaUbicacion.clearLayers();
      L.circle(e.latlng, { radius: e.accuracy, color: VERDE, weight: 1, fillOpacity: .1 }).addTo(capaUbicacion);
      L.circleMarker(e.latlng, { radius: 6, color: '#fff', weight: 2, fillColor: AMARILLO, fillOpacity: 1 }).addTo(capaUbicacion);
    });
    map.on('locationerror', () => aviso('No fue posible obtener su ubicación.', true));

    if (map.pm) {
      map.pm.setLang('es');
      map.pm.setGlobalOptions({ snappable: true, snapDistance: 15, allowSelfIntersection: false });
      map.on('pm:create', alTerminarDibujo);
      map.on('pm:drawstart', iniciarMedidaVivo);
      map.on('pm:drawend', ocultarMedidaVivo);
    }
  }


  // ======================================================================
  //  PLANCHAS: imagen georreferenciada de cada predio para usar como fondo.
  //  Con internet el mapa trabaja con los mapas en línea de siempre. Sin internet
  //  (o si las imágenes del mapa dejan de cargar) pone la plancha del predio
  //  guardada en este equipo. Las imágenes se guardan en el navegador (IndexedDB).
  // ======================================================================
  const P = { meta: {}, locales: new Set(), capa: null, actual: null, url: null, auto: false, errores: [], db: null };

  function abrirDB() {
    if (!P.db) {
      P.db = new Promise((bien, mal) => {
        if (!window.indexedDB) { mal(new Error('Este navegador no permite guardar planchas.')); return; }
        const r = indexedDB.open('sip-planchas', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('img');
        r.onsuccess = () => bien(r.result);
        r.onerror = () => mal(r.error);
      });
    }
    return P.db;
  }
  async function idb(modo, fn) {
    const db = await abrirDB();
    return new Promise((bien, mal) => {
      const tx = db.transaction('img', modo);
      const req = fn(tx.objectStore('img'));
      tx.oncomplete = () => bien(req && req.result);
      tx.onerror = () => mal(tx.error);
      tx.onabort = () => mal(tx.error || new Error('No hay espacio para guardar la plancha en este equipo.'));
    });
  }
  const leerPlanchaLocal = (cod) => idb('readonly', (st) => st.get(cod)).catch(() => null);
  const guardarPlanchaLocal = (cod, blob) => idb('readwrite', (st) => st.put(blob, cod)).then(() => P.locales.add(cod));
  const claveMeta = () => 'sip_planchas_' + (S.user ? S.user.id : 'demo');

  async function cargarMetaPlanchas() {
    try { P.meta = JSON.parse(leer(claveMeta()) || '{}'); } catch (e) { P.meta = {}; }
    if (api.planchas && navigator.onLine) {
      try {
        const lista = await api.planchas();
        P.meta = {};
        lista.forEach((x) => { if (x.cod_predio) P.meta[x.cod_predio] = x; });
        grabar(claveMeta(), JSON.stringify(P.meta));
      } catch (e) { /* sin señal: se usa lo último guardado en el equipo */ }
    }
    P.locales = new Set(await idb('readonly', (st) => st.getAllKeys()).catch(() => []));
    actualizarBotonPlanchas();
    if (S.tab === 'predio' && S.predio && !S.editando) render();
  }

  function actualizarBotonPlanchas() {
    const cods = Object.keys(P.meta);
    const b = $('#btnPlanchas');
    if (b) {
      b.hidden = false;
      const listas = cods.filter((c) => P.locales.has(c)).length;
      b.textContent = '📥 Preparar para trabajar sin señal' + (cods.length ? ` (planchas ${listas} de ${cods.length})` : '');
    }
    const sb = $('#btnSubirPlanchas');
    if (sb) sb.hidden = !(esAdmin() && cods.length);
  }

  async function descargarPlancha(cod) {
    const url = await api.urlPlancha(cod);
    if (!url) throw new Error(`La plancha ${(P.meta[cod] || {}).etiqueta || cod} aún no está subida a Sigpredial.`);
    const r = await fetch(url);
    if (!r.ok) throw new Error('No se pudo descargar la plancha (error ' + r.status + ').');
    const blob = await r.blob();
    await guardarPlanchaLocal(cod, blob).catch(() => {});
    return blob;
  }

  // Pone en el mapa la plancha del predio. Devuelve true si la pudo mostrar.
  async function mostrarPlancha(cod, callado) {
    const m = P.meta[cod];
    if (!m) { if (!callado) aviso('Este predio no tiene plancha registrada.', 'alerta'); return false; }
    let blob = await leerPlanchaLocal(cod);
    if (!blob && navigator.onLine) {
      try { blob = await descargarPlancha(cod); } catch (e) { if (!callado) aviso(e.message, 'alerta'); return false; }
    }
    if (!blob) {
      if (!callado) {
        aviso(`La plancha ${m.etiqueta} no está guardada en este equipo. Cárguela con «Cargar desde archivo» ` +
          `(archivo ${cod}.jpg).`, 'alerta');
      }
      return false;
    }
    if (P.url) URL.revokeObjectURL(P.url);
    P.url = URL.createObjectURL(blob);
    P.actual = cod;
    P.capa.clearLayers();
    L.imageOverlay(P.url, [[m.sur, m.oeste], [m.norte, m.este]], { pane: 'plancha', interactive: false }).addTo(P.capa);
    if (!map.hasLayer(P.capa)) { P.cambiando = true; P.capa.addTo(map); P.cambiando = false; }
    return true;
  }

  function quitarPlancha() {
    P.capa.clearLayers();
    if (P.url) { URL.revokeObjectURL(P.url); P.url = null; }
    P.actual = null; P.auto = false;
    if (map.hasLayer(P.capa)) { P.cambiando = true; map.removeLayer(P.capa); P.cambiando = false; }
  }

  // Al abrir un predio: si la plancha está prendida, o no hay internet, se pone la de este predio
  async function planchaAlAbrir() {
    if (!S.predio || !S.predio.cod_predio) return;
    const quiere = map.hasLayer(P.capa) || !navigator.onLine;
    if (!quiere || P.actual === S.predio.cod_predio) return;
    const auto = !navigator.onLine || P.auto;
    if (!(await mostrarPlancha(S.predio.cod_predio, true))) {
      if (P.actual) quitarPlancha();
      if (!navigator.onLine) aviso('Sin internet y sin plancha guardada para este predio: el fondo del mapa no se puede mostrar.', 'alerta');
      return;
    }
    P.auto = auto;
  }

  async function sinConexion(motivo) {
    $('#chipSinRed').hidden = false;
    if (P.actual && map.hasLayer(P.capa)) return;
    if (!S.predio || !S.predio.cod_predio) {
      if (navigator.onLine) aviso(motivo + ' Abra un predio para usar su plancha como fondo del mapa.', 'alerta');
      return;
    }
    if (await mostrarPlancha(S.predio.cod_predio, true)) {
      P.auto = true;
      aviso(`${motivo} El fondo del mapa es ahora la plancha ${P.meta[S.predio.cod_predio].etiqueta}. ` +
        'Lo que guarde queda en el teléfono y se envía cuando vuelva la señal.', 'alerta');
    } else {
      aviso(motivo + ' Este predio no tiene la plancha guardada en este equipo.', 'alerta');
    }
    render();
  }

  function conConexion() {
    $('#chipSinRed').hidden = true;
    P.errores = [];
    if (P.auto) {
      quitarPlancha();
      aviso('Volvió la conexión: el mapa usa de nuevo las imágenes en línea.');
      render();
    }
  }

  function iniciarPlanchas(bases) {
    map.createPane('plancha').style.zIndex = 250;   // encima de las imágenes en línea, debajo de predios y lotes
    P.capa = L.layerGroup();
    controlCapas.addOverlay(P.capa, '🗺 Plancha del predio');
    map.on('overlayadd', (e) => {
      if (e.layer !== P.capa || P.cambiando) return;
      if (!S.predio || !S.predio.cod_predio) { aviso('Abra un predio para ver su plancha.', 'alerta'); return; }
      mostrarPlancha(S.predio.cod_predio).then((bien) => {
        if (!bien) { P.cambiando = true; map.removeLayer(P.capa); P.cambiando = false; }
        if (S.tab === 'predio') render();
      });
    });
    map.on('overlayremove', (e) => {
      if (e.layer !== P.capa || P.cambiando) return;
      P.capa.clearLayers(); P.actual = null; P.auto = false;
      if (S.tab === 'predio') render();
    });
    // Si las imágenes en línea fallan seguido (señal muy débil), se pasa a la plancha
    const vigilar = (capa) => {
      if (capa instanceof L.GridLayer) {
        capa.on('tileerror', () => {
          const ahora = Date.now();
          P.buenas = 0;
          P.errores = P.errores.filter((t) => ahora - t < 20000).concat(ahora);
          // Una sola vez cada 2 minutos, para no llenar la pantalla de avisos
          if (P.errores.length >= 8 && !P.actual && ahora - (P.avisoTeselas || 0) > 120000) {
            P.errores = []; P.avisoTeselas = ahora;
            sinConexion('Las imágenes del mapa no cargan.');
          }
        });
        capa.on('tileload', () => {
          P.errores = [];
          P.buenas = (P.buenas || 0) + 1;
          // Las imágenes en línea volvieron a cargar bien: se quita la plancha puesta sola
          if (P.buenas >= 6 && navigator.onLine && !$('#chipSinRed').hidden) conConexion();
        });
      } else if (capa.eachLayer) capa.eachLayer(vigilar);
    };
    Object.values(bases).forEach(vigilar);
    window.addEventListener('offline', () => sinConexion('Sin internet.'));
    window.addEventListener('online', conConexion);
    if (!navigator.onLine) $('#chipSinRed').hidden = false;
  }

  // Antes de salir a campo: guarda en este equipo las planchas de los predios del usuario
  // Antes de salir a campo, con internet: guarda en el teléfono los datos de los predios
  // del usuario (productor, lotes, elementos, finca soñada, plan) y sus planchas.
  async function prepararCampo(btn) {
    if (!navigator.onLine) { aviso('Necesita internet para preparar el teléfono. Hágalo antes de salir a campo.', true); return; }
    const lista = (S.mapaPredios && S.mapaPredios.length) ? S.mapaPredios : await api.prediosMapa().catch(() => []);
    if (!lista.length) { aviso('No hay predios para guardar.', 'alerta'); return; }
    const cods = Object.keys(P.meta);
    const faltan = cods.filter((c) => !P.locales.has(c));
    const mb = Math.max(1, Math.round(faltan.length * 0.45 + lista.length * 0.05));
    if (!confirm(`Se guardarán en este equipo los datos de ${lista.length} predios` +
      (faltan.length ? ` y ${faltan.length} planchas` : '') + ` (unos ${mb} MB) para trabajar sin señal. ¿Continuar?`)) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const texto = btn.textContent; btn.disabled = true;
    let errores = 0;
    const productores = new Set(); const mpios = new Set();
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i];
      btn.textContent = `Guardando predio ${i + 1} de ${lista.length}…`;
      try {
        const tareas = [api.lotesDe(p.id), api.elementosDe(p.id), api.caracterizacionesDe(p.id).catch(() => null),
          api.fichaDe(p.id).catch(() => null), api.tecnicoDe(p.id).catch(() => null)];
        if (S.pps) tareas.push(api.ppsPredio(p.id), api.planDe(p.id));
        if (p.productor_id && !productores.has(p.productor_id)) {
          productores.add(p.productor_id);
          tareas.push(api.productor(p.productor_id), api.prediosDe(p.productor_id).then((ps) => {
            (ps || []).forEach((x) => { if (x.cod_mpio) mpios.add(x.cod_mpio); });
          }));
        }
        await Promise.all(tareas);
      } catch (e) { errores++; }
    }
    for (const m of mpios) await api.veredas(m).catch(() => {});
    await api.misRecientes().catch(() => {});
    let bien = 0; const malas = [];
    for (const c of faltan) {
      btn.textContent = `Guardando plancha ${bien + malas.length + 1} de ${faltan.length}…`;
      try { await descargarPlancha(c); bien++; } catch (e) { malas.push(P.meta[c].etiqueta); }
    }
    grabar(claveMeta() + '_listo', new Date().toISOString());
    btn.disabled = false; btn.textContent = texto;
    actualizarBotonPlanchas();
    if (S.tab === 'predio' && !S.editando) render();
    const partes = [`datos de ${lista.length - errores} predios`];
    if (cods.length) partes.push(`${cods.length - malas.length} de ${cods.length} planchas`);
    aviso(`Listo: el teléfono tiene ${partes.join(' y ')}. Ya puede abrir Sigpredial sin señal.` +
      (malas.length ? ` Faltan planchas: ${malas.join(', ')} (puede que aún no estén subidas).` : '') +
      (errores ? ` ${errores} predios no se pudieron guardar; repita con mejor señal.` : ''), (malas.length || errores) ? 'alerta' : false);
  }

  // Una plancha desde un archivo del equipo (memoria USB, carpeta compartida…)
  async function planchaDesdeArchivo(archivo) {
    let cod = archivo.name.replace(/\.(jpe?g)$/i, '').trim();
    if (!P.meta[cod]) {
      const abierto = S.predio && S.predio.cod_predio;
      if (!abierto || !P.meta[abierto]) {
        aviso(`El archivo «${archivo.name}» no corresponde a ninguna plancha de sus predios. Debe llamarse como el código del predio, por ejemplo 18094-0010.jpg.`, true);
        return;
      }
      if (!confirm(`El archivo «${archivo.name}» no tiene el nombre de un predio. ¿Usarlo como plancha ${P.meta[abierto].etiqueta} del predio ${abierto}?`)) return;
      cod = abierto;
    }
    try { await guardarPlanchaLocal(cod, archivo); } catch (e) { aviso('No se pudo guardar en este equipo; se muestra solo por ahora.', 'alerta'); }
    actualizarBotonPlanchas();
    if (S.predio && S.predio.cod_predio === cod) {
      P.actual = null;
      if (await mostrarPlancha(cod)) aviso(`Plancha ${P.meta[cod].etiqueta} cargada y guardada en este equipo.`);
    } else {
      aviso(`Plancha ${P.meta[cod].etiqueta} guardada en este equipo. Se verá al abrir el predio ${cod}.`);
    }
    if (S.tab === 'predio' && !S.editando) render();
  }

  // Administrador: sube las planchas georreferenciadas (archivos <cod_predio>.jpg)
  async function subirPlanchas(archivos, btn) {
    const validos = archivos.filter((a) => P.meta[a.name.replace(/\.(jpe?g)$/i, '')]);
    const otros = archivos.filter((a) => !validos.includes(a)).map((a) => a.name);
    if (!validos.length) { aviso('Ningún archivo tiene el nombre de una plancha registrada (ej.: 18094-0010.jpg).', true); return; }
    if (!confirm(`Se subirán ${validos.length} planchas a Sigpredial` +
      (otros.length ? ` (se ignoran ${otros.length} archivos que no corresponden)` : '') + '. ¿Continuar?')) return;
    const texto = btn.textContent; btn.disabled = true;
    let bien = 0; const malas = [];
    for (const a of validos) {
      btn.textContent = `Subiendo ${bien + malas.length + 1} de ${validos.length}…`;
      const cod = a.name.replace(/\.(jpe?g)$/i, '');
      try { await api.subirPlancha(cod, a); bien++; } catch (e) { malas.push(cod + ': ' + e.message); }
    }
    btn.disabled = false; btn.textContent = texto;
    aviso(`Se ${bien === 1 ? 'subió 1 plancha' : 'subieron ' + bien + ' planchas'}.` + (malas.length ? ' Con error: ' + malas.slice(0, 5).join(' · ') : ''), malas.length ? true : false);
    cargarMetaPlanchas();
  }

  function tarjetaPlancha(p) {
    const m = P.meta[p.cod_predio];
    if (!m) return '';
    const local = P.locales.has(p.cod_predio);
    const visible = P.actual === p.cod_predio && map.hasLayer(P.capa);
    const estado = m.estado === 'regenerar'
      ? `<p class="aviso">⚠ Esta plancha tiene nubes sobre el predio${m.nota ? ' (' + esc(m.nota) + ')' : ''}. Se va a regenerar con otra imagen.</p>`
      : (m.estado === 'nubes' ? `<p class="sin-datos">☁ ${esc(m.nota || 'Tiene algunas nubes')}.</p>` : '');
    return `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>Plancha ${esc(m.etiqueta)}</h2><div class="acciones">
        ${visible ? '<button class="btn btn-borde btn-peq" data-accion="quitar-plancha">Quitar del mapa</button>'
          : '<button class="btn btn-borde btn-peq" data-accion="ver-plancha">Ver en el mapa</button>'}
        <button class="btn btn-claro btn-peq" data-accion="archivo-plancha" title="Usar el archivo ${esc(p.cod_predio)}.jpg de una memoria o carpeta">Cargar desde archivo</button>
      </div></div>
      <p class="sin-datos">${local
        ? '✓ Guardada en este equipo: se puede usar sin internet. Si se cae la señal, el mapa la pone sola de fondo.'
        : 'Aún no está guardada en este equipo. Antes de salir a campo use «📥 Preparar para trabajar sin señal»; también se guarda sola al verla con internet.'}</p>
      ${estado}
    </div>`;
  }


  // ======================================================================
  //  MODO CAMPO (celular): mapa a pantalla completa, barra delgada arriba,
  //  botones grandes abajo y los formularios como hoja que sube desde abajo.
  //  Lo de oficina (tablero, Excel, calidad, ruta, guías) queda en la vista completa.
  // ======================================================================
  const CM = { activo: false, hoja: false, clave: null, esc: 'actual', predio: null };

  function claveSeleccion() {
    if (S.editando) return 'ed:' + S.editando;
    if (S.tab === 'lotes' && S.lote && S.lote.id) return 'l:' + S.lote.id;
    if (S.tab === 'finca' && S.lote && S.lote.id && S.lote.escenario === 'propuesto') return 'l:' + S.lote.id;
    if ((S.tab === 'elementos' || S.tab === 'finca') && S.elemento && S.elemento.id) return 'e:' + S.elemento.id;
    return null;
  }

  function actualizarCampo() {
    if (!CM.activo) return;
    const k = claveSeleccion();
    if (CM.clave && CM.clave.startsWith('ed:') && !(k && k.startsWith('ed:'))) CM.hoja = false;   // guardó o canceló
    else if (k && k !== CM.clave) CM.hoja = true;                                                 // eligió o empezó a editar algo
    CM.clave = k;
    if (S.modoGeom) CM.hoja = false;                                                              // dibujando: mapa libre
    const pid = S.predio && S.predio.id;
    if (pid !== CM.predio) { CM.predio = pid; document.body.classList.remove('menu-abierto'); }
    if (['finca', 'plan'].includes(S.tab)) CM.esc = 'propuesto';
    else if (['lotes', 'elementos'].includes(S.tab)) CM.esc = 'actual';
    // En la hoja se muestra solo la tarjeta de lo que se está editando o se eligió
    document.querySelectorAll('#contenido .campo-foco').forEach((t) => t.classList.remove('campo-foco'));
    let foco = null;
    if (k && k.startsWith('ed:')) {
      const ctl = document.querySelector('#contenido .form[data-form] :is(input,select,textarea):not([disabled])');
      foco = ctl && ctl.closest('#contenido > *');
    } else if (k) {
      const f = document.querySelector(k.startsWith('l:') ? '#contenido .form[data-form^="lote"]' : '#contenido .form[data-form="elemento"]');
      foco = f && f.closest('#contenido > *');
    }
    if (foco) foco.classList.add('campo-foco');
    document.body.classList.toggle('hoja-abierta', CM.hoja);
    document.body.classList.toggle('hoja-seleccion', !!foco);
    const p = S.predio;
    $('#campoTitulo').innerHTML = p && p.id
      ? `<b>${esc(p.cod_predio || '')}</b> ${esc(p.nombre || '')}`
      : 'Toque ☰ para abrir un predio';
    document.querySelectorAll('#campoEsc [data-campo-esc]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.campoEsc === CM.esc)));
    const conLimite = !!(p && p.geojson);
    document.querySelectorAll('#campoBarra [data-campo]').forEach((b) => {
      const h = b.dataset.campo;
      b.disabled = (['lote', 'linea', 'punto', 'zona'].includes(h) && !conLimite) || (h !== 'gps' && h !== 'plancha' && !(p && p.id))
        || (h === 'zona' && CM.esc === 'propuesto');   // las zonas de riesgo son de la finca de hoy
      if (h === 'limite') b.querySelector('span:last-child').textContent = conLimite ? 'Límite' : 'Límite';
      if (h === 'datos') b.setAttribute('aria-pressed', String(CM.hoja));
    });
    $('#campoSinRed').hidden = $('#chipSinRed').hidden;
    if (!$('#campoPlancha').hidden) pintarMenuPlancha();
  }

  function activarCampo(si, guardarPref) {
    CM.activo = si;
    document.body.classList.toggle('modo-campo', si);
    if (!si) document.body.classList.remove('hoja-abierta', 'menu-abierto', 'hoja-seleccion');
    $('#campoPlancha').hidden = true; $('#campoMas').hidden = true;
    if (guardarPref) grabar('sip_campo', si ? '1' : '0');
    CM.clave = null;
    actualizarCampo();
    setTimeout(() => { if (map) map.invalidateSize(); }, 250);
  }

  function campoHerramienta(h, btn) {
    $('#campoPlancha').hidden = h !== 'plancha' || !$('#campoPlancha').hidden;
    $('#campoMas').hidden = true;
    if (h === 'gps') return gpsVertice(btn);
    if (h === 'plancha') { if (!$('#campoPlancha').hidden) pintarMenuPlancha(); return; }
    if (!S.predio || !S.predio.id) { document.body.classList.add('menu-abierto'); aviso('Primero abra un predio.', 'alerta'); return; }
    if (h === 'datos') {
      CM.hoja = !CM.hoja;
      if (CM.hoja && !claveSeleccion()) { S.tab = CM.esc === 'propuesto' ? 'finca' : 'predio'; render(); return; }
      return actualizarCampo();
    }
    if (S.editando) { aviso('Guarde o cancele el formulario abierto antes de dibujar.', 'alerta'); CM.hoja = true; return actualizarCampo(); }
    const prop = CM.esc === 'propuesto';
    const ejecutar = (a, tipo) => { const b = document.createElement('button'); b.dataset.accion = a; if (tipo) b.dataset.tipo = tipo; return accion(b); };
    let r;
    if (h === 'limite') r = S.predio.geojson ? ejecutar('editar-forma', 'predio') : ejecutar('dibujar', 'predio');
    else if (h === 'lote') r = ejecutar('dibujar', prop ? 'lote-prop' : 'lote');
    else if (h === 'linea') r = ejecutar('dibujar', prop ? 'elemento-linea-prop' : 'elemento-linea');
    else if (h === 'punto') r = ejecutar('dibujar', prop ? 'elemento-punto-prop' : 'elemento-punto');
    else if (h === 'zona') r = ejecutar('dibujar', 'elemento-area');
    Promise.resolve(r).then(actualizarCampo);
  }

  // GPS: si está dibujando, agrega un vértice donde está el técnico; si no, muestra su ubicación
  function gpsVertice(btn) {
    if (!navigator.geolocation) { aviso('Este equipo no tiene GPS disponible.', true); return; }
    btn.classList.add('ocupado');
    navigator.geolocation.getCurrentPosition((pos) => {
      btn.classList.remove('ocupado');
      const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
      const prec = Math.round(pos.coords.accuracy || 0);
      map.fire('locationfound', { latlng: ll, accuracy: pos.coords.accuracy || 0 });
      const m = S.modoGeom;
      if (m && m.accion === 'dibujar' && map.pm) {
        try {
          if (/punto/.test(m.tipo)) map.pm.Draw.CircleMarker._createMarker({ latlng: ll });
          else (/linea/.test(m.tipo) ? map.pm.Draw.Line : map.pm.Draw.Polygon)._createVertex({ latlng: ll });
          map.panTo(ll);
          aviso(`Punto agregado con el GPS (precisión ±${prec} m).` + (prec > 15 ? ' La señal es débil: espere unos segundos y repita.' : ''),
            prec > 15 ? 'alerta' : false);
        } catch (e) { aviso('No se pudo agregar el punto: ' + e.message, true); }
      } else {
        map.setView(ll, Math.max(map.getZoom(), 17));
        aviso(`Usted está aquí (precisión ±${prec} m). Para levantar el límite caminando: pulse «Límite» y luego 📍 en cada esquina.`);
      }
    }, (err) => {
      btn.classList.remove('ocupado');
      aviso(err.code === 1 ? 'Permita el acceso a la ubicación para usar el GPS.' : 'No fue posible obtener la ubicación. Intente a cielo abierto.', true);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }

  function pintarMenuPlancha() {
    const cods = Object.keys(P.meta);
    const listas = cods.filter((c) => P.locales.has(c)).length;
    const cod = S.predio && S.predio.cod_predio;
    const m = cod && P.meta[cod];
    const visible = m && P.actual === cod && map.hasLayer(P.capa);
    $('#campoPlancha').innerHTML = `
      <p class="campo-menu-tit">${m ? 'Plancha ' + esc(m.etiqueta) + (P.locales.has(cod) ? ' · ✓ guardada en el teléfono' : ' · no guardada') : (cod ? 'Este predio no tiene plancha registrada' : 'Abra un predio para ver su plancha')}</p>
      ${m ? `<button class="btn btn-primario btn-bloque" data-campo-pl="${visible ? 'quitar' : 'ver'}">${visible ? 'Quitar la plancha del mapa' : '🗺 Ver la plancha en el mapa'}</button>` : ''}
      ${m ? '<button class="btn btn-borde btn-bloque" data-campo-pl="archivo">📂 Cargar la plancha desde el teléfono</button>' : ''}
      <button class="btn btn-borde btn-bloque" data-campo-pl="todas">📥 Preparar para trabajar sin señal${cods.length ? ` (planchas ${listas} de ${cods.length})` : ''}</button>
      <p class="nota">Hágalo con internet antes de salir: guarda en el teléfono sus predios y planchas. Sin señal, Sigpredial abre igual y el mapa pone la plancha de fondo.</p>`;
  }

  async function campoPlancha(op, btn) {
    const cod = S.predio && S.predio.cod_predio;
    if (op === 'ver') { if (await mostrarPlancha(cod)) P.auto = false; }
    else if (op === 'quitar') quitarPlancha();
    else if (op === 'archivo') $('#archivoPlancha').click();
    else if (op === 'todas') await prepararCampo(btn);
    pintarMenuPlancha();
    if (op !== 'todas') $('#campoPlancha').hidden = true;
  }

  function iniciarCampo() {
    $('#campoBarra').addEventListener('click', (e) => {
      const b = e.target.closest('[data-campo]');
      if (b && !b.disabled) campoHerramienta(b.dataset.campo, b);
    });
    $('#campoEsc').addEventListener('click', (e) => {
      const b = e.target.closest('[data-campo-esc]');
      if (!b) return;
      CM.esc = b.dataset.campoEsc;
      if (S.predio && S.predio.id && !S.editando && !S.modoGeom) {
        S.lote = null; S.elemento = null;
        S.tab = CM.esc === 'propuesto' ? 'finca' : 'lotes';
        render();
      } else actualizarCampo();
      aviso(CM.esc === 'propuesto' ? 'Finca soñada: lo que dibuje ahora es lo propuesto.' : 'Hoy: lo que dibuje ahora es lo que existe en la finca.');
    });
    $('#campoPlancha').addEventListener('click', (e) => {
      const b = e.target.closest('[data-campo-pl]');
      if (b) campoPlancha(b.dataset.campoPl, b);
    });
    $('#campoMenu').addEventListener('click', () => {
      document.body.classList.toggle('menu-abierto');
      $('#campoPlancha').hidden = true; $('#campoMas').hidden = true;
    });
    $('#campoOpciones').addEventListener('click', () => { $('#campoMas').hidden = !$('#campoMas').hidden; $('#campoPlancha').hidden = true; });
    $('#campoMas').addEventListener('click', (e) => {
      const b = e.target.closest('[data-campo-mas]');
      if (!b) return;
      $('#campoMas').hidden = true;
      if (b.dataset.campoMas === 'coordenadas') abrirCoordenadas();
      else if (b.dataset.campoMas === 'completa') activarCampo(false, true);
      else if (b.dataset.campoMas === 'salir') $('#btnSalir').click();
    });
    $('#campoCerrarHoja').addEventListener('click', () => { CM.hoja = false; actualizarCampo(); });
    $('#btnModoCampo').addEventListener('click', () => activarCampo(true, true));
    const pref = leer('sip_campo');
    const angosta = window.matchMedia('(max-width: 760px)').matches;
    if (pref === '1' || (pref == null && angosta)) activarCampo(true, false);
  }

  const ICO_REGLA = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 17 17 3l4 4L7 21z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2" stroke="currentColor" stroke-width="2"/></svg>';
  const ICO_AREA = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 7l7-4 9 5-3 12H6z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  const ICO_ARCHIVO = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 6h7l2 2h9v11H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 11v6M9 14l3-3 3 3" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
  const ICO_XY = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 21s-6-5.4-6-10a6 6 0 0 1 12 0c0 4.6-6 10-6 10z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 9l4 4M14 9l-4 4" stroke="currentColor" stroke-width="2"/></svg>';
  const ICO_COMPLETO = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

  // Colores por cultivo o cobertura
  const COLOR_CULTIVO = {
    'Café': '#456A3E', 'Plátano': '#c9b037', 'Banano': '#d4bf3c', 'Cacao': '#8b5a2b',
    'Aguacate': '#5f8f2f', 'Cítricos': '#e6a400', 'Caña panelera': '#9cb84a', 'Mora': '#7b2d5b',
    'Pastos y forrajes': '#b7d36b', 'Bosque / forestal': '#2f5d2a',
    'Sabana natural (herbazal)': '#d4c06a', 'Sabana natural con pastoreo': '#c2a650',
    'Humedal': '#3b82c4', 'Bosque de galería': '#1f4d1f', 'Regeneración natural': '#8bc34a',
    'Área en descanso': '#c8a96a', 'Palma de aceite': '#c06a1f', 'Arroz': '#e3d36b', 'Pancoger': '#a6a83a',
    'Agricultura campesina (patio productivo)': '#c2714f', 'Sistema agroforestal (cultivos con árboles)': '#3e7d4f',
    'Potrero con árboles dispersos': '#8fb35a',
    'Cultivos en rotación': '#cfa33a', 'Potreros en rotación': '#a5c85c'
  };
  const COLOR_TIPO = { 'Agricultura campesina': '#c2714f', 'Agroforestal': '#3e7d4f', 'Conservación': '#2f6f3a', 'Descanso': '#c8a96a', 'Transitorio': '#d9c45a',
    'Semipermanente': '#9cb84a', 'Permanente': '#5f8f2f', 'Pecuario': '#b7d36b', 'Forestal': '#2f5d2a' };
  const colorLote = (l) => COLOR_CULTIVO[l.cultivo] || COLOR_TIPO[l.tipo_cobertura] || '#6e9a4a';
  // ZARP de Cormacarena (Res. PS-GJ.1.2.6.24.1413 de 2024, tabla 8): en el Meta las zonas PPS se muestran
  // con su equivalente ZARP y los colores de Cormacarena; en Caquetá no cambia nada.
  const esMetaPredio = (p) => !!p && /^50/.test(String(p.cod_mpio || p.cod_predio || ''));
  const ZARP_DE_ZONA = { preservacion: 'Preservación', restauracion: 'Restauración para la preservación',
    recuperacion: 'Restauración para la recuperación', produccion_sostenible: 'Aprovechamiento o desarrollo sostenible',
    soberania_alimentaria: 'Desarrollo sostenible (soberanía alimentaria)' };
  const COLOR_ZARP_ZONA = { preservacion: '#538135', restauracion: '#9cc2e5', recuperacion: '#ff9900',
    produccion_sostenible: '#cc99ff', soberania_alimentaria: '#ffeb99' };
  const COLOR_ZARP = { 'Preservación': '#538135', 'Restauración para la preservación': '#9cc2e5',
    'Restauración para la recuperación': '#ff9900', 'Aprovechamiento sostenible': '#cc99ff', 'Desarrollo sostenible': '#ffeb99' };
  const codigoZona = (id) => (((S.pps && S.pps.zonas) || []).find((z) => z.id === +id) || {}).codigo;
  const colorZonaZ = (z) => (esMetaPredio(S.predio) && COLOR_ZARP_ZONA[z.codigo]) || z.color;
  const colorZona = (l) => (esMetaPredio(S.predio) && l.zona_pps_id && COLOR_ZARP_ZONA[codigoZona(l.zona_pps_id)])
    || l.zona_color || '#9e9e9e';     // finca soñada: color de la zona PPS

  const COLOR_GRUPO = { 'Hídrico': '#1e88e5', 'Vial': '#8d5524', 'Infraestructura': '#37474f', 'Otro': '#7e57c2',
    'Riesgo': '#c62828', 'Conflicto de uso': '#ef6c00' };
  const COLOR_HMP = { 'Cerca viva': '#2e7d32', 'Barrera viva': '#9e9d24', 'Aislamiento de área de conservación': '#00838f',
    'División de potreros con árboles': '#6d4c41', 'Cerca eléctrica': '#f9a825' };
  const colorElemento = (e) => COLOR_HMP[e.tipo] || COLOR_GRUPO[e.grupo] || '#7e57c2';

  // ---------- Símbolos de las cercas: arbolitos (cerca viva, división de potreros), arbustos
  // (barrera viva), estacones (cerca muerta de alambre, aislamiento) y rayos (cerca eléctrica). Se reparten a lo largo
  // de la línea cada tantos píxeles, y se vuelven a repartir al acercar o alejar el mapa.
  function simboloDe(e) {
    const t = (e.tipo || '').toLowerCase();
    if (/cerca viva|divisi[oó]n de potreros/.test(t)) return 'arbol';
    if (/barrera viva/.test(t)) return 'arbusto';
    if (/el[eé]ctrica/.test(t)) return 'rayo';
    if (/cerca muerta|alambre|cerca \/ lindero|aislamiento/.test(t)) return 'estacon';
    return null;
  }
  const SVG_SIMBOLO = {
    arbol: (sel) => ({ w: 19, h: 24, ax: 9.5, ay: 22, html: `<svg width="19" height="24" viewBox="0 0 16 20" aria-hidden="true">
      <rect x="7" y="11" width="2.4" height="8" rx="1" fill="#5d4037"/>
      <circle cx="8" cy="7.5" r="6.3" fill="#2e7d32" stroke="${sel ? AMARILLO : '#ffffff'}" stroke-width="1.4"/>
      <circle cx="6" cy="5.8" r="2" fill="#66bb6a"/></svg>` }),
    arbusto: (sel) => ({ w: 12, h: 12, ax: 6, ay: 6, html: `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.8" fill="#9e9d24" stroke="${sel ? AMARILLO : '#ffffff'}" stroke-width="1.2"/></svg>` }),
    estacon: (sel) => ({ w: 8, h: 16, ax: 4, ay: 13, html: `<svg width="8" height="16" viewBox="0 0 8 16" aria-hidden="true">
      <rect x="1.5" y="1" width="5" height="14" rx="1" fill="#6d4c41" stroke="${sel ? AMARILLO : '#ffffff'}" stroke-width="1"/>
      <rect x="1.5" y="1" width="5" height="2.5" fill="#3e2723"/></svg>` }),
    rayo: (sel) => ({ w: 12, h: 16, ax: 6, ay: 8, html: `<svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true">
      <path d="M7.5 0.8 L1.5 9 H5.5 L4.2 15.2 L10.5 6.6 H6.4 Z" fill="#fdd835" stroke="${sel ? AMARILLO : '#5d4037'}" stroke-width="1" stroke-linejoin="round"/></svg>` })
  };
  const PASO_SIMBOLO = { arbol: 34, arbusto: 18, estacon: 20, rayo: 28 };
  function pintarSimbolos() {
    if (!map || !capaSimbolos) return;
    capaSimbolos.clearLayers();
    const z = map.getZoom();
    if (z < 15) return;                       // de lejos solo se ve la línea
    let total = 0;
    const iconos = {};
    const icono = (sim, sel) => {
      const k = sim + (sel ? '1' : '0');
      if (!iconos[k]) {
        const d = SVG_SIMBOLO[sim](sel);
        iconos[k] = L.divIcon({ className: 'simbolo-cerca', html: d.html, iconSize: [d.w, d.h], iconAnchor: [d.ax, d.ay] });
      }
      return iconos[k];
    };
    lineasConSimbolo.forEach(({ geojson, sim, sel }) => {
      const g = geojson.type === 'MultiLineString' ? geojson.coordinates : (geojson.type === 'LineString' ? [geojson.coordinates] : []);
      const paso = PASO_SIMBOLO[sim];
      g.forEach((linea) => {
        const pts = linea.map(([lon, lat]) => map.project([lat, lon], z));
        let resto = paso / 2;
        for (let i = 1; i < pts.length && total < 1500; i++) {
          const a = pts[i - 1], b = pts[i];
          const largo = a.distanceTo(b);
          let d = resto;
          while (d <= largo && total < 1500) {
            const p = a.add(b.subtract(a).multiplyBy(d / largo));
            L.marker(map.unproject(p, z), { icon: icono(sim, sel), interactive: false, keyboard: false }).addTo(capaSimbolos);
            total++;
            d += paso;
          }
          resto = d - largo;
        }
      });
    });
  }

  // ---------- Selector del mapa: lo actual, la finca soñada o las dos superpuestas
  let controlEscenario = null;
  function actualizarControlEscenario() {
    if (!map) return;
    if (!controlEscenario) {
      const Ctl = L.Control.extend({
        options: { position: 'topright' },
        onAdd() {
          const div = L.DomUtil.create('div', 'control-escenario');
          div.id = 'ctlEscenario';
          L.DomEvent.disableClickPropagation(div);
          L.DomEvent.on(div, 'click', (e) => {
            const b = e.target.closest('[data-vista]');
            if (!b) return;
            S.vistaMapa = b.dataset.vista;
            dibujarSeleccion(false);
          });
          return div;
        }
      });
      controlEscenario = new Ctl();
      map.addControl(controlEscenario);
    }
    const div = $('#ctlEscenario');
    const mostrar = !!(S.pps && S.predio && S.predio.id && (S.lotesProp.length || ['finca', 'plan'].includes(S.tab)));
    div.hidden = !mostrar;
    if (!mostrar) return;
    const v = S.vistaMapa;
    const b = (k, t) => `<button type="button" data-vista="${k}" aria-pressed="${v === k}">${t}</button>`;
    const zonas = (S.pps.zonas || []).filter((z) => S.lotesProp.some((l) => +l.zona_pps_id === z.id));
    div.innerHTML = `<div class="seg">${b('actual', 'Actual')}${b('propuesto', 'Finca soñada')}${b('ambos', 'Superpuesta')}</div>` +
      (v !== 'actual' && zonas.length ? `<ul class="leyenda-zonas">${zonas.map((z) =>
        `<li><span class="punto-color" style="background:${esc(colorZonaZ(z))}"></span>${esc(z.nombre)}</li>`).join('')}
        ${v === 'ambos' ? '<li><span class="contorno-actual"></span>Lotes actuales</li>' : ''}</ul>` : '');
  }

  async function cargarMapaGeneral(ajustar) {
    try {
      const lista = await api.prediosMapa();
      S.mapaPredios = lista;
      capaGeneral.clearLayers();
      lista.forEach((p) => {
        const abrir = () => { if (S.modoGeom) return; navegar(() => abrirProductor(p.productor_id, p.id)); };
        if (p.geojson) {
          L.geoJSON(p.geojson, { style: { color: AMARILLO, weight: 1.5, fillOpacity: 0.05, dashArray: '4 3' } })
            .bindTooltip(`${esc(p.cod_predio)} · ${esc(p.nombre)}<br><small>${esc(p.productor)}</small>`, { sticky: true })
            .on('click', abrir).addTo(capaGeneral);
        } else if (p.latitud != null) {
          // Predio caracterizado (punto GPS de la visita) que aún no tiene límite
          L.circleMarker([p.latitud, p.longitud], { radius: 7, color: '#fff', weight: 2, fillColor: NARANJA, fillOpacity: 1 })
            .bindTooltip(`${esc(p.cod_predio)} · ${esc(p.nombre)}<br><small>${esc(p.productor)}</small><br><b>Pendiente de delimitar</b>`, { sticky: true })
            .on('click', abrir).addTo(capaGeneral);
        }
      });
      actualizarBotonCorregir();
      const n = lista.filter((p) => !p.geojson).length;
      const b = $('#btnPendientes');
      if (b) { b.hidden = !n; b.textContent = `📍 Pendientes de delimitar (${n})`; }
      const nd = lista.filter((p) => p.geojson).length, bd = $('#btnDelimitados');
      if (bd) { bd.hidden = !nd; bd.textContent = `🏡 Predios delimitados (${nd})`; }
      const bt = $('#btnPorTecnico');
      if (bt) bt.hidden = !(veSeguimiento() && lista.some((p) => !p.es_prueba));
      if (ajustar && capaGeneral.getLayers().length) map.fitBounds(capaGeneral.getBounds(), { padding: [20, 20] });
    } catch (e) { aviso(e.message, true); }
  }

  // ---------- Punto para la etiqueta: «polo de inaccesibilidad» (algoritmo polylabel):
  // el punto dentro del polígono más alejado de sus bordes. Para multipolígonos se usa
  // la parte más grande. Devuelve [lat, lon].
  function puntoEtiqueta(gj) {
    const g = gj && gj.type === 'Feature' ? gj.geometry : gj;
    if (!g) return null;
    const partes = g.type === 'Polygon' ? [g.coordinates] : (g.type === 'MultiPolygon' ? g.coordinates : []);
    if (!partes.length) return null;
    const areaAnillo = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return Math.abs(a / 2); };
    const poli = partes.reduce((m, p) => (areaAnillo(p[0]) > areaAnillo(m[0]) ? p : m));
    const k = Math.cos(poli[0][0][1] * Math.PI / 180);           // escala aproximada lon→metros
    const anillos = poli.map((r) => r.map((c) => [c[0] * k, c[1]]));
    const distSeg = (px, py, a, b) => {
      let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
      if (dx || dy) {
        const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
        if (t > 1) { x = b[0]; y = b[1]; } else if (t > 0) { x += dx * t; y += dy * t; }
      }
      dx = px - x; dy = py - y; return dx * dx + dy * dy;
    };
    const distancia = (x, y) => {           // positiva dentro, negativa fuera
      let dentro = false, min = Infinity;
      anillos.forEach((r) => {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const a = r[i], b = r[j];
          if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) dentro = !dentro;
          min = Math.min(min, distSeg(x, y, a, b));
        }
      });
      return (dentro ? 1 : -1) * Math.sqrt(min);
    };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    anillos[0].forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
    const tam = Math.min(x1 - x0, y1 - y0);
    if (!tam) return [anillos[0][0][1], anillos[0][0][0] / k];
    const celda = (x, y, h) => { const d = distancia(x, y); return { x, y, h, d, max: d + h * Math.SQRT2 }; };
    const precision = tam / 200;
    let cola = [];
    for (let x = x0; x < x1; x += tam) for (let y = y0; y < y1; y += tam) cola.push(celda(x + tam / 2, y + tam / 2, tam / 2));
    let mejor = celda((x0 + x1) / 2, (y0 + y1) / 2, 0);
    let n = 0;
    while (cola.length && n++ < 4000) {
      cola.sort((a, b) => b.max - a.max);
      const c = cola.shift();
      if (c.d > mejor.d) mejor = c;
      if (c.max - mejor.d <= precision) continue;
      const h = c.h / 2;
      cola.push(celda(c.x - h, c.y - h, h), celda(c.x + h, c.y - h, h), celda(c.x - h, c.y + h, h), celda(c.x + h, c.y + h, h));
    }
    return [mejor.y, mejor.x / k];
  }

  function dibujarSeleccion(ajustar) {
    pintarDeterminantes();
    pintarSuelos();
    pintarPosibilidades();
    capaPredio.clearLayers();
    capaLotes.clearLayers();
    capaElementos.clearLayers();
    lineasConSimbolo = [];
    const editandoCapa = S.modoGeom && S.modoGeom.capa;
    if (S.predio && S.predio.geojson && editandoCapa !== 'predio') {
      L.geoJSON(S.predio.geojson, { style: { color: AMARILLO, weight: 4, fillColor: AMARILLO, fillOpacity: 0.08 } })
        .bindTooltip(`Predio ${esc(S.predio.cod_predio)}`, { sticky: true })
        .addTo(capaPredio);
    } else if (S.predio && S.predio.id && S.predio.latitud != null && editandoCapa !== 'predio') {
      L.circleMarker([S.predio.latitud, S.predio.longitud], { radius: 10, color: AMARILLO, weight: 3, fillColor: NARANJA, fillOpacity: 0.9 })
        .bindTooltip(`Predio ${esc(S.predio.cod_predio)} · punto de la visita<br><b>Pendiente de delimitar</b>`, { sticky: true })
        .addTo(capaPredio);
    }
    if (S.zap && S.predio && S.zap.predio === S.predio.id && S.zap.nivel && S.zap.fuera && editandoCapa !== 'predio') {
      L.geoJSON(S.zap.fuera, { style: { color: '#e53935', weight: 1.5, dashArray: '4 3', fillColor: '#e53935', fillOpacity: 0.35 } })
        .bindTooltip(`<b>Por fuera de las veredas ZAP</b><br>${num(S.zap.ha_fuera, 2)} ha · ${num(S.zap.pct, 1)} % del predio`, { sticky: true })
        .addTo(capaPredio);
    }
    if (humVigente() && humMostrar() && editandoCapa !== 'predio') {
      L.circleMarker([S.hum.lat, S.hum.lon], { radius: 8, color: '#ffffff', weight: 2, fillColor: '#8e24aa', fillOpacity: 1 })
        .bindTooltip(`<b>Humboldt (original)</b><br>${num(S.hum.lat, 6)}, ${num(S.hum.lon, 6)}<br>${esc(textoHumLimite(S.hum))}`, { sticky: true })
        .addTo(capaPredio);
    }
    // Lotes según la vista del mapa: actual, finca soñada o las dos superpuestas
    // (en la superpuesta lo actual va solo como contorno punteado, debajo de lo propuesto)
    const vista = S.pps ? S.vistaMapa : 'actual';
    const selId = S.tab === 'plan' ? (S.accion && S.accion.lote_id) : (S.lote && S.lote.id);
    const pintarLote = (l, prop, contorno) => {
      if (!l.geojson) return;
      if (editandoCapa === 'lote' && S.lote && S.lote.id === l.id) return;
      const sel = selId === l.id;
      const abrir = () => { if (S.modoGeom) return; navegar(() => abrirLote(l.id)); };
      const estilo = contorno
        ? { color: '#ffffff', weight: 2, dashArray: '5 4', fill: false, interactive: false }
        : { color: sel ? AMARILLO : '#ffffff', weight: sel ? 3 : 1.5,
          fillColor: prop ? colorZona(l) : colorLote(l), fillOpacity: sel ? 0.7 : (prop ? 0.55 : 0.45) };
      const capa = L.geoJSON(l.geojson, { style: estilo });
      if (!contorno) capa.on('click', abrir);
      capa.addTo(capaLotes);
      if (contorno) return;
      // Etiqueta en el punto más interior del lote (no en el centro del recuadro, que en
      // lotes en forma de anillo o de «U» cae fuera, encima de otros lotes)
      const pe = puntoEtiqueta(l.geojson);
      if (pe) {
        L.tooltip({ permanent: true, direction: 'center', className: 'etq-lote' + (prop ? ' etq-prop' : ''), interactive: true })
          .setLatLng(pe).setContent(nomLote(l))
          .on('click', abrir).addTo(capaLotes);
      }
    };
    if (vista !== 'propuesto') S.lotes.forEach((l) => pintarLote(l, false, vista === 'ambos'));
    if (vista !== 'actual') S.lotesProp.forEach((l) => pintarLote(l, true, false));
    actualizarControlEscenario();
    // Las zonas van primero para quedar debajo de líneas y puntos
    const conGeo = (el) => el.areas.map((e) => Object.assign({ geometria: 'area' }, e))
      .concat(el.lineas.map((e) => Object.assign({ geometria: 'linea' }, e)))
      .concat(el.puntos.map((e) => Object.assign({ geometria: 'punto' }, e)));
    const elementos = (vista !== 'propuesto' ? conGeo(S.elementos) : [])
      .concat(vista !== 'actual' ? conGeo(S.elementosProp) : []);
    const selLinea = S.tab === 'plan' && S.accion ? S.accion.elemento_linea_id : null;
    elementos.forEach((e) => {
      if (!e.geojson) return;
      const sel = (S.elemento && S.elemento.id === e.id) || selLinea === e.id;
      if (editandoCapa === 'elemento' && S.elemento && S.elemento.id === e.id) return;
      const color = colorElemento(e);
      const prop = e.escenario === 'propuesto';
      // Propuestas: trazo grueso con borde blanco para distinguirlas de lo de hoy
      if (prop && e.geometria === 'linea') {
        L.geoJSON(e.geojson, { style: { color: '#ffffff', weight: sel ? 10 : 8, opacity: 0.9 }, interactive: false }).addTo(capaElementos);
      }
      // Cercas: línea delgada con arbolitos (vivas), estacones (muertas, de alambre) o rayos (eléctrica)
      const sim = e.geometria === 'linea' ? simboloDe(e) : null;
      if (sim) lineasConSimbolo.push({ geojson: e.geojson, sim, sel });
      const estilo = e.geometria === 'area'
        ? { color: sel ? AMARILLO : color, weight: sel ? 4 : 2, dashArray: '6 4', fillColor: color, fillOpacity: sel ? 0.35 : 0.25 }
        : sim
        ? { color: sel ? AMARILLO : (sim === 'estacon' ? '#4e342e' : sim === 'rayo' ? '#f9a825' : '#2e7d32'), weight: sel ? 4 : (sim === 'rayo' ? 3 : 2.5), dashArray: sim === 'rayo' ? '6 3' : null }
        : { color: sel ? AMARILLO : color, weight: sel ? 6 : (prop ? 4.5 : 3.5),
          dashArray: prop ? '10 6' : (e.grupo === 'Vial' ? '8 5' : (e.permanencia === 'Intermitente' ? '3 5' : null)) };
      const capa = L.geoJSON(e.geojson, {
        style: estilo,
        pointToLayer: (f, ll) => L.circleMarker(ll, { radius: sel ? 9 : 7, color: sel ? AMARILLO : (prop ? '#1d2a1d' : '#fff'),
          weight: 2, fillColor: color, fillOpacity: 1 })
      })
        .bindTooltip(`${prop ? 'Propuesto: ' : ''}${esc(e.tipo)}${e.nombre ? ' · ' + esc(e.nombre) : ''}`, { sticky: true })
        .on('click', (ev) => { if (S.modoGeom) return; L.DomEvent.stop(ev); navegar(() => abrirElemento(e.geometria, e.id)); });
      capa.addTo(capaElementos);
    });
    pintarSimbolos();
    if (ajustar) {
      if (S.predio && sinLimite(S.predio) && S.predio.latitud != null) map.setView([S.predio.latitud, S.predio.longitud], 17);
      else if (capaPredio.getLayers().length) map.fitBounds(capaPredio.getBounds(), { padding: [30, 30], maxZoom: 18 });
      else if (capaLotes.getLayers().length) map.fitBounds(capaLotes.getBounds(), { padding: [30, 30], maxZoom: 18 });
      else if (S.predio && S.predio.latitud) map.setView([S.predio.latitud, S.predio.longitud], 16);
    }
  }

  // ---------- Barra flotante de edición geométrica
  // ======================================================================
  //  MEDIDA EN VIVO: área (ha) y perímetro mientras se dibuja o se edita una forma.
  //  Se muestra arriba, en el centro del mapa, sin tapar la barra de botones.
  // ======================================================================
  const MV = { capa: null, mover: null };
  function chipMedida() {
    let c = document.getElementById('chipMedidaVivo');
    if (!c) {
      c = document.createElement('div');
      c.id = 'chipMedidaVivo'; c.className = 'chip-medida-vivo'; c.hidden = true;
      c.setAttribute('aria-live', 'polite');
      map.getContainer().appendChild(c);
    }
    return c;
  }
  function textoMedidaVivo(lls, cerrado) {
    const pts = lls.filter(Boolean);
    if (!window.SIP_GEO) return '';
    if (cerrado) {
      if (pts.length < 3) return `Marque al menos 3 puntos para ver el área (${pts.length} de 3)`;
      const per = pts.reduce((t, p, i) => t + distancia(p, pts[(i + 1) % pts.length]), 0);
      return `Área: <b>${num(areaGeodesica(pts) / 10000, 4)} ha</b> · Perímetro: ${fmtLong(per)}`;
    }
    if (pts.length < 2) return 'Marque el siguiente punto para ver la longitud';
    const lon = pts.slice(1).reduce((t, p, i) => t + distancia(pts[i], p), 0);
    return `Longitud: <b>${fmtLong(lon)}</b>`;
  }
  function pintarMedidaVivo(html) {
    const c = chipMedida();
    if (!html) { c.hidden = true; return; }
    c.innerHTML = html; c.hidden = false;
  }
  function iniciarMedidaVivo(e) {
    if (!['Polygon', 'Line'].includes(e.shape)) return;
    const cerrado = e.shape === 'Polygon';
    const capa = e.workingLayer;
    const herr = cerrado ? map.pm.Draw.Polygon : map.pm.Draw.Line;
    const actualizar = () => {
      const lls = (capa && capa.getLatLngs ? capa.getLatLngs() : []).slice();
      const hint = herr && herr._hintMarker && herr._hintMarker.getLatLng && herr._hintMarker.getLatLng();
      if (hint && lls.length) lls.push(hint);
      pintarMedidaVivo(textoMedidaVivo(lls, cerrado));
    };
    ocultarMedidaVivo();
    MV.mover = actualizar;
    map.on('mousemove', actualizar);
    if (capa) capa.on('pm:vertexadded', actualizar);
    MV.capa = capa;
    pintarMedidaVivo(textoMedidaVivo([], cerrado));
  }
  // Mientras se arrastran vértices de una forma ya guardada
  function seguirEdicionVivo(capa) {
    const actualizar = () => {
      const geo = capa.toGeoJSON().geometry;
      if (!geo || !/Polygon/.test(geo.type)) { pintarMedidaVivo(''); return; }
      const ha = window.SIP_GEO ? window.SIP_GEO.areaHa(geo) : null;
      const anillo = (geo.type === 'Polygon' ? geo.coordinates[0] : geo.coordinates[0][0]).map((c) => L.latLng(c[1], c[0]));
      const per = anillo.slice(1).reduce((t, p, i) => t + distancia(anillo[i], p), 0);
      pintarMedidaVivo(ha == null ? '' : `Área: <b>${num(ha, 4)} ha</b> · Perímetro: ${fmtLong(per)}`);
    };
    capa.on('pm:markerdrag pm:edit pm:layerreset pm:vertexadded pm:vertexremoved', actualizar);
    actualizar();
  }
  function ocultarMedidaVivo() {
    if (MV.mover) map.off('mousemove', MV.mover);
    MV.mover = null; MV.capa = null;
    pintarMedidaVivo('');
  }

  function barra(texto, botones) {
    const b = $('#mapaBarra');
    b.innerHTML = `<p>${texto}</p>`;
    botones.forEach(([etq, fn, clase]) => {
      const btn = document.createElement('button');
      btn.className = 'btn btn-peq ' + (clase || 'btn-borde');
      btn.textContent = etq;
      btn.addEventListener('click', fn);
      b.appendChild(btn);
    });
    b.hidden = false;
    if (CM.activo) { CM.hoja = false; actualizarCampo(); }
  }
  function cerrarBarra() { $('#mapaBarra').hidden = true; if (CM.activo) setTimeout(actualizarCampo, 0); }

  function dibujarPendientes() {
    const est = { color: AMARILLO, weight: 3, dashArray: '6 4' };
    if (S.geomLoteNueva) L.geoJSON(S.geomLoteNueva, { style: est }).addTo(capaEdicion);
    if (S.geomElementoNueva) {
      L.geoJSON(S.geomElementoNueva, { style: est,
        pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 8, color: AMARILLO, weight: 3, fillOpacity: .3 }) }).addTo(capaEdicion);
    }
  }

  function cancelarGeometria() {
    if (S.modoGeom && S.modoGeom.tipo === 'medir') detenerMedida();
    if (map.pm) {
      map.pm.disableDraw();
      capaEdicion.eachLayer((l) => l.pm && l.pm.disable());
    }
    capaEdicion.clearLayers();
    ocultarMedidaVivo();
    S.modoGeom = null;
    cerrarBarra();
    dibujarSeleccion(false);
    dibujarPendientes();
  }

  function dibujar(tipo) {
    if (!map.pm) return aviso('La herramienta de dibujo no está disponible.', true);
    cancelarGeometria();
    borrarMedida();
    S.modoGeom = { tipo, accion: 'dibujar' };
    const estilo = {
      templineStyle: { color: AMARILLO }, hintlineStyle: { color: AMARILLO, dashArray: [5, 5] },
      pathOptions: { color: AMARILLO, weight: 3, fillOpacity: 0.15 }
    };
    if (tipo === 'elemento-linea' || tipo === 'elemento-linea-prop') {
      barra(tipo === 'elemento-linea-prop'
        ? 'Marque la <b>línea propuesta</b> (cerca viva, cerca eléctrica, barrera viva, aislamiento, división de potreros). Termine con clic en el último punto.'
        : 'Marque los puntos de la <b>línea</b> (vía, río, quebrada, cerca muerta o eléctrica…). Termine con clic en el último punto. ' +
        'Lo que quede fuera del predio se recorta.', [
        ['Terminar', () => { try { map.pm.Draw.Line._finishShape(); } catch (e) { /* nada */ } }, 'btn-primario'],
        ['↶ Deshacer', () => { try { map.pm.Draw.Line._removeLastVertex(); } catch (e) { /* nada */ } }],
        ['Cancelar', cancelarGeometria]]);
      map.pm.enableDraw('Line', estilo);
    } else if (tipo === 'elemento-area') {
      barra('Dibuje la <b>zona</b> (pendiente fuerte, área que se inunda, deslizamiento, conflicto de uso…). ' +
        'Puede pasar por encima de los lotes; lo que quede fuera del predio se recorta. Termine haciendo clic en el primer punto.', [
        ['Terminar', () => { try { map.pm.Draw.Polygon._finishShape(); } catch (e) { /* nada */ } }, 'btn-primario'],
        ['↶ Deshacer', () => { try { map.pm.Draw.Polygon._removeLastVertex(); } catch (e) { /* nada */ } }],
        ['Cancelar', cancelarGeometria]]);
      map.pm.enableDraw('Polygon', estilo);
    } else if (tipo === 'elemento-punto' || tipo === 'elemento-punto-prop') {
      barra(tipo === 'elemento-punto-prop'
        ? 'Haga clic en el sitio del <b>punto propuesto</b> (reservorio, vivero, colmenas…), dentro del predio.'
        : 'Haga clic en el sitio del <b>punto</b> (nacimiento, captación, vivienda…), dentro del predio.',
        [['Cancelar', cancelarGeometria]]);
      map.pm.enableDraw('CircleMarker', { pathOptions: { color: AMARILLO, radius: 8 } });
    } else {
      barra(tipo === 'predio'
        ? 'Marque los vértices del <b>límite del predio</b>. Termine haciendo clic en el primer punto.'
        : (tipo === 'lote-prop'
          ? 'Dibuje una zona de la <b>finca soñada</b> dentro del predio. Puede pasar por encima de los lotes actuales; ' +
            'solo se recorta contra los otros lotes propuestos. Termine haciendo clic en el primer punto.'
          : 'Dibuje el lote <b>dentro del predio</b>. Termine haciendo clic en el primer punto.'),
      [['Terminar', () => { try { map.pm.Draw.Polygon._finishShape(); } catch (e) { /* nada */ } }, 'btn-primario'],
        ['↶ Deshacer', () => { try { map.pm.Draw.Polygon._removeLastVertex(); } catch (e) { /* nada */ } }],
        ['Cancelar', cancelarGeometria]]);
      map.pm.enableDraw('Polygon', estilo);
    }
    if (tipo === 'predio' && S.predio && S.predio.latitud != null) map.setView([S.predio.latitud, S.predio.longitud], Math.max(map.getZoom(), 17));
    else if (tipo !== 'predio' && capaPredio.getLayers().length) map.fitBounds(capaPredio.getBounds(), { padding: [30, 30] });
  }

  async function alTerminarDibujo(e) {
    const modo = S.modoGeom;
    const geo = e.layer.toGeoJSON().geometry;
    map.removeLayer(e.layer);
    S.modoGeom = null;
    cerrarBarra();
    if (map.pm) map.pm.disableDraw();
    if (!modo) return;
    if (modo.tipo === 'predio') {
      await guardarForma('predio', geo);
    } else if (modo.tipo === 'lote-existente') {
      await guardarForma('lote', geo);
    } else if (/^elemento-(linea|punto|area)/.test(modo.tipo)) {
      prepararElementoNuevo(modo.tipo.split('-')[1], geo,
        modo.tipo.endsWith('-prop') ? 'propuesto' : 'actual');
    } else {
      prepararLoteNuevo(geo, modo.tipo === 'lote-prop' ? 'propuesto' : 'actual');
    }
  }

  function prepararLoteNuevo(geo, escenario) {
    S.geomLoteNueva = geo;
    S.geomElementoNueva = null;
    capaEdicion.clearLayers();
    dibujarPendientes();
    const prop = escenario === 'propuesto';
    S.lote = { predio_id: S.predio.id, escenario: prop ? 'propuesto' : 'actual' };
    S.editando = 'lote';
    S.tab = prop ? 'finca' : 'lotes';
    render();
    aviso(prop ? 'Zona dibujada. Elija la zona PPS y el uso propuesto, y pulse Guardar.'
      : 'Polígono listo. Complete los datos del lote y pulse Guardar.');
  }

  function prepararElementoNuevo(geometria, geo, escenario) {
    S.geomElementoNueva = geo;
    S.geomLoteNueva = null;
    capaEdicion.clearLayers();
    dibujarPendientes();
    const prop = escenario === 'propuesto';
    S.elemento = { predio_id: S.predio.id, geometria, escenario: prop ? 'propuesto' : 'actual' };
    if (geometria === 'linea') S.elemento.longitud_m = window.SIP_GEO ? window.SIP_GEO.longitudM(geo) : null;
    else if (geometria === 'area') S.elemento.area_ha = window.SIP_GEO ? Math.round(window.SIP_GEO.areaHa(geo) * 10000) / 10000 : null;
    else { S.elemento.latitud = geo.coordinates[1]; S.elemento.longitud = geo.coordinates[0]; }
    S.editando = 'elemento';
    S.tab = prop ? 'finca' : 'elementos';
    render();
    aviso({ linea: 'Línea lista', punto: 'Punto listo', area: 'Zona lista' }[geometria] + '. Elija el tipo y pulse Guardar.');
  }

  function registroDe(tipo) {
    return tipo === 'predio' ? S.predio : (tipo === 'lote' ? S.lote : S.elemento);
  }

  // Limpia la forma antes de editarla: vértices repetidos (o a menos de ~10 cm) y astillas
  // (partes sueltas de menos de 50 m² o huecos de menos de 1 m²) hacen que el editor vea un «cruce» y devuelva cada vértice que se mueve.
  function limpiarParaEditar(g) {
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return { g, cambios: 0 };
    let cambios = 0;
    const cerca = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
    const anillo = (r) => {
      const out = [];
      r.forEach((c) => { if (!out.length || !cerca(out[out.length - 1], c)) out.push(c); else cambios++; });
      if (out.length > 1 && cerca(out[0], out[out.length - 1])) out[out.length - 1] = out[0];
      else if (out.length) { out.push(out[0]); }
      return out;
    };
    const m2 = (r) => {   // área aproximada del anillo en m² (suficiente para reconocer astillas)
      const k = 111320, lat = (r[0][1] * Math.PI) / 180;
      let s = 0;
      for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      return Math.abs(s / 2) * k * k * Math.cos(lat);
    };
    const poli = (rings) => rings.map(anillo).filter((r, i) => {
      const ok = r.length >= 4 && m2(r) >= 1;
      if (!ok) cambios++;
      return ok;
    });
    let partes = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(poli).filter((pp) => pp.length);
    if (!partes.length) return { g, cambios: 0 };
    if (partes.length > 1) {   // astillas sueltas: se deja siempre la parte más grande
      const mayor = Math.max(...partes.map((pp) => m2(pp[0])));
      const antes = partes.length;
      partes = partes.filter((pp) => m2(pp[0]) >= 50 || m2(pp[0]) === mayor);
      cambios += antes - partes.length;
    }
    const ng = partes.length === 1 ? { type: 'Polygon', coordinates: partes[0] } : { type: 'MultiPolygon', coordinates: partes };
    return { g: ng, cambios };
  }

  function editarForma(tipo) {
    if (!map.pm) return;
    const reg = registroDe(tipo);
    if (!reg || !reg.geojson) return;
    const limpia = limpiarParaEditar(reg.geojson);
    cancelarGeometria();
    borrarMedida();
    S.modoGeom = { tipo, accion: 'editar', capa: tipo };
    dibujarSeleccion(false);
    const capa = L.geoJSON(limpia.g, {
      style: { color: AMARILLO, weight: 3, fillOpacity: 0.15 },
      pointToLayer: (f, ll) => L.marker(ll, { draggable: true })
    }).addTo(capaEdicion);
    let conCruce = false;
    capa.eachLayer((l) => {
      if (l instanceof L.Marker) return;
      l.pm.enable({ allowSelfIntersection: false, snappable: true });
      // Si la forma ya trae un cruce, el editor devolvería todo lo que se mueva: se permite
      // editar y se avisa para que el técnico lo corrija.
      if (l.pm.hasSelfIntersection && l.pm.hasSelfIntersection()) {
        conCruce = true;
        l.pm.disable();
        l.pm.enable({ allowSelfIntersection: true, snappable: true });
      }
      seguirEdicionVivo(l);
    });
    if (conCruce) aviso('Esta forma tiene bordes que se cruzan. Mueva los vértices para deshacer el cruce antes de guardar.', 'alerta');
    else if (limpia.cambios) aviso('Se quitaron vértices repetidos o astillas que impedían editar la forma. Al guardar queda corregida.');
    if (reg.geojson.type === 'Point') map.setView(capa.getLayers()[0].getLatLng(), Math.max(map.getZoom(), 17));
    else map.fitBounds(capa.getBounds(), { padding: [30, 30], maxZoom: 18 });
    barra(reg.geojson.type === 'Point' ? 'Arrastre el punto al sitio correcto.' : 'Arrastre los vértices para ajustar la forma.', [
      ['Guardar forma', async () => {
        const geo = capa.toGeoJSON().features[0].geometry;
        await guardarForma(tipo, geo);
      }, 'btn-primario'],
      ['Cancelar', cancelarGeometria]
    ]);
  }

  // Si la forma de un lote se monta sobre otros lotes, pregunta si se recortan esos lotes
  // (el lote nuevo queda completo) o si el lote nuevo se ajusta al espacio libre.
  async function resolverSolapes(geom, excluirId) {
    if (!geom || !S.predio || !S.predio.id) return;
    const escenario = S.lote && S.lote.escenario === 'propuesto' ? 'propuesto' : 'actual';
    const bajo = await api.lotesBajo(S.predio.id, geom, excluirId, escenario);
    if (!bajo || !bajo.length) return;
    const lista = bajo.map((l) => `• ${l.cod_lote} (${l.cultivo || 'sin cultivo'}): ${num(l.area_solape_ha, 4)} ha encima`).join('\n');
    const recortar = confirm(`El lote se monta sobre:\n${lista}\n\n` +
      `¿Desea RECORTAR ${bajo.length === 1 ? 'ese lote' : 'esos lotes'} para darle espacio?\n\n` +
      `• Aceptar: se recortan y este lote queda completo, tal como lo dibujó.\n` +
      `• Cancelar: este lote se ajusta solo al espacio libre.`);
    if (!recortar) return;
    await api.abrirEspacio(S.predio.id, geom, bajo.map((l) => l.id), escenario);
    aviso(`Se recortó ${bajo.map((l) => l.cod_lote).join(', ')} para darle espacio al lote.`);
  }

  async function guardarForma(tipo, geo) {
    try {
      if (tipo === 'predio') {
        await api.guardarPredio({ id: S.predio.id }, geo);
        cancelarGeometria();
        await recargarPredio(S.predio.id);
        listo(`Límite del predio guardado. Área SIG: ${num(S.predio.area_sig_ha, 2)} ha`);
        avisoArea(S.predio, 'Predio ' + S.predio.cod_predio);
        cargarZap(S.predio.id, true);
        if (pideMotivoDif(S.predio) && !S.predio.dif_area_motivo) {
          S.editando = 'difarea'; render();
          aviso('El área dibujada no coincide con la declarada: explique el motivo en «Límite del predio».', 'alerta');
        }
      } else if (tipo === 'lote') {
        await resolverSolapes(geo, S.lote.id);
        await api.guardarLote({ id: S.lote.id }, geo);
        cancelarGeometria();
        await recargarLotes(S.lote.id);
        listo(`Forma del lote guardada. Área SIG: ${num(S.lote.area_sig_ha, 2)} ha`);
      } else {
        await api.guardarElemento(S.elemento.geometria, { id: S.elemento.id }, geo);
        cancelarGeometria();
        await recargarElementos(S.elemento.geometria, S.elemento.id);
        listo('Ubicación del elemento guardada.');
      }
      cargarMapaGeneral(false);
    } catch (e) {
      aviso(e.message, true);
    }
  }

  // ======================================================================
  //  MEDICIÓN (no guarda nada)
  // ======================================================================
  const M = { modo: null, puntos: [], cursor: null };

  // Coordenada plana Origen Nacional (EPSG:9377) de un registro con latitud/longitud
  function en9377(r, i) {
    const c = r && window.SIP_GEO ? window.SIP_GEO.a9377(r.longitud, r.latitud) : null;
    return c ? c[i] : null;
  }
  // Medidas planas en Origen Nacional (9377), como las calcula la base de datos
  function distancia(a, b) {
    const d = window.SIP_GEO && window.SIP_GEO.dist9377([a.lng, a.lat], [b.lng, b.lat]);
    return d != null ? d : map.distance(a, b);
  }
  function areaGeodesica(lls) {
    const a9 = window.SIP_GEO && window.SIP_GEO.areaAnillo9377(lls.map((p) => [p.lng, p.lat]));
    if (a9 != null) return a9;
    const R = 6378137, d = Math.PI / 180;
    let a = 0;
    for (let i = 0; i < lls.length; i++) {
      const p1 = lls[i], p2 = lls[(i + 1) % lls.length];
      a += (p2.lng - p1.lng) * d * (2 + Math.sin(p1.lat * d) + Math.sin(p2.lat * d));
    }
    return Math.abs(a * R * R / 2);
  }
  const fmtLong = (m) => m >= 1000 ? `${num(m / 1000, 3)} km` : `${num(m, 1)} m`;
  const fmtArea = (m2) => `${num(m2, 0)} m² · ${num(m2 / 10000, 4)} ha`;

  function medir(modo) {
    if (S.modoGeom && S.modoGeom.tipo !== 'medir') {
      if (!confirm('Hay un dibujo en curso. ¿Desea cancelarlo para medir?')) return;
    }
    cancelarGeometria();
    borrarMedida();
    S.modoGeom = { tipo: 'medir' };
    M.modo = modo; M.puntos = []; M.cursor = null;
    map.doubleClickZoom.disable();
    map.getContainer().classList.add('midiendo');
    map.on('click', clicMedida);
    map.on('mousemove', moverMedida);
    map.on('dblclick', terminarMedida);
    barra(`<b>${modo === 'linea' ? 'Medir distancia' : 'Medir área'}</b> · haga clic en el mapa para marcar puntos; ` +
      'doble clic o “Terminar” para cerrar. Medidas en Origen Nacional (EPSG:9377).<br><span id="medidaTxt" class="medida-txt">—</span>', [
      ['Deshacer punto', () => { M.puntos.pop(); pintarMedida(); }],
      ['Terminar', terminarMedida, 'btn-primario'],
      ['Borrar', () => { cancelarGeometria(); borrarMedida(); }]
    ]);
  }

  function clicMedida(e) {
    const ult = M.puntos[M.puntos.length - 1];
    if (ult && map.latLngToContainerPoint(ult).distanceTo(e.containerPoint) < 4) return;   // doble clic
    M.puntos.push(e.latlng);
    pintarMedida();
  }
  function moverMedida(e) { M.cursor = e.latlng; if (M.puntos.length) pintarMedida(); }

  function textoMedida(pts) {
    if (M.modo === 'linea') {
      let total = 0;
      for (let i = 1; i < pts.length; i++) total += distancia(pts[i - 1], pts[i]);
      const tramo = pts.length > 1 ? distancia(pts[pts.length - 2], pts[pts.length - 1]) : 0;
      return `Distancia: <b>${fmtLong(total)}</b>${pts.length > 2 ? ` · último tramo ${fmtLong(tramo)}` : ''} · ${pts.length} puntos`;
    }
    let per = 0;
    for (let i = 0; i < pts.length; i++) per += distancia(pts[i], pts[(i + 1) % pts.length]);
    return pts.length < 3 ? 'Marque al menos tres puntos.'
      : `Área: <b>${fmtArea(areaGeodesica(pts))}</b> · Perímetro: ${fmtLong(per)}`;
  }

  function pintarMedida(final) {
    capaMedida.clearLayers();
    const pts = M.puntos.slice();
    if (!final && M.cursor && pts.length) pts.push(M.cursor);
    const est = { pane: 'medida', interactive: false, color: '#ff2d55', weight: 3, dashArray: final ? null : '6 4', fillColor: '#ff2d55', fillOpacity: .15 };
    if (pts.length > 1) {
      if (M.modo === 'area' && pts.length > 2) L.polygon(pts, est).addTo(capaMedida);
      else L.polyline(pts, est).addTo(capaMedida);
    }
    M.puntos.forEach((p) => L.circleMarker(p, { pane: 'medida', radius: 4, color: '#fff', weight: 2, fillColor: '#ff2d55', fillOpacity: 1, interactive: false }).addTo(capaMedida));
    if (M.modo === 'linea') {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        L.tooltip({ permanent: true, direction: 'center', className: 'etq-medida', interactive: false })
          .setLatLng([(a.lat + b.lat) / 2, (a.lng + b.lng) / 2]).setContent(fmtLong(distancia(a, b))).addTo(capaMedida);
      }
    }
    const t = $('#medidaTxt');
    if (t) t.innerHTML = pts.length ? textoMedida(pts) : '—';
    pintarMedidaVivo(pts.length ? textoMedidaVivo(pts, M.modo === 'area') : textoMedidaVivo([], M.modo === 'area'));
    return pts;
  }

  function detenerMedida() {
    map.off('click', clicMedida);
    map.off('mousemove', moverMedida);
    map.off('dblclick', terminarMedida);
    map.doubleClickZoom.enable();
    map.getContainer().classList.remove('midiendo');
  }

  function terminarMedida() {
    detenerMedida();
    S.modoGeom = null;
    const pts = pintarMedida(true);
    const modo = M.modo;
    barra(`<b>Medición</b> (no se guarda): ${pts.length > 1 ? textoMedida(pts) : 'sin puntos'}`, [
      ['Nueva medición', () => medir(modo), 'btn-primario'],
      ['Borrar', () => { borrarMedida(); cerrarBarra(); }]
    ]);
  }

  function borrarMedida() { capaMedida.clearLayers(); M.puntos = []; M.cursor = null; ocultarMedidaVivo(); }

  // ======================================================================
  //  ARCHIVOS LOCALES (capas de referencia; no se guardan)
  // ======================================================================
  const TM_MAGNA = (lon0) => `+proj=tmerc +lat_0=4.596200416666666 +lon_0=${lon0} +k=1 +x_0=1000000 +y_0=1000000 ` +
    '+ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
  const SRC_COLOMBIA = {
    9377: ['MAGNA-SIRGAS Origen Nacional', '+proj=tmerc +lat_0=4 +lon_0=-73 +k=0.9992 +x_0=5000000 +y_0=2000000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'],
    3114: ['MAGNA Colombia Oeste Oeste', TM_MAGNA(-80.0775079166667)],
    3115: ['MAGNA Colombia Oeste', TM_MAGNA(-77.0775079166667)],
    3116: ['MAGNA Colombia Bogotá', TM_MAGNA(-74.0775079166667)],
    3117: ['MAGNA Colombia Este Central', TM_MAGNA(-71.0775079166667)],
    3118: ['MAGNA Colombia Este', TM_MAGNA(-68.0775079166667)]
  };
  function definirSRC() {
    if (!window.proj4) return;
    Object.entries(SRC_COLOMBIA).forEach(([cod, [, def]]) => window.proj4.defs('EPSG:' + cod, def));
    window.proj4.defs('EPSG:4686', '+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +no_defs');
  }

  // ======================================================================
  //  IR A COORDENADAS: el usuario escribe una coordenada (grados decimales,
  //  grados-minutos-segundos o planas MAGNA) y el mapa la ubica y dice en qué
  //  departamento, municipio, vereda, predio y lote queda. Todo se calcula en el
  //  navegador con las capas de referencia; no se guarda nada.
  // ======================================================================
  const XY = { capa: null, limites: {}, sistema: 'auto' };

  function abrirCoordenadas() {
    if (S.modoGeom) { aviso('Termine primero el dibujo o la medición en curso.', 'alerta'); return; }
    const ops = [['auto', 'Detectar automáticamente'], ['geo', 'Geográficas (grados)']]
      .concat(Object.entries(SRC_COLOMBIA).map(([c, [n]]) => [c, `${n} (EPSG:${c})`]));
    barra(`<b>Ir a coordenadas</b> · escriba latitud y longitud o Este y Norte.<br>
      <span class="xy-form"><select id="xySistema" aria-label="Sistema de coordenadas">${ops.map(([v, t]) =>
        `<option value="${v}"${v === XY.sistema ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <input id="xyTexto" type="text" inputmode="text" autocomplete="off" aria-label="Coordenadas"
        placeholder="Ej.: 1.5398, -75.3343 · 1°32'23&quot; N 75°20'04&quot; O · 4876543 1912345"></span>
      <span id="xyMsg" class="xy-msg"></span>`, [
      ['Ubicar', ubicarCoordenadas, 'btn-primario'],
      ['Borrar marca', () => { if (XY.capa) XY.capa.clearLayers(); $('#xyMsg').textContent = ''; }],
      ['Cerrar', cerrarBarra]
    ]);
    const t = $('#xyTexto');
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ubicarCoordenadas(); } });
    $('#xySistema').addEventListener('change', (e) => { XY.sistema = e.target.value; });
    setTimeout(() => t.focus(), 50);
  }

  // Número escrito a la colombiana o a la inglesa: 4.876.543,21 · 4876543.21 · 1,5398
  function numeroXY(t) {
    t = String(t).trim();
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else t = t.replace(',', '.');
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  }

  // Separa el texto en dos coordenadas. Devuelve [{v, hem}] con hem = N/S/E/O o ''.
  function leerCoordenadas(texto) {
    let s = String(texto || '').toUpperCase().replace(/[º˚]/g, '°').replace(/[’′´`]/g, "'")
      .replace(/[″“”]|''/g, '"').replace(/\bW\b|(?<=[\d°'"\s])W/g, 'O').trim();
    if (!s) return null;
    // Grados, minutos y segundos
    if (/[°'"]/.test(s) || /\d\s*[NSEO]\b/.test(s) && /\d+\s+\d+/.test(s)) {
      const re = /([NSEO])?\s*(-?\d+(?:[.,]\d+)?)\s*[°\s]\s*(?:(\d+(?:[.,]\d+)?)\s*['\s]\s*)?(?:(\d+(?:[.,]\d+)?)\s*"?\s*)?([NSEO])?/g;
      const out = []; let m;
      while ((m = re.exec(s)) && out.length < 2) {
        if (m[0].trim() === '') { re.lastIndex++; continue; }
        const g = numeroXY(m[2]), mi = m[3] ? numeroXY(m[3]) : 0, se = m[4] ? numeroXY(m[4]) : 0;
        if ([g, mi, se].some(Number.isNaN) || mi >= 60 || se >= 60) return null;
        const v = Math.sign(g || 1) * (Math.abs(g) + mi / 60 + se / 3600);
        out.push({ v, hem: m[1] || m[5] || '' });
      }
      return out.length === 2 ? out : null;
    }
    // Números sueltos, con letras de hemisferio opcionales
    s = s.replace(/([NSEO])/g, ' $1 ').replace(/;/g, ' ').replace(/,\s+/g, ' ').trim();
    let partes = s.split(/\s+/);
    if (partes.length === 1 && partes[0].split(',').length === 2) partes = partes[0].split(',');
    const out = []; let pend = '';
    for (const p of partes) {
      if (/^[NSEO]$/.test(p)) { if (out.length && !out[out.length - 1].hem && !pend) out[out.length - 1].hem = p; else pend = p; continue; }
      const v = numeroXY(p);
      if (Number.isNaN(v)) return null;
      out.push({ v, hem: pend }); pend = '';
    }
    return out.length === 2 ? out : null;
  }

  // Convierte lo escrito a [lat, lon]. Devuelve { lat, lon, nota } o lanza un error claro.
  function interpretarCoordenadas(texto, sistema) {
    const c = leerCoordenadas(texto);
    if (!c) throw new Error('No entendí las coordenadas. Escriba dos valores, por ejemplo 1.5398, -75.3343.');
    const grandes = Math.abs(c[0].v) > 1000 || Math.abs(c[1].v) > 1000;
    let sis = sistema;
    if (sis === 'auto') sis = !grandes ? 'geo' : (Math.max(c[0].v, c[1].v) > 3000000 ? '9377' : null);
    if (!sis) throw new Error('Son coordenadas planas MAGNA por zonas. Elija el sistema en la lista (por ejemplo Bogotá, EPSG:3116).');
    const notas = [];
    if (sis === 'geo') {
      if (grandes) throw new Error('Esos valores parecen coordenadas planas. Elija el sistema en la lista.');
      let lat, lon;
      const esLon = (x) => x.hem === 'E' || x.hem === 'O', esLat = (x) => x.hem === 'N' || x.hem === 'S';
      if (esLon(c[0]) || esLat(c[1])) { lon = c[0]; lat = c[1]; }
      else if (esLat(c[0]) || esLon(c[1])) { lat = c[0]; lon = c[1]; }
      else if (Math.abs(c[0].v) > 20 && Math.abs(c[1].v) <= 20) { lon = c[0]; lat = c[1]; notas.push('Se tomó el primer valor como longitud.'); }
      else { lat = c[0]; lon = c[1]; }
      let la = lat.v, lo = lon.v;
      if (lat.hem === 'S') la = -Math.abs(la);
      if (lon.hem === 'O') lo = -Math.abs(lo);
      if (lon.hem === 'E') lo = Math.abs(lo);
      if (!lon.hem && lo > 60 && lo < 85) { lo = -lo; notas.push('La longitud se tomó al oeste (negativa).'); }
      if (Math.abs(la) > 90 || Math.abs(lo) > 180) throw new Error('Latitud o longitud fuera de rango.');
      return { lat: la, lon: lo, nota: notas.join(' ') };
    }
    if (!window.proj4) throw new Error('No se pudo cargar la librería de reproyección. Revise la conexión.');
    definirSRC();
    let este = c[0].v, norte = c[1].v;
    if (sis === '9377' && este < norte && norte > 3000000) { [este, norte] = [norte, este]; notas.push('Se invirtió el orden: el primer valor parecía el Norte.'); }
    const [lon, lat] = window.proj4('EPSG:' + sis, 'EPSG:4326').forward([este, norte]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('No se pudo convertir la coordenada.');
    return { lat, lon, nota: notas.join(' '), sistema: sis };
  }

  // Punto en polígono (GeoJSON Polygon o MultiPolygon, con huecos)
  function puntoEnGeom(lon, lat, g) {
    if (!g) return false;
    if (g.type === 'Feature') g = g.geometry;
    if (g.type === 'FeatureCollection') return g.features.some((f) => puntoEnGeom(lon, lat, f));
    const dentroAnillo = (r) => {
      let d = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) d = !d;
      }
      return d;
    };
    const poli = (p) => dentroAnillo(p[0]) && !p.slice(1).some(dentroAnillo);
    if (g.type === 'Polygon') return poli(g.coordinates);
    if (g.type === 'MultiPolygon') return g.coordinates.some(poli);
    return false;
  }

  async function limitesXY(cfg) {
    if (!XY.limites[cfg.archivo]) {
      XY.limites[cfg.archivo] = fetch(cfg.archivo).then((r) => { if (!r.ok) throw new Error(); return r.json(); })
        .catch((e) => { delete XY.limites[cfg.archivo]; throw e; });
    }
    return XY.limites[cfg.archivo];
  }

  // Busca en qué sitio cae el punto: municipio, veredas, predio y lote
  async function sitioDe(lat, lon) {
    const r = { dpto: '', mpio: '', veredas: [], predio: null, cercano: null, lotes: [], sinCapas: false };
    const refs = (C.CAPAS_REFERENCIA || []).filter((c) => c.tipo === 'municipio' || c.tipo === 'vereda');
    for (const cfg of refs) {
      let gj;
      try { gj = await limitesXY(cfg); } catch (e) { r.sinCapas = true; continue; }
      const f = gj.features.find((x) => puntoEnGeom(lon, lat, x.geometry));
      if (!f) continue;
      const pr = f.properties || {};
      if (cfg.tipo === 'municipio') { r.mpio = pr.nombre || ''; r.dpto = NOMBRE_DPTO[cfg.dpto] || NOMBRE_DPTO[String(pr.cod_mpio || '').slice(0, 2)] || ''; }
      else if (pr.nombre && !r.veredas.some((v) => v.nombre === pr.nombre)) r.veredas.push({ nombre: pr.nombre, capa: cfg.nombre });
    }
    const ll = L.latLng(lat, lon);
    for (const p of (S.mapaPredios || [])) {
      if (!p.geojson) continue;
      if (puntoEnGeom(lon, lat, p.geojson)) { r.predio = p; break; }
    }
    if (!r.predio) {
      let mejor = null;
      for (const p of (S.mapaPredios || [])) {
        let d = Infinity;
        if (p.geojson) recorrerCoords((p.geojson.geometry || p.geojson).coordinates, (c) => { d = Math.min(d, ll.distanceTo([c[1], c[0]])); return c; });
        else if (p.latitud != null) d = ll.distanceTo([p.latitud, p.longitud]);
        if (d < (mejor ? mejor.d : Infinity)) mejor = { p, d };
      }
      r.cercano = mejor;
    }
    if (S.predio) {
      for (const l of (S.lotes || []).concat(S.lotesProp || [])) {
        if (l.geojson && puntoEnGeom(lon, lat, l.geojson)) r.lotes.push(l);
      }
    }
    return r;
  }

  function gmsTexto(v, pos, neg) {
    const a = Math.abs(v), g = Math.floor(a), m = Math.floor((a - g) * 60), s = (a - g - m / 60) * 3600;
    return `${g}° ${String(m).padStart(2, '0')}' ${s.toFixed(2).replace('.', ',').padStart(5, '0')}" ${v < 0 ? neg : pos}`;
  }

  async function ubicarCoordenadas() {
    const msg = $('#xyMsg');
    let c;
    try { c = interpretarCoordenadas($('#xyTexto').value, $('#xySistema').value); }
    catch (e) { msg.textContent = e.message; msg.className = 'xy-msg error'; return; }
    msg.className = 'xy-msg'; msg.textContent = 'Buscando el sitio…';
    if (!XY.capa) XY.capa = L.featureGroup().addTo(map);
    XY.capa.clearLayers();
    const ll = L.latLng(c.lat, c.lon);
    const marca = L.marker(ll, { title: 'Punto buscado', zIndexOffset: 1000, icon: L.divIcon({ className: 'xy-pin', iconSize: [30, 40], iconAnchor: [15, 39], popupAnchor: [0, -36],
      html: '<svg viewBox="0 0 30 40" width="30" height="40" aria-hidden="true"><path d="M15 39S2 23.5 2 14a13 13 0 0 1 26 0c0 9.5-13 25-13 25z" fill="#d7261e" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#fff"/></svg>' }) }).addTo(XY.capa);
    map.setView(ll, Math.max(map.getZoom(), 15));
    const s = await sitioDe(c.lat, c.lon);
    const p9 = window.SIP_GEO && window.SIP_GEO.a9377(c.lon, c.lat);
    const fila = (t, v) => `<tr><th>${t}</th><td>${v}</td></tr>`;
    const lugar = s.mpio ? `${esc(s.mpio)}${s.dpto ? ', ' + esc(s.dpto) : ''}`
      : (s.sinCapas ? 'No se pudieron cargar los límites. Revise la conexión.' : 'Fuera de los municipios del proyecto');
    const enPredio = s.predio
      ? `<b>${esc(s.predio.cod_predio)} · ${esc(s.predio.nombre)}</b><br><small>${esc(s.predio.productor || '')}</small>`
      : (s.cercano && s.cercano.d <= 20000 ? `No cae en ningún predio. El más cercano es ${esc(s.cercano.p.cod_predio)} · ${esc(s.cercano.p.nombre)}, a ${fmtLong(s.cercano.d)}.` : 'No cae en ningún predio.');
    const html = `<div class="xy-pop"><h4>Punto buscado</h4><table>
      ${fila('Lugar', lugar)}
      ${fila('Vereda', s.veredas.length ? s.veredas.map((v) => esc(v.nombre) + (s.veredas.length > 1 ? ` <small>(${esc(v.capa)})</small>` : '')).join('<br>') : '—')}
      ${fila('Predio', enPredio)}
      ${s.lotes.length ? fila('Lote', s.lotes.map((l) => `${esc(nomLote(l))}${l.cultivo ? ' · ' + esc(l.cultivo) : ''} <small>(${l.escenario === 'propuesto' ? 'finca soñada' : 'hoy'})</small>`).join('<br>')) : ''}
      ${fila('Grados decimales', `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}`)}
      ${fila('Grados, min., seg.', `${gmsTexto(c.lat, 'N', 'S')}<br>${gmsTexto(c.lon, 'E', 'O')}`)}
      ${p9 ? fila('Origen Nacional', `E ${num(p9[0], 1)} · N ${num(p9[1], 1)}`) : ''}
      </table>${c.nota ? `<p class="xy-nota">${esc(c.nota)}</p>` : ''}
      ${s.predio && s.predio.productor_id ? `<button type="button" class="btn btn-peq btn-primario" id="xyAbrir">Abrir predio</button>` : ''}</div>`;
    marca.bindPopup(html, { maxWidth: 320, minWidth: 240 }).openPopup();
    msg.textContent = s.predio ? `En el predio ${s.predio.cod_predio}.` : (s.mpio ? `En ${s.mpio}.` : '');
    marca.on('popupopen', () => {
      const b = document.getElementById('xyAbrir');
      if (b) b.onclick = () => navegar(() => abrirProductor(s.predio.productor_id, s.predio.id));
    });
    const b = document.getElementById('xyAbrir');
    if (b) b.onclick = () => navegar(() => abrirProductor(s.predio.productor_id, s.predio.id));
  }

  function recorrerCoords(c, fn) {
    if (typeof c[0] === 'number') return fn(c);
    return c.map((x) => recorrerCoords(x, fn));
  }
  function geometrias(gj, fn) {
    gj.features.forEach((f) => {
      const g = f.geometry;
      if (!g) return;
      if (g.type === 'GeometryCollection') g.geometries.forEach(fn); else fn(g);
    });
  }
  function esProyectado(gj) {
    let si = false;
    geometrias(gj, (g) => recorrerCoords(g.coordinates, (p) => { if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) si = true; return p; }));
    return si;
  }
  function reproyectar(gj, epsg) {
    if (!window.proj4) throw new Error('No se pudo cargar la librería de reproyección.');
    const tr = window.proj4('EPSG:' + epsg, 'EPSG:4326');
    geometrias(gj, (g) => { g.coordinates = recorrerCoords(g.coordinates, (p) => tr.forward([p[0], p[1]])); });
    return gj;
  }
  function epsgDeGeoJSON(gj) {
    const n = gj && gj.crs && gj.crs.properties && gj.crs.properties.name;
    const m = n && String(n).match(/(\d{4,5})\s*$/);
    return m ? Number(m[1]) : null;
  }
  function primerX(gj) {
    let x = null;
    geometrias(gj, (g) => recorrerCoords(g.coordinates, (p) => { if (x === null) x = p[0]; return p; }));
    return x;
  }
  function aColeccion(r) {
    if (Array.isArray(r)) return { type: 'FeatureCollection', features: r.flatMap((x) => aColeccion(x).features) };
    if (!r) return { type: 'FeatureCollection', features: [] };
    if (r.type === 'FeatureCollection') return r;
    if (r.type === 'Feature') return { type: 'FeatureCollection', features: [r] };
    if (r.type) return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: r }] };
    return { type: 'FeatureCollection', features: [] };
  }
  const xml = (t) => new DOMParser().parseFromString(t, 'text/xml');

  async function leerArchivo(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    let gj, epsg = null;
    if (ext === 'zip') {
      if (!window.shp) throw new Error('No se pudo cargar el lector de Shapefile.');
      gj = aColeccion(await window.shp(await file.arrayBuffer()));
    } else if (ext === 'kml') {
      gj = aColeccion(window.toGeoJSON.kml(xml(await file.text())));
    } else if (ext === 'kmz') {
      const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
      const k = Object.keys(zip.files).find((n) => /\.kml$/i.test(n));
      if (!k) throw new Error('El KMZ no contiene un archivo KML.');
      gj = aColeccion(window.toGeoJSON.kml(xml(await zip.file(k).async('string'))));
    } else if (ext === 'gpx') {
      gj = aColeccion(window.toGeoJSON.gpx(xml(await file.text())));
    } else if (ext === 'geojson' || ext === 'json') {
      const crudo = JSON.parse(await file.text());
      epsg = epsgDeGeoJSON(crudo);
      gj = aColeccion(crudo);
    } else if (['shp', 'dbf', 'shx', 'prj'].includes(ext)) {
      throw new Error('Para Shapefile comprima en un solo .zip los archivos .shp, .shx, .dbf y .prj.');
    } else {
      throw new Error('Formato no reconocido. Use .zip (Shapefile), .kml, .kmz, .geojson o .gpx.');
    }
    gj.features = gj.features.filter((f) => f && f.geometry);
    if (!gj.features.length) throw new Error('El archivo no tiene geometrías.');

    if (epsg && epsg !== 4326 && epsg !== 4686 && esProyectado(gj)) {
      if (!SRC_COLOMBIA[epsg]) throw new Error(`Sistema de referencia EPSG:${epsg} no soportado. Exporte en 4326 o MAGNA (9377, 3114-3118).`);
      reproyectar(gj, epsg);
    } else if (esProyectado(gj)) {
      // Coordenadas planas sin sistema conocido (p. ej. shapefile sin .prj)
      const sugerido = primerX(gj) > 3000000 ? '9377' : '3116';
      const lista = Object.entries(SRC_COLOMBIA).map(([c, [n]]) => `${c} = ${n}`).join('\n');
      const r = prompt('El archivo tiene coordenadas planas sin sistema de referencia.\nEscriba el código EPSG:\n' + lista, sugerido);
      if (!r) throw new Error('Carga cancelada.');
      if (!SRC_COLOMBIA[Number(r)]) throw new Error('Código EPSG no válido.');
      reproyectar(gj, Number(r));
    }
    return gj;
  }

  const ESTILO_REF = { color: '#ff3fd0', weight: 2.5, fillColor: '#ff3fd0', fillOpacity: .08 };

  async function cargarArchivos(files) {
    for (const file of files) {
      try {
        const gj = await leerArchivo(file);
        const idx = S.refs.length;
        const capa = L.geoJSON(gj, {
          pane: 'refs',
          style: ESTILO_REF,
          pointToLayer: (f, ll) => L.circleMarker(ll, { pane: 'refs', radius: 6, color: '#fff', weight: 2, fillColor: '#ff3fd0', fillOpacity: 1 }),
          onEachFeature: (f, lyr) => {
            lyr.on('click', (e) => {
              if (S.modoGeom) return;
              L.DomEvent.stop(e);
              L.popup({ maxWidth: 320 }).setLatLng(e.latlng)
                .setContent(popupRef(idx, gj.features.indexOf(f))).openOn(map);
            });
          }
        }).addTo(capaRefs);
        S.refs.push({ nombre: file.name, capa, gj, visible: true });
        renderRefs();
        if (capa.getBounds().isValid()) map.fitBounds(capa.getBounds(), { padding: [30, 30], maxZoom: 18 });
        aviso(`${file.name}: ${gj.features.length} elemento(s) cargado(s) como referencia. Haga clic sobre uno para usarlo.`);
      } catch (e) {
        aviso(`${file.name}: ${e.message}`, true);
      }
    }
  }

  function tipoGeom(g) {
    if (!g) return null;
    if (/Polygon/.test(g.type)) return 'poligono';
    if (/LineString/.test(g.type)) return 'linea';
    if (/Point/.test(g.type)) return 'punto';
    return null;
  }

  function popupRef(i, j) {
    const f = S.refs[i].gj.features[j];
    const props = Object.entries(f.properties || {}).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object').slice(0, 8);
    const t = tipoGeom(f.geometry);
    const hayPredio = S.predio && S.predio.id;
    const puede = hayPredio && puedeEditar(S.predio);
    const b = (uso, txt) => `<button class="btn btn-peq btn-borde" data-accion="usar-archivo" data-uso="${uso}" data-ref="${i}" data-f="${j}">${txt}</button>`;
    let acciones = '';
    if (!hayPredio) acciones = '<p class="sin-datos">Abra un predio para usar esta forma.</p>';
    else if (t === 'poligono') {
      acciones = (puede ? b('predio', 'Usar como límite del predio') : '') +
        (S.predio.geojson ? b('lote', 'Crear lote con esta forma') : '');
    } else if (t === 'linea' || t === 'punto') {
      acciones = S.predio.geojson && S.cat.tiposElemento.length ? b('elemento', `Guardar como elemento (${t === 'linea' ? 'línea' : 'punto'})`)
        : '<p class="sin-datos">El predio necesita límite para agregar elementos.</p>';
    }
    let medida = '';
    if (t === 'poligono' && window.SIP_GEO) medida = `${num(window.SIP_GEO.areaHa(f.geometry), 4)} ha`;
    else if (t === 'linea' && window.SIP_GEO) medida = fmtLong(window.SIP_GEO.longitudM(f.geometry));
    return `<div class="popup-ref"><b>${esc(S.refs[i].nombre)}</b>${medida ? ` · ${medida}` : ''}
      ${props.length ? `<table>${props.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>` : ''}
      <div class="acciones">${acciones}</div></div>`;
  }

  function renderRefs() {
    const el = $('#refsPanel');
    if (!el) return;
    el.hidden = !S.refs.some(Boolean);
    el.innerHTML = '<div class="refs-tit">Capas cargadas (no se guardan)</div>' + S.refs.map((r, i) => r ? `
      <div class="refs-fila">
        <label><input type="checkbox" data-ref-ver="${i}"${r.visible ? ' checked' : ''}> ${esc(r.nombre)}</label>
        <button title="Acercar" data-ref-zoom="${i}">🔍</button><button title="Quitar" data-ref-quitar="${i}">✕</button>
      </div>` : '').join('');
  }

  function usarArchivo(btn) {
    const f = S.refs[+btn.dataset.ref].gj.features[+btn.dataset.f];
    let g = JSON.parse(JSON.stringify(f.geometry));
    g.coordinates = recorrerCoords(g.coordinates, (p) => [p[0], p[1]]);   // sin altura (KML/GPX)
    map.closePopup();
    const uso = btn.dataset.uso;
    if (S.editando) return aviso('Guarde o cancele la edición antes de usar la forma.', true);
    if (uso === 'predio') {
      if (S.predio.geojson && !confirm(`¿Reemplazar el límite actual del predio ${S.predio.cod_predio} con esta forma?`)) return;
      guardarForma('predio', g);
    } else if (uso === 'lote') {
      prepararLoteNuevo(g);
    } else {
      if (g.type === 'MultiPoint') g = { type: 'Point', coordinates: g.coordinates[0] };
      prepararElementoNuevo(tipoGeom(g) === 'linea' ? 'linea' : 'punto', g);
    }
  }

  // ======================================================================
  //  DISEÑO: panel plegable, divisor arrastrable, mapa completo
  // ======================================================================
  function alternarPanel() {
    const c = $('.cuerpo');
    c.classList.toggle('sin-izq');
    grabar('sip_sin_izq', c.classList.contains('sin-izq') ? '1' : '0');
    setTimeout(() => map.invalidateSize(), 220);
  }
  function alternarMapaCompleto() {
    const c = $('.cuerpo');
    c.classList.toggle('mapa-completo');
    setTimeout(() => map.invalidateSize(), 220);
  }
  function iniciarDiseno() {
    const c = $('.cuerpo');
    if (leer('sip_sin_izq') === '1') c.classList.add('sin-izq');
    const ancho = Number(leer('sip_ancho_mapa'));
    if (ancho > 200) c.style.setProperty('--mapa', ancho + 'px');
    const div = $('#divisor');
    let arrastrando = false;
    div.addEventListener('pointerdown', (e) => {
      arrastrando = true; div.setPointerCapture(e.pointerId); c.classList.add('arrastrando');
    });
    div.addEventListener('pointermove', (e) => {
      if (!arrastrando) return;
      const r = c.getBoundingClientRect();
      const izq = $('.panel-izq').getBoundingClientRect().width;
      const w = Math.max(260, Math.min(r.right - e.clientX, r.width - izq - 330));
      c.style.setProperty('--mapa', w + 'px');
      map.invalidateSize();
    });
    const soltar = () => {
      if (!arrastrando) return;
      arrastrando = false; c.classList.remove('arrastrando');
      const w = parseInt(getComputedStyle(c).getPropertyValue('--mapa'), 10);
      if (w) grabar('sip_ancho_mapa', String(w));
      map.invalidateSize();
    };
    div.addEventListener('pointerup', soltar);
    div.addEventListener('pointercancel', soltar);
    div.addEventListener('dblclick', () => {
      c.style.removeProperty('--mapa'); grabar('sip_ancho_mapa', ''); setTimeout(() => map.invalidateSize(), 50);
    });
  }

  // ======================================================================
  //  NAVEGACIÓN Y CARGA DE DATOS
  // ======================================================================
  function navegar(fn) {
    if (S.editando && !confirm('Hay cambios sin guardar. ¿Desea descartarlos?')) return;
    S.editando = null;
    S.geomLoteNueva = null;
    S.geomElementoNueva = null;
    cancelarGeometria();
    fn();
  }

  async function abrirProductor(id, predioId) {
    try {
      S.productor = await api.productor(id);
      S.predios = await api.prediosDe(id);
      S.predio = null; S.lotes = []; S.lote = null; S.elementos = { lineas: [], puntos: [], areas: [] }; S.elemento = null;
      limpiarPPS();
      pintarRevision(predioId);
      if (predioId) return abrirPredio(predioId);
      S.tab = 'productor';
      render();
      dibujarSeleccion(false);
    } catch (e) { aviso(e.message, true); }
  }

  // Separa los lotes actuales de los propuestos (finca soñada)
  function repartirLotes(lista) {
    S.lotes = lista.filter((l) => l.escenario !== 'propuesto');
    S.lotesProp = lista.filter((l) => l.escenario === 'propuesto');
  }
  const todosLotes = () => S.lotes.concat(S.lotesProp);
  function limpiarPPS() { S.lotesProp = []; S.plan = []; S.accion = null; S.ppsPredio = {}; S.elementosProp = { lineas: [], puntos: [], areas: [] }; }
  // Separa los elementos de hoy de los propuestos (finca soñada)
  function repartirElementos(el) {
    const prop = (e) => e.escenario === 'propuesto';
    const areas = el.areas || [];
    S.elementos = { lineas: el.lineas.filter((e) => !prop(e)), puntos: el.puntos.filter((e) => !prop(e)), areas: areas.filter((e) => !prop(e)) };
    S.elementosProp = { lineas: el.lineas.filter(prop), puntos: el.puntos.filter(prop), areas: areas.filter(prop) };
  }
  // Lista de cada geometría: líneas, puntos y zonas (áreas)
  const LISTA_EL = { linea: 'lineas', punto: 'puntos', area: 'areas' };
  const todosElementos = (g) => S.elementos[LISTA_EL[g]].concat(S.elementosProp[LISTA_EL[g]]);
  const nElementos = (el) => el.lineas.length + el.puntos.length + el.areas.length;
  // Prospectiva, selección y plan de acción del predio (si la base ya tiene la PPS)
  async function cargarPPS(predioId) {
    if (!S.pps) { limpiarPPS(); return; }
    const [pps, plan] = await Promise.all([api.ppsPredio(predioId).catch(() => ({})), api.planDe(predioId).catch(() => []),
      cargarZonificacion(predioId), cargarPosibilidades(predioId), cargarZARP(predioId)]);
    S.ppsPredio = pps || {}; S.plan = plan || [];
  }

  async function cargarPosibilidades(predioId) {
    try { S.posib = await api.posibilidadesManejo(predioId) || []; } catch (e) { S.posib = []; }
    S.posibPredio = predioId;
    pintarPosibilidades();
  }

  async function cargarZARP(predioId) {
    S.zarp = []; S.zarpPredio = null;
    if (!esMetaPredio(S.predio)) return;
    try { S.zarp = await api.zarpLotes(predioId) || []; } catch (e) { S.zarp = []; }
    S.zarpPredio = predioId;
  }

  async function cargarZonificacion(predioId) {
    try { S.zonLotes = await api.zonificacionLotes(predioId) || []; } catch (e) { S.zonLotes = []; }
    S.zonPredio = predioId;
  }

  async function cargarElementos(predioId) {
    try { return await api.elementosDe(predioId); } catch (e) { return { lineas: [], puntos: [], areas: [] }; }
  }

  async function abrirPredio(id) {
    try {
      S.predio = S.predios.find((p) => p.id === id) || null;
      if (!S.predio) return;
      await cargarVeredas(S.predio.cod_mpio);
      const [lotes, elementos, carac, ficha, corr, det, suelos] = await Promise.all([api.lotesDe(id), cargarElementos(id),
        api.caracterizacionesDe(id).catch(() => []), api.fichaDe(id).catch(() => null), api.correccionesDe(id).catch(() => []),
        api.determinantesDe(id).catch(() => []), api.suelosDe(id).catch(() => [])]);
      repartirLotes(lotes); repartirElementos(elementos); S.carac = carac; S.ficha = ficha; S.corrPredio = corr;
      S.determinantes = det || []; S.detPredio = id; S.suelos = suelos || [];
      S.tecnicoPredio = null;   // técnico del municipio, para la ficha (se carga aparte para no demorar)
      api.tecnicoDe(id).then((t) => { if (S.predio && S.predio.id === id) S.tecnicoPredio = t; }).catch(() => {});
      cargarHumboldt(id);
      cargarZap(id, false);
      S.lote = null; S.elemento = null; S.accion = null;
      await cargarPPS(id);
      S.tab = 'predio';
      if (S.tabRevision && ['lotes', 'elementos', 'carac', 'finca', 'plan'].includes(S.tabRevision) &&
          (S.pps || !['finca', 'plan'].includes(S.tabRevision))) S.tab = S.tabRevision;
      S.tabRevision = null;
      render();
      dibujarSeleccion(true);
      planchaAlAbrir();
    } catch (e) { aviso(e.message, true); }
  }

  function abrirLote(id) {
    S.lote = todosLotes().find((l) => l.id === id) || null;
    S.tab = S.lote && S.lote.escenario === 'propuesto' ? 'finca' : 'lotes';
    render();
    dibujarSeleccion(false);
  }

  function abrirElemento(geometria, id) {
    const e = todosElementos(geometria).find((x) => x.id === id);
    S.elemento = e ? Object.assign({ geometria }, e) : null;
    S.tab = e && e.escenario === 'propuesto' ? 'finca' : 'elementos';
    render();
    dibujarSeleccion(false);
  }

  async function recargarPredio(id) {
    // Áreas y longitudes antes del cambio, para avisar qué se recortó con el límite nuevo
    const antes = {};
    // (lo que aún estaba por enviar no cuenta: su área era un cálculo del teléfono)
    todosLotes().filter((l) => !l._pendiente).forEach((l) => { antes['l' + l.id] = [l.cod_lote, Number(l.area_sig_ha)]; });
    todosElementos('linea').filter((e) => !e._pendiente).forEach((e) => { antes['e' + e.id] = [e.tipo + (e.nombre ? ' «' + e.nombre + '»' : ''), Number(e.longitud_m)]; });
    S.predios = await api.prediosDe(S.productor.id);
    S.predio = S.predios.find((p) => p.id === id) || null;
    if (S.predio) {
      const [lotes, elementos, carac, corr, det, suelos] = await Promise.all([api.lotesDe(id), cargarElementos(id),
        api.caracterizacionesDe(id).catch(() => S.carac || []), api.correccionesDe(id).catch(() => S.corrPredio || []),
        api.determinantesDe(id).catch(() => S.determinantes || []), api.suelosDe(id).catch(() => S.suelos || [])]);
      repartirLotes(lotes); repartirElementos(elementos);   // el límite nuevo recorta lotes y elementos
      S.carac = carac; S.corrPredio = corr; S.determinantes = det || []; S.detPredio = id; S.suelos = suelos || [];
      if (S.lote) S.lote = todosLotes().find((l) => l.id === S.lote.id) || null;
      const cambio = (k, v) => antes[k] && Math.abs(antes[k][1] - Number(v)) > 0.0001;
      const ajustados = todosLotes().filter((l) => cambio('l' + l.id, l.area_sig_ha)).map((l) => l.cod_lote)
        .concat(todosElementos('linea').filter((e) => cambio('e' + e.id, e.longitud_m)).map((e) => antes['e' + e.id][0]));
      if (ajustados.length) {
        aviso('Con el límite nuevo se recortó lo que quedaba por fuera del predio: ' + ajustados.join(', ') + '.', 'alerta');
      }
      cargarHumboldt(id);
    }
    render();
    dibujarSeleccion(true);
  }

  // Coordenada original del Humboldt (antes de delimitar). Administrador y permiso ve_humboldt (sql/78-81).
  // Se carga aparte para no demorar la apertura del predio.
  // ---------- Predio por fuera de las veredas ZAP (sql/96) ----------
  // Al guardar el límite avisa al técnico; el área que queda por fuera se pinta en rojo en el mapa.
  // Niveles: «alto» más del 5 % · «medio» menos del 5 % pero 0,1 ha o más. Solo avisa, no impide guardar.
  function cargarZap(id, avisar) {
    S.zap = null;
    api.fueraZap(id).then((z) => {
      if (!S.predio || S.predio.id !== id) return;
      S.zap = z && z.aplica ? Object.assign({ predio: id }, z) : null;
      if (avisar) avisoZap(S.zap, S.predio);
      if (!S.modoGeom) dibujarSeleccion(false);
    }).catch(() => {});
  }
  function avisoZap(z, p) {
    if (!z || !z.nivel || !p) return;
    const pre = `⚠ Predio ${p.cod_predio}: `;
    if (z.total) {
      aviso(pre + `todo el límite (${num(z.ha_total, 2)} ha) queda por fuera de las veredas ZAP` +
        (z.vereda_cercana ? `. La más cercana es ${z.vereda_cercana}, a ${num(z.dist_m, 0)} m` : '') +
        '. Revise que el límite sea el de la finca seleccionada.', 'alerta');
    } else if (z.nivel === 'alto') {
      aviso(pre + `el ${num(z.pct, 1)} % del límite (${num(z.ha_fuera, 2)} de ${num(z.ha_total, 2)} ha) queda por fuera ` +
        `de las veredas ZAP (${z.veredas_zap}). Revise el dibujo: el área por fuera se ve en rojo en el mapa.`, 'alerta');
    } else {
      aviso(pre + `${num(z.ha_fuera, 2)} ha del borde (${num(z.pct, 1)} %) quedan por fuera de la vereda ZAP. ` +
        'Revise el borde del límite: se ve en rojo en el mapa.', 'alerta');
    }
  }

  function cargarHumboldt(id) {
    S.hum = null;
    if (!veHumboldt()) return;
    api.puntoHumboldt(id).then((h) => {
      if (!S.predio || S.predio.id !== id) return;
      S.hum = h ? Object.assign({ predio: id }, h) : null;
      const b = $('#bloqueHum'); if (b) b.innerHTML = htmlHumboldt();
      if (!S.modoGeom) dibujarSeleccion(false);
    }).catch(() => {});
  }
  const humVigente = () => veHumboldt() && S.hum && S.predio && S.hum.predio === S.predio.id && S.hum.lat != null;
  const textoHumLimite = (h) => (h.dist_limite_m == null ? 'el predio aún no tiene límite'
    : h.dist_limite_m < 0.5 ? 'cae dentro del límite' : `queda a ${num(h.dist_limite_m, 0)} m del límite`);
  function htmlHumboldt() {
    if (!humVigente()) return '';
    if (!humMostrar()) {
      return `<p style="margin:8px 0"><button class="btn btn-borde btn-peq" data-accion="alternar-humboldt">🟣 Mostrar punto del Humboldt</button></p>`;
    }
    const h = S.hum;
    const c = window.SIP_GEO ? window.SIP_GEO.a9377(h.lon, h.lat) : null;
    const fuera = h.dist_limite_m != null && h.dist_limite_m >= 0.5;
    return `<div class="dif-area" style="border-left-color:#8e24aa;background:${fuera ? '#fbeefd' : '#f6f0f8'}">
      <b>🟣 Coordenada del Humboldt</b> <small>(punto inicial del listado de predios seleccionados)</small><br>
      ${num(h.lat, 6)}, ${num(h.lon, 6)}${c ? ` · Este ${num(c[0], 1)} · Norte ${num(c[1], 1)} (Origen Nacional)` : ''}<br>
      ${fuera ? '<b>' + esc(textoHumLimite(h)) + '</b>' : esc(textoHumLimite(h))}
      <small> · fuente: ${esc(h.fuente || '')}</small>
      <button class="btn btn-borde btn-peq" data-accion="ver-humboldt">Ver en el mapa</button>
      <button class="btn btn-borde btn-peq" data-accion="alternar-humboldt">Ocultar</button></div>`;
  }

  async function recargarLotes(loteId) {
    repartirLotes(await api.lotesDe(S.predio.id));
    S.predios = await api.prediosDe(S.productor.id);
    S.predio = S.predios.find((p) => p.id === S.predio.id) || S.predio;
    S.lote = loteId ? (todosLotes().find((l) => l.id === loteId) || null) : null;
    if (S.pps) S.plan = await api.planDe(S.predio.id).catch(() => S.plan);   // un lote borrado deja acciones sin lote
    render();
    dibujarSeleccion(false);
    api.prediosMapa().then((l) => { S.mapaPredios = l; actualizarBotonCorregir(); }).catch(() => {});
  }

  async function recargarElementos(geometria, id) {
    repartirElementos(await cargarElementos(S.predio.id));
    S.elemento = null;
    if (S.pps) S.plan = await api.planDe(S.predio.id).catch(() => S.plan);   // una línea borrada deja acciones sin línea
    if (id) {
      const e = todosElementos(geometria).find((x) => x.id === id);
      if (e) S.elemento = Object.assign({ geometria }, e);
    }
    render();
    dibujarSeleccion(false);
  }

  async function cargarVeredas(codMpio, forzar) {
    if (!codMpio) return [];
    if (!S.veredas[codMpio] || forzar) S.veredas[codMpio] = await api.veredas(codMpio);
    return S.veredas[codMpio];
  }

  // ---------- Permisos
  // Rol de consulta: ve su departamento (o todos) pero no crea, cambia ni borra nada (sql/43)
  const rolConsulta = () => !api.demo && !!S.perfil && S.perfil.rol === 'consulta';
  // Predio de prueba (sql/71): ahí el usuario de consulta sí puede ensayar lotes, elementos, finca soñada y plan
  const enPrueba = () => !!(S.predio && S.predio.es_prueba && S.tab !== 'productor');
  const soloConsulta = () => rolConsulta() && !enPrueba();
  const ACCIONES_LECTURA = ['ficha', 'abrir-ficha', 'ver-determinantes', 'ver-zonificacion', 'ver-suelos', 'ver-posibilidades', 'ver-pendiente', 'ver-plancha', 'ver-predio',
    'ver-pruebas', 'ver-todas-visita1', 'excel-visita1', 'excel-predio', 'mapas-predio', 'excel-anexo4', 'imprimir', 'corr-mapa', 'actual', 'ambos', 'cancelar'];
  function marcarConsulta() {
    document.body.classList.toggle('solo-consulta', soloConsulta());
    if (!rolConsulta() || document.getElementById('estiloConsulta')) return;
    const st = document.createElement('style');
    st.id = 'estiloConsulta';
    const escritura = ['editar', 'guardar', 'dibujar', 'dibujar-existente', 'editar-forma', 'borrar-accion', 'borrar-elemento',
      'borrar-encuesta', 'borrar-lote', 'borrar-predio', 'copiar-lotes', 'corr-aprobar', 'corr-aprobar-todas', 'corr-rechazar',
      'editar-metas', 'nueva-accion', 'nuevo-lote', 'nuevo-predio', 'quitar-limite', 'quitar-plancha', 'reprocesar',
      'archivo-plancha', 'usar-archivo', 'validar-vereda', 'elemento', 'lote', 'linea', 'area'];
    st.textContent = escritura.map((a) => `body.solo-consulta [data-accion="${a}"]`).join(',') +
      ',body.solo-consulta #btnNuevoProductor{display:none !important}';
    document.head.appendChild(st);
  }

  function puedeEditar(reg) {
    if (api.demo) return true;
    if (soloConsulta()) return false;
    if (rolConsulta()) return enPrueba();   // en el predio de prueba puede tocar todo lo del predio
    if (!reg || !reg.id) return true;
    if (S.perfil && ['coordinador', 'admin'].includes(S.perfil.rol)) return true;
    // Predios cargados de Kobo o de la línea base no tienen creador: los trabaja el técnico del
    // municipio (la base aplica la misma regla en predio_editar y revisa el municipio)
    if (reg.creado_por == null && reg.cod_predio && reg.num_lote === undefined && reg.tipo_id === undefined) return true;
    return reg.creado_por === (S.user && S.user.id);
  }
  const esAdmin = () => api.demo || (S.perfil && S.perfil.rol === 'admin');
  // Coordenada original del Humboldt: administrador o usuario con el permiso ve_humboldt (sql/81)
  // y los técnicos, cada uno en sus predios (sql/82)
  const veHumboldt = () => esAdmin() || !!(S.perfil && S.perfil.activo !== false && (S.perfil.ve_humboldt || S.perfil.rol === 'tecnico'));
  // Cada usuario decide si muestra u oculta el punto del Humboldt (se recuerda en este equipo).
  // Por defecto: oculto para los técnicos, visible para administración y coordinación.
  const humMostrar = () => { const v = leer('sip_ver_humboldt'); return v == null ? !(S.perfil && S.perfil.rol === 'tecnico') : v === '1'; };
  const esCoordinador = () => api.demo || (S.perfil && ['coordinador', 'admin'].includes(S.perfil.rol));
  // Ve lo mismo que un coordinador (solo lectura si es «consulta» con seguimiento)
  const veSeguimiento = () => esCoordinador() || !!(S.perfil && S.perfil.rol === 'consulta' && S.perfil.seguimiento);
  const sinLimite = (p) => p && !p.geojson;

  // ---------- Semáforo de calidad (lo calcula la base: productores.revision_predio)
  const CALIDAD = {
    verde: { txt: 'Completo', ico: '✓' },
    amarillo: { txt: 'Por revisar', ico: '!' },
    rojo: { txt: 'Incompleto', ico: '✕' }
  };
  const textoPend = (t) => String(t).slice(2);
  function marcaCalidad(p) {
    const c = p && CALIDAD[p.calidad];
    if (!c) return '';
    const det = (p.pendientes || []).map(textoPend).join(' · ');
    return ` <span class="semaforo s-${p.calidad}" title="${esc(c.txt + (det ? ': ' + det : ''))}" aria-label="${esc(c.txt)}">${c.ico}</span>`;
  }
  function tarjetaCalidad(p) {
    const c = CALIDAD[p.calidad];
    if (!c) return '';
    const pend = p.pendientes || [];
    return `<div class="tarjeta calidad c-${p.calidad}">
      <div class="tarjeta-cab"><h2>Calidad del registro</h2>
        <span class="chip-calidad s-${p.calidad}"><span aria-hidden="true">${c.ico}</span> ${c.txt}</span></div>
      ${pend.length ? `<ul class="pendientes">${pend.map((t) => {
        const rojo = t.startsWith('R:');
        return `<li class="${rojo ? 'p-rojo' : 'p-amarillo'}"><span class="semaforo s-${rojo ? 'rojo' : 'amarillo'}" aria-hidden="true">${rojo ? '✕' : '!'}</span>${esc(textoPend(t))}</li>`;
      }).join('')}</ul>`
        : '<p class="sin-datos">Tiene caracterización, límite, lotes y ficha predial al día. No hay nada pendiente.</p>'}
    </div>`;
  }
  function actualizarBotonCorregir() {
    const b = $('#btnPorCorregir');
    if (!b) return;
    const lista = (S.mapaPredios || []).filter((p) => p.calidad && p.calidad !== 'verde');
    const rojos = lista.filter((p) => p.calidad === 'rojo').length;
    b.hidden = !lista.length;
    b.textContent = `🚦 Por corregir (${lista.length})`;
    b.title = `${rojos} incompletos (rojo) y ${lista.length - rojos} por revisar (amarillo)`;
  }
  // Lista de predios en rojo o amarillo (opcional: solo los que tienen un pendiente dado)
  function listarPorCorregir(filtro) {
    const el = $('#resultados');
    const orden = { rojo: 0, amarillo: 1 };
    const lista = (S.mapaPredios || [])
      .filter((p) => p.calidad && p.calidad !== 'verde')
      .filter((p) => !filtro || (p.pendientes || []).some((t) => textoPend(t) === filtro))
      .sort((a, b) => orden[a.calidad] - orden[b.calidad] || String(a.cod_predio).localeCompare(String(b.cod_predio)));
    const tit = filtro ? esc(filtro) : 'Predios por corregir';
    if (!lista.length) { el.innerHTML = `<div class="titulo">${tit}</div><p class="sin-datos">No hay predios en esta lista.</p>`; return; }
    el.innerHTML = `<div class="titulo">${tit} (${lista.length})</div>` + lista.map((p) => {
      const pend = (p.pendientes || []).map(textoPend);
      return `<button class="item" data-productor="${esc(p.productor_id)}" data-predio-abrir="${esc(p.id)}">
        <b>${marcaCalidad(p).trim()} ${esc(p.cod_predio)} · ${esc(p.nombre)}</b>
        <small>${esc(p.productor)} · ${esc([p.vereda, p.municipio].filter(Boolean).join(', '))}</small>
        <small class="pend-corto">${esc(pend.slice(0, 2).join(' · '))}${pend.length > 2 ? ` y ${pend.length - 2} más` : ''}</small></button>`;
    }).join('');
  }
  // Vuelve a leer el semáforo después de un cambio (ficha, lotes…)
  async function refrescarCalidad() {
    try {
      if (S.productor && S.productor.id) {
        S.predios = await api.prediosDe(S.productor.id);
        if (S.predio && S.predio.id) S.predio = S.predios.find((p) => p.id === S.predio.id) || S.predio;
      }
      S.mapaPredios = await api.prediosMapa();
      actualizarBotonCorregir();
      if (!S.editando) render();
    } catch (e) { /* el semáforo se actualiza en la próxima carga */ }
  }

  // ======================================================================
  //  RENDER
  // ======================================================================
  function render() {
    recordarUltimo();
    marcarConsulta();
    // Al entrar a la finca soñada o al plan se muestra lo propuesto; al volver a Lotes, lo actual
    if (S.tab !== S.tabMapa) {
      S.tabMapa = S.tab;
      const antes = S.vistaMapa;
      if (['finca', 'plan'].includes(S.tab) && S.vistaMapa === 'actual' && (S.tab === 'finca' || S.lotesProp.length)) S.vistaMapa = 'propuesto';
      if (S.tab === 'lotes') S.vistaMapa = 'actual';      // en Lotes se trabaja sobre lo actual
      if (antes !== S.vistaMapa && map) setTimeout(() => dibujarSeleccion(false), 0);
    }
    renderArbol();
    renderMigas();
    renderPestanas();
    renderContenido();
    actualizarCampo();
  }

  function renderArbol() {
    const el = $('#arbol');
    if (!S.productor || !S.productor.id) { el.innerHTML = ''; return; }
    const pr = S.productor;
    const activoProd = S.tab === 'productor' ? ' activo' : '';
    el.innerHTML = `<ul><li>
      <button class="nodo${activoProd}" data-ir="productor"><span class="ico">👤</span>
        <span>${esc(pr.nombres)} ${esc(pr.apellidos || '')}</span><small>${esc(pr.tipo_doc || '')} ${esc(pr.num_doc)}</small></button>
      <ul>${S.predios.map((p) => {
        const abierto = S.predio && S.predio.id === p.id;
        const act = abierto && S.tab === 'predio' ? ' activo' : '';
        const lotes = abierto ? `<ul>${S.lotes.map((l) => {
          const a = S.lote && S.lote.id === l.id && S.tab === 'lotes' ? ' activo' : '';
          return `<li><button class="nodo${a}" data-lote="${esc(l.id)}"><span class="ico">🌱</span>
            <span>L${String(l.num_lote).padStart(2, '0')}${pend(l)}</span><small>${esc(l.cultivo || '')}</small></button></li>`;
        }).join('')}${nodoElementos()}${nodosPPS()}</ul>` : '';
        return `<li><button class="nodo${act}" data-predio="${esc(p.id)}"><span class="ico">🏡</span>
          <span class="cod">${esc(p.cod_predio)}${marcaCalidad(p)}${marcaDif(p)}${sinLimite(p) ? ' <span class="marca-pend" title="Pendiente de delimitar">📍</span>' : ''}</span><small>${esc(p.nombre)}</small></button>${lotes}</li>`;
      }).join('') || '<li class="sin-datos">Sin predios</li>'}</ul>
    </li></ul>`;
  }

  function nodoElementos() {
    const n = nElementos(S.elementos);
    if (!n) return '';
    const a = S.tab === 'elementos' ? ' activo' : '';
    return `<li><button class="nodo${a}" data-tab="elementos"><span class="ico">💧</span><span>Elementos</span><small>${n}</small></button></li>`;
  }

  // Ramas de la PPS en el árbol: finca soñada (con sus lotes propuestos) y plan de acción
  function nodosPPS() {
    if (!S.pps) return '';
    const aF = S.tab === 'finca' && !(S.lote && S.lote.escenario === 'propuesto') ? ' activo' : '';
    const aP = S.tab === 'plan' ? ' activo' : '';
    const conc = S.plan.filter((a) => a.estado === 'concertado').length;
    const hijos = S.lotesProp.map((l) => {
      const a = S.lote && S.lote.id === l.id && S.tab === 'finca' ? ' activo' : '';
      return `<li><button class="nodo${a}" data-lote="${esc(l.id)}"><span class="punto-color" style="background:${esc(colorZona(l))}"></span>
        <span>${nomLote(l)}</span><small>${esc(l.zona_pps || 'sin zona')}</small></button></li>`;
    }).join('');
    return `<li><button class="nodo${aF}" data-tab="finca"><span class="ico">🌳</span><span>Finca soñada</span>
        <small>${S.lotesProp.length ? S.lotesProp.length + ' lotes' : 'sin dibujar'}${S.elementosProp.lineas.length ? ' · ' + S.elementosProp.lineas.length + ' líneas' : ''}</small></button>${hijos ? `<ul>${hijos}</ul>` : ''}</li>
      <li><button class="nodo${aP}" data-tab="plan"><span class="ico">📋</span><span>Plan de acción</span>
        <small>${S.plan.length ? `${S.plan.length} · ${conc} concertadas` : 'sin acciones'}</small></button></li>`;
  }

  function renderMigas() {
    const m = [];
    if (S.productor) m.push(`Productor: <b>${esc(S.productor.id ? (S.productor.nombres + ' ' + (S.productor.apellidos || '')) : 'nuevo')}</b>`);
    if (S.predio) m.push(`Predio: <b>${esc(S.predio.cod_predio || 'nuevo')}</b>`);
    if (S.lote && S.tab === 'lotes') m.push(`Lote: <b>${esc(S.lote.cod_lote || 'nuevo')}</b>`);
    if (S.tab === 'finca') m.push('<b>Finca soñada</b>' + (S.lote && S.lote.escenario === 'propuesto' ? ` &nbsp;›&nbsp; <b>${esc(S.lote.cod_lote || 'nuevo lote')}</b>` : ''));
    if (S.tab === 'plan') m.push('<b>Plan de acción</b>');
    if (S.tab === 'carac') m.push('<b>Caracterización</b>');
    if (S.elemento && S.tab === 'elementos') m.push(`Elemento: <b>${esc(S.elemento.tipo || 'nuevo')}</b>`);
    $('#migas').innerHTML = m.join(' &nbsp;›&nbsp; ');
  }

  function renderPestanas() {
    const el = $('#pestanas');
    if (!S.productor) { el.innerHTML = ''; return; }
    const hayPredio = !!(S.predio && S.predio.id);
    const nEl = nElementos(S.elementos);
    const t = [
      ['productor', 'Productor', true],
      ['predio', `Predio${S.predios.length ? ' (' + S.predios.length + ')' : ''}`, !!S.productor.id],
      ['lotes', `Lotes${hayPredio ? ' (' + S.lotes.length + ')' : ''}`, hayPredio],
      ['elementos', `Elementos${hayPredio ? ' (' + nEl + ')' : ''}`, hayPredio],
      ['carac', `Caracterización${hayPredio ? ' (' + (S.carac || []).length + ')' : ''}`, hayPredio]
    ];
    if (S.pps) {
      t.push(['finca', `Finca soñada${hayPredio ? ' (' + S.lotesProp.length + ')' : ''}`, hayPredio],
        ['plan', `Plan de acción${hayPredio ? ' (' + S.plan.length + ')' : ''}`, hayPredio]);
    }
    el.innerHTML = t.map(([k, txt, hab]) =>
      `<button class="pestana" role="tab" data-tab="${k}" aria-selected="${S.tab === k}"${hab ? '' : ' disabled'}>${txt}</button>`).join('');
  }

  function avisoPrueba() {
    return enPrueba() ? `<p class="aviso aviso-prueba">🧪 <b>Predio de prueba.</b> Ensaye aquí sin miedo: lo que haga no cuenta en
      el tablero, las alertas ni los reportes, y los técnicos no lo ven. Los predios reales de alrededor sirven de guía, pero no los toque.</p>` : '';
  }
  function renderContenido() {
    const el = $('#contenido');
    if (!S.productor) return;
    if (S.tab === 'productor') el.innerHTML = vistaProductor();
    else if (S.tab === 'predio') el.innerHTML = avisoPrueba() + vistaPredio();
    else if (S.tab === 'elementos') el.innerHTML = vistaElementos();
    else if (S.tab === 'carac') el.innerHTML = vistaCaracterizacion();
    else if (S.tab === 'finca' && S.pps) el.innerHTML = vistaFinca();
    else if (S.tab === 'plan' && S.pps) el.innerHTML = vistaPlan();
    else el.innerHTML = vistaLotes();
    if (enPrueba() && S.tab !== 'predio') el.insertAdjacentHTML('afterbegin', avisoPrueba());
    conectarFormulario();
  }

  // ---------- Formularios genéricos
  // Departamento del registro (por su municipio) o el predeterminado
  function dptoDe(obj) {
    if (obj.cod_dpto) return obj.cod_dpto;
    if (obj.cod_mpio) return String(obj.cod_mpio).slice(0, 2);
    if (S.productor && S.productor.cod_dpto) return S.productor.cod_dpto;   // predio nuevo: el del productor
    return (S.perfil && S.perfil.cod_dpto) || C.DEPARTAMENTO_INICIAL || '';
  }
  // Departamentos que el usuario puede usar: el suyo (técnicos y coordinadores) o todos (administrador).
  // Con «fijo» se limita a ese departamento (el predio va en el departamento de su productor).
  function dptosPermitidos(fijo) {
    const propio = S.perfil && S.perfil.cod_dpto;
    return S.cat.departamentos
      .filter((d) => (fijo ? d.cod_dpto === fijo : (!propio || d.cod_dpto === propio)))
      .map((d) => [d.cod_dpto, d.nombre]);
  }
  function municipiosDe(codDpto) {
    return S.cat.municipios.filter((m) => m.cod_dpto === codDpto).map((m) => [m.cod_mpio, m.nombre]);
  }

  function opciones(c, obj) {
    if (c.op === 'municipios') return municipiosDe(dptoDe(obj));
    if (c.op === 'veredas') return (S.veredas[obj.cod_mpio] || []).map((v) => [v.id, nombreVereda(v)]);
    if (typeof c.op === 'function') return c.op();
    return (c.op || []).map((v) => [v, v]);
  }

  function htmlOpciones(ops, v, orden) {
    const opt = ([val, txt]) =>
      `<option value="${esc(val)}"${String(val) === String(v == null ? '' : v) ? ' selected' : ''}>${esc(txt)}</option>`;
    if (!ops.length || ops[0].length < 3) return ops.map(opt).join('');
    // Opciones agrupadas (cultivo por tipo de cobertura, elemento por grupo)
    const grupos = {};
    ops.forEach((o) => { (grupos[o[2]] = grupos[o[2]] || []).push(o); });
    const pos = (g) => { if (g.startsWith('★')) return -1;   // recomendadas primero
      const i = (orden || []).indexOf(g); return i < 0 ? 100 + ordenGrupo(g) : i; };
    return Object.keys(grupos).sort((a, b) => pos(a) - pos(b) || a.localeCompare(b))
      .map((g) => `<optgroup label="${esc(g)}">${grupos[g].map(opt).join('')}</optgroup>`).join('');
  }

  // Las distancias de siembra solo aplican a cultivos sembrados en surcos o en sitios:
  // permanentes, semipermanentes, transitorios, sistemas agroforestales y forestal maderable.
  // No aplican a pastos, bosque, rastrojo, humedal, patio, huerta, pancoger ni hortalizas.
  const TIPOS_SIEMBRA = ['Permanente', 'Semipermanente', 'Transitorio', 'Agroforestal'];
  const SIN_SIEMBRA = ['Huerta', 'Pancoger', 'Hortalizas'];
  function aplicaSiembra(cultivoId) {
    const c = ((S.cat && S.cat.cultivos) || []).find((x) => String(x.id) === String(cultivoId));
    if (!c) return false;
    if (SIN_SIEMBRA.includes(c.nombre)) return false;
    return TIPOS_SIEMBRA.includes(c.tipo) || c.nombre === 'Forestal maderable';
  }

  // «3 × 2 m · 1.667 pl/ha» para la tabla de lotes y el Excel; vacío si no hay distancias
  function textoSiembra(l) {
    if (!(+l.dist_surcos_m > 0 && +l.dist_plantas_m > 0)) return aplicaSiembra(l.cultivo_id) ? '<span class="sin-datos">Falta</span>' : '';
    const d = window.SIP_GEO ? window.SIP_GEO.siembra(l, l.area_sig_ha).densidad_ha : l.densidad_ha;
    return `${num(l.dist_surcos_m, 2)} × ${num(l.dist_plantas_m, 2)} m${l.trazado === 'Tresbolillo' ? ' (T)' : ''}${d ? ` · ${num(d, 0)} pl/ha` : ''}`;
  }

  // «Otro» en una lista: se pide escribir cuál es (sql/77)
  const textoEsOtro = (t) => /^otr[oa]\b/i.test(String(t || '').trim());
  function esOtroEn(tipo, k, obj) {
    const padre = CAMPOS[tipo].find((x) => x.k === k);
    if (!padre || obj[k] == null || obj[k] === '') return false;
    const op = opciones(padre, obj).find((o) => String(o[0]) === String(obj[k]));
    return textoEsOtro(op && op[1]);
  }

  function htmlForm(tipo, obj, editable) {
    return '<div class="form" data-form="' + tipo + '">' + CAMPOS[tipo].map((c) => {
      if (c.solo && obj.geometria !== c.solo) return '';
      const v = c.k === 'cod_dpto' ? dptoDe(obj) : (c.calc ? c.calc(obj) : obj[c.k]);
      const id = `f_${tipo}_${c.k}`;
      const dis = (!editable || c.ro || (c.soloNuevo && obj.id)) ? ' disabled' : '';
      const req = c.req && editable ? ' <span class="req">*</span>' : '';
      let ctl;
      if (c.ro) {
        ctl = `<input id="${id}" type="text" value="${esc(c.fmt ? c.fmt(v) : (v == null ? '—' : v))}" disabled>`;
      } else if (c.t === 'select') {
        let html = `<option value="">—</option>` + htmlOpciones(opciones(c, obj), v, c.orden);
        if (c.op === 'veredas' && editable) html += '<option value="__nueva">＋ Agregar vereda…</option>';
        ctl = `<select id="${id}" data-k="${c.k}"${dis}>${html}</select>`;
      } else if (c.t === 'textarea') {
        ctl = `<textarea id="${id}" data-k="${c.k}"${dis}${c.ph && !dis ? ` placeholder="${esc(c.ph)}" rows="${c.phFilas || 3}"` : ''}>${esc(v)}</textarea>`;
      } else if (c.t === 'checks') {
        const marcadas = Array.isArray(v) ? v : [];
        const ops = opciones(c, obj);
        ctl = `<div id="${id}" class="checks" data-k="${c.k}">${ops.map(([val, txt]) =>
          `<label class="check"><input type="checkbox" value="${esc(val)}"${marcadas.includes(val) ? ' checked' : ''}${dis}> ${esc(txt)}</label>`).join('')
          || '<span class="sin-datos">—</span>'}</div>`;
      } else {
        ctl = `<input id="${id}" data-k="${c.k}" type="${c.t || 'text'}"${c.step ? ` step="${c.step}"` : ''}${c.t === 'number' ? ' min="0"' : ''}${c.max != null ? ` max="${c.max}"` : ''}${c.ph && !dis ? ` placeholder="${esc(c.ph)}"` : ''} value="${esc(v)}"${dis}>`;
      }
      let ay = editable && !c.ro && !dis && (AYUDA[tipo] || {})[c.k];
      if (typeof ay === 'function') ay = ay();
      const oculto = (c.siembra && !aplicaSiembra(obj.cultivo_id)) || (c.otro && !esOtroEn(tipo, c.otro, obj));
      return `<div class="campo${c.ancho === 2 ? ' ancho2' : ''}${c.ro ? ' calculado' : ''}${((c.ro && !c.vis) || c.sec) ? ' sec' : ''}${c.siembra ? ' campo-siembra' : ''}"${c.otro ? ` data-otro="f_${tipo}_${c.otro}"` : ''}${oculto ? ' hidden' : ''}>
        <label for="${id}">${esc(c.l)}${req}</label>${ctl}${ay ? `<small class="ayuda">${esc(ay)}</small>` : ''}</div>`;
    }).join('') + '</div>' +
      (CAMPOS[tipo].some((c) => ((c.ro && !c.vis) || c.sec) && !(c.solo && obj.geometria !== c.solo) && !(c.siembra && !aplicaSiembra(obj.cultivo_id)))
        ? '<button type="button" class="btn btn-claro btn-peq mas-datos" data-mas-datos>Más datos ▾</button>' : '');
  }

  function leerForm(tipo) {
    const datos = {};
    CAMPOS[tipo].filter((c) => !c.ro).forEach((c) => {
      const el = $(`#f_${tipo}_${c.k}`);
      if (!el) return;
      if (c.t === 'checks') { datos[c.k] = $$('input:checked', el).map((x) => x.value); return; }
      if (c.otro) {
        const sel = $(`#f_${tipo}_${c.otro}`);
        const op = sel && sel.selectedOptions[0];
        if (!op || !textoEsOtro(op.textContent)) { datos[c.k] = null; return; }
        if (!el.value.trim()) throw new Error(`Eligió «${op.textContent}»: escriba cuál es en «${c.l}».`);
      }
      let v = el.value.trim();
      if (v === '__nueva') v = '';
      if (c.req && v === '') throw new Error(`El campo "${c.l}" es obligatorio.`);
      if (v === '') v = null;
      else if (c.b) v = v === 'true';
      else if (c.t === 'number' || c.n) {
        v = Number(v.replace(',', '.'));
        if (Number.isNaN(v)) throw new Error(`El campo "${c.l}" debe ser un número.`);
        if (c.max != null && v > c.max) throw new Error(`El campo "${c.l}" no puede ser mayor que ${c.max}.`);
      }
      if (!c.virtual) datos[c.k] = v;
    });
    return datos;
  }

  function botonesEdicion(tipo, reg) {
    if (S.editando === tipo) {
      return `<button class="btn btn-primario btn-peq" data-accion="guardar" data-tipo="${tipo}">Guardar</button>
              <button class="btn btn-borde btn-peq" data-accion="cancelar" data-tipo="${tipo}">Cancelar</button>`;
    }
    return puedeEditar(reg)
      ? `<button class="btn btn-borde btn-peq" data-accion="editar" data-tipo="${tipo}">Editar</button>`
      : '<span class="chip chip-verde">Solo lectura</span>';
  }

  // Motivo de la diferencia entre área SIG y declarada (sql/55). Se pide desde el 10 %.
  const MOTIVO_DIF = [
    ['aproximada', 'La familia dio un área aproximada'],
    ['documento', 'El documento (escritura, título o carta) tiene otra área'],
    ['no_recorrido', 'No se pudo recorrer todo el lindero'],
    ['otros_predios', 'El área declarada incluye otros predios o lotes'],
    ['compraventa', 'Hubo compras, ventas o divisiones del predio'],
    ['otro', 'Otro motivo']];
  function pctDifArea(r) {
    const s = Number(r && r.area_sig_ha), d = Number(r && r.area_declarada_ha);
    return s > 0 && d > 0 ? (s - d) / d * 100 : null;
  }
  const pideMotivoDif = (r) => r && r.geojson && pctDifArea(r) !== null && Math.abs(pctDifArea(r)) >= 10;
  function bloqueDifArea(p, puede) {
    if (!pideMotivoDif(p)) return '';
    const pct = pctDifArea(p);
    const cab = `<b>Diferencia de área:</b> ${num(p.area_sig_ha, 2)} ha dibujadas frente a ${num(p.area_declarada_ha, 2)} ha declaradas (${textoDif(pct)}).`;
    if (S.editando === 'difarea') {
      return `<div class="dif-area editando">${cab}
        <label>¿Por qué no coinciden?<select id="dif-motivo"><option value="">Seleccione…</option>${MOTIVO_DIF.map(([v, t]) =>
          `<option value="${v}"${p.dif_area_motivo === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label>Explicación<textarea id="dif-nota" rows="3" placeholder="Ej.: la familia calcula 20 ha de memoria; el lindero norte va por el caño y no por la cerca.">${esc(p.dif_area_nota || '')}</textarea></label>
        <div class="acciones"><button class="btn btn-primario btn-peq" data-accion="guardar-difarea">Guardar</button>
          <button class="btn btn-borde btn-peq" data-accion="cancelar-difarea">Cancelar</button></div></div>`;
    }
    const motivo = (MOTIVO_DIF.find(([v]) => v === p.dif_area_motivo) || [])[1];
    return `<div class="dif-area${motivo ? '' : ' falta'}">${cab}
      ${motivo ? `<br><b>Motivo:</b> ${esc(motivo)}${p.dif_area_nota ? ' · ' + esc(p.dif_area_nota) : ''}`
        : '<br>Falta explicar por qué no coinciden.'}
      ${puede ? ` <button class="btn btn-borde btn-peq" data-accion="editar-difarea">${motivo ? 'Editar' : 'Explicar la diferencia'}</button>` : ''}</div>`;
  }

  function avisoDif(r) {
    const pct = difArea(r);
    if (pct === null) return '';
    return `<p class="aviso aviso-area">⚠ El área SIG (${num(r.area_sig_ha, 2)} ha) difiere ${textoDif(pct)} del área declarada
      (${num(r.area_declarada_ha, 2)} ha). Es solo un aviso: revise el dibujo o confirme el dato con el productor.</p>`;
  }

  // ---------- Vistas
  function vistaProductor() {
    const p = S.productor;
    const ed = S.editando === 'productor';
    const docPendiente = p.id && /^PEND-/.test(p.num_doc || '');
    let html = docPendiente ? `<p class="aviso">⚠ Este productor se cargó de la encuesta ZAP II sin número de documento
      (código provisional <b>${esc(p.num_doc)}</b>). Pida la cédula en la visita y corríjala con «Editar»;
      revise también que nombres y apellidos queden separados.</p>` : '';
    html += `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>Datos del productor</h2><div class="acciones">${botonesEdicion('productor', p)}</div></div>
      ${htmlForm('productor', p, ed)}
    </div>`;
    if (p.id) {
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>Predios</h2>
          <div class="acciones"><button class="btn btn-acento btn-peq" data-accion="nuevo-predio">＋ Nuevo predio</button></div></div>
        ${S.predios.length ? `<table class="tabla"><thead><tr>
            <th>Código</th><th>Predio</th><th>Municipio</th><th>Vereda</th><th class="num">Área (ha)</th><th class="num">Lotes</th>
          </tr></thead><tbody>${S.predios.map((x) => `<tr data-predio="${esc(x.id)}">
            <td>${esc(x.cod_predio)}${marcaCalidad(x)}${marcaDif(x)}${sinLimite(x) ? ' <span class="marca-pend" title="Pendiente de delimitar">📍</span>' : ''}</td><td>${esc(x.nombre)}</td><td>${esc(x.municipio)}</td><td>${esc(x.vereda || '—')}${x.vereda && x.vereda_validada === false ? ' <small>(por validar)</small>' : ''}</td>
            <td class="num">${num(x.area_sig_ha != null ? x.area_sig_ha : x.area_declarada_ha)}</td><td class="num">${x.n_lotes}</td>
          </tr>`).join('')}</tbody></table>`
          : '<p class="sin-datos">Este productor aún no tiene predios registrados.</p>'}
      </div>`;
    }
    return html;
  }

  function vistaPredio() {
    const p = S.predio;
    if (!p) {
      return `<div class="vacio"><h2>Predios</h2><p>Seleccione un predio en el árbol o registre uno nuevo.</p>
        <button class="btn btn-acento" data-accion="nuevo-predio">＋ Nuevo predio</button></div>`;
    }
    const ed = S.editando === 'predio';
    const areaRef = p.area_sig_ha != null ? p.area_sig_ha : p.area_declarada_ha;
    const exceso = p.area_lotes_ha && areaRef && p.area_lotes_ha > areaRef * 1.001;
    const pct = difArea(p);
    let html = '';
    if (p.id) {
      html += `<div class="resumen">
        <div class="dato"><span>Área declarada</span><b>${num(p.area_declarada_ha)} ha</b></div>
        <div class="dato${pct !== null ? ' alerta-area' : ''}"><span>Área SIG${pct !== null ? ' ⚠ ' + textoDif(pct) : ''}</span><b>${num(p.area_sig_ha)} ha</b></div>
        <div class="dato"><span>Lotes</span><b>${p.n_lotes}</b></div>
        <div class="dato${exceso ? ' alerta' : ''}"><span>Área en lotes</span><b>${num(p.area_lotes_ha)} ha</b></div>
      </div>${avisoDif(p)}`;
      if (!ed) html += tarjetaCalidad(p);
      if (!ed && S.pps) html += tarjetaRuta(p);
    }
    html += `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>${p.id ? 'Predio ' + esc(p.cod_predio) : 'Nuevo predio'}</h2>
        <div class="acciones">${p.id && !ed ? '<button class="btn btn-acento btn-peq" data-accion="ficha">Ficha predial</button>' : ''}${p.id && !ed && S.ficha
          ? `<button class="btn btn-borde btn-peq" data-accion="abrir-ficha" title="Guardada el ${esc(new Date(S.ficha.generado_en).toLocaleString('es-CO'))} (versión ${esc(S.ficha.version)})">📄 Ficha guardada</button>` : ''}${botonesEdicion('predio', p)}${p.id && !ed && esAdmin() && p.geojson
          ? '<button class="btn btn-borde btn-peq" data-accion="kml-predio" title="Solo administrador: límite del predio y sus lotes en KML, para Google Earth">🌍 KML</button>' : ''}${p.id && !ed && esAdmin()
          ? '<button class="btn btn-peligro btn-peq" data-accion="borrar-predio">Eliminar predio</button>' : ''}</div></div>
      ${htmlForm('predio', p, ed)}
    </div>`;
    if (p.id && !ed) html += tarjetaDocumentos(p) + tarjetaAnexo4(p);
    if (p.id) {
      const puede = puedeEditar(p);
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>Límite del predio</h2><div class="acciones">
          ${p.geojson
            ? `<button class="btn btn-borde btn-peq" data-accion="ver-predio">Ver en el mapa</button>
               ${puede ? '<button class="btn btn-borde btn-peq" data-accion="editar-forma" data-tipo="predio">Editar límite</button>' : ''}
               ${puede ? '<button class="btn btn-borde btn-peq" data-accion="quitar-limite" title="Borra el límite y lo dibujado; el predio y su punto GPS se conservan">Quitar límite</button>' : ''}`
            : (puede ? '<button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="predio">Dibujar límite en el mapa</button>' : '')}
          ${puede && esAdmin() ? '<button class="btn btn-borde btn-peq" data-accion="gps-celular" title="Estando en la finca: toma la ubicación del celular y la envía como corrección del punto">📍 Corregir punto con mi GPS</button>' : ''}
        </div></div>
        ${p.geojson && (p.delimitado_por || p.delimitado_en) ? `<p class="delimitado">✏️ Delimitado${p.delimitado_por ? ' por <b>' + esc(p.delimitado_por) + '</b>' : ''}${p.delimitado_en
          ? ' el ' + esc(new Date(p.delimitado_en).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })) : ''}</p>` : ''}
        ${puede ? guia('limite', !p.geojson) : ''}
        ${bloqueDifArea(p, puede)}
        ${veHumboldt() ? `<div id="bloqueHum">${htmlHumboldt()}</div>` : ''}
        <p class="sin-datos">${p.geojson
          ? 'El código, el área SIG y la ubicación se calculan automáticamente a partir del límite.'
          : (p.latitud != null
            ? `<b>Pendiente de delimitar.</b> El punto naranja del mapa es la ubicación GPS de la visita
               (${num(p.latitud, 6)}, ${num(p.longitud, 6)}). Recorra el lindero con el productor y dibújelo,
               o cárguelo desde un archivo (botón de carpeta del mapa).`
            : 'Este predio todavía no tiene límite. Dibújelo en el mapa o cárguelo desde un archivo (botón de carpeta del mapa).')}</p>
      </div>`;
      if (!ed) html += tarjetaZonificacion(p) + tarjetaDeterminantes(p) + tarjetaSuelos(p);
      html += tarjetaPlancha(p);
      html += tarjetaCaracterizacion();
      // La selección del predio (criterios y habilitantes) solo la ven coordinadores y administrador
      if (S.pps) html += tarjetaContexto() + (veSeguimiento() ? tarjetaSeleccion() : '');
      if (p.vereda && p.vereda_validada === false) {
        html += `<p class="aviso">La vereda <b>${esc(p.vereda)}</b> está <b>por validar</b>: la agregó un técnico o viene
          con dudas de la cartografía oficial.${esCoordinador() && !ed
            ? ` <button class="btn btn-borde btn-peq" data-accion="validar-vereda">✓ Validar vereda</button>` : ''}</p>`;
      }
    }
    return html;
  }

  // ---------- Determinantes ambientales (Corpoamazonia) del predio
  // La base devuelve solo lo que cae en el predio (sql/38): con límite, hectáreas y
  // forma recortada; sin límite, lo que cae en el punto GPS. Un renglón por categoría,
  // ordenado de lo más restrictivo (nivel 1) a lo que es solo precaución (nivel 3).
  // Un color por categoría (no por nivel) y relleno rayado, para no confundirlas entre sí
  // ni con los lotes (que van con relleno sólido). El nivel va como etiqueta de texto.
  const NIVEL_DET = { 1: 'Restricción', 2: 'Manejo', 3: 'Precaución' };
  const COLOR_CAT_DET = {
    'Zona A': '#5e2a84', 'Zona B': '#8e44ad', 'Zona C': '#b07cc6',
    'Bosque para protección': '#1b5e20', 'Corredor de restauración y preservación': '#43a047',
    'Área seminatural para restaurar': '#9e9d24', 'Bosque en riesgo de deforestación': '#ef6c00',
    'Humedal Permanente Abierto': '#0d47a1', 'Humedal Permanente Bajo Dosel': '#29b6f6', 'Humedal': '#1565c0',
    'Microcuenca abastecedora': '#3949ab',
    'Preservar': '#ad1457', 'Proteger (alta oferta de servicios ecosistémicos)': '#c2185b',
    'Proteger con uso sostenible': '#e91e63', 'Restaurar': '#f06292', 'Producir con reconversión': '#ff8a65',
    'Rehabilitar': '#8d6e63', 'Recuperar': '#a1887f', 'Protección': '#00838f', 'Restauración': '#26c6da',
    'Inundación': '#d32f2f', 'Movimientos en masa': '#6d4c41', 'Avenida torrencial': '#bf360c',
    // POMCA Río Medio y Bajo Ariari (Cormacarena)
    'Áreas de importancia ambiental': '#1b5e20', 'Áreas complementarias para la conservación': '#558b2f',
    'Áreas con reglamentación especial': '#33691e', 'Áreas protegidas (SINAP)': '#004d40',
    'Áreas de amenazas naturales': '#c62828', 'Áreas de restauración ecológica': '#00897b',
    'Áreas de recuperación para el uso múltiple': '#8d6e63', 'Áreas agrosilvopastoriles': '#c0a000',
    'Áreas agrícolas': '#f57c00', 'Áreas urbanas': '#757575'
  };
  const COLOR_GRUPO_DET = {
    'Reserva Forestal Ley 2ª': '#8e44ad', 'Área protegida': '#00695c', 'Bosque natural remanente': '#43a047',
    'Humedal': '#1565c0', 'Área de importancia estratégica (acueducto)': '#3949ab',
    'Distrito de Conservación de Suelos y Aguas (DCSAC)': '#6d4c41', 'Área forestal protectora': '#00838f',
    'Zonificación ambiental (bases técnicas MADS)': '#c2185b', 'Zonificación ambiental PDET (MADS, 2021)': '#c2185b', 'Área de Manejo Especial La Macarena (AMEM)': '#e07b24', 'Amenaza': '#d32f2f',
    'POMCA Río Medio y Bajo Ariari': '#f57c00', 'DMI Macarena Norte · subzonas POF': '#2e7d32',
    'Núcleo de Desarrollo Forestal y de la Biodiversidad': '#6a8f3a'
  };
  // En el DCSAC «Preservar» y «Restaurar» van en café, para no confundirlos con los de las bases técnicas
  // Zonificación ambiental (BTZA): colores oficiales del Plan de Zonificación Ambiental (MADS).
  // La capa de Corpoamazonia usa nombres cortos («Preservar»…): se leen con su categoría oficial.
  const COLOR_BTZA = {
    'Preservación': '#38a800', 'Restauración': '#00ffc5', 'Uso sostenible para el aprovechamiento de la biodiversidad': '#ff7e7e',
    'Uso sostenible para el desarrollo': '#ffaa00', 'Protección por Alta Oferta de SSEE': '#c500ff',
    'Protección con uso sostenible': '#aaff00', 'Uso productivo con reconversión': '#ffff00',
    'Uso productivo': '#a86f00', 'Uso productivo con protección': '#b6b846'
  };
  const ALIAS_BTZA = {
    'Preservar': 'Preservación', 'Restaurar': 'Restauración', 'Proteger (alta oferta de servicios ecosistémicos)': 'Protección por Alta Oferta de SSEE',
    'Proteger con uso sostenible': 'Protección con uso sostenible', 'Producir con reconversión': 'Uso productivo con reconversión'
  };
  const GRUPO_BTZA = 'Zonificación ambiental PDET (MADS, 2021)';
  const GRUPO_BTZA_CORPO = 'Zonificación ambiental (bases técnicas MADS)';
  const esBTZA = (d) => d.grupo === GRUPO_BTZA || d.grupo === GRUPO_BTZA_CORPO;
  const catBTZA = (c) => ALIAS_BTZA[c] || c;
  // AMEM (Decreto 1989 de 1989): un color por tipo de zona
  const GRUPO_AMEM = 'Área de Manejo Especial La Macarena (AMEM)';
  const colorAMEM = (c) => /^PNN/.test(c) ? '#1b5e20' : /^Preservación/.test(c) ? '#2e7d32'
    : /^Recuperación para la Preservación/.test(c) ? '#a0522d' : /^Recuperación para la Producción/.test(c) ? '#e07b24' : '#f2c14e';
  // DMI Macarena Norte (subzonas del Plan de Ordenamiento Forestal)
  const GRUPO_DMI_POF = 'DMI Macarena Norte · subzonas POF';
  const colorPOF = (c) => /^Subzona de preservación/.test(c) ? '#2e7d32' : /^Subzona de restauración/.test(c) ? '#00897b' : '#c0a000';
  // Acción que recomienda cada determinante: sale del inicio de la indicación («Conservar: …»)
  // y, en el AMEM, del tipo de zona. Sirve para que el técnico vea de un vistazo qué hacer en el predio.
  const ACCIONES = ['Conservación', 'Restauración', 'Restauración y producción', 'Uso sostenible del bosque', 'Producción sostenible'];
  const CLASE_ACCION = { 'Conservación': 'cons', 'Restauración': 'rest', 'Restauración y producción': 'repr',
    'Uso sostenible del bosque': 'bosq', 'Producción sostenible': 'prod' };
  function accionDet(d) {
    const t = d.indicacion || '';
    if (/^Conservar/.test(t)) return 'Conservación';
    if (/^Restaurar y producir/.test(t)) return 'Restauración y producción';
    if (/^Restaurar/.test(t)) return 'Restauración';
    if (/^Producir/.test(t)) return 'Producción sostenible';
    if (/^Uso sostenible del bosque/.test(t)) return 'Uso sostenible del bosque';
    if (d.grupo === GRUPO_AMEM) {
      const c = d.categoria || '';
      return /^PNN|^Preservación/.test(c) ? 'Conservación' : /^Recuperación para la Preservación/.test(c) ? 'Restauración'
        : /^Recuperación para la Producción/.test(c) ? 'Restauración y producción' : 'Producción sostenible';
    }
    return null;
  }
  const colorDet = (d) => (d.grupo === GRUPO_AMEM ? colorAMEM(d.categoria || '') : d.grupo === GRUPO_DMI_POF ? colorPOF(d.categoria || '') : esBTZA(d) ? COLOR_BTZA[catBTZA(d.categoria)]
    : d.grupo && d.grupo.indexOf('DCSAC') >= 0
      ? ({ Preservar: '#4e342e', Restaurar: '#795548' }[d.categoria] || COLOR_CAT_DET[d.categoria])
      : COLOR_CAT_DET[d.categoria]) || COLOR_GRUPO_DET[d.grupo] || '#546e7a';
  // Qué significa cada categoría de la zonificación ambiental (bases técnicas MADS, capa BTZA).
  // Resumen del Plan de Zonificación Ambiental, tablas de las págs. 53 a 83.
  // fuera: fuera de la frontera agrícola · condic: frontera agrícola condicionada · prod: zona para producir.
  // ap: qué se le dice a una acción productiva en esa zona.
  const INFO_BTZA = {
    'Preservación': { fuera: true, f: 'Fuera de la frontera agrícola.',
      t: 'Áreas clave por los servicios ambientales que prestan. Se busca mantener su estado natural, con la menor intervención posible. Hacen parte de áreas de especial interés ambiental (parques, reservas, Ley 2ª, páramos). No se permiten actividades agropecuarias. Las autoridades ambientales promueven acuerdos de conservación, incentivos y pago por servicios ambientales con las familias que viven allí o al lado.' },
    'Restauración': { fuera: true, f: 'Fuera de la frontera agrícola.',
      t: 'Áreas de especial interés ambiental donde se busca recuperar el bosque y los ecosistemas, de forma asistida o dejando que se regeneren solos. No se permiten actividades agropecuarias. Se promueven acuerdos de conservación, incentivos y pago por servicios ambientales.' },
    'Protección por Alta Oferta de SSEE': { fuera: true, f: 'Fuera de la frontera agrícola.',
      t: 'Bosques primarios poco o nada intervenidos que hoy no tienen una figura de protección, pero sí las condiciones para ser declarados área protegida u otra estrategia de conservación. Son prioridad de protección.' },
    'Protección con uso sostenible': { condic: true, f: 'Puede entrar a la frontera agrícola solo de forma condicionada.',
      t: 'Bosques primarios o rastrojos sin figura de protección (incluye áreas sustraídas de la Ley 2ª). Se protegen, pero el bosque puede hacer parte de la economía familiar con manejo forestal sostenible y los permisos de la autoridad ambiental. No se permite ganadería ni agricultura extensiva, ni nada que lleve a tumbar monte.' },
    'Uso sostenible para el aprovechamiento de la biodiversidad': { condic: true, f: 'Frontera agrícola condicionada (dentro de un área de especial interés ambiental).',
      t: 'Áreas de especial interés ambiental, como las zonas de la Reserva Forestal de Ley 2ª, donde lo agropecuario se permite de forma condicionada. A corto plazo se busca mejorar las condiciones ecológicas de los sistemas de la economía familiar; a mediano plazo, que el bosque haga parte de esa economía para conservarlo y frenar su pérdida; y a largo plazo, pasar a una economía forestal asociativa y comunitaria y a la agricultura familiar.',
      ap: 'Lo agropecuario se permite de forma condicionada: mejore el sistema con árboles, cercas vivas o sistemas agroforestales, y evite ampliar potreros o tumbar monte. Revise lo que dice la autoridad ambiental para el área.' },
    'Uso sostenible para el desarrollo': { prod: true, f: 'Frontera agrícola condicionada (dentro de un área de especial interés ambiental).',
      t: 'Áreas ya transformadas por el uso agropecuario dentro de un área de especial interés ambiental. Se permiten actividades agrícolas, pecuarias, acuícolas y forestales compatibles con la conservación. A corto y mediano plazo se busca pasar de la ganadería extensiva a sistemas agrosilvopastoriles y de agricultura familiar.',
      ap: 'Se puede producir de forma condicionada: la acción debe ayudar a pasar de la ganadería extensiva a sistemas agrosilvopastoriles, agroforestales o de agricultura familiar.' },
    'Uso productivo con reconversión': { prod: true, f: 'Dentro de la frontera agrícola o en la franja de estabilización.',
      t: 'Áreas con uso agropecuario de mucho tiempo. Se puede producir, pero pasando a prácticas sostenibles que mejoren el suelo y recuperen los servicios ambientales: sistemas agroforestales y silvopastoriles, conexión con las zonas de protección y énfasis en la agricultura familiar.' },
    'Uso productivo': { prod: true, f: 'Dentro de la frontera agrícola o en la franja de estabilización.',
      t: 'Áreas transformadas por el uso agropecuario de largo tiempo, con condiciones favorables para producir. Se recomiendan prácticas de manejo sostenible que mantengan y recuperen los servicios ambientales.',
      ap: 'Zona para producir: la acción va bien, mejor si incluye prácticas sostenibles (árboles en potreros, cercas vivas, conservación de suelos).' },
    'Uso productivo con protección': { prod: true, f: 'Dentro de la frontera agrícola.',
      t: 'Mosaicos de cultivos, pastos y relictos de bosque o rastrojo dentro de la frontera agrícola que prestan servicios ambientales importantes. Se puede producir, pero manteniendo esos relictos naturales y enriqueciéndolos para que aporten a la economía familiar.',
      ap: 'Se puede producir, pero conservando los relictos de bosque y rastrojo del lote; enriquecerlos con especies del bosque es una buena opción.' }
  };
  const infoBTZA = (d) => (esBTZA(d) ? INFO_BTZA[catBTZA(d.categoria)] : null);

  // Qué dicen las fichas técnicas de las resoluciones de determinantes de Corpoamazonia (8 municipios).
  // Resumen de las «Directrices de manejo»; el detalle está en la resolución de cada municipio.
  const CORPO_GRUPO = {
    'Humedal': 'Debe tener una franja protectora de mínimo 30 m alrededor, medida desde la cota máxima de inundación. Sus usos principales son la conservación, el uso sostenible, la rehabilitación y la restauración. Si el humedal no tiene plan de manejo, se divide en zonas de preservación, de recuperación y de producción sostenible con condiciones.',
    'Área de importancia estratégica (acueducto)': 'Microcuenca que surte un acueducto. Se admiten usos de preservación, restauración, conocimiento (investigación y educación) y uso sostenible (Res. 0873 de 2014). Se puede conservar mediante compra de predios o pago por servicios ambientales.',
    'Área forestal protectora': 'Es suelo de protección. Incluye 100 m alrededor de los nacimientos y una faja de mínimo 30 m a cada lado de ríos, quebradas y caños, permanentes o no (Decreto 1076 de 2015, art. 2.2.1.1.18.2).',
    'Bosque natural remanente': 'El bosque natural que quedaba en 2010 debe mantenerse y restaurarse.',
    'Reserva Forestal Ley 2ª': 'Reserva Forestal de la Amazonia (Ley 2ª de 1959), zonificada por la Res. 1925 de 2013. Las actividades que se pueden hacer sin sustracción se leen hoy con la Res. 0083 de 2026: vea la tarjeta en el plan de acción.',
    'Área protegida': 'Se rige por su propio acto de declaratoria y su plan de manejo. Consulte con la entidad que la administra antes de proponer cambios de uso.',
    'Amenaza': 'Evite proponer viviendas o infraestructura en estas áreas. En las zonas inundables no se deben ocupar humedales ni madreviejas, y se recomienda restaurar el cauce y su faja.'
  };
  const CORPO_CAT = {
    'Bosque natural remanente|Corredor de restauración y preservación': 'Si el corredor perdió el bosque, se debe restaurar para recuperar la conexión entre bosques.',
    'Bosque natural remanente|Área seminatural para restaurar': 'Área en proceso de recuperación: la orientación es restaurarla.',
    'Bosque natural remanente|Bosque para protección': 'Bosque dentro de la frontera agrícola: es suelo de protección y debe mantenerse.',
    'Bosque natural remanente|Bosque en riesgo de deforestación': 'Bosque en riesgo de perderse hacia 2030: se deben tomar medidas para prevenir la deforestación.',
    'Distrito de Conservación de Suelos y Aguas (DCSAC)|Preservar': 'Solo actividades de bajo impacto: ecoturismo, aviturismo, turismo comunitario, investigación y aprovechamiento de productos no maderables del bosque.',
    'Distrito de Conservación de Suelos y Aguas (DCSAC)|Restaurar': 'Actividades de bajo impacto: investigación, productos no maderables, ecoturismo, actividades agroforestales, agricultura familiar para la seguridad alimentaria y pesca artesanal.',
    'Distrito de Conservación de Suelos y Aguas (DCSAC)|Rehabilitar': 'Actividades de mediano impacto: turismo, sistemas silvopastoriles y agroforestales, agricultura familiar orgánica, acuicultura y pesca artesanal. Recomienda cercas vivas, reforestar las rondas y pasar de silvopastoril a agroforestal.',
    'Distrito de Conservación de Suelos y Aguas (DCSAC)|Recuperar': 'Actividades de mediano y alto impacto: turismo, sistemas silvopastoriles, ganadería con banco de forrajes, agricultura familiar orgánica, acuicultura y pesca artesanal. Recomienda cercas vivas con especies nativas.',
    'Área forestal protectora|Protección': 'Uso recomendado en la capa de Corpoamazonia: protección.',
    'Área forestal protectora|Restauración': 'Uso recomendado en la capa de Corpoamazonia: restauración.'
  };
  const corpoDet = (d) => esBTZA(d) ? null
    : [CORPO_GRUPO[d.grupo], CORPO_CAT[d.grupo + '|' + d.categoria]].filter(Boolean).join(' ') || null;

  // ---------- Suelos: Áreas Homogéneas de Tierras (AHT · IGAC), capa de la geodatabase ZAP (sql/46)
  // Entre más baja la clase y más alto el valor potencial (0-100), mejor la tierra para producir.
  // Clase 13: bancos de arena, islas y pantanos; 14: zona urbana; 16: cuerpos de agua.
  const CLASE_ESPECIAL = { 13: 'Bancos de arena, islas o pantanos', 14: 'Zona urbana', 16: 'Cuerpo de agua', 17: 'Otra área sin clase agrícola' };
  function colorSuelo(c) {
    if (c === 16) return '#1e88e5';
    if (c === 14) return '#757575';
    if (c == null || c >= 13) return '#90a4ae';
    const esc8 = ['#1b5e20', '#2e7d32', '#558b2f', '#7cb342', '#c0ca33', '#fdd835', '#ffb300', '#fb8c00', '#e64a19', '#bf360c'];
    return esc8[Math.max(0, Math.min(esc8.length - 1, c - 3))];
  }
  const textoClase = (s) => CLASE_ESPECIAL[s.clase] || `Clase ${s.clase}${s.vpotencial != null ? ` · valor potencial ${s.vpotencial}` : ''}`;
  function tarjetaSuelos(p) {
    const lista = S.detPredio === p.id ? (S.suelos || []) : [];
    if (!lista.length) return '';
    const conLimite = lista.some((s) => !s.en_punto);
    const lims = [...new Set(lista.filter((s) => (s.pct == null || s.pct >= 10)).flatMap((s) => s.limitantes || []))];
    return `<div class="tarjeta tarjeta-suelos">
      <div class="tarjeta-cab"><h2>Suelos (IGAC)</h2><div class="acciones">${conLimite
        ? `<button class="btn btn-borde btn-peq" data-accion="ver-suelos">${S.verSuelos ? 'Ocultar del mapa' : 'Ver en el mapa'}</button>` : ''}</div></div>
      ${conLimite ? '' : `<p class="sin-datos">Según el <b>punto GPS</b>: cuando se dibuje el límite se calculan las hectáreas.</p>`}
      ${lims.length ? `<p class="suelo-resumen">Limitantes en el predio: ${lims.map((l) => `<span class="chip chip-suelo">${esc(l)}</span>`).join(' ')}</p>` : ''}
      <ul class="det-lista suelo-lista">${lista.map((s, i) => `<li data-suelo="${i}">
        <span class="det-color suelo-color" style="--c:${colorSuelo(s.clase)}"></span>
        <div><b>${esc(textoClase(s))}</b>${s.area_ha != null ? ` <span class="det-ha">${num(s.area_ha, 2)} ha${s.pct != null ? ' · ' + num(s.pct, 0) + ' %' : ''}</span>` : ''}
          <small>Unidad ${esc(s.simbolo || '—')}${(s.limitantes || []).length ? ' · ' + esc(s.limitantes.join(', ')) : ''}</small>
          ${s.descripcion ? `<details class="det-que"><summary>Descripción</summary><p>${esc(s.descripcion)}</p></details>` : ''}</div></li>`).join('')}</ul>
      <p class="det-fuente">Áreas homogéneas de tierras (IGAC), geodatabase ZAP del Instituto Humboldt. Entre más baja la clase y más alto el valor potencial, mejor la tierra para producir. Escala regional: los bordes son aproximados; úselo para orientar el plan junto con lo que dice la familia.</p>
    </div>`;
  }
  let capasSuelo = [];
  function pintarSuelos() {
    if (!capaSuelos) return;
    capaSuelos.clearLayers(); capasSuelo = [];
    if (!S.predio || S.detPredio !== S.predio.id || !S.verSuelos) return;
    (S.suelos || []).forEach((s, i) => {
      if (!s.geojson) return;
      const c = colorSuelo(s.clase);
      capasSuelo[i] = L.geoJSON(s.geojson, { interactive: false,
        style: { color: c, weight: 1.5, opacity: 0.9, fillColor: c, fillOpacity: 0.35 } }).addTo(capaSuelos);
    });
  }
  function resaltarSuelo(i, si) {
    capasSuelo.forEach((c, j) => c && c.setStyle(si
      ? (j === i ? { weight: 3.5, opacity: 1, fillOpacity: 0.6 } : { opacity: 0.2, fillOpacity: 0.08 })
      : { weight: 1.5, opacity: 0.9, fillOpacity: 0.35 }));
  }
  document.addEventListener('mouseover', (e) => {
    const li = e.target.closest && e.target.closest('.suelo-lista li');
    if (li) resaltarSuelo(Number(li.dataset.suelo), true);
  });
  document.addEventListener('mouseout', (e) => {
    const li = e.target.closest && e.target.closest('.suelo-lista li');
    if (li) resaltarSuelo(Number(li.dataset.suelo), false);
  });

  // ---------- Posibilidades de acciones de manejo (sql/47)
  // Mapa guía por reglas a partir de los lotes de hoy y del agua dibujada. Orienta la conversación;
  // la familia decide su finca soñada (no crea lotes ni acciones).
  const POSIB = {
    silvo: ['#d79b2f', 'Sistema silvopastoril'], agrof: ['#ec7a3c', 'Parcela agroforestal'],
    pnmb: ['#2a9d8f', 'Frutos del bosque'], cultivo: ['#c0ca33', 'Cultivo con buenas prácticas'],
    pancoger: ['#8d6e63', 'Pancoger y huerta'], franja: ['#7fb77e', 'Franja de protección del agua'],
    regen: ['#9ccc65', 'Rastrojo: dejar regenerar'], bosque: ['#1e6b2c', 'Bosque: conservar'],
    humedal: ['#4f8fc0', 'Humedal: conservar'], revisar: ['#b0bec5', 'Revisar con la familia']
  };
  const ORDEN_POSIB = ['silvo', 'agrof', 'pnmb', 'cultivo', 'pancoger', 'franja', 'regen', 'bosque', 'humedal', 'revisar'];
  const EST_0083 = { permitida: 'Permitida', con_condiciones: 'Con condiciones', por_revisar: 'Por revisar', no_aplica: 'No requiere' };
  function tarjetaPosibilidades(p) {
    if (!S.pps || !p.geojson) return '';
    const lista = S.posibPredio === p.id ? (S.posib || []) : [];
    if (!lista.length) return '';
    const ley2 = ley2Predio(p);
    // Qué cambia: agrupado por uso de hoy y posibilidad
    const grupos = {};
    lista.forEach((x) => {
      const k = x.uso_hoy + '|' + x.clave + '|' + x.posibilidad;
      (grupos[k] = grupos[k] || Object.assign({}, x, { area_ha: 0 })).area_ha += Number(x.area_ha);
    });
    const filas = Object.values(grupos).sort((a, b) => ORDEN_POSIB.indexOf(a.clave) - ORDEN_POSIB.indexOf(b.clave) || b.area_ha - a.area_ha);
    // Hectáreas por línea PDEA: hoy frente a la posibilidad
    const lineas = {};
    const sumar = (l, campo, ha) => { const k = l || 'Conservación o sin línea'; lineas[k] = lineas[k] || { hoy: 0, prop: 0 }; lineas[k][campo] += ha; };
    lista.forEach((x) => { sumar(x.linea_hoy || (x.uso_hoy === 'Área en descanso' ? 'Descanso' : null), 'hoy', Number(x.area_ha)); sumar(x.clave === 'franja' ? null : x.linea_prop, 'prop', Number(x.area_ha)); });
    const maxL = Math.max(...Object.values(lineas).map((v) => Math.max(v.hoy, v.prop)), 0.01);
    const lineasOrd = Object.entries(lineas).sort((a, b) => (a[0].startsWith('Conservación') ? 1 : 0) - (b[0].startsWith('Conservación') ? 1 : 0) || b[1].prop - a[1].prop);
    const franjaHa = lista.filter((x) => x.clave === 'franja').reduce((t, x) => t + Number(x.area_ha), 0);
    const aSig = Number(p.area_sig_ha), aDec = Number(p.area_declarada_ha);
    const notas = [];
    if (ley2.length) notas.push([`El predio está en Reserva Forestal Ley 2ª${ley2[0].categoria ? ', ' + esc(ley2[0].categoria) : ''}.`,
      'Las acciones se leen con la Res. 0083 de 2026; el silvopastoril queda «por revisar» porque la norma no nombra la ganadería (catálogo de Sigpredial).']);
    if (franjaHa > 0) notas.push([`Franja de protección del agua: ${num(franjaHa, 2)} ha.`,
      'Se tomaron 30 m a cada lado de quebradas, ríos y caños, 100 m alrededor de los nacimientos y 30 m alrededor de los humedales dibujados (Decreto 1076 de 2015, art. 2.2.1.1.18.2). Solo se le quitó a lo productivo; bosque, rastrojo, humedal y frutos del bosque quedan como están.']);
    else notas.push(['No hay quebradas, ríos, caños ni nacimientos dibujados.', 'Si el predio tiene agua, dibújela en Elementos: así se calcula la franja de protección.']);
    if (aSig > 0 && aDec > 0 && Math.abs(aSig - aDec) / aDec > 0.3) notas.push([`Área: ${num(aSig, 1)} ha dibujadas frente a ${num(aDec, 1)} ha declaradas.`,
      p.dif_area_motivo ? 'Motivo: ' + ((MOTIVO_DIF.find(([v]) => v === p.dif_area_motivo) || [])[1] || '') + (p.dif_area_nota ? '. ' + p.dif_area_nota : '') + '.'
        : 'Conviene confirmar el límite con la familia antes de concertar la propuesta.']);
    const inund = (S.detPredio === p.id ? S.suelos || [] : []).filter((x) => (x.limitantes || []).includes('Inundaciones')).reduce((t, x) => t + Number(x.area_ha || 0), 0);
    if (inund >= 0.5) notas.push([`Suelos: ${num(inund, 1)} ha con inundaciones según el IGAC.`, 'Tenga en cuenta las inundaciones al ubicar cultivos, potreros e infraestructura.']);
    return `<div class="tarjeta tarjeta-posib">
      <div class="tarjeta-cab"><h2>Posibilidades de acciones de manejo</h2><div class="acciones">
        <button class="btn btn-borde btn-peq" data-accion="ver-posibilidades">${S.verPosib ? 'Ocultar del mapa' : 'Ver en el mapa'}</button></div></div>
      <p class="sin-datos">Sale de los lotes de hoy y del agua dibujada, con las líneas del PDEA Caquetá 2024–2027. Úsela para conversar con la familia antes de dibujar la finca soñada.</p>
      <div class="posib-leyenda">${ORDEN_POSIB.filter((k) => lista.some((x) => x.clave === k)).map((k) =>
        `<span><i class="posib-color${k === 'franja' ? ' rayado' : ''}" style="--c:${POSIB[k][0]}"></i>${esc(POSIB[k][1])}</span>`).join('')}</div>
      <h3 class="posib-sub">Qué cambia, lote por lote</h3>
      <div class="tabla-scroll"><table class="tabla posib-tabla"><thead><tr><th>Hoy</th><th>Posibilidad</th><th>Línea PDEA</th>${ley2.length ? '<th>Res. 0083</th>' : ''}<th class="num">ha</th></tr></thead><tbody>
        ${filas.map((x) => `<tr><td>${esc(x.uso_hoy)}</td>
          <td><i class="posib-color${x.clave === 'franja' ? ' rayado' : ''}" style="--c:${POSIB[x.clave] ? POSIB[x.clave][0] : '#999'}"></i>${esc(x.posibilidad)}${x.accion && x.accion !== x.posibilidad ? `<small>Acción del catálogo: ${esc(x.accion)}</small>` : ''}</td>
          <td>${esc(x.clave === 'franja' ? '— (conservación)' : (x.linea_prop || '— (conservación)'))}</td>
          ${ley2.length ? `<td>${esc(EST_0083[x.res0083_estado] || '—')}${x.res0083_num ? ` <small>num. ${esc(x.res0083_num)}</small>` : ''}</td>` : ''}
          <td class="num"><b>${num(x.area_ha, 2)}</b></td></tr>`).join('')}</tbody></table></div>
      <h3 class="posib-sub">Hectáreas por línea PDEA</h3>
      <div class="posib-barras">${lineasOrd.map(([l, v]) => `<div class="pb-fila"><span>${esc(l)}</span><div>
          <div class="pb-barra hoy" style="width:${(100 * v.hoy / maxL).toFixed(1)}%"></div><em>${v.hoy ? num(v.hoy, 1) : '—'}</em></div><div>
          <div class="pb-barra prop" style="width:${(100 * v.prop / maxL).toFixed(1)}%"></div><em>${v.prop ? num(v.prop, 1) : '—'}</em></div></div>`).join('')}
        <p class="det-fuente">Barra clara: hoy · barra fuerte: posibilidad</p></div>
      ${notas.map(([t, n]) => `<p class="posib-nota"><b>${t}</b> ${esc(n)}</p>`).join('')}
      <p class="posib-pie">Esta es una ayuda para que el técnico oriente a la familia sobre las acciones de manejo posibles en su predio. En últimas, <b>la familia es quien define</b> su finca soñada y las acciones de su plan.</p>
    </div>`;
  }
  function pintarPosibilidades() {
    if (!capaPosib) return;
    capaPosib.clearLayers();
    if (!S.predio || S.posibPredio !== S.predio.id || !S.verPosib) return;
    (S.posib || []).forEach((x) => {
      if (!x.geojson) return;
      const c = (POSIB[x.clave] || ['#999'])[0];
      L.geoJSON(x.geojson, { interactive: false, style: x.clave === 'franja'
        ? { color: c, weight: 1, fillColor: patronDet(c, 45), fillOpacity: 0.9 }
        : { color: '#ffffff', weight: 1, fillColor: c, fillOpacity: 0.7 } }).addTo(capaPosib);
    });
  }

  // Fila de la lista de determinantes / zonificación (i = posición en S.determinantes, para resaltar en el mapa)
  function filaDet(d, i) {
    const pdet = d.grupo === GRUPO_BTZA;
    return `<li data-det="${i}">
        <span class="det-color" style="--c:${colorDet(d)};--a:${(d.geojson ? ANGULOS_DET[i % ANGULOS_DET.length] : 45) + 90}deg"></span>
        <div><b>${esc(pdet ? d.categoria : d.grupo)}</b>${!pdet && d.categoria && d.categoria !== d.grupo ? ' · ' + esc(d.categoria) : ''}${d.area_ha != null
          ? ` <span class="det-ha">${num(d.area_ha, 2)} ha</span>` : ''}
          ${pdet ? '' : `<span class="det-nivel n${d.nivel}">${esc(NIVEL_DET[d.nivel] || '')}</span>`}${accionDet(d)
            ? `<span class="det-accion a-${CLASE_ACCION[accionDet(d)]}" title="Acción recomendada">${esc(accionDet(d))}</span>` : ''}
          <small>${esc(d.indicacion)}</small>${infoBTZA(d) ? `<details class="det-que"><summary>¿Qué significa?</summary>
            <p><b>${esc(infoBTZA(d).f)}</b> ${esc(infoBTZA(d).t)}</p>
            <p class="det-que-fuente">Plan de Zonificación Ambiental (MADS), escala 1:100.000: orienta, no es un límite exacto.</p></details>` : ''}${corpoDet(d)
            ? `<details class="det-que"><summary>¿Qué dice Corpoamazonia?</summary><p>${esc(corpoDet(d))}</p>
            <p class="det-que-fuente">Directrices de manejo de las fichas técnicas de la resolución de determinantes del municipio.</p></details>` : ''}</div></li>`;
  }
  function tarjetaDeterminantes(p) {
    const todas = S.detPredio === p.id ? (S.determinantes || []) : [];
    const lista = todas.map((d, i) => [d, i]).filter(([d]) => d.grupo !== GRUPO_BTZA);
    if (!lista.length) return '';
    const conLimite = lista.some(([d]) => !d.en_punto);
    const fuentes = [...new Set(lista.map(([d]) => d.fuente))].join(' · ');
    const hay = new Set(lista.map(([d]) => accionDet(d)));
    const acciones = ACCIONES.filter((a) => hay.has(a));
    return `<div class="tarjeta tarjeta-det">
      <div class="tarjeta-cab"><h2>Determinantes ambientales</h2><div class="acciones">${conLimite
        ? `<button class="btn btn-borde btn-peq" data-accion="ver-determinantes">${S.verDeterminantes === false ? 'Ver en el mapa' : 'Ocultar del mapa'}</button>` : ''}</div></div>
      ${conLimite ? '' : `<p class="sin-datos">Según el <b>punto GPS</b>: cuando se dibuje el límite se calculan las hectáreas.</p>`}
      ${acciones.length ? `<p class="det-acciones">Acciones recomendadas en el predio: ${acciones.map((a) =>
        `<span class="det-accion a-${CLASE_ACCION[a]}">${esc(a)}</span>`).join(' ')}</p>` : ''}
      <ul class="det-lista">${lista.map(([d, i]) => filaDet(d, i)).join('')}</ul>
      ${lista.length > 1 ? '<p class="det-fuente"><b>Si dos determinantes se cruzan, manda la de mayor protección</b> (regla de las determinantes ambientales).</p>' : ''}
      <p class="det-fuente">${esc(fuentes)}. Escala 1:25.000 a 1:100.000: los bordes son aproximados.${conLimite ? ' Pase el cursor por cada renglón para resaltarlo en el mapa.' : ''}</p>
    </div>`;
  }
  // Zonificación ambiental PDET (MADS, capa BTZA) en su propia tarjeta, con colores oficiales
  function tarjetaZonificacion(p) {
    const todas = S.detPredio === p.id ? (S.determinantes || []) : [];
    const lista = todas.map((d, i) => [d, i]).filter(([d]) => d.grupo === GRUPO_BTZA);
    if (!lista.length) return '';
    const conLimite = lista.some(([d]) => !d.en_punto);
    const total = lista.reduce((t, [d]) => t + Number(d.area_ha || 0), 0);
    return `<div class="tarjeta tarjeta-det tarjeta-zon">
      <div class="tarjeta-cab"><h2>Zonificación ambiental (PDET)</h2><div class="acciones">${conLimite
        ? `<button class="btn btn-borde btn-peq" data-accion="ver-zonificacion">${S.verZonificacion === false ? 'Ver en el mapa' : 'Ocultar del mapa'}</button>` : ''}</div></div>
      ${conLimite ? '' : `<p class="sin-datos">Según el <b>punto GPS</b>: cuando se dibuje el límite se calculan las hectáreas.</p>`}
      <ul class="det-lista">${lista.map(([d, i]) => filaDet(d, i).replace('</span>\n          ', `${conLimite && total > 0 ? ` · ${num(100 * Number(d.area_ha || 0) / total, 0)} %` : ''}</span>\n          `)).join('')}</ul>
      <p class="det-fuente">Plan de Zonificación Ambiental PDET (MADS, 2021), escala 1:100.000: orienta el plan, no es un límite exacto.${conLimite ? ' Pase el cursor por cada renglón para resaltarlo en el mapa.' : ''}</p>
    </div>`;
  }
  // Rayado diagonal del color de la categoría (patrón SVG dentro del mismo dibujo del mapa)
  const ANGULOS_DET = [45, -45, 90, 0, 22, -68];
  function patronDet(color, angulo) {
    const id = 'det-' + color.slice(1) + '-' + String(angulo).replace('-', 'm');
    const svg = map.getRenderer(capaDeterminantes)._container;
    if (!svg || svg.querySelector('#' + id)) return 'url(#' + id + ')';
    let defs = svg.querySelector('defs');
    if (!defs) { defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs'); svg.insertBefore(defs, svg.firstChild); }
    const pat = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
    pat.setAttribute('id', id); pat.setAttribute('patternUnits', 'userSpaceOnUse');
    pat.setAttribute('width', '9'); pat.setAttribute('height', '9'); pat.setAttribute('patternTransform', 'rotate(' + angulo + ')');
    pat.innerHTML = `<rect width="9" height="9" fill="${color}" fill-opacity="0.12"/><line x1="0" y1="0" x2="0" y2="9" stroke="${color}" stroke-width="3.5"/>`;
    defs.appendChild(pat);
    return 'url(#' + id + ')';
  }
  let capasDet = [];
  function pintarDeterminantes() {
    if (!capaDeterminantes) return;
    capaDeterminantes.clearLayers();
    capasDet = [];
    if (!S.predio || S.detPredio !== S.predio.id) return;
    (S.determinantes || []).forEach((d, i) => {
      if (!d.geojson) return;
      if (d.grupo === GRUPO_BTZA ? S.verZonificacion === false : S.verDeterminantes === false) return;
      const c = colorDet(d);
      const capa = L.geoJSON(d.geojson, { interactive: false,
        style: { color: c, weight: 2, opacity: 0.9, dashArray: '6 4', fillColor: patronDet(c, ANGULOS_DET[i % ANGULOS_DET.length]), fillOpacity: 0.75 } });
      capasDet[i] = capa;
    });
    // lo más restrictivo encima
    capasDet.slice().reverse().forEach((c) => c && c.addTo(capaDeterminantes));
  }
  function resaltarDet(i, si) {
    capasDet.forEach((c, j) => c && c.setStyle(si
      ? (j === i ? { weight: 4, opacity: 1, fillOpacity: 1, dashArray: null } : { opacity: 0.15, fillOpacity: 0.1 })
      : { weight: 2, opacity: 0.9, fillOpacity: 0.75, dashArray: '6 4' }));
  }
  document.addEventListener('mouseover', (e) => {
    const li = e.target.closest && e.target.closest('.det-lista li[data-det]');
    if (li) resaltarDet(Number(li.dataset.det), true);
  });
  document.addEventListener('mouseout', (e) => {
    const li = e.target.closest && e.target.closest('.det-lista li[data-det]');
    if (li && !li.contains(e.relatedTarget)) resaltarDet(-1, false);
  });

  // ---------- Caracterización (encuesta de Kobo) del predio
  const ETQ_KOBO = {
    fecha_visita: 'Fecha de la visita', tecnico: 'Técnico', informante_nombre: 'Responde', informante_relacion: 'Relación',
    personas_hogar: 'Personas en el hogar', mujeres: 'Mujeres', ninos: 'Niños y niñas (<14)', jovenes: 'Jóvenes (14-28)',
    adultos_mayores: 'Adultos mayores', discapacidad: 'Con discapacidad', grupo_diferencial: 'Grupo diferencial',
    mujer_cabeza: 'Jefatura femenina', servicios: 'Servicios', fuente_agua_consumo: 'Agua para consumo',
    infraestructura: 'Infraestructura', acceso_via: 'Acceso vial', area_declarada_ha: 'Área declarada (ha)',
    lineas_productivas: 'Líneas productivas', autoconsumo: 'Autoconsumo', huerta: 'Huerta / pancoger',
    principal_ingreso: 'Principal ingreso', asistencia_tecnica: 'Asistencia técnica', pertenece_asociacion: 'Asociación',
    nombre_asociacion: 'Cuál asociación', tiene_fuentes: 'Fuentes hídricas', tiene_conservacion: 'Áreas de conservación',
    area_conservacion_ha: 'Conservación (ha)', tiene_degradadas: 'Áreas degradadas', tipo_degradacion: 'Tipo de degradación',
    conectividad: 'Conectividad ecológica', determinantes: 'Determinantes ambientales', conflicto_uso: 'Conflicto de uso',
    problematicas: 'Problemáticas', oportunidades: 'Oportunidades', intereses_familia: 'Intereses de la familia',
    observaciones_generales: 'Observaciones', persona_contacto: 'Contacto visita 2', nucleo_zap: 'Núcleo ZAP'
  };
  const RESUMEN_KOBO = ['fecha_visita', 'tecnico', 'personas_hogar', 'mujeres', 'jovenes', 'area_declarada_ha',
    'lineas_productivas', 'principal_ingreso', 'problematicas', 'oportunidades'];
  // Preguntas de selección múltiple: Kobo envía las opciones separadas por espacios
  const MULTIPLE_KOBO = ['grupo_diferencial', 'servicios', 'infraestructura', 'lineas_productivas',
    'tipo_degradacion', 'determinantes'];
  const valorKobo = (v, k) => {
    if (v == null || v === '') return '—';
    if (Array.isArray(v)) return v.length + ' registro(s)';
    const t = String(v);
    if (t === 'si') return 'Sí'; if (t === 'no') return 'No'; if (t === 'ns') return 'No sabe';
    if (MULTIPLE_KOBO.includes(k)) return t.split(/\s+/).map((x) => x.replace(/_/g, ' ')).join(', ');
    return /^[a-z0-9_]+$/.test(t) ? t.replace(/_/g, ' ') : t;   // código de opción → texto
  };
  // Resumen en la pestaña «Predio»: el detalle completo está en la pestaña «Caracterización»
  function tarjetaCaracterizacion() {
    const lista = S.carac || [];
    const v1 = lista.filter(esVisita1);
    const pend = (S.corrPredio || []).filter((c) => c.estado === 'pendiente').length;
    return `<div class="tarjeta"><div class="tarjeta-cab"><h2>Caracterización</h2>
        <button class="btn btn-borde btn-peq" data-tab="carac">Ver todo</button></div>
      <p>${lista.length - v1.length ? '✓ Línea base (encuesta del Instituto)' : '○ Sin línea base'} ·
        ${v1.length ? `✓ Visita 1 del ${esc(v1[0].fecha_visita || String(v1[0].recibido_en).slice(0, 10))}` : '○ Visita 1 pendiente'}
        ${pend ? ` · <b>${pend} corrección(es) por aprobar</b>` : ''}</p></div>`;
  }
  // La encuesta de un predio de reemplazo (sql/87) trae la Visita 1 completa: cuenta como Visita 1
  const PROY_V1 = ['zap2_visita1', 'zap2_reemplazo'];
  const esVisita1 = (c) => PROY_V1.includes(c.proyecto) || !!(c.datos && PROY_V1.includes(c.datos.proyecto));
  const esReemplazo = (c) => c.proyecto === 'zap2_reemplazo' || !!(c.datos && c.datos.proyecto === 'zap2_reemplazo');
  // Encuesta inicial del formulario «Predio de reemplazo» (selección del predio)
  const REEMPLAZO_INI = [
    ['informante_nombre', 'I-1. Nombre de quien responde'],
    ['informante_relacion', 'I-2. Relación con el propietario', { propietario: 'Propietario(a) o poseedor(a)', familiar: 'Familiar', administrador: 'Administrador(a)', otro: 'Otra persona' }],
    ['hab_voluntaria', 'I-3. ¿La familia participa de manera voluntaria?', 'si_no'],
    ['hab_arraigo', 'I-4. ¿Vive o trabaja de forma permanente en el predio (arraigo)?', 'si_no'],
    ['hab_acceso', 'I-5. ¿El acceso al predio es seguro para el equipo técnico?', 'si_no'],
    ['hab_jac', 'I-6. ¿Está vinculada a la Junta de Acción Comunal?', 'si_no'],
    ['crit_ambiental', 'I-7. Importancia ambiental (0 a 35)'],
    ['crit_territorio', 'I-8. Aporte al territorio (0 a 35)'],
    ['crit_mejora', 'I-9. Posibilidad de mejora (0 a 30)'],
    ['puntaje_seleccion', 'Puntaje de selección (de 100)'],
    ['lineas_productivas', 'I-10. Líneas productivas', { cacao: 'Cacao', cafe: 'Café', cana: 'Caña', caucho: 'Caucho', platano: 'Plátano', yuca: 'Yuca', maiz: 'Maíz', frutales: 'Frutales', palma: 'Palma de aceite', maderables: 'Árboles maderables', pancoger: 'Pancoger / huerta', ganaderia: 'Ganadería', porcicola: 'Porcícola', avicultura: 'Avicultura', piscicultura: 'Piscicultura', apicultura: 'Apicultura / meliponicultura', otra: 'Otra' }],
    ['linea_otra', 'Otra línea productiva'],
    ['terreno', 'I-11. Terreno', { plano: 'Plano', semiplano: 'Semiplano', ondulado: 'Ondulado', quebrado: 'Quebrado (muchas lomas)', mixto: 'Mixto' }],
    ['horas_cabecera', 'I-12. Tiempo a la cabecera municipal (horas)'],
    ['conectividad', 'I-13. ¿Conecta con bosques o áreas naturales vecinas?', 'si_no'],
    ['areas_conservar', 'I-14. Áreas que le gustaría conservar'],
    ['fauna', 'I-15. Animales silvestres que se ven'],
    ['especies_vegetales', 'I-16. Árboles y plantas nativas'],
    ['dispuesto_cambios', 'I-17. ¿Dispuesta a hacer cambios en el manejo del predio?', 'si_no'],
    ['actividad_fortalecer', 'I-18. Actividad productiva a fortalecer'],
    ['apoyo_prioritario', 'I-19. Apoyo prioritario'],
    ['acciones_sostenibilidad', 'I-20. Acciones para que el predio sea más sostenible']];
  const MOTIVO_REEMPLAZO = { renuncia: 'Renunció al proyecto', vendio: 'Vendió o entregó el predio', fallecimiento: 'Falleció',
    no_cumple: 'No cumple las condiciones', no_localizado: 'No fue posible localizarlo', otro: 'Otro' };
  function bloqueReemplazo(d) {
    const op = (o, v) => o === 'si_no' ? ({ si: 'Sí', no: 'No' }[v] || v)
      : o ? String(v).split(/\s+/).map((x) => o[x] || x.replace(/_/g, ' ')).join(', ') : v;
    const filas = REEMPLAZO_INI.filter(([k]) => d[k] != null && d[k] !== '')
      .map(([k, l, o]) => `<tr><th>${esc(l)}</th><td>${esc(op(o, d[k]))}</td></tr>`).join('');
    const motivo = (MOTIVO_REEMPLAZO[d.motivo_reemplazo] || d.motivo_reemplazo || '') + (d.motivo_reemplazo_det ? ': ' + d.motivo_reemplazo_det : '');
    return `<p class="aviso">🔁 Predio de reemplazo: entra en lugar de <b>${esc(d.reemplaza || '')}</b>${d.reemplaza_humboldt ? ' (' + esc(d.reemplaza_humboldt) + ')' : ''}${motivo ? ' · motivo: ' + esc(motivo) : ''}.</p>
      ${filas ? `<details class="todas" open><summary>Encuesta inicial (selección del predio)</summary>
        <table class="tabla tabla-ficha"><tbody>${filas}</tbody></table></details>` : ''}`;
  }

  // Valor de una respuesta de la Visita 1 con la etiqueta de su opción
  function valorV1(campo, v) {
    const V = window.SIP_VISITA1 || { opciones: {} };
    if (v == null || v === '') return '';
    const [, , tipo, lista] = campo;
    const op = (lista && V.opciones[lista]) || {};
    if (tipo === 'select_one') return op[v] || String(v).replace(/_/g, ' ');
    if (tipo === 'select_multiple') return String(v).split(/\s+/).map((x) => op[x] || x.replace(/_/g, ' ')).join(', ');
    if (tipo === 'geopoint') {
      const g = String(v).split(/\s+/);
      return g.length >= 2 ? `${Number(g[0]).toFixed(6)}, ${Number(g[1]).toFixed(6)}${g[3] ? ' (±' + Math.round(Number(g[3])) + ' m)' : ''}` : String(v);
    }
    if (tipo === 'image') return '📷 ' + String(v) + ' (en Kobo)';
    if (tipo === 'archivo') return String(v);
    return String(v);
  }
  function tablaVisita1(d) {
    const V = window.SIP_VISITA1;
    if (!V) return '<p class="sin-datos">No se cargaron las etiquetas del formulario.</p>';
    return V.secciones.map((s, i) => {
      const filas = s.c.filter((c) => d[c[0]] != null && d[c[0]] !== '')
        .map((c) => `<tr><th>${esc(c[1])}</th><td>${esc(c[0] === 'vereda_correcta' ? (d.vereda_nombre || (d[c[0]] === 'otra' ? 'Otra: ' + (d.vereda_otra || '') : d[c[0]])) : valorV1(c, d[c[0]]))}</td></tr>`).join('');
      let extra = '';
      if (s.id === 's7' && Array.isArray(d.cultivo) && d.cultivo.length) {
        extra = `<table class="tabla"><thead><tr>${V.cultivos.map((c) => `<th>${esc(c[1])}</th>`).join('')}</tr></thead><tbody>${
          d.cultivo.map((x) => `<tr>${V.cultivos.map((c) => `<td>${esc(x[c[0]] == null ? '' : x[c[0]])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      }
      if (!filas && !extra) return '';
      return `<details class="todas"${i < 3 ? ' open' : ''}><summary>${esc(s.t)}</summary>
        ${filas ? `<table class="tabla tabla-ficha"><tbody>${filas}</tbody></table>` : ''}${extra}</details>`;
    }).join('');
  }
  function vistaCaracterizacion() {
    const p = S.predio;
    if (!p || !p.id) return '<div class="vacio"><p>Primero seleccione un predio.</p></div>';
    const lista = S.carac || [];
    const corr = S.corrPredio || [];
    const ESTADO = { pendiente: 'por aprobar', aprobada: 'aprobada', rechazada: 'rechazada', reemplazada: 'reemplazada por otra visita' };
    const borrar = (x) => esAdmin() ? `<button class="btn btn-borde btn-peq btn-peligro" data-accion="borrar-encuesta" data-id="${esc(x.id)}"
        title="Administrador: borrar esta encuesta y deshacer lo que cambió en el predio">🗑 Borrar encuesta${x.datos && ES_PRUEBA.test(x.datos.observaciones || '') ? ' (prueba)' : ''}</button>` : '';
    const visitas = lista.filter(esVisita1).map((c) => {
      const d = c.datos || {};
      const suyas = corr.filter((k) => k.caracterizacion_id === c.id);
      return `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>${esReemplazo(c) ? 'Predio de reemplazo · Visita 1' : 'Visita 1'} · ${esc(c.fecha_visita || String(c.recibido_en).slice(0, 10))}</h2>
          <span class="chip${c.estado === 'error' ? ' chip-naranja' : ''}">${esc(c.estado)}</span></div>
        <p class="sin-datos">Técnico: ${esc(c.tecnico || c.kobo_usuario || 'sin dato')} · ${esReemplazo(c) ? 'formulario «Predio de reemplazo»' : 'formulario del Anexo 1 v4'}</p>
        ${c.estado === 'error' ? `<p class="aviso">⚠ ${esc(c.error)}</p>` : ''}
        ${esReemplazo(c) ? bloqueReemplazo(d) : ''}
        ${suyas.length ? `<h3 class="sub">Correcciones a los datos del predio</h3><table class="tabla"><thead><tr><th>Dato</th><th>Antes</th><th>Propuesto</th><th>Estado</th></tr></thead><tbody>${
          suyas.map((k) => `<tr><td>${esc(k.dato_corregido)}</td><td>${esc(k.valor_actual || 'vacío')}</td><td>${esc(k.valor_nuevo)}</td>
            <td>${esc(ESTADO[k.estado] || k.estado)}${k.nota ? ' · «' + esc(k.nota) + '»' : ''}</td></tr>`).join('')}</tbody></table>
          ${esCoordinador() && suyas.some((k) => k.estado === 'pendiente') ? '<p class="sin-datos">Se aprueban desde «✅ Correcciones por aprobar», en el panel.</p>' : ''}` : ''}
        ${d.punto_corregido ? `<p class="aviso">📌 GPS de la encuesta corregido por el administrador el ${esc(String(d.punto_corregido.fecha || '').slice(0, 10))}${d.punto_corregido.nota ? ' · «' + esc(d.punto_corregido.nota) + '»' : ''}. GPS original de Kobo: ${esc(valorV1([0, 0, 'geopoint'], d.punto_kobo_original) || 'sin dato')}.</p>` : ''}
        ${tablaVisita1(d)}
        ${esAdmin() ? `<button class="btn btn-borde btn-peq" data-accion="gps-encuesta" data-id="${esc(c.id)}" title="Administrador: cuando la encuesta se llenó en otro sitio y no en el predio">📌 Corregir GPS de la encuesta</button>` : ''}
        ${borrar(c)}
      </div>`;
    }).join('');
    const base = lista.filter((c) => !esVisita1(c));
    const lineaBase = base.map((c) => {
      const d = c.datos || {};
      const usos = Array.isArray(d.usos_suelo) ? d.usos_suelo : [];
      const fila = (k) => `<tr><th>${esc(ETQ_KOBO[k] || k.replace(/_/g, ' '))}</th><td>${esc(valorKobo(d[k], k))}</td></tr>`;
      const todas = Object.keys(d).filter((k) => !k.startsWith('_') && !k.startsWith('formhub') && !Array.isArray(d[k]) && typeof d[k] !== 'object' && !['meta', 'instanceID',
        'start', 'end', 'today', 'deviceid', 'username', 'firma_consentimiento', 'documento_confirma', 'fuente'].includes(k));
      return `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>Línea base · ${esc(c.formulario || 'encuesta del Instituto')}</h2>
          <span class="chip">${esc(c.fecha_visita || '')}</span></div>
        <table class="tabla tabla-ficha"><tbody>${todas.map(fila).join('')}</tbody></table>
        ${usos.length ? `<h3 class="sub">Usos del suelo declarados</h3><table class="tabla"><thead><tr>
            <th>Uso / cobertura</th><th class="num">Área (ha)</th></tr></thead><tbody>${usos.map((u) =>
            `<tr><td>${esc(valorKobo(u.tipo_uso))}${u.cultivo_cual ? ': ' + esc(valorKobo(u.cultivo_cual)) : ''}</td><td class="num">${num(u.area_uso_ha)}</td></tr>`).join('')}</tbody></table>` : ''}
        ${Array.isArray(d.cultivos) && d.cultivos.length ? `<h3 class="sub">Cultivos</h3><table class="tabla"><thead><tr><th>Cultivo</th><th class="num">Área (ha)</th><th>Año</th></tr></thead><tbody>${
            d.cultivos.map((x) => `<tr><td>${esc(x.cultivo || '')}</td><td class="num">${num(x.ha)}</td><td>${esc(x.anio_siembra || '')}</td></tr>`).join('')}</tbody></table>` : ''}
        ${borrar(c)}
      </div>`;
    }).join('');
    return `<div class="tarjeta"><div class="tarjeta-cab"><h2>Caracterización del predio ${esc(p.cod_predio)}</h2>
        <button class="btn btn-borde btn-peq" data-accion="excel-visita1" title="Todas las encuestas de la Visita 1 y la línea base del departamento, en Excel">📥 Excel Visita 1 · ${esc(NOMBRE_DPTO[String(p.cod_mpio || '').slice(0, 2)] || '')}</button></div>
      <p class="sin-datos">La Visita 1 se suma a la línea base: aquí se ve todo lo que se ha levantado del predio.</p></div>` +
      (visitas || `<div class="tarjeta"><p class="sin-datos">Todavía no ha llegado la Visita 1 de este predio.</p></div>`) +
      (lineaBase || `<div class="tarjeta"><p class="sin-datos">${p.cod_humboldt ? 'No hay línea base cargada.' : 'Este predio se registró en el portal; no tiene línea base del Instituto.'}</p></div>`);
  }

  function vistaLotes() {
    const p = S.predio;
    if (!p || !p.id) return '<div class="vacio"><p>Primero seleccione un predio.</p></div>';
    const total = S.lotes.reduce((s, l) => s + Number(l.area_sig_ha || 0), 0);
    let html = `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>Lotes del predio ${esc(p.cod_predio)}</h2>
        <div class="acciones">
          <button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="lote"${p.geojson ? '' : ' disabled title="Primero dibuje el límite del predio"'}>＋ Dibujar lote</button>
        </div></div>
      ${guia('lotes', !S.lotes.length)}
      ${S.lotes.length ? `<table class="tabla"><thead><tr>
          <th>Lote</th><th>Cultivo / cobertura</th><th class="num">Área (ha)</th><th>Siembra</th>
        </tr></thead><tbody>${S.lotes.map((l) => `<tr data-lote="${esc(l.id)}"${S.lote && S.lote.id === l.id ? ' class="activo"' : ''}>
          <td><b>L${String(l.num_lote).padStart(2, '0')}</b></td>
          <td><span class="punto-color" style="background:${colorLote(l)}"></span>${esc(l.cultivo || '—')}${pend(l)}</td>
          <td class="num">${num(l.area_sig_ha)}</td><td>${textoSiembra(l)}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="2">Total en lotes / área del predio</td>
          <td class="num">${num(total)} / ${num(p.area_sig_ha != null ? p.area_sig_ha : p.area_declarada_ha)}</td><td></td></tr></tfoot></table>`
        : '<p class="sin-datos">Este predio no tiene lotes. Use “Dibujar lote” para trazarlo dentro del predio.</p>'}
    </div>`;

    const l = S.lote && S.lote.escenario !== 'propuesto' ? S.lote : null;
    if (l) {
      const ed = S.editando === 'lote';
      const puede = puedeEditar(l);
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>${l.id ? 'Lote ' + esc(l.cod_lote) : 'Nuevo lote'}${pend(l)}</h2>
          <div class="acciones">${botonesEdicion('lote', l)}
            ${l.id && !ed && puede && l.geojson ? '<button class="btn btn-borde btn-peq" data-accion="editar-forma" data-tipo="lote">Editar forma</button>' : ''}
            ${l.id && !ed && puede && !l.geojson && p.geojson ? '<button class="btn btn-borde btn-peq" data-accion="dibujar-existente">Dibujar forma</button>' : ''}
            ${l.id && !ed ? '<button class="btn btn-peligro btn-peq" data-accion="borrar-lote">Eliminar</button>' : ''}
          </div></div>
        ${!l.id && S.geomLoteNueva ? '<p class="aviso">El polígono dibujado se guardará con este lote.</p>' : ''}
        ${htmlForm('lote', l, ed)}
      </div>`;
    }
    return html;
  }

  // ---------- Contexto del mapa actual (tabla 1): sistema principal, microcuenca, áreas protegidas
  function tarjetaContexto() {
    const ed = S.editando === 'contexto';
    return `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>Contexto del predio</h2>
        <div class="acciones">${botonesEdicion('contexto', S.predio)}</div></div>
      ${htmlForm('contexto', Object.assign({}, S.ppsPredio), ed)}
    </div>`;
  }

  // ---------- Selección del predio (criterios 35/35/30 y habilitantes)
  function tarjetaSeleccion() {
    const ed = S.editando === 'seleccion';
    const r = Object.assign({}, S.ppsPredio);
    return `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>Selección del predio (PPS)</h2>
        <div class="acciones">${botonesEdicion('seleccion', S.predio)}</div></div>
      ${guia('seleccion', ed)}
      ${htmlForm('seleccion', r, ed)}
      <p class="nota">Puntaje = 35 % ambiental + 35 % territorio + 30 % mejora. Los habilitantes son condiciones
        para entrar al programa.</p>
    </div>`;
  }

  // ZARP sugerida por Cormacarena para cada lote de hoy (solo Meta, sql/60): cruza la zona de Cormacarena
  // (AMEM, POMCA Medio y Bajo Ariari, subzonas POF) con el uso actual. Es una propuesta para concertar.
  function tarjetaZARP(p) {
    if (!esMetaPredio(p)) return '';
    const filas = S.zarpPredio === p.id ? (S.zarp || []) : [];
    const lote = (id) => S.lotes.find((l) => l.id === id);
    const zonaPPS = (cod) => (((S.pps && S.pps.zonas) || []).find((z) => z.codigo === cod) || {}).nombre;
    const chip = (z) => z ? `<span class="punto-color" style="background:${esc(COLOR_ZARP[z] || '#ccc')}"></span>${esc(z)}` : '—';
    return `<div class="tarjeta tarjeta-zarp">
      <div class="tarjeta-cab"><h2>Zonificación ZARP sugerida · Cormacarena</h2></div>
      <p class="nota">Según los lineamientos de la Zonificación Ambiental Rural Participativa de Cormacarena
        (Res. PS-GJ.1.2.6.24.1413 de 2024): la zona de cada lote depende de la zona de Cormacarena y de si el uso de hoy
        está o no en conflicto con ella. Es una propuesta para concertar con la familia al dibujar la finca soñada:
        orienta, no regula.</p>
      ${filas.length ? `<table class="tabla tabla-zarp"><thead><tr>
          <th>Lote de hoy</th><th>Zona de Cormacarena</th><th>¿Conflicto de uso?</th><th>ZARP sugerida</th>
        </tr></thead><tbody>${filas.map((z) => { const l = lote(z.lote_id); return `<tr${l ? ` data-lote="${esc(l.id)}"` : ''}>
          <td><b>${l ? nomLote(l) : '—'}</b><br><small>${esc(z.uso || 'Sin uso')}</small></td>
          <td>${z.determinante ? `${esc(z.determinante)}${z.pct != null ? ` <small>(${num(z.pct, 0)} %)</small>` : ''}` : '<small>Sin instrumento de Cormacarena</small>'}</td>
          <td>${z.conflicto === true ? '<span class="chip chip-conflicto">Sí</span>' : z.conflicto === false ? 'No' : '<small>Revisar</small>'}</td>
          <td>${chip(z.zarp)}${z.zona_pps ? `<br><small>Zona PPS: ${esc(zonaPPS(z.zona_pps) || z.zona_pps)}</small>` : ''}
            <br><small class="zarp-motivo">${esc(z.motivo || '')}</small></td></tr>`; }).join('')}</tbody></table>`
        : `<p class="sin-datos">${S.lotes.some((l) => l.geojson) ? 'Calculando…' : 'Dibuje los lotes de hoy para ver la zona ZARP sugerida de cada uno.'}</p>`}
      ${bloqueAcuerdo(p)}
      <ul class="leyenda-zonas zarp-leyenda">${Object.entries(COLOR_ZARP).map(([n, c]) =>
        `<li><span class="punto-color" style="background:${c}"></span>${esc(n)}</li>`).join('')}</ul>
    </div>`;
  }

  // Pregunta de Cormacarena: ¿tiene interés en firmar acuerdos de conservación? (sql/61)
  const OPC_ACUERDO = [['si', 'Sí'], ['no', 'No'], ['ya_tiene', 'Ya tiene']];
  function bloqueAcuerdo(p) {
    const puede = puedeEditar(p);
    return `<div class="acuerdo-cons">
      <p><b>¿Tiene interés en firmar acuerdos de conservación con Cormacarena?</b></p>
      <div class="acuerdo-opciones">${OPC_ACUERDO.map(([v, t]) => `<button type="button" class="btn btn-peq ${p.acuerdo_conservacion === v ? 'btn-acento' : 'btn-borde'}"
        data-accion="acuerdo-cons" data-valor="${v}"${puede ? '' : ' disabled'} aria-pressed="${p.acuerdo_conservacion === v}">${t}</button>`).join('')}</div>
      ${p.acuerdo_conservacion ? '' : '<p class="nota">Pregúntelo a la familia y marque la respuesta.</p>'}
    </div>`;
  }

  // Hectáreas por zona PPS: lo actual frente a la finca soñada
  function comparacionZonas() {
    const area = (l) => Number(l.area_sig_ha != null ? l.area_sig_ha : (l.area_declarada_ha || 0));
    const filas = (S.pps.zonas || []).map((z) => ({ nombre: z.nombre, color: colorZonaZ(z),
      hoy: S.lotes.filter((l) => +l.zona_pps_id === z.id).reduce((t, l) => t + area(l), 0),
      fut: S.lotesProp.filter((l) => +l.zona_pps_id === z.id).reduce((t, l) => t + area(l), 0) }));
    const sinZ = { nombre: 'Sin zona asignada', color: '#cfcfcf',
      hoy: S.lotes.filter((l) => !l.zona_pps_id).reduce((t, l) => t + area(l), 0),
      fut: S.lotesProp.filter((l) => !l.zona_pps_id).reduce((t, l) => t + area(l), 0) };
    const lista = filas.concat([sinZ]).filter((f) => f.hoy > 0 || f.fut > 0);
    if (!lista.length) return '';
    const max = Math.max(...lista.map((f) => Math.max(f.hoy, f.fut)), 0.0001);
    const barra = (v, c, cls) => `<span class="barra-zona ${cls}" style="width:${Math.max(2, 100 * v / max)}%;background:${esc(c)}"></span>`;
    const dif = (f) => { const d = f.fut - f.hoy; return Math.abs(d) < 0.005 ? '=' : (d > 0 ? '+' : '−') + num(Math.abs(d)); };
    return `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>Hoy frente a la finca soñada</h2></div>
      <table class="tabla tabla-zonas"><thead><tr><th>Zona PPS</th><th class="num">Hoy (ha)</th><th class="num">En 10 años (ha)</th><th class="num">Cambio</th><th class="col-barras"></th></tr></thead>
      <tbody>${lista.map((f) => `<tr><td><span class="punto-color" style="background:${esc(f.color)}"></span>${esc(f.nombre)}</td>
        <td class="num">${num(f.hoy)}</td><td class="num">${num(f.fut)}</td><td class="num">${dif(f)}</td>
        <td class="col-barras">${barra(f.hoy, f.color, 'hoy')}${barra(f.fut, f.color, 'fut')}</td></tr>`).join('')}</tbody></table>
      <p class="nota">Barra superior: hoy (más clara) · barra inferior: finca soñada. Los lotes actuales cuentan
        como «sin zona» hasta que se les asigne una en la pestaña Lotes.</p>
    </div>`;
  }

  // ---------- Finca soñada: lotes propuestos, zonas PPS y prospectiva de la familia
  function vistaFinca() {
    const p = S.predio;
    if (!p || !p.id) return '<div class="vacio"><p>Primero seleccione un predio.</p></div>';
    const puede = puedeEditar(p);
    const prop = S.lotesProp;
    const area = (l) => Number(l.area_sig_ha != null ? l.area_sig_ha : (l.area_declarada_ha || 0));
    const total = prop.reduce((t, l) => t + area(l), 0);
    const areaP = p.area_sig_ha != null ? p.area_sig_ha : p.area_declarada_ha;
    const conZona = prop.filter((l) => l.zona_pps_id).length;
    const sinCopiar = !prop.length && S.lotes.some((l) => l.geojson);
    let html = tarjetaVision(p) + tarjetaPosibilidades(p) + tarjetaZARP(p) + `<div class="resumen">
        <div class="dato"><span>Lotes propuestos</span><b>${prop.length}</b></div>
        <div class="dato"><span>Área propuesta</span><b>${num(total)} ha</b></div>
        <div class="dato${prop.length && conZona < prop.length ? ' alerta' : ''}"><span>Con zona PPS</span><b>${conZona} de ${prop.length}</b></div>
        <div class="dato"><span>Área del predio</span><b>${num(areaP)} ha</b></div>
      </div>
      <div class="tarjeta">
      <div class="tarjeta-cab"><h2>2 · Finca soñada (10 años) · ${esc(p.cod_predio)}</h2>
        <div class="acciones">
          ${sinCopiar && puede ? '<button class="btn btn-borde btn-peq" data-accion="copiar-lotes">⧉ Copiar lotes actuales como punto de partida</button>' : ''}
          <button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="lote-prop"${p.geojson && puede ? '' : ' disabled title="Primero dibuje el límite del predio"'}>＋ Dibujar lote propuesto</button>
        </div></div>
      ${guia('finca', !prop.length)}
      <p class="sin-datos">Los lotes propuestos no se recortan contra los actuales, solo entre ellos, y no cambian los
        indicadores de hoy. Bosques, humedales y áreas de conservación se dibujan como lotes con zona de preservación o restauración.</p>
      ${prop.length ? `<table class="tabla"><thead><tr>
          <th>Lote</th><th>Zona PPS</th><th>Uso o cobertura</th><th class="num">Área (ha)</th>
        </tr></thead><tbody>${prop.map((l) => `<tr data-lote="${esc(l.id)}"${S.lote && S.lote.id === l.id ? ' class="activo"' : ''}>
          <td><b>${nomLote(l)}</b></td>
          <td><span class="punto-color" style="background:${esc(colorZona(l))}"></span>${l.zona_pps ? esc(l.zona_pps) : '<span class="falta">Sin zona</span>'}${
            esMetaPredio(p) && l.zona_pps_id && ZARP_DE_ZONA[codigoZona(l.zona_pps_id)] ? `<br><small>ZARP: ${esc(ZARP_DE_ZONA[codigoZona(l.zona_pps_id)])}</small>` : ''}</td>
          <td>${esc(l.cultivo || '—')}${l.cobertura_clc ? ` <small>(${esc(l.cobertura_clc)})</small>` : ''}${pend(l)}</td>
          <td class="num">${num(area(l))}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="3">Total propuesto / área del predio</td><td class="num">${num(total)} / ${num(areaP)}</td></tr></tfoot></table>`
        : `<p class="sin-datos">${sinCopiar ? 'Para empezar rápido, copie los lotes actuales y ajústelos; o dibuje la finca soñada desde cero.'
          : 'Aún no hay lotes propuestos. Use «Dibujar lote propuesto».'}</p>`}
    </div>`;

    html += tarjetaElementosProp(p, puede);
    const l = S.lote && S.lote.escenario === 'propuesto' ? S.lote : null;
    if (l) {
      const ed = S.editando === 'lote';
      const pl = puedeEditar(l);
      const enPlan = S.plan.filter((a) => a.lote_id === l.id).length;
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>${l.id ? 'Lote propuesto ' + esc(l.cod_lote) : 'Nuevo lote propuesto'}${pend(l)}</h2>
          <div class="acciones">${botonesEdicion('lote', l)}
            ${l.id && !ed && pl && l.geojson ? '<button class="btn btn-borde btn-peq" data-accion="editar-forma" data-tipo="lote">Editar forma</button>' : ''}
            ${l.id && !ed ? '<button class="btn btn-peligro btn-peq" data-accion="borrar-lote">Eliminar</button>' : ''}
          </div></div>
        ${!l.id && S.geomLoteNueva ? '<p class="aviso">El polígono dibujado se guardará con este lote propuesto.</p>' : ''}
        ${htmlForm('loteprop', l, ed)}
        ${enPlan ? `<p class="nota">Este lote tiene ${enPlan} acción(es) en el plan de acción.</p>` : ''}
      </div>`;
    }
    html += comparacionZonas();
    return html;
  }
  // Líneas y puntos de la finca soñada: cercas vivas, barreras vivas, aislamientos, divisiones de potreros…
  function tarjetaElementosProp(p, puede) {
    const lin = S.elementosProp.lineas, pun = S.elementosProp.puntos;
    const hab = p.geojson && puede && S.cat.tiposElemento && S.cat.tiposElemento.length;
    const porTipo = {};
    lin.forEach((e) => { porTipo[e.tipo] = (porTipo[e.tipo] || 0) + Number(e.longitud_m || 0); });
    const filas = lin.map((e) => ['linea', e, fmtLong(Number(e.longitud_m || 0))]).concat(pun.map((e) => ['punto', e, 'punto']));
    let html = `<div class="tarjeta">
      <div class="tarjeta-cab"><h2>3 · Líneas y puntos de la finca soñada</h2>
        <div class="acciones">
          <button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="elemento-linea-prop"${hab ? '' : ' disabled title="Primero dibuje el límite del predio"'}>＋ Línea propuesta</button>
          <button class="btn btn-borde btn-peq" data-accion="dibujar" data-tipo="elemento-punto-prop"${hab ? '' : ' disabled'}>＋ Punto propuesto</button>
        </div></div>
      ${guia('lineasProp', !filas.length)}
      ${Object.keys(porTipo).length ? `<div class="resumen resumen-chico">${Object.entries(porTipo).map(([t, m]) =>
        `<div class="dato"><span>${esc(t)}</span><b>${fmtLong(m)}</b></div>`).join('')}</div>` : ''}
      ${filas.length ? `<table class="tabla"><thead><tr><th>Tipo</th><th>Nombre</th><th class="num">Medida</th><th>En el plan</th></tr></thead>
        <tbody>${filas.map(([g, e, medida]) => {
          const enPlan = S.plan.filter((a) => a.elemento_linea_id === e.id).length;
          return `<tr data-elemento="${g}:${esc(e.id)}"${S.elemento && S.elemento.id === e.id ? ' class="activo"' : ''}>
          <td><span class="punto-color${g === 'punto' ? '' : ' ' + g}" style="background:${colorElemento(e)}"></span>${esc(e.tipo)}${pend(e)}</td>
          <td>${esc(e.nombre || '—')}</td><td class="num">${medida}</td>
          <td>${g === 'linea' ? (enPlan ? `✓ ${enPlan} acción(es)` : '<span class="falta">Sin acción</span>') : '—'}</td></tr>`;
        }).join('')}</tbody></table>`
        : '<p class="sin-datos">Aún no hay líneas ni puntos propuestos.</p>'}
    </div>`;
    const e = S.elemento && S.elemento.escenario === 'propuesto' ? S.elemento : null;
    if (e) {
      const ed = S.editando === 'elemento';
      const pe = puedeEditar(e);
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>${e.id ? 'Propuesto: ' + esc(e.tipo) + (e.nombre ? ' · ' + esc(e.nombre) : '') : (e.geometria === 'linea' ? 'Nueva línea propuesta' : 'Nuevo punto propuesto')}</h2>
          <div class="acciones">${botonesEdicion('elemento', e)}
            ${e.id && !ed && pe && e.geojson ? `<button class="btn btn-borde btn-peq" data-accion="editar-forma" data-tipo="elemento">${e.geometria === 'linea' ? 'Editar trazo' : 'Mover punto'}</button>` : ''}
            ${e.id && !ed && pe ? '<button class="btn btn-peligro btn-peq" data-accion="borrar-elemento">Eliminar</button>' : ''}
          </div></div>
        ${htmlForm('elemento', e, ed)}
      </div>`;
    }
    return html;
  }

  // Visión de la familia: lo primero de la finca soñada (se recoge al cerrar la visita 1)
  function tarjetaVision(p) {
    const edP = S.editando === 'prospectiva';
    const falta = !hayVision();
    return `<div class="tarjeta${falta && !edP ? ' tarjeta-paso' : ''}">
      <div class="tarjeta-cab"><h2>1 · Visión de la familia</h2>
        <div class="acciones">${botonesEdicion('prospectiva', p)}</div></div>
      ${falta && !edP ? `<p class="aviso">Empiece aquí. Al cerrar la <b>visita 1</b>, pregunte a la familia cómo quiere ver
        la finca en 10 años y escríbalo con sus palabras. Con esa visión se dibuja la finca soñada entre visitas
        y se ajusta y concerta en la <b>visita 2</b>.</p>` : ''}
      ${guia('vision', falta || edP)}
      ${htmlForm('prospectiva', S.ppsPredio, edP)}
      <p class="nota">Solo se registran conteos de participantes, sin nombres de menores de edad (Ley 1581 de 2012).</p>
    </div>`;
  }

  // Recordatorio: la finca soñada se dibuja a partir de la visión de la familia
  const CAMPOS_VISION = ['vision_familia', 'vision_ambiental', 'vision_productiva', 'vision_alimentacion',
    'vision_infraestructura', 'vision_cambios', 'vision_capacidades'];
  const hayVision = () => CAMPOS_VISION.some((k) => S.ppsPredio && S.ppsPredio[k]);
  function sinVisionOk() {
    if (hayVision()) return true;
    return confirm('Aún no está registrada la visión de la familia.\n\nLo recomendado es escribirla primero (al cerrar la visita 1) ' +
      'y dibujar la finca soñada a partir de ella.\n\n¿Desea dibujar de todos modos?');
  }

  // ---------- Ruta del predio en dos visitas
  function tarjetaRuta(p) {
    const vis = hayVision();
    const conc = S.plan.filter((a) => a.estado === 'concertado').length;
    const pasos = [
      ['Visita 1', [
        ['Caracterización (Kobo)', (S.carac || []).some((c) => c.estado === 'procesada'), 'predio'],
        ['Límite del predio dibujado', !!p.geojson, 'predio'],
        ['Lotes de hoy (mapa actual)', S.lotes.some((l) => l.geojson), 'lotes'],
        ['Visión de la familia', vis, 'finca']]],
      ['Entre visitas (oficina)', [
        ['Finca soñada dibujada, con zona PPS', S.lotesProp.length > 0 && S.lotesProp.every((l) => l.zona_pps_id), 'finca'],
        ['Plan de acción en borrador', S.plan.length > 0, 'plan']]],
      ['Visita 2', [
        ['Acciones concertadas', conc > 0, 'plan'],
        ['Ficha predial guardada', !!S.ficha, 'predio']]]
    ];
    const hechos = pasos.reduce((t, [, l]) => t + l.filter((x) => x[1]).length, 0);
    const total = pasos.reduce((t, [, l]) => t + l.length, 0);
    return `<div class="tarjeta ruta">
      <div class="tarjeta-cab"><h2>Ruta del predio en dos visitas</h2><span class="chip">${hechos} de ${total}</span></div>
      <div class="ruta-pasos">${pasos.map(([t, l]) => `<div class="ruta-paso"><h3>${esc(t)}</h3><ul>${l.map(([n, ok, tab]) =>
        `<li class="${ok ? 'hecho' : ''}"><button class="enlace" data-tab="${tab}"><span aria-hidden="true">${ok ? '✓' : '○'}</span> ${esc(n)}</button>
          <span class="sr-only">${ok ? 'hecho' : 'pendiente'}</span></li>`).join('')}</ul></div>`).join('')}</div>
    </div>`;
  }

  // ---------- Plan de acción: lo que la familia y el técnico acuerdan hacer
  function vistaPlan() {
    const p = S.predio;
    if (!p || !p.id) return '<div class="vacio"><p>Primero seleccione un predio.</p></div>';
    const cat = (id, a) => conOtra((S.pps.acciones || []).find((x) => x.id === +id) || {}, a);
    const apoyo = (c) => ((S.pps.apoyos || []).find((a) => a.codigo === c) || {}).nombre || c;
    const lote = (id) => todosLotes().find((l) => l.id === id);
    const lista = S.plan.slice().sort((a, b) => (a.prioridad || 9) - (b.prioridad || 9)
      || TIPOS_ACCION.indexOf(cat(a.accion_id, a).tipo) - TIPOS_ACCION.indexOf(cat(b.accion_id).tipo));
    const conc = S.plan.filter((a) => a.estado === 'concertado').length;
    const porTipo = TIPOS_ACCION.map((t) => [t, S.plan.filter((a) => cat(a.accion_id, a).tipo === t).length]);
    const nApoyos = new Set([].concat(...S.plan.map((a) => a.apoyos || []))).size;
    let html = `<div class="resumen">
        <div class="dato"><span>Acciones</span><b>${S.plan.length}</b></div>
        <div class="dato${S.plan.length && !conc ? ' alerta' : ''}"><span>Concertadas</span><b>${conc}</b></div>
        ${porTipo.map(([t, n]) => `<div class="dato"><span>${esc(t)}</span><b>${n}</b></div>`).join('')}
        <div class="dato"><span>Tipos de apoyo</span><b>${nApoyos}</b></div>
      </div>
      ${tarjetaLey2Plan(p)}
      <div class="tarjeta">
      <div class="tarjeta-cab"><h2>Plan de acción · ${esc(p.cod_predio)}</h2>
        <div class="acciones"><button class="btn btn-acento btn-peq" data-accion="nueva-accion"${puedeEditar(p) ? '' : ' disabled'}>＋ Agregar acción</button></div></div>
      ${guia('plan', !S.plan.length)}
      ${lista.length ? `<table class="tabla tabla-plan"><thead><tr>
          <th>Acción</th><th>Dónde</th><th class="num">Cantidad</th><th>Plazo</th><th class="num">Prior.</th>
        </tr></thead><tbody>${lista.map((a) => {
          const c = cat(a.accion_id, a), l = lote(a.lote_id);
          const li = a.elemento_linea_id ? S.elementosProp.lineas.find((x) => x.id === a.elemento_linea_id) : null;
          const ap = (a.apoyos || []).map(apoyo).join(', ');
          return `<tr data-plan="${esc(a.id)}"${S.accion && S.accion.id === a.id ? ' class="activo"' : ''}>
            <td><b>${esc(c.nombre || '—')}</b>
              <span class="chip ${a.estado === 'concertado' ? 'chip-verde' : 'chip-borrador'}">${a.estado === 'concertado' ? 'Concertada' : 'Borrador'}</span>
              ${ley2Predio(p).length ? chip0083(c) : ''}${chipZonificacion(a, c)}${esMetaPredio(p)
                ? (c.cormacarena_ref ? `<span class="chip chip-corpo" title="${esc(c.cormacarena_ref)}">Cormacarena ZARP ✓</span>` : '')
                : (c.corpo_ref ? `<span class="chip chip-corpo" title="${esc(c.corpo_ref)}">Corpoamazonia ✓</span>` : '')}
              <br><small>${esc(c.tipo || '')}${ap ? ' · Apoyos: ' + esc(ap) : ''}</small></td>
            <td>${[l ? nomLote(l) : '', li ? esc(li.tipo) + ' ' + num(li.longitud_m, 0) + ' m' : ''].filter(Boolean).join(' · ') || '—'}</td>
            <td class="num">${a.cantidad != null ? num(a.cantidad) + ' ' + esc(a.unidad || '') : '—'}</td>
            <td>${esc(PLAZO[a.plazo] || '—')}</td><td class="num">${a.prioridad || '—'}</td></tr>`;
        }).join('')}</tbody></table>`
        : '<p class="sin-datos">Aún no hay acciones. Use «Agregar acción».</p>'}
    </div>`;
    const a = S.accion;
    if (a) {
      const ed = S.editando === 'accion';
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>${a.id ? esc(cat(a.accion_id, a).nombre || 'Acción') : 'Nueva acción'}</h2>
          <div class="acciones">${botonesEdicion('accion', a)}
            ${a.id && !ed ? '<button class="btn btn-peligro btn-peq" data-accion="borrar-accion">Eliminar</button>' : ''}
          </div></div>
        ${htmlForm('accion', a, ed)}
        ${ley2Predio(p).length && a.accion_id && cat(a.accion_id, a).res0083_estado
          ? `<p class="nota nota-0083">${chip0083(cat(a.accion_id, a))}<br>${esc(cat(a.accion_id, a).res0083_nota || '')}</p>` : ''}
        ${a.accion_id ? notaZonificacion(a, cat(a.accion_id, a)) : ''}
        ${a.accion_id && !esMetaPredio(p) && cat(a.accion_id, a).corpo_ref ? `<p class="nota nota-corpo"><b>Respaldo de Corpoamazonia:</b> ${esc(cat(a.accion_id, a).corpo_ref)}</p>` : ''}
        ${a.accion_id && esMetaPredio(p) ? (cat(a.accion_id, a).cormacarena_ref
          ? `<p class="nota nota-corpo"><b>Orientación de Cormacarena (ZARP, Res. 1413 de 2024):</b> ${esc(cat(a.accion_id, a).cormacarena_ref)}</p>`
          : '<p class="nota">Esta acción no está en las orientaciones de manejo de la ZARP de Cormacarena: si se hace en una zona del AMEM o del POMCA, conviene consultarla con Cormacarena.</p>') : ''}
        ${!S.lotesProp.length ? '<p class="nota">Aún no hay finca soñada: dibuje los lotes propuestos para ubicar las acciones.</p>' : ''}
      </div>`;
    }
    return html;
  }

  // Coherencia de la acción con la zonificación ambiental BTZA del lote donde se ubica (sql/42).
  // A escala 1:100.000: 70 % o más del lote = aviso claro; 10–70 % = aviso suave; menos de 10 % = nada.
  // Solo orienta: no bloquea ni obliga a cambiar la acción.
  function avisosZonificacion(a, c) {
    if (!a || !a.lote_id || S.zonPredio !== (S.predio && S.predio.id)) return [];
    const productiva = c.tipo === 'Producción sostenible' || c.tipo === 'Diversificación';
    const cuidado = c.tipo === 'Conservación' || c.tipo === 'Restauración';
    return (S.zonLotes || []).filter((z) => z.lote_id === a.lote_id && Number(z.pct) >= 10 && INFO_BTZA[z.categoria])
      .map((z) => {
        const i = INFO_BTZA[z.categoria], pct = Number(z.pct), todo = pct >= 70;
        const donde = todo ? `Este lote está en zona de <b>${esc(z.categoria)}</b>`
          : `El ${num(pct, 0)} % de este lote coincide con zona de <b>${esc(z.categoria)}</b> (mapa 1:100.000); tenga en cuenta esa parte`;
        let tono, texto;
        if (cuidado) {
          tono = 'ok';
          texto = i.prod ? 'La acción suma: ayuda a conectar las zonas de protección.' : 'La acción va en la línea de lo que se busca en esa zona.';
        } else if (i.fuera) {
          tono = todo ? 'alerta' : 'revisar';
          texto = productiva || c.tipo === 'Vivienda y saneamiento'
            ? `Está fuera de la frontera agrícola: allí no se recomiendan actividades agropecuarias${c.tipo === 'Vivienda y saneamiento' ? ' ni nuevas construcciones' : ''}. Valore con la familia ubicar la acción en otra parte del predio o cambiarla por conservación o restauración.`
            : 'Está fuera de la frontera agrícola: allí se recomiendan acciones de conservación o restauración.';
        } else if (i.condic) {
          tono = productiva ? 'revisar' : 'ok';
          texto = productiva
            ? (i.ap || 'El bosque puede aprovecharse con manejo forestal sostenible, pero no se recomienda ganadería ni agricultura extensiva, ni nada que lleve a tumbar monte. Prefiera sistemas agroforestales o productos del bosque.')
            : 'Tenga en cuenta que es una zona para proteger el bosque con usos de bajo impacto.';
        } else {
          tono = 'ok';
          texto = productiva
            ? (i.ap || 'Se puede producir, siempre que la acción apunte a sistemas sostenibles: silvopastoril, agroforestal, cercas vivas, árboles en potreros, conservación de suelos.')
            : 'Zona para producir.';
        }
        return { tono, html: `${donde}. ${texto}` };
      });
  }
  const ORDEN_TONO = { alerta: 0, revisar: 1, ok: 2 };
  function chipZonificacion(a, c) {
    const av = avisosZonificacion(a, c).sort((x, y) => ORDEN_TONO[x.tono] - ORDEN_TONO[y.tono]);
    if (!av.length) return '';
    const t = av[0].tono;
    return `<span class="chip chip-zon z-${t}" title="Zonificación ambiental PDET (MADS, 2021)">${
      t === 'alerta' ? '⚠ Zonificación' : t === 'revisar' ? 'Zonificación: revisar' : '✓ Zonificación'}</span>`;
  }
  function notaZonificacion(a, c) {
    const av = avisosZonificacion(a, c).sort((x, y) => ORDEN_TONO[x.tono] - ORDEN_TONO[y.tono]);
    if (av.length) {
      return `<div class="nota-zon">${av.map((x) => `<p class="z-${x.tono}">${x.html}</p>`).join('')}
        <p class="det-que-fuente">Plan de Zonificación Ambiental (MADS), escala 1:100.000. Es una orientación, no un límite exacto.</p></div>`;
    }
    const hayBTZA = S.detPredio === (S.predio && S.predio.id) && (S.determinantes || []).some(esBTZA);
    return hayBTZA && a && !a.lote_id && a.accion_id
      ? '<p class="nota">El predio tiene zonificación ambiental: ubique la acción en un lote para ver si coincide con ella.</p>' : '';
  }

  // Predio en Reserva Forestal Ley 2ª: qué permite la Res. 0083 de 2026 sin sustracción
  function tarjetaLey2Plan(p) {
    const l2 = ley2Predio(p);
    if (!l2.length) return '';
    const zonas = l2.map((d) => esc(d.categoria) + (d.area_ha != null ? ' (' + num(d.area_ha, 2) + ' ha)' : '')).join(', ');
    const enPunto = l2.every((d) => d.en_punto);
    return `<div class="tarjeta tarjeta-0083">
      <div class="tarjeta-cab"><h2>Predio en Reserva Forestal Ley 2ª · ${zonas}</h2></div>
      <p>Las acciones se rigen por la <b>Resolución 0083 de 2026</b> de Minambiente: actividades de bajo impacto que se pueden
        hacer sin sustracción de la reserva. Cada acción del plan muestra el numeral que la permite.${enPunto ? ' (Según el punto GPS; falta el límite del predio.)' : ''}</p>
      <ul class="lista-0083">
        <li><b>Para todas:</b> no abrir vías ni accesos; proteger nacimientos, rondas de agua y pendientes de más del 100 %;
          en humedales y páramos, solo lo que permita su plan de manejo (art. 3).</li>
        <li><b>Antes de ejecutar:</b> informar al Ministerio de Ambiente con el interesado, las fechas, las coordenadas,
          la descripción y las medidas de manejo (art. 6). Sigpredial ya tiene las coordenadas en Origen Nacional.</li>
        <li><b>«Por revisar»:</b> la norma no nombra la acción (ganadería, piscicultura, trapiche…); está pendiente del concepto jurídico.</li>
      </ul>
    </div>`;
  }

  function vistaElementos() {
    const p = S.predio;
    if (!p || !p.id) return '<div class="vacio"><p>Primero seleccione un predio.</p></div>';
    const lineas = S.elementos.lineas, puntos = S.elementos.puntos, areas = S.elementos.areas;
    const hayTipos = S.cat.tiposElemento && S.cat.tiposElemento.length;
    const hab = p.geojson && hayTipos && puedeEditar(p);
    const tit = !hayTipos ? ' title="Falta ejecutar sql/09_paquete_octubre.sql en Supabase"'
      : (!p.geojson ? ' title="Primero dibuje el límite del predio"' : '');
    const mHid = lineas.filter((e) => e.grupo === 'Hídrico').reduce((s, e) => s + Number(e.longitud_m || 0), 0);
    const mVia = lineas.filter((e) => e.grupo === 'Vial').reduce((s, e) => s + Number(e.longitud_m || 0), 0);
    const nNac = puntos.filter((e) => /Nacimiento/i.test(e.tipo || '')).length;
    const filas = lineas.map((e) => ['linea', e, fmtLong(Number(e.longitud_m || 0))])
      .concat(puntos.map((e) => ['punto', e, 'punto']))
      .concat(areas.map((e) => ['area', e, num(Number(e.area_ha || 0), 2) + ' ha']));
    const hayZonasTipo = (S.cat.tiposElemento || []).some((t) => t.geometria === 'area');
    let html = `<div class="resumen">
        <div class="dato"><span>Cauces (ríos, quebradas, canales)</span><b>${fmtLong(mHid)}</b></div>
        <div class="dato"><span>Vías y caminos</span><b>${fmtLong(mVia)}</b></div>
        <div class="dato"><span>Nacimientos</span><b>${nNac}</b></div>
        <div class="dato"><span>Puntos</span><b>${puntos.length}</b></div>
        <div class="dato"><span>Zonas de riesgo o conflicto</span><b>${areas.length}</b></div>
      </div>
      <div class="tarjeta">
      <div class="tarjeta-cab"><h2>Elementos del predio ${esc(p.cod_predio)}</h2>
        <div class="acciones">
          <button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="elemento-linea"${hab ? '' : ' disabled' + tit}>＋ Línea</button>
          <button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="elemento-punto"${hab ? '' : ' disabled' + tit}>＋ Punto</button>
          ${hayZonasTipo ? `<button class="btn btn-acento btn-peq" data-accion="dibujar" data-tipo="elemento-area"${hab ? '' : ' disabled' + tit} title="Zona de riesgo o de conflicto de uso">＋ Zona</button>` : ''}
        </div></div>
      ${!hayTipos ? '<p class="aviso">Para registrar elementos falta ejecutar <b>sql/09_paquete_octubre.sql</b> en Supabase.</p>' : ''}
      ${guia('elementos', !lineas.length && !puntos.length && !areas.length)}
      <p class="sin-datos">Las líneas y las zonas se recortan al límite del predio. Las zonas pueden quedar encima de los lotes.</p>
      ${filas.length ? `<table class="tabla"><thead><tr>
          <th>Tipo</th><th>Nombre</th><th class="num">Medida</th><th>Permanencia</th><th>Estado</th>
        </tr></thead><tbody>${filas.map(([g, e, medida]) => `<tr data-elemento="${g}:${esc(e.id)}"${S.elemento && S.elemento.id === e.id ? ' class="activo"' : ''}>
          <td><span class="punto-color${g === 'linea' ? ' linea' : ''}" style="background:${colorElemento(e)}"></span>${esc(e.tipo)}${pend(e)}</td>
          <td>${esc(e.nombre || '—')}</td><td class="num">${medida}</td>
          <td>${esc(e.permanencia || '—')}</td><td>${esc(e.estado || '—')}</td></tr>`).join('')}</tbody></table>`
        : '<p class="sin-datos">Aún no hay elementos registrados en este predio.</p>'}
    </div>`;

    const e = S.elemento && S.elemento.escenario !== 'propuesto' ? S.elemento : null;
    if (e) {
      const ed = S.editando === 'elemento';
      const puede = puedeEditar(e);
      html += `<div class="tarjeta">
        <div class="tarjeta-cab"><h2>${e.id ? esc(e.tipo) + (e.nombre ? ' · ' + esc(e.nombre) : '') : ({ linea: 'Nueva línea', punto: 'Nuevo punto', area: 'Nueva zona' }[e.geometria])}${pend(e)}</h2>
          <div class="acciones">${botonesEdicion('elemento', e)}
            ${e.id && !ed && puede && e.geojson ? `<button class="btn btn-borde btn-peq" data-accion="editar-forma" data-tipo="elemento">${{ linea: 'Editar trazo', punto: 'Mover punto', area: 'Editar forma' }[e.geometria]}</button>` : ''}
            ${e.id && !ed && puede ? '<button class="btn btn-peligro btn-peq" data-accion="borrar-elemento">Eliminar</button>' : ''}
          </div></div>
        ${htmlForm('elemento', e, ed)}
      </div>`;
    }
    return html;
  }

  // ---------- Conexión de controles del formulario en edición
  function conectarFormulario() {
    // «Otro»: muestra la casilla para escribir cuál es
    $$('.campo[data-otro]').forEach((d) => {
      const sel = $('#' + d.dataset.otro);
      if (!sel || sel.disabled) return;
      sel.addEventListener('change', () => {
        const op = sel.selectedOptions[0];
        const antes = d.hidden;
        d.hidden = !(op && textoEsOtro(op.textContent));
        if (antes && !d.hidden) { const inp = $('input', d); if (inp) inp.focus(); }
      });
    });
    const dpto = $('#f_predio_cod_dpto');
    const mpio = $('#f_predio_cod_mpio');
    const ver = $('#f_predio_vereda_id');
    // Cascada Departamento → Municipio
    if (dpto && mpio && !dpto.disabled) {
      dpto.addEventListener('change', () => {
        mpio.innerHTML = '<option value="">—</option>' + municipiosDe(dpto.value)
          .map(([val, txt]) => `<option value="${esc(val)}">${esc(txt)}</option>`).join('');
        if (ver) llenarVeredas(ver, '', null);
      });
    }
    if (mpio && ver && !mpio.disabled) {
      mpio.addEventListener('change', async () => {
        try {
          await cargarVeredas(mpio.value);
          llenarVeredas(ver, mpio.value, null);
        } catch (e) { aviso(e.message, true); }
      });
      ver.addEventListener('change', async () => {
        if (ver.value !== '__nueva') return;
        if (!mpio.value) { ver.value = ''; return aviso('Primero seleccione el municipio.', true); }
        const coord = esCoordinador();
        const nombre = (prompt('Nombre de la vereda o comunidad, como la nombra la gente.\n' +
          'Revise antes que no esté en la lista con otra forma de escribirla.' +
          (coord ? '' : '\nQuedará «por validar» hasta que un coordinador la revise.')) || '').trim();
        if (!nombre) { ver.value = ''; return; }
        try {
          const v = await api.crearVereda(mpio.value, nombre, coord);
          await cargarVeredas(mpio.value, true);
          llenarVeredas(ver, mpio.value, v.id);
          aviso(coord ? `Vereda "${nombre}" agregada.` : `Vereda "${nombre}" agregada como «por validar».`);
        } catch (e) { ver.value = ''; aviso(e.message, true); }
      });
    }
    // Acción del plan: la unidad sale del catálogo al elegir la acción
    const selAcc = $('#f_accion_accion_id'), uni = $('#f_accion_unidad');
    if (selAcc && uni && !selAcc.disabled) {
      selAcc.addEventListener('change', () => {
        const c = ((S.pps && S.pps.acciones) || []).find((x) => x.id === +selAcc.value);
        if (c) uni.value = c.unidad;
      });
    }
    // Al elegir el lote, las acciones de su sistema productivo pasan arriba («★ Recomendadas para…»)
    const selLote = $('#f_accion_lote_id');
    if (selAcc && selLote && !selLote.disabled) {
      selLote.addEventListener('change', () => {
        const v = selAcc.value;
        selAcc.innerHTML = '<option value="">—</option>' + htmlOpciones(opcionesAccion(selLote.value), v, TIPOS_ACCION);
        const g = selAcc.querySelector('optgroup');
        if (!v && g && g.label.startsWith('★')) aviso(`Arriba de la lista están las acciones ${g.label.slice(2).toLowerCase()}.`);
      });
    }
    // Acción sobre una línea propuesta: la cantidad sale de su longitud (si está vacía)
    const selLin = $('#f_accion_elemento_linea_id'), cant = $('#f_accion_cantidad');
    if (selLin && cant && !selLin.disabled) {
      selLin.addEventListener('change', () => {
        const e = S.elementosProp.lineas.find((x) => x.id === selLin.value);
        if (e && !cant.value && (!uni || !uni.value || uni.value === 'm')) {
          cant.value = Math.round(Number(e.longitud_m || 0));
          if (uni && !uni.value) uni.value = 'm';
        }
      });
    }
    // Selección: el puntaje se recalcula mientras se escriben los criterios
    if ($('#f_seleccion_crit_ambiental') && !$('#f_seleccion_crit_ambiental').disabled && window.SIP_GEO) {
      const recalc = () => {
        const v = (k) => { const x = $('#f_seleccion_' + k).value.replace(',', '.'); return x === '' ? null : Number(x); };
        $('#f_seleccion_puntaje_seleccion').value = num(window.SIP_GEO.puntaje({ crit_ambiental: v('crit_ambiental'),
          crit_territorio: v('crit_territorio'), crit_mejora: v('crit_mejora') }), 2);
      };
      ['crit_ambiental', 'crit_territorio', 'crit_mejora'].forEach((k) => $('#f_seleccion_' + k).addEventListener('input', recalc));
    }
    // Lote de hoy: distancias de siembra (solo si el cultivo las usa) y densidad en vivo
    const selCult = $('#f_lote_cultivo_id');
    if (selCult && $('#f_lote_dist_surcos_m')) {
      const formLote = selCult.closest('[data-form="lote"]');
      const mostrar = () => {
        const ap = aplicaSiembra(selCult.value);
        $$('.campo-siembra', formLote).forEach((d) => {
          d.hidden = !ap;
        });
      };
      const recalcular = () => {
        if (!window.SIP_GEO) return;
        const val = (k) => { const el = $('#f_lote_' + k); return el ? el.value.replace(',', '.') : ''; };
        const area = S.lote && S.lote.area_sig_ha != null ? Number(S.lote.area_sig_ha)
          : (S.geomLoteNueva ? window.SIP_GEO.areaHa(S.geomLoteNueva) : null);
        const r = window.SIP_GEO.siembra({ dist_surcos_m: val('dist_surcos_m'), dist_plantas_m: val('dist_plantas_m'),
          trazado: val('trazado'), num_plantas: val('num_plantas') }, area);
        $('#f_lote_densidad_ha').value = num(r.densidad_ha, 0);
        $('#f_lote_sitios_estimados').value = num(r.sitios_estimados, 0);
        $('#f_lote_ocupacion_pct').value = r.ocupacion_pct == null ? '—' : num(r.ocupacion_pct, 1) + ' %';
      };
      selCult.addEventListener('change', mostrar);
      if (!$('#f_lote_dist_surcos_m').disabled) {
        ['dist_surcos_m', 'dist_plantas_m', 'trazado', 'num_plantas'].forEach((k) => {
          const el = $('#f_lote_' + k);
          if (el) { el.addEventListener('input', recalcular); el.addEventListener('change', recalcular); }
        });
        recalcular();
      }
    }
  }

  const nombreVereda = (v) => v.nombre + (v.validada === false ? ' (por validar)' : '');
  function llenarVeredas(sel, codMpio, valor) {
    const lista = S.veredas[codMpio] || [];
    sel.innerHTML = '<option value="">—</option>' +
      lista.map((v) => `<option value="${esc(v.id)}"${v.id === valor ? ' selected' : ''}>${esc(nombreVereda(v))}</option>`).join('') +
      '<option value="__nueva">＋ Agregar vereda…</option>';
  }

  // ======================================================================
  //  ACCIONES
  // ======================================================================
  async function guardar(tipo) {
    try {
      if (tipo === 'productor') {
        const datos = leerForm('productor');
        const id = await api.guardarProductor(Object.assign({ id: S.productor.id }, datos));
        S.editando = null;
        listo('Productor guardado.');
        await abrirProductor(id);
      } else if (tipo === 'predio') {
        const datos = leerForm('predio');
        datos.productor_id = S.productor.id;
        const id = await api.guardarPredio(Object.assign({ id: S.predio.id }, datos));
        const nuevo = !S.predio.id;
        S.editando = null;
        S.predios = await api.prediosDe(S.productor.id);
        await abrirPredio(id);
        cargarMapaGeneral(false);
        listo(nuevo ? `Predio creado con código ${S.predio.cod_predio}. Ahora dibuje su límite en el mapa.` : 'Predio guardado.');
        avisoArea(S.predio, 'Predio ' + S.predio.cod_predio);
      } else if (tipo === 'lote') {
        const prop = S.lote.escenario === 'propuesto';
        const datos = leerForm(prop ? 'loteprop' : 'lote');
        if (!prop && !aplicaSiembra(datos.cultivo_id)) ['dist_surcos_m', 'dist_plantas_m', 'trazado', 'num_plantas'].forEach((k) => { datos[k] = null; });
        datos.predio_id = S.predio.id;
        const nuevo = !S.lote.id;
        if (nuevo && prop) datos.escenario = 'propuesto';
        const geom = nuevo && S.geomLoteNueva ? S.geomLoteNueva : undefined;
        if (geom) await resolverSolapes(geom, null);
        const id = await api.guardarLote(Object.assign({ id: S.lote.id }, datos), geom);
        S.editando = null;
        S.geomLoteNueva = null;
        capaEdicion.clearLayers();
        await recargarLotes(id);
        cargarMapaGeneral(false);
        listo(nuevo ? `Lote ${S.lote ? S.lote.cod_lote : ''} creado.` : 'Lote guardado.');
      } else if (tipo === 'prospectiva' || tipo === 'seleccion' || tipo === 'contexto') {
        const datos = leerForm(tipo);
        await api.guardarPredio(Object.assign({ id: S.predio.id }, datos));
        S.ppsPredio = await api.ppsPredio(S.predio.id).catch(() => Object.assign(S.ppsPredio, datos));
        S.editando = null;
        render();
        listo({ prospectiva: 'Visión de la familia guardada.', seleccion: 'Selección del predio guardada.', contexto: 'Contexto del predio guardado.' }[tipo]);
      } else if (tipo === 'accion') {
        const datos = leerForm('accion');
        datos.predio_id = S.predio.id;
        const nuevo = !S.accion.id;
        const id = await api.guardarAccion(Object.assign({ id: S.accion.id }, datos));
        S.plan = await api.planDe(S.predio.id);
        S.accion = S.plan.find((a) => a.id === id) || null;
        S.editando = null;
        render();
        dibujarSeleccion(false);
        listo(nuevo ? 'Acción agregada al plan.' : 'Acción guardada.');
      } else if (tipo === 'elemento') {
        const datos = leerForm('elemento');
        datos.predio_id = S.predio.id;
        const nuevo = !S.elemento.id;
        if (nuevo && S.elemento.escenario === 'propuesto') datos.escenario = 'propuesto';
        const geometria = S.elemento.geometria;
        const geom = nuevo && S.geomElementoNueva ? S.geomElementoNueva : undefined;
        if (nuevo && !geom) throw new Error('Dibuje el elemento en el mapa.');
        const id = await api.guardarElemento(geometria, Object.assign({ id: S.elemento.id }, datos), geom);
        S.editando = null;
        S.geomElementoNueva = null;
        capaEdicion.clearLayers();
        await recargarElementos(geometria, id);
        listo(nuevo ? 'Elemento registrado.' : 'Elemento guardado.');
      }
    } catch (e) {
      aviso(e.message, true);
    }
  }

  async function cancelar(tipo) {
    S.editando = null;
    if (tipo === 'productor' && !S.productor.id) { limpiarFicha(); return; }
    if (tipo === 'predio' && !S.predio.id) S.predio = null;
    if (tipo === 'lote' && !S.lote.id) { S.lote = null; S.geomLoteNueva = null; capaEdicion.clearLayers(); }
    if (tipo === 'elemento' && !S.elemento.id) { S.elemento = null; S.geomElementoNueva = null; capaEdicion.clearLayers(); }
    if (tipo === 'accion' && !S.accion.id) S.accion = null;
    render();
    dibujarSeleccion(false);
  }

  function limpiarFicha() {
    S.productor = null; S.predios = []; S.predio = null; S.lotes = []; S.lote = null; S.tab = null;
    limpiarPPS();
    S.elementos = { lineas: [], puntos: [], areas: [] }; S.elemento = null;
    render();
    $('#contenido').innerHTML = `<div class="vacio"><h2>Bienvenido</h2>
      <p>Busque un productor por cédula, nombre o código de predio, o registre uno nuevo.</p></div>`;
    dibujarSeleccion(false);
  }

  async function accion(btn) {
    const a = btn.dataset.accion, tipo = btn.dataset.tipo;
    if (rolConsulta() && enPrueba() && ['nuevo-predio', 'borrar-predio', 'corr-aprobar', 'corr-aprobar-todas', 'corr-rechazar',
      'editar-metas', 'reprocesar', 'validar-vereda', 'borrar-encuesta', 'quitar-plancha', 'archivo-plancha', 'usar-archivo'].includes(a)) {
      return aviso('En el predio de prueba puede ensayar lotes, elementos, finca soñada y plan de acción, pero no esto.', true);
    }
    if (soloConsulta() && !ACCIONES_LECTURA.includes(a)) {
      return aviso('Su usuario es solo de consulta: puede ver la información, pero no crear, cambiar ni borrar.', true);
    }
    if (a === 'editar') {
      if (tipo === 'predio') await cargarVeredas(S.predio.cod_mpio).catch(() => {});
      S.editando = tipo; render();
    } else if (a === 'guardar') {
      btn.disabled = true; await guardar(tipo); btn.disabled = false;
    } else if (a === 'cancelar') {
      cancelar(tipo);
    } else if (a === 'nuevo-predio') {
      if (!esAdmin()) return avisoSoloKobo('predios');
      navegar(() => {
        S.predio = { productor_id: S.productor.id }; S.lotes = []; S.lote = null;
        S.elementos = { lineas: [], puntos: [], areas: [] }; S.elemento = null; limpiarPPS();
        S.tab = 'predio'; S.editando = 'predio'; render(); dibujarSeleccion(false);
      });
    } else if (a === 'nuevo-lote') {
      navegar(() => { S.lote = { predio_id: S.predio.id }; S.tab = 'lotes'; S.editando = 'lote'; render(); });
    } else if (a === 'dibujar') {
      if (tipo !== 'predio' && S.editando) return aviso('Guarde o cancele la edición antes de dibujar.', true);
      if (/-prop$/.test(tipo) && !sinVisionOk()) return;
      dibujar(tipo);
    } else if (a === 'dibujar-existente') {
      // Dibujar la forma de un lote ya registrado que aún no tiene geometría
      if (S.editando) return aviso('Guarde o cancele la edición antes de dibujar.', true);
      dibujar('lote-existente');
    } else if (a === 'editar-forma') {
      if (S.editando) return aviso('Guarde o cancele la edición antes de modificar la forma.', true);
      editarForma(tipo);
    } else if (a === 'ficha') {
      if (!window.SIP_FICHA) return aviso('No se pudo cargar el módulo de fichas.', true);
      window.SIP_FICHA.abrir({
        productor: S.productor, predio: S.predio, lotes: S.lotes, elementos: S.elementos,
        lotesProp: S.lotesProp, elementosProp: S.elementosProp, vision: S.ppsPredio || {},
        // Técnico responsable: el asignado al municipio del predio; si no hay, quien genera la ficha
        tecnico: S.tecnicoPredio || (S.perfil ? S.perfil.nombre : ''),
        logo: logoCache || (C.LOGO ? new URL(C.LOGO, location.href).href : ''),
        colorDe: colorLote, colorElemento, difArea,
        // Botón «Guardar en Sigpredial» de la ficha: sube el PDF y lo deja disponible en Access
        guardar: soloConsulta() ? null : async (blob) => {
          const predioId = S.predio.id;
          await api.guardarFicha(predioId, blob);
          if (S.predio && S.predio.id === predioId) {
            S.ficha = await api.fichaDe(predioId).catch(() => null);
            if (S.tab === 'predio' && !S.editando) render();
          }
          aviso('Ficha predial guardada en Sigpredial.');
          refrescarCalidad();
        }
      });
    } else if (a === 'kml-predio' && esAdmin()) {
      descargarKmlPredio();
    } else if (a === 'excel-predio') {
      await descargarExcelPredio(btn);
    } else if (a === 'excel-anexo4') {
      await descargarAnexo4(btn);
    } else if (a === 'mapas-predio') {
      abrirMapas(btn.dataset.cual || 'ambos');
    } else if (a === 'ver-predio') {
      dibujarSeleccion(true);
    } else if (a === 'ver-determinantes') {
      S.verDeterminantes = S.verDeterminantes === false; pintarDeterminantes(); render();
    } else if (a === 'ver-posibilidades') {
      S.verPosib = !S.verPosib; pintarPosibilidades(); render();
    } else if (a === 'editar-difarea') {
      S.editando = 'difarea'; render();
    } else if (a === 'cancelar-difarea') {
      S.editando = null; render();
    } else if (a === 'acuerdo-cons') {
      const valor = btn.dataset.valor;
      if (S.predio.acuerdo_conservacion === valor) return;
      try {
        await api.guardarPredio({ id: S.predio.id, acuerdo_conservacion: valor });
        await recargarPredio(S.predio.id);
        listo('Respuesta guardada.');
      } catch (e) { aviso(e.message, 'error'); }
    } else if (a === 'guardar-difarea') {
      const motivo = document.getElementById('dif-motivo').value;
      const nota = document.getElementById('dif-nota').value.trim();
      if (!motivo) { aviso('Seleccione el motivo de la diferencia.', 'alerta'); return; }
      if (motivo === 'otro' && !nota) { aviso('Escriba la explicación del motivo.', 'alerta'); return; }
      try {
        await api.guardarPredio({ id: S.predio.id, dif_area_motivo: motivo, dif_area_nota: nota || null });
        S.editando = null;
        await recargarPredio(S.predio.id);
        listo('Motivo de la diferencia de área guardado.');
      } catch (e) { aviso(e.message, 'error'); }
    } else if (a === 'ver-zonificacion') {
      S.verZonificacion = S.verZonificacion === false; pintarDeterminantes(); render();
    } else if (a === 'ver-suelos') {
      S.verSuelos = !S.verSuelos; pintarSuelos(); render();
    } else if (a === 'ver-plancha') {
      if (await mostrarPlancha(S.predio.cod_predio)) { P.auto = false; render(); }
    } else if (a === 'quitar-plancha') {
      quitarPlancha(); render();
    } else if (a === 'archivo-plancha') {
      $('#archivoPlancha').click();
    } else if (a === 'copiar-lotes') {
      if (!sinVisionOk()) return;
      if (!confirm(`Se copiarán los ${S.lotes.filter((l) => l.geojson).length} lotes actuales dibujados como lotes propuestos ` +
        '(P01, P02…), para ajustarlos con la familia. Los lotes actuales no cambian. ¿Continuar?')) return;
      try {
        btn.disabled = true;
        const n = await api.copiarLotes(S.predio.id);
        S.vistaMapa = 'propuesto';
        await recargarLotes(null);
        aviso(`Se copiaron ${n} lotes. Ahora asígneles su zona PPS y ajuste las formas.`);
      } catch (e) { btn.disabled = false; aviso(e.message, true); }
    } else if (a === 'nueva-accion') {
      navegar(() => { S.accion = { predio_id: S.predio.id, estado: 'borrador', apoyos: [] }; S.tab = 'plan'; S.editando = 'accion'; render(); });
    } else if (a === 'borrar-accion') {
      const ac = S.accion;
      const nom = (((S.pps && S.pps.acciones) || []).find((x) => x.id === +ac.accion_id) || {}).nombre || 'esta acción';
      if (!confirm(`Va a ELIMINAR «${nom}» del plan de acción${ac.estado === 'concertado' ? ' (ya está CONCERTADA con la familia)' : ''}.\n\nEsta acción no se puede deshacer. ¿Desea continuar?`)) return;
      try {
        await api.borrarAccion(ac.id);
        S.plan = await api.planDe(S.predio.id); S.accion = null; render(); dibujarSeleccion(false);
        listo('Acción eliminada del plan.');
      } catch (e) { aviso(e.message, true); }
    } else if (a === 'borrar-lote') {
      const enPlan = S.plan.filter((x) => x.lote_id === S.lote.id).length;
      if (!confirm(`Va a ELIMINAR el lote ${S.lote.cod_lote}${S.lote.cultivo ? ' (' + S.lote.cultivo + ')' : ''} con su forma y sus datos.` +
        (enPlan ? `\n${enPlan} acción(es) del plan de acción quedarán sin lote asignado.` : '') +
        `\n\nEsta acción no se puede deshacer. ¿Desea continuar?`)) return;
      try { await api.borrarLote(S.lote.id); await recargarLotes(null); cargarMapaGeneral(false); listo('Lote eliminado.'); }
      catch (e) { aviso(e.message, true); }
    } else if (a === 'borrar-predio') {
      const p = S.predio;
      if (!esAdmin()) return aviso('Solo el administrador puede eliminar predios. Si necesita borrar lo dibujado, use «Quitar límite».', 'alerta');
      const opcion = await elegirBorrado(p);
      if (!opcion) return;
      if (opcion === 'limite') {
        try {
          btn.disabled = true;
          const r = await api.quitarLimite(p.id);
          await recargarPredio(p.id);
          cargarMapaGeneral(false);
          aviso(`Se borró lo dibujado del predio ${p.cod_predio}; el predio y su punto se conservan.` +
            (r && r.punto_gps ? ' El punto volvió a la ubicación GPS de la visita.' : ''));
        } catch (e) { btn.disabled = false; aviso(e.message, true); }
        return;
      }
      const resumen = `${S.lotes.length} lote(s), ${nElementos(S.elementos)} elemento(s)` +
        (S.lotesProp.length || S.plan.length ? `, ${S.lotesProp.length} lote(s) de la finca soñada y ${S.plan.length} acción(es) del plan` : '');
      const r = prompt(`Va a ELIMINAR el predio ${p.cod_predio} «${p.nombre}» con ${resumen}` +
        `${S.ficha ? ' y su ficha predial' : ''}. La encuesta de caracterización se conserva.\n\n` +
        `Queda una copia en la papelera y el administrador puede recuperarlo. Para confirmar escriba el código del predio (${p.cod_predio}):`);
      if (r == null) return;
      if (r.trim().toUpperCase() !== String(p.cod_predio).toUpperCase()) return aviso('El código no coincide; no se eliminó nada.', 'alerta');
      try {
        btn.disabled = true;
        await api.borrarPredio(p.id);
        aviso(`Predio ${p.cod_predio} eliminado.`);
        await abrirProductor(S.productor.id);
        cargarMapaGeneral(false);
      } catch (e) { btn.disabled = false; aviso(e.message, true); }
    } else if (a === 'quitar-limite') {
      const p = S.predio;
      const nLotes = S.lotes.length + S.lotesProp.length, nElem = nElementos(S.elementos);
      if (!confirm(`¿Quitar el límite del predio ${p.cod_predio} «${p.nombre || ''}»?\n\n` +
        `Se borra el límite${nLotes ? `, ${nLotes} lote(s)` : ''}${nElem ? ` y ${nElem} elemento(s)` : ''}.\n` +
        `Se conservan el predio, el productor, la encuesta, la plancha y el punto GPS de la visita.\n\n` +
        `Lo borrado queda en la papelera.`)) return;
      try {
        btn.disabled = true;
        const r = await api.quitarLimite(p.id);
        await recargarPredio(p.id);
        cargarMapaGeneral(false);
        aviso(`Límite quitado del predio ${p.cod_predio}.` + (r && r.punto_gps ? ' El punto volvió a la ubicación GPS de la visita.' : ''));
      } catch (e) { btn.disabled = false; aviso(e.message, true); }
    } else if (a === 'borrar-elemento') {
      const e = S.elemento;
      const enPlan = S.plan.filter((x) => x.elemento_linea_id === e.id).length;
      if (!confirm(`¿Eliminar ${e.tipo}${e.nombre ? ' «' + e.nombre + '»' : ''}?` +
        (enPlan ? `\n${enPlan} acción(es) del plan quedarán sin línea.` : '') + ' Esta acción no se puede deshacer.')) return;
      try { await api.borrarElemento(e.geometria, e.id); await recargarElementos(e.geometria, null); listo('Elemento eliminado.'); }
      catch (err) { aviso(err.message, true); }
    } else if (a === 'usar-archivo') {
      usarArchivo(btn);
    } else if (a === 'abrir-ficha') {
      const v = window.open('', '_blank');   // se abre antes de esperar, para que el navegador no la bloquee
      try { const u = await api.urlFicha(S.predio.id); if (v) v.location = u; else window.location = u; }
      catch (e) { if (v) v.close(); aviso(e.message, true); }
    } else if (a === 'reprocesar') {
      try {
        const r = await api.reprocesarEncuesta(btn.dataset.id);
        aviso(r && r.estado === 'procesada' ? 'Encuesta procesada.' : 'Sigue con error: ' + ((r && r.error) || ''), r && r.estado === 'procesada' ? undefined : true);
        await contarErroresKobo(); listarErroresKobo(); cargarMapaGeneral(false);
      } catch (e) { aviso(e.message, true); }
    } else if (a === 'excel-visita1') {
      await descargarVisita1(btn, String(S.predio && S.predio.cod_mpio || '').slice(0, 2));
    } else if (a === 'gps-encuesta' && esAdmin()) {
      await corregirGpsEncuesta(btn);
    } else if (a === 'gps-celular' && esAdmin()) {
      await corregirPuntoConGps(btn);
    } else if (a === 'corr-aprobar') {
      await revisarCorrecciones([btn.dataset.id], true);
    } else if (a === 'corr-rechazar') {
      await revisarCorrecciones([btn.dataset.id], false);
    } else if (a === 'corr-aprobar-todas') {
      await revisarCorrecciones(aprobables((S.correcciones || []).filter((c) => c.predio_id === btn.dataset.predio)).map((c) => c.id), true);
    } else if (a === 'alternar-humboldt') {
      grabar('sip_ver_humboldt', humMostrar() ? '0' : '1');
      const b = $('#bloqueHum'); if (b) b.innerHTML = htmlHumboldt();
      if (!S.modoGeom) dibujarSeleccion(false);
    } else if (a === 'ver-humboldt') {
      if (humVigente()) {
        const hu = L.latLng(S.hum.lat, S.hum.lon);
        const b = S.predio.geojson ? L.geoJSON(S.predio.geojson).getBounds().extend(hu) : L.latLngBounds([hu, hu]);
        map.fitBounds(b.pad(0.3), { maxZoom: 17 });
        document.body.classList.remove('menu-abierto');
      }
    } else if (a === 'corr-mapa') {
      verCorreccionEnMapa(btn.dataset.id);
    } else if (a === 'borrar-encuesta') {
      await borrarEncuestaPrueba(btn.dataset.id);
    } else if (a === 'ver-todas-visita1') {
      listarPruebasKobo(true);
    } else if (a === 'ver-pruebas') {
      listarPruebasKobo(false);
    } else if (a === 'validar-vereda') {
      if (!confirm(`¿Confirmar que la vereda «${S.predio.vereda}» existe con ese nombre en el municipio?`)) return;
      try {
        await api.validarVereda(S.predio.vereda_id);
        await cargarVeredas(S.predio.cod_mpio, true);
        await recargarPredio(S.predio.id);
        aviso('Vereda validada.');
      } catch (e) { aviso(e.message, true); }
    }
  }

  // Logo como imagen incrustada (la ficha se abre en otra ventana y se imprime)
  let logoCache = null;
  async function logoIncrustado() {
    if (!C.LOGO) return '';
    if (logoCache) return logoCache;
    const url = new URL(C.LOGO, location.href).href;
    try {
      const blob = await (await fetch(url)).blob();
      logoCache = await new Promise((ok, mal) => {
        const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(blob);
      });
      return logoCache;
    } catch (e) { return url; }
  }

  // ---------- Búsqueda
  async function buscar(texto) {
    const el = $('#resultados');
    if (!texto.trim()) { el.innerHTML = ''; return; }
    try {
      const r = await api.buscar(texto);
      if (!r.productores.length && !r.predios.length) {
        el.innerHTML = '<p class="sin-datos">Sin resultados.</p>';
        return;
      }
      el.innerHTML =
        (r.productores.length ? '<div class="titulo">Productores</div>' + r.productores.map((p) =>
          `<button class="item" data-productor="${esc(p.id)}"><b>${esc(p.nombres)} ${esc(p.apellidos || '')}</b>
            <small>Documento ${esc(p.num_doc)}</small></button>`).join('') : '') +
        (r.predios.length ? '<div class="titulo">Predios</div>' + r.predios.map((p) =>
          `<button class="item" data-productor="${esc(p.productor_id)}" data-predio-abrir="${esc(p.id)}">
            <b>${esc(p.cod_predio)} · ${esc(p.nombre)}</b><small>${esc(p.productor)}</small></button>`).join('') : '');
    } catch (e) { aviso(e.message, true); }
  }

  // ---------- Predios caracterizados que aún no tienen límite
  // ---------- Mi trabajo reciente: predios que el usuario tocó, del más reciente al más antiguo
  function cuando(f) {
    const d = new Date(f), hoy = new Date();
    const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dias = Math.round((dia(hoy) - dia(d)) / 86400000);
    const hora = d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
    if (dias === 0) return 'hoy ' + hora;
    if (dias === 1) return 'ayer ' + hora;
    if (dias < 7) return d.toLocaleDateString('es-CO', { weekday: 'long' }) + ' ' + hora;
    return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: dias > 300 ? 'numeric' : undefined });
  }
  async function listarRecientes() {
    const el = $('#resultados');
    el.innerHTML = '<div class="titulo">Mi trabajo reciente</div><p class="sin-datos">Buscando…</p>';
    try {
      const lista = await api.misRecientes();
      if (!lista.length) {
        el.innerHTML = '<div class="titulo">Mi trabajo reciente</div><p class="sin-datos">Aún no ha registrado cambios. ' +
          'Aquí aparecerán los predios que delimite o edite, del más reciente al más antiguo.</p>';
        return;
      }
      el.innerHTML = `<div class="titulo">Mi trabajo reciente (${lista.length})</div>` + lista.map((p) =>
        `<button class="item" data-productor="${esc(p.productor_id)}" data-predio-abrir="${esc(p.predio_id)}">
          <b>${p.delimitado ? '🏡' : '📍'} ${esc(p.cod_predio)} · ${esc(p.nombre)}</b>
          <small>${esc(p.productor)} · ${esc([p.vereda, p.municipio].filter(Boolean).join(', '))}</small>
          <small><span class="cuando">${esc(cuando(p.fecha))}</span> · ${esc(p.accion)}${p.cambios > 1 ? ` · ${p.cambios} cambios` : ''}</small></button>`).join('');
    } catch (e) { el.innerHTML = ''; aviso(e.message, true); }
  }

  // ---------- Volver a donde estaba al recargar (solo en este navegador)
  const claveUltimo = () => 'sip_ultimo_' + ((S.user && S.user.id) || 'x');
  function recordarUltimo() {
    if (!S.user || !S.productor || !S.productor.id) return;
    grabar(claveUltimo(), JSON.stringify({ productor_id: S.productor.id, predio_id: (S.predio && S.predio.id) || null, tab: S.tab }));
  }
  async function volverAlUltimo() {
    let u = null;
    try { u = JSON.parse(leer(claveUltimo()) || 'null'); } catch (e) { u = null; }
    if (!u || !u.productor_id) return;
    try {
      await api.productor(u.productor_id);     // si ya no existe o no tiene permiso, se olvida sin avisar
    } catch (e) { grabar(claveUltimo(), ''); return; }
    try {
      await abrirProductor(u.productor_id, u.predio_id || undefined);
      if (!S.productor || !S.productor.id) return;
      if (u.tab && ['productor', 'predio', 'lotes', 'elementos', 'finca', 'plan'].includes(u.tab) &&
          (u.tab === 'productor' || (S.predio && S.predio.id)) && (S.pps || !['finca', 'plan'].includes(u.tab))) {
        S.tab = u.tab; render(); dibujarSeleccion(false);
      }
      aviso(S.predio && S.predio.id
        ? `Volvió a ${S.predio.nombre} (${S.predio.cod_predio}), donde estaba trabajando.`
        : `Volvió a ${S.productor.nombres}, donde estaba trabajando.`);
    } catch (e) { grabar(claveUltimo(), ''); }   // ya no existe o no tiene permiso: se olvida
  }

  function listarPendientes() {
    const el = $('#resultados');
    const lista = (S.mapaPredios || []).filter((p) => !p.geojson)
      .sort((a, b) => String(a.cod_predio).localeCompare(String(b.cod_predio)));
    if (!lista.length) { el.innerHTML = '<p class="sin-datos">No hay predios pendientes de delimitar.</p>'; return; }
    el.innerHTML = '<div class="titulo">Pendientes de delimitar</div>' + lista.map((p) =>
      `<button class="item" data-productor="${esc(p.productor_id)}" data-predio-abrir="${esc(p.id)}">
        <b>📍 ${esc(p.cod_predio)} · ${esc(p.nombre)}</b>
        <small>${esc(p.productor)} · ${esc([p.vereda, p.municipio].filter(Boolean).join(', '))}</small></button>`).join('');
  }

  // ---------- Predios que ya tienen límite, agrupados por municipio.
  // Se puede elegir un municipio; al abrir un predio de la lista queda arriba una barra
  // «Anterior / Siguiente / Volver a la lista» para revisarlos uno a uno sin perder el sitio.
  function listarDelimitados() {
    const el = $('#resultados');
    const todos = (S.mapaPredios || []).filter((p) => p.geojson);
    if (!todos.length) { S.revision = null; el.innerHTML = '<p class="sin-datos">Aún no hay predios delimitados.</p>'; return; }
    const mpios = {};
    todos.forEach((p) => { const m = p.municipio || 'Sin municipio'; mpios[m] = (mpios[m] || 0) + 1; });
    if (S.mpioDelim && !mpios[S.mpioDelim]) S.mpioDelim = '';
    const lista = todos.filter((p) => !S.mpioDelim || (p.municipio || 'Sin municipio') === S.mpioDelim)
      .sort((a, b) => String(a.municipio || '').localeCompare(String(b.municipio || ''), 'es') ||
        String(a.cod_predio).localeCompare(String(b.cod_predio)));
    S.revision = { mpio: S.mpioDelim || '', ids: lista.map((p) => ({ productor_id: p.productor_id, id: p.id })) };
    let mpio, html = `<div class="titulo">Predios delimitados (${lista.length})</div>
      <label class="filtro-mpio">Municipio <select id="selMpioDelim">
        <option value="">Todos (${todos.length})</option>
        ${Object.keys(mpios).sort((a, b) => a.localeCompare(b, 'es')).map((m) =>
          `<option value="${esc(m)}"${m === S.mpioDelim ? ' selected' : ''}>${esc(m)} (${mpios[m]})</option>`).join('')}
      </select></label>
      <p class="ayuda-lista">Abra un predio y use «Siguiente ▶» para pasar al otro sin volver a la lista.</p>`;
    lista.forEach((p) => {
      if (mpio === undefined || (p.municipio || '') !== mpio) {
        mpio = p.municipio || '';
        const n = lista.filter((x) => (x.municipio || '') === mpio).length;
        html += `<div class="subtitulo-lista">${esc(mpio || 'Sin municipio')} · ${n}</div>`;
      }
      html += `<button class="item" data-revision data-productor="${esc(p.productor_id)}" data-predio-abrir="${esc(p.id)}">
        <b>🏡 ${esc(p.cod_predio)} · ${esc(p.nombre)}</b>
        <small>${esc(p.productor)}${p.vereda ? ' · ' + esc(p.vereda) : ''}</small></button>`;
    });
    el.innerHTML = html;
  }
  // Al elegir municipio: filtra la lista y acerca el mapa a sus predios
  function elegirMpioDelim(m) {
    S.mpioDelim = m;
    listarDelimitados();
    if (!map) return;
    const capas = (S.mapaPredios || []).filter((p) => p.geojson && (!m || (p.municipio || 'Sin municipio') === m));
    if (!capas.length) return;
    const b = L.geoJSON(capas.map((p) => p.geojson)).getBounds();
    if (b.isValid()) map.fitBounds(b, { padding: [20, 20], maxZoom: 16 });
  }
  // ---------- Predios por técnico (administrador y seguimiento): todos los predios del técnico,
  // con o sin límite; al abrir uno queda la barra «Anterior / Siguiente» y se conserva la pestaña.
  async function listarPorTecnico() {
    const el = $('#resultados');
    if (!S.tecMpios) {
      el.innerHTML = '<p class="sin-datos">Cargando técnicos…</p>';
      try { S.tecMpios = await api.tecnicosMunicipios(); } catch (e) { S.tecMpios = []; aviso(e.message, true); }
    }
    const tecDe = {};
    (S.tecMpios || []).forEach((t) => { tecDe[t.cod_mpio] = tecDe[t.cod_mpio] ? tecDe[t.cod_mpio] + ', ' + t.nombre : t.nombre; });
    const todos = (S.mapaPredios || []).filter((p) => !p.es_prueba)
      .map((p) => Object.assign({}, p, { tecnico: tecDe[p.cod_mpio] || 'Sin técnico asignado' }));
    if (!todos.length) { el.innerHTML = '<p class="sin-datos">No hay predios.</p>'; return; }
    const tecs = {};
    todos.forEach((p) => { tecs[p.tecnico] = (tecs[p.tecnico] || 0) + 1; });
    if (S.tecSel && !tecs[S.tecSel]) S.tecSel = '';
    if (!S.tecSel) S.tecSel = Object.keys(tecs).sort((a, b) => a.localeCompare(b, 'es'))[0];
    const est = S.estTec || '';
    const delTec = todos.filter((p) => p.tecnico === S.tecSel);
    const lista = delTec.filter((p) => !est || (est === 'delim' ? p.geojson : !p.geojson))
      .sort((a, b) => String(a.cod_predio).localeCompare(String(b.cod_predio)));
    const nDel = delTec.filter((p) => p.geojson).length;
    S.revision = { titulo: '👷 ' + S.tecSel, origen: 'tecnico',
      ids: lista.map((p) => ({ productor_id: p.productor_id, id: p.id, cod: p.cod_predio, nombre: p.nombre })) };
    let html = `<div class="titulo">Predios por técnico</div>
      <label class="filtro-mpio">Técnico <select id="selTecnico">
        ${Object.keys(tecs).sort((a, b) => a.localeCompare(b, 'es')).map((t) =>
          `<option value="${esc(t)}"${t === S.tecSel ? ' selected' : ''}>${esc(t)} (${tecs[t]})</option>`).join('')}
      </select></label>
      <label class="filtro-mpio">Ver <select id="selEstTec">
        <option value=""${!est ? ' selected' : ''}>Todos (${delTec.length})</option>
        <option value="delim"${est === 'delim' ? ' selected' : ''}>Delimitados (${nDel})</option>
        <option value="pend"${est === 'pend' ? ' selected' : ''}>Pendientes de delimitar (${delTec.length - nDel})</option>
      </select></label>
      <p class="ayuda-lista">Abra un predio y use «Siguiente ▶» para pasar al otro sin volver a la lista. Se queda en la misma pestaña (Lotes, Plan…).</p>`;
    lista.forEach((p) => {
      html += `<button class="item" data-revision data-productor="${esc(p.productor_id)}" data-predio-abrir="${esc(p.id)}">
        <b>${p.geojson ? '🏡' : '📍'} ${esc(p.cod_predio)} · ${esc(p.nombre)}</b>
        <small>${esc(p.productor)}${p.vereda ? ' · ' + esc(p.vereda) : ''} · ${esc(p.municipio || '')}</small></button>`;
    });
    if (!lista.length) html += '<p class="sin-datos">No hay predios con ese filtro.</p>';
    el.innerHTML = html;
    if (map) {
      const capas = lista.filter((p) => p.geojson).map((p) => p.geojson);
      const pts = lista.filter((p) => !p.geojson && p.latitud).map((p) => [p.latitud, p.longitud]);
      let b = capas.length ? L.geoJSON(capas).getBounds() : null;
      pts.forEach((x) => { b = b ? b.extend(x) : L.latLngBounds([x, x]); });
      if (b && b.isValid()) map.fitBounds(b, { padding: [20, 20], maxZoom: 16 });
    }
  }

  // Barra de revisión arriba del árbol cuando el predio se abrió desde la lista de delimitados o por técnico
  function pintarRevision(predioId) {
    const el = $('#resultados');
    const R = S.revision;
    const i = R && predioId ? R.ids.findIndex((x) => x.id === predioId) : -1;
    if (i < 0) { S.revision = null; el.innerHTML = ''; return; }
    const boton = (j, txt) => {
      const x = R.ids[j];
      return x ? `<button class="btn btn-borde btn-peq" data-revision data-productor="${esc(x.productor_id)}" data-predio-abrir="${esc(x.id)}">${txt}</button>`
        : `<button class="btn btn-borde btn-peq" disabled>${txt}</button>`;
    };
    const salto = R.ids[0] && R.ids[0].cod ? `<select id="selSaltoRev" class="rev-salto" title="Ir directo a un predio">
        ${R.ids.map((x, j) => `<option value="${j}"${j === i ? ' selected' : ''}>${j + 1}. ${esc(x.cod)} · ${esc(x.nombre)}</option>`).join('')}</select>` : '';
    el.innerHTML = `<div class="revision-barra">
      <div class="rev-tit">${R.titulo ? esc(R.titulo) : '🏡 Revisando delimitados' + (R.mpio ? ' · ' + esc(R.mpio) : '')}</div>
      <div class="rev-nav">${boton(i - 1, '◀ Anterior')}<span>${i + 1} de ${R.ids.length}</span>${boton(i + 1, 'Siguiente ▶')}</div>
      ${salto}
      <button class="btn btn-borde btn-peq btn-bloque" data-rev-lista>☰ Volver a la lista</button></div>`;
  }

  // ---------- Encuestas de Kobo que no se pudieron procesar (coordinadores y administrador)
  async function contarErroresKobo() {
    const b = $('#btnErroresKobo');
    if (!b || !veSeguimiento()) return;
    try {
      S.erroresKobo = await api.encuestasConError();
      b.hidden = !S.erroresKobo.length;
      b.textContent = `⚠ Encuestas Kobo con error (${S.erroresKobo.length})`;
    } catch (e) { b.hidden = true; }
  }
  function listarErroresKobo() {
    const el = $('#resultados');
    const lista = S.erroresKobo || [];
    if (!lista.length) { el.innerHTML = '<p class="sin-datos">No hay encuestas con error.</p>'; return; }
    el.innerHTML = '<div class="titulo">Encuestas Kobo con error</div>' + lista.map((c) =>
      `<div class="item item-error"><b>${esc(c.formulario || 'Formulario')} · ${esc(c.fecha_visita || String(c.recibido_en).slice(0, 10))}</b>
        <small>${esc(c.tecnico || '')}</small><small class="error">${esc(c.error)}</small>
        ${esAdmin() ? `<button class="btn btn-borde btn-peq" data-accion="reprocesar" data-id="${esc(c.id)}">Reprocesar</button>` : ''}</div>`).join('') +
      '<p class="sin-datos">Corrija la causa (por ejemplo, la vereda o el municipio) y pulse «Reprocesar».</p>';
  }

  // ---------- Encuestas de prueba o de taller de la Visita 1 (solo administrador)
  // Se reconocen porque el técnico escribió PRUEBA en la pregunta 90 (observaciones). Solo esa palabra:
  // «prácticas», «taller» o «ensayo» aparecen también en encuestas reales.
  const ES_PRUEBA = /\bpruebas?\b/i;
  async function contarPruebasKobo() {
    const b = $('#btnPruebasKobo');
    if (!b) return;
    if (!esAdmin()) { b.hidden = true; return; }
    try {
      S.visita1 = await api.encuestasVisita1();
      const n = S.visita1.filter((c) => ES_PRUEBA.test(c.obs || '')).length;
      b.hidden = false;
      b.textContent = `🧪 Encuestas de prueba (Visita 1)${n ? ' · ' + n : ''}`;
    } catch (e) { b.hidden = true; }
  }
  function listarPruebasKobo(todas) {
    const el = $('#resultados');
    const v = S.visita1 || [];
    const lista = todas ? v : v.filter((c) => ES_PRUEBA.test(c.obs || ''));
    const fila = (c) => {
      const p = c.predio || {};
      return `<div class="item${ES_PRUEBA.test(c.obs || '') ? '' : ' item-real'}">
        <b>${esc(p.cod_predio || 'Sin predio')}${p.nombre ? ' · ' + esc(p.nombre) : ''}</b>
        <small>${esc(c.fecha_visita || String(c.recibido_en).slice(0, 10))} · ${esc(c.tecnico || c.kobo_usuario || 'sin técnico')} · ${esc(c.estado)}</small>
        ${c.obs ? `<small>«${esc(String(c.obs).slice(0, 120))}»</small>` : ''}
        <button class="btn btn-borde btn-peq btn-peligro" data-accion="borrar-encuesta" data-id="${esc(c.id)}">🗑 Borrar encuesta</button></div>`;
    };
    el.innerHTML = `<div class="titulo">${todas ? 'Todas las encuestas de la Visita 1' : 'Encuestas de prueba (Visita 1)'}</div>` +
      (lista.length ? lista.map(fila).join('') : `<p class="sin-datos">${todas ? 'Todavía no ha llegado ninguna encuesta de la Visita 1.'
        : 'No hay encuestas marcadas como prueba. Se reconocen porque llevan la palabra PRUEBA en la pregunta 90 (observaciones).'}</p>`) +
      `<p class="sin-datos">Al borrar una encuesta se deshacen los cambios que hizo en el predio (correcciones aprobadas, punto de la visita, teléfono…), salvo los que alguien haya vuelto a cambiar después.</p>` +
      (todas ? '<button class="btn btn-borde btn-peq" data-accion="ver-pruebas">Ver solo las de prueba</button>'
        : `<button class="btn btn-borde btn-peq" data-accion="ver-todas-visita1">Ver todas las encuestas de la Visita 1 (${v.length})</button>`);
  }
  async function borrarEncuestaPrueba(id) {
    const c = (S.visita1 || []).find((x) => x.id === id) || (S.carac || []).find((x) => x.id === id) || {};
    const cod = (c.predio && c.predio.cod_predio) || (S.predio && S.predio.cod_predio) || '';
    const real = !ES_PRUEBA.test(c.obs || (c.datos && c.datos.observaciones) || '');
    if (!confirm(`¿Borrar la encuesta del predio ${cod} (${c.fecha_visita || ''}${c.tecnico ? ', ' + c.tecnico : ''})?\n\n` +
      (real ? '⚠ Esta encuesta NO está marcada como prueba.\n\n' : '') +
      'Se deshacen los cambios que hizo en el predio y se borran sus propuestas de corrección. No se puede recuperar.')) return;
    try {
      const r = await api.borrarEncuesta(id);
      aviso('Encuesta borrada.' + (r && r.deshechas ? ` Se deshicieron ${r.deshechas} corrección(es) aprobada(s).` : '') +
        (r && r.no_deshechas ? ` ${r.no_deshechas} dato(s) no se tocaron porque alguien los cambió después.` : ''));
      await contarPruebasKobo();
      if ($('#resultados .titulo') && /Visita 1/.test($('#resultados .titulo').textContent)) listarPruebasKobo(/Todas/.test($('#resultados .titulo').textContent));
      if (S.predio && S.predio.id && (c.predio_id === S.predio.id || (S.carac || []).some((x) => x.id === id))) await recargarPredio(S.predio.id);
      cargarMapaGeneral(false);
    } catch (e) { aviso(e.message, true); }
  }

  // ---------- Correcciones de campo (Visita 1) que aprueba el coordinador
  let capaCorr = null;
  // ---------- Corregir el punto con el GPS del celular (sql/90)
  // Toma la ubicación por unos segundos y se queda con la lectura más precisa.
  function mejorUbicacion(ms = 20000) {
    return new Promise((ok, mal) => {
      let mejor = null;
      const fin = () => { navigator.geolocation.clearWatch(id); clearTimeout(t); mejor ? ok(mejor) : mal(new Error('No fue posible obtener la ubicación. Revise que el GPS esté encendido y que el navegador tenga permiso.')); };
      const id = navigator.geolocation.watchPosition((p) => {
        if (!mejor || p.coords.accuracy < mejor.coords.accuracy) mejor = p;
        if (mejor.coords.accuracy <= 5) fin();
      }, (e) => { if (e.code === 1) { navigator.geolocation.clearWatch(id); clearTimeout(t); mal(new Error('El navegador no tiene permiso para usar la ubicación.')); } },
      { enableHighAccuracy: true, maximumAge: 0, timeout: ms });
      const t = setTimeout(fin, ms);
    });
  }

  async function corregirPuntoConGps(btn) {
    const p = S.predio;
    if (!p) return;
    if (!navigator.geolocation) { aviso('Este equipo no tiene GPS disponible en el navegador.', true); return; }
    const conLimite = !!p.geojson;
    if (!confirm(conLimite
      ? `${p.cod_predio} ya tiene límite, así que el punto del predio lo define el límite. Se guardará solo como GPS de la visita. ¿Continuar?`
      : `Use este botón estando en la finca de ${p.cod_predio}. El celular tomará su ubicación unos segundos y se enviará como corrección del punto, para que la coordinación la apruebe. ¿Continuar?`)) return;
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Tomando la ubicación… quédese quieto';
    try {
      const pos = await mejorUbicacion();
      const { latitude: lat, longitude: lon, accuracy: acc } = pos.coords;
      if (acc > 50 && !confirm(`La precisión es baja (±${Math.round(acc)} m). Lo ideal es menos de 15 m: salga a un sitio despejado y vuelva a intentar. ¿Guardar de todas formas?`)) return;
      const nota = prompt(`Ubicación tomada: ${num(lat, 6)}, ${num(lon, 6)} (±${Math.round(acc)} m).\nObservación (opcional), por ejemplo por qué se corrige el punto:`, '');
      if (nota === null) return;
      const r = await api.corregirPuntoGps(p.id, lat, lon, acc, nota);
      const m = (v) => (v == null ? '' : v >= 1000 ? num(v / 1000, 1) + ' km' : Math.round(v) + ' m');
      if (r.resultado === 'con_limite') {
        aviso(`GPS de la visita guardado. ${r.dist_limite_m === 0 ? 'Queda dentro del límite del predio.' : 'Queda a ' + m(r.dist_limite_m) + ' del límite del predio.'}`, r.dist_limite_m > 300);
      } else {
        aviso(`Corrección enviada${r.distancia_m != null ? ': el punto nuevo está a ' + m(r.distancia_m) + ' del actual' : ''}. Queda pendiente de aprobación por la coordinación.`);
      }
      await recargarPredio(p.id);
      contarCorrecciones();
    } catch (e) { aviso(e.message, true); }
    finally { btn.disabled = false; btn.textContent = txt; }
  }

  // Corrige el GPS que quedó en la encuesta de Kobo cuando se llenó por fuera del predio (sql/92)
  async function corregirGpsEncuesta(btn) {
    const p = S.predio;
    const c = (S.carac || []).find((x) => x.id === btn.dataset.id);
    if (!p || !c) return;
    const txt = prompt(`Coordenada correcta del predio ${p.cod_predio}.\n` +
      'Escríbala en grados (latitud, longitud), por ejemplo 1.2985, -75.7819\n' +
      'o en Origen Nacional (Este, Norte), por ejemplo 4700123, 1689456', '');
    if (txt === null) return;
    const n = (txt.match(/-?\d+(?:[.,]\d+)?/g) || []).map((v) => Number(v.replace(',', '.')));
    if (n.length !== 2) { aviso('Escriba dos números: latitud y longitud, o Este y Norte.', true); return; }
    let x, y, srid;
    if (Math.abs(n[0]) > 1000 && Math.abs(n[1]) > 1000) { [x, y, srid] = [n[0], n[1], 9377]; }
    else {
      let [lat, lon] = n;
      if (Math.abs(lat) > 20 && Math.abs(lon) <= 20) [lat, lon] = [lon, lat];   // la escribieron al revés
      if (lon > 0) lon = -lon;                                                     // olvidaron el signo
      [x, y, srid] = [lon, lat, 4326];
    }
    const nota = prompt('Observación (opcional), por ejemplo «la encuesta se llenó en el casco urbano»:', '');
    if (nota === null) return;
    btn.disabled = true;
    try {
      const r = await api.corregirGpsEncuesta(c.id, x, y, srid, nota);
      const m = (v) => (v == null ? '' : v >= 1000 ? num(v / 1000, 1) + ' km' : Math.round(v) + ' m');
      const CORR = { actualizada: ' La corrección de punto pendiente quedó con la coordenada nueva.',
        creada: ' Quedó una corrección de punto pendiente para aprobar.',
        cerrada: ' La corrección de punto pendiente se cerró: la coordenada nueva queda cerca del punto del predio.',
        ya_aprobada: ' Ojo: la corrección de punto de esta encuesta ya estaba aprobada; el punto del predio no cambió.',
        ya_rechazada: '', ya_reemplazada: '', ninguna: '' };
      aviso(`GPS de la encuesta corregido: ${num(r.lat, 6)}, ${num(r.lon, 6)}.` +
        (r.dist_limite_m != null ? (r.dist_limite_m === 0 ? ' Queda dentro del límite del predio.' : ' Queda a ' + m(r.dist_limite_m) + ' del límite.')
          : r.dist_punto_m != null ? ' Queda a ' + m(r.dist_punto_m) + ' del punto del predio.' : '') +
        (CORR[r.correccion] || '') + (r.gps_visita_actualizado ? '' : ' (Hay una encuesta más reciente: el GPS de la visita del predio no cambió.)'),
        r.correccion === 'ya_aprobada' ? 'alerta' : false);
      await recargarPredio(p.id);
      contarCorrecciones();
    } catch (e) { aviso(e.message, true); }
    finally { btn.disabled = false; }
  }

  async function contarCorrecciones() {
    const b = $('#btnCorrecciones');
    if (!b) return;
    if (!veSeguimiento()) { b.hidden = true; return; }
    try {
      S.correcciones = await api.correccionesPendientes();
      const n = S.correcciones.length;
      b.hidden = false;
      b.textContent = `✅ Correcciones por aprobar${n ? ' · ' + n : ''}`;
      b.classList.toggle('btn-errores', n > 0);
    } catch (e) { b.hidden = true; }
  }
  function listarCorrecciones() {
    const el = $('#resultados');
    const lista = S.correcciones || [];
    if (!lista.length) {
      el.innerHTML = '<div class="titulo">Correcciones por aprobar</div><p class="sin-datos">No hay correcciones pendientes. ' +
        'Aparecen aquí cuando un técnico corrige en la Visita 1 la vereda, el punto, el documento, el nombre, el sexo o el área.</p>';
      return;
    }
    const grupos = new Map();
    lista.forEach((c) => { if (!grupos.has(c.predio_id)) grupos.set(c.predio_id, []); grupos.get(c.predio_id).push(c); });
    const metros = (m) => (m == null ? '' : m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(m) + ' m');
    const fila = (c) => `<div class="corr">
        <p class="corr-dato"><b>${esc(c.dato_corregido)}</b></p>
        <p class="corr-valores"><span class="corr-antes">${esc(c.valor_actual || 'vacío')}</span> → <span class="corr-nuevo">${esc(c.valor_nuevo)}</span>
          ${c.campo === 'punto' && c.distancia_m != null ? `<small>(a ${metros(c.distancia_m)}${c.precision_m ? ', precisión ±' + Math.round(c.precision_m) + ' m' : ''})</small>` : ''}</p>
        ${c.motivo ? `<p class="corr-nota">Motivo: ${esc(MOTIVOS_PUNTO[c.motivo] || c.motivo)}</p>` : ''}
        ${c.observacion ? `<p class="corr-nota">Técnico: «${esc(c.observacion)}»</p>` : ''}
        <div class="corr-botones">
          <button class="btn btn-acento btn-peq" data-accion="corr-aprobar" data-id="${esc(c.id)}">✓ Aprobar</button>
          <button class="btn btn-borde btn-peq" data-accion="corr-rechazar" data-id="${esc(c.id)}">✗ Rechazar</button>
          ${c.campo === 'punto' && c.lat_nueva != null ? `<button class="btn btn-borde btn-peq" data-accion="corr-mapa" data-id="${esc(c.id)}">📍 Ver en el mapa</button>` : ''}
        </div></div>`;
    el.innerHTML = '<div class="titulo">Correcciones por aprobar</div>' +
      '<p class="sin-datos">Lo que el técnico corrigió en la Visita 1. Al aprobar, cambia el dato oficial del predio; al rechazar, queda como estaba.</p>' +
      [...grupos.values()].map((g) => {
        const c = g[0];
        return `<div class="corr-predio">
          <div class="corr-cab"><b>${esc(c.cod_predio)} · ${esc(c.predio || '')}</b>
            <small>${esc(c.municipio)} · visita del ${esc(c.fecha_visita || String(c.creado_en).slice(0, 10))}${c.tecnico ? ' · ' + esc(c.tecnico) : ''}</small>
            <div class="corr-botones">
              <button class="btn btn-borde btn-peq" data-productor="${esc(c.productor_id)}" data-predio-abrir="${esc(c.predio_id)}">Abrir predio</button>
              ${aprobables(g).length > 1 ? `<button class="btn btn-borde btn-peq" data-accion="corr-aprobar-todas" data-predio="${esc(c.predio_id)}" data-noabrir="1">✓ Aprobar las ${aprobables(g).length}</button>` : ''}
            </div></div>
          ${g.map(fila).join('')}</div>`;
      }).join('');
  }
  // Un cambio de punto en un predio con límite no se puede aprobar (el punto lo define el límite; ver sql/56)
  const aprobables = (g) => g.filter((c) => !(c.campo === 'punto' && c.limite_m != null));
  const MOTIVOS_PUNTO = { punto_fuera: 'el punto anterior se tomó fuera del predio', punto_otra_parte: 'el punto anterior se tomó en otra parte del predio',
    punto_errado: 'el punto anterior estaba errado', no_sabe: 'no se sabe', otro: 'otro' };
  async function verCorreccionEnMapa(id) {
    const c = (S.correcciones || []).find((x) => x.id === id);
    if (!c || c.lat_nueva == null) return;
    if (!capaCorr) capaCorr = L.layerGroup().addTo(map);
    capaCorr.clearLayers();
    const nuevo = L.latLng(c.lat_nueva, c.lon_nueva);
    const pts = [nuevo];
    L.circleMarker(nuevo, { radius: 9, color: '#13302a', weight: 2, fillColor: '#e9a23b', fillOpacity: 1 })
      .bindTooltip('Punto nuevo (Visita 1)', { permanent: true, direction: 'top' }).addTo(capaCorr);
    if (c.lat_actual != null) {
      const actual = L.latLng(c.lat_actual, c.lon_actual);
      pts.push(actual);
      L.circleMarker(actual, { radius: 8, color: '#ffffff', weight: 2, fillColor: '#6b7570', fillOpacity: 1 })
        .bindTooltip('Punto actual', { permanent: true, direction: 'bottom' }).addTo(capaCorr);
      L.polyline([actual, nuevo], { color: '#e9a23b', weight: 2, dashArray: '6 6' }).addTo(capaCorr);
    }
    // Coordenada original del Humboldt: administrador y quienes tienen el permiso (sql/81)
    if (veHumboldt()) {
      const h = await api.puntoHumboldt(c.predio_id).catch(() => null);
      if (h && h.lat != null) {
        const hu = L.latLng(h.lat, h.lon);
        pts.push(hu);
        const m = (d) => (d >= 1000 ? (d / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(d) + ' m');
        L.polyline([hu, nuevo], { color: '#8e24aa', weight: 2, dashArray: '4 6' }).addTo(capaCorr);
        L.circleMarker(hu, { radius: 8, color: '#ffffff', weight: 2, fillColor: '#8e24aa', fillOpacity: 1 })
          .bindTooltip(`Humboldt (original) · a ${m(hu.distanceTo(nuevo))} del punto nuevo` +
            (h.dist_limite_m == null ? ' · predio sin límite' : h.dist_limite_m < 0.5 ? ' · dentro del límite' : ` · a ${m(h.dist_limite_m)} del límite`),
            { permanent: true, direction: 'right' }).addTo(capaCorr);
      }
    }
    map.fitBounds(L.latLngBounds(pts).pad(0.6), { maxZoom: 17 });
    document.body.classList.remove('menu-abierto');
  }
  async function revisarCorrecciones(ids, aprobar) {
    let nota = null;
    if (!aprobar) {
      nota = prompt('¿Por qué se rechaza? (opcional; lo verá quien revise después)', '');
      if (nota === null) return;
    } else if (ids.length > 1 && !confirm(`¿Aprobar las ${ids.length} correcciones de este predio?`)) return;
    try {
      for (const id of ids) await api.revisarCorreccion(id, aprobar, nota);
      aviso(aprobar ? (ids.length > 1 ? `${ids.length} correcciones aprobadas.` : 'Corrección aprobada: el dato del predio quedó actualizado.')
        : 'Corrección rechazada: el predio quedó como estaba.');
      if (capaCorr) capaCorr.clearLayers();
      await contarCorrecciones();
      listarCorrecciones();
      cargarMapaGeneral(false);
      if (S.predio && S.predio.id) await recargarPredio(S.predio.id);
    } catch (e) { aviso(e.message, true); await contarCorrecciones(); listarCorrecciones(); }
  }

  // ======================================================================
  //  COLA DE ENVÍO: cambios guardados sin señal (ver api.js)
  // ======================================================================
  const Q = { estado: { total: 0, errores: 0, ops: [] }, iniciada: false };
  function pintarCola(e) {
    Q.estado = e;
    [['#chipCola', (n) => `📤 ${n} por enviar`], ['#campoCola', (n) => `📤 ${n}`]].forEach(([sel, texto]) => {
      const b = $(sel);
      if (!b) return;
      b.hidden = !e.total;
      b.textContent = texto(e.total);
      b.classList.toggle('con-error', e.errores > 0);
    });
    if (!$('#panelCola').hidden) llenarPanelCola();
  }
  const fechaCorta = (iso) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function llenarPanelCola() {
    const e = Q.estado;
    $('#panelColaTexto').textContent = !e.total ? 'No hay cambios pendientes: todo está en Sigpredial.'
      : e.total === e.errores ? 'La base no aceptó estos cambios. Lea el motivo, corrija en el mapa si hace falta y descarte el pendiente.'
      : (navigator.onLine ? 'Estos cambios están guardados en este teléfono. Pulse «Enviar ahora» para subirlos a Sigpredial.'
        : 'Están guardados en este teléfono y se enviarán solos cuando haya señal. No borre los datos del navegador.');
    $('#listaCola').innerHTML = e.ops.map((o) => `<li><strong>${esc(o.desc)}</strong>${o.cod_predio ? ' · ' + esc(o.cod_predio) : ''}
      <div class="cola-cuando">Guardado el ${esc(fechaCorta(o.creado))}</div>
      ${o.estado === 'error' ? `<div class="cola-error">⚠ No se pudo enviar: ${esc(o.error)}
        <button type="button" class="btn btn-borde btn-peq" data-descartar="${o.n}">Descartar</button></div>` : ''}</li>`).join('');
    $('#btnEnviarCola').disabled = !(e.total - e.errores) || !navigator.onLine;
  }
  // Productores y predios nuevos solo desde la encuesta de Kobo (sql/98): aviso para técnicos y coordinadores
  function avisoSoloKobo(que) {
    const caja = document.createElement('div');
    caja.className = 'modal';
    caja.innerHTML = `<div class="modal-caja" role="alertdialog" aria-modal="true" aria-labelledby="koboTit">
      <h2 id="koboTit">⚠ Primero la encuesta de Kobo</h2>
      <p>No se pueden crear ${que} a mano en Sigpredial. Así evitamos predios duplicados o sin código.</p>
      <ol>
        <li>Haga la encuesta en Kobo: <b>Visita 1</b> si el productor está en la lista, o <b>Predio de reemplazo</b> si entra en lugar de otro.</li>
        <li>Avísele a Diego para que la cargue en el portal.</li>
        <li>Cuando el predio aparezca, ahí sí dibuje el límite y los lotes.</li>
      </ol>
      <p class="nota">Los predios de reemplazo reciben solos su código R (por ejemplo CSV - R 31).</p>
      <div class="modal-acciones"><button type="button" class="btn btn-acento" data-op="ok">Entendido</button></div>
    </div>`;
    const cerrar = () => { caja.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = (ev) => { if (ev.key === 'Escape') cerrar(); };
    caja.addEventListener('click', (ev) => { if (ev.target === caja || ev.target.closest('[data-op]')) cerrar(); });
    document.addEventListener('keydown', esc_);
    document.body.appendChild(caja);
    caja.querySelector('[data-op]').focus();
  }

  // Al eliminar un predio se pregunta primero si basta con borrar lo dibujado y conservar el punto.
  function elegirBorrado(p) {
    return new Promise(resolve => {
      const nLotes = S.lotes.length + S.lotesProp.length, nElem = nElementos(S.elementos);
      const hayDibujo = !!p.geojson || nLotes || nElem;
      const caja = document.createElement('div');
      caja.className = 'modal';
      caja.innerHTML = `<div class="modal-caja" role="dialog" aria-modal="true" aria-labelledby="borrarTit">
        <h2 id="borrarTit">¿Qué quiere borrar del predio ${esc(p.cod_predio)}?</h2>
        <div class="opciones-borrar">
          <button type="button" class="opcion-borrar recomendada" data-op="limite" ${hayDibujo ? '' : 'disabled'}>
            <strong>Solo lo dibujado</strong> <span class="etq-rec">Recomendado</span>
            <span>Borra el límite${nLotes ? `, ${nLotes} lote(s)` : ''}${nElem ? ` y ${nElem} elemento(s)` : ''}.
              Se conservan el predio, el punto GPS, el productor, la encuesta y la plancha.</span>
            ${hayDibujo ? '' : '<span class="nota">Este predio no tiene nada dibujado.</span>'}
          </button>
          <button type="button" class="opcion-borrar peligro" data-op="todo">
            <strong>El predio completo</strong>
            <span>Borra el predio con su punto y todo lo dibujado. Úselo solo para predios duplicados o mal creados.</span>
          </button>
        </div>
        <p class="nota">En los dos casos queda una copia en la papelera.</p>
        <div class="modal-acciones"><button type="button" class="btn btn-borde" data-op="">Cancelar</button></div>
      </div>`;
      const cerrar = op => { caja.remove(); document.removeEventListener('keydown', esc_); resolve(op || null); };
      const esc_ = ev => { if (ev.key === 'Escape') cerrar(null); };
      caja.addEventListener('click', ev => {
        if (ev.target === caja) return cerrar(null);
        const b = ev.target.closest('button[data-op]');
        if (b && !b.disabled) cerrar(b.dataset.op);
      });
      document.addEventListener('keydown', esc_);
      document.body.appendChild(caja);
      (caja.querySelector('.recomendada:not([disabled])') || caja.querySelector('[data-op=""]')).focus();
    });
  }

  function abrirPanelCola() { llenarPanelCola(); $('#panelCola').hidden = false; }

  async function enviarCola(manual) {
    if (!api.sincronizar) return;
    if (!navigator.onLine) { if (manual) aviso('Sin señal: los cambios siguen guardados en el teléfono.', 'alerta'); return; }
    const chips = $$('#chipCola, #campoCola');
    chips.forEach((b) => b.classList.add('enviando'));
    let r;
    try { r = await api.sincronizar(); } catch (e) { if (manual) aviso(e.message, true); return; } finally {
      chips.forEach((b) => b.classList.remove('enviando'));
    }
    if (r.sinSesion) { aviso('Para enviar los cambios, cierre sesión y vuelva a ingresar con su usuario (con señal).', true); return; }
    if (r.enviados) {
      aviso(`✓ ${r.enviados} ${r.enviados === 1 ? 'cambio enviado' : 'cambios enviados'} a Sigpredial.`);
      await refrescarTrasEnvio();
    }
    if (r.errores) aviso(`${r.errores === 1 ? 'Un cambio no se pudo' : r.errores + ' cambios no se pudieron'} enviar. Toque «📤» para ver el motivo.`, true);
    else if (manual && !r.enviados && r.pendientes) aviso('La señal no alcanzó para enviar. Se intentará de nuevo solo.', 'alerta');
  }
  // Tras enviar: el predio abierto se vuelve a leer de la base (códigos definitivos y recortes)
  async function refrescarTrasEnvio() {
    cargarMapaGeneral(false);
    if (!S.predio || !S.predio.id || !S.productor || S.editando || S.modoGeom) return;
    try {
      await recargarPredio(S.predio.id);
      if (S.pps && S.predio) { await cargarPPS(S.predio.id); render(); dibujarSeleccion(false); }
    } catch (e) { /* se verá al abrir de nuevo */ }
  }
  function iniciarCola() {
    if (!api.sincronizar || Q.iniciada) return;
    Q.iniciada = true;
    api.alCambiarCola = pintarCola;
    api.avisarCola();
    $('#chipCola').addEventListener('click', abrirPanelCola);
    $('#campoCola').addEventListener('click', abrirPanelCola);
    $('#btnCerrarCola').addEventListener('click', () => { $('#panelCola').hidden = true; });
    $('#btnEnviarCola').addEventListener('click', () => enviarCola(true));
    $('#listaCola').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-descartar]');
      if (!b || !confirm('¿Descartar este cambio? Se pierde lo que se guardó en el teléfono para él.')) return;
      await api.descartar(Number(b.dataset.descartar));
      refrescarTrasEnvio();
    });
    // Vuelve la señal: se espera un momento a que la conexión se estabilice
    window.addEventListener('online', () => setTimeout(() => enviarCola(false), 2000));
    setInterval(() => { if (Q.estado.total > Q.estado.errores && navigator.onLine) enviarCola(false); }, 60000);
    enviarCola(false);
  }

  // Registro guardado en el teléfono que aún no llega a la base
  const pend = (r) => (r && r._pendiente ? ' <span class="pend-envio" title="Guardado en este teléfono, aún no se envía">⏳ por enviar</span>' : '');
  // Aviso después de guardar: si quedó en el teléfono (sin señal), se dice claramente
  function listo(texto) {
    if (api.tomarEncolado && api.tomarEncolado()) {
      aviso('📵 Guardado en este teléfono. Se enviará a Sigpredial cuando haya señal.', 'alerta');
    } else aviso(texto);
  }

  // ---------- Avisos  (tipo: true = error, 'alerta' = aviso amarillo)
  function aviso(texto, tipo) {
    const t = document.createElement('div');
    t.className = 'toast' + (tipo === true ? ' error' : (tipo === 'alerta' ? ' alerta' : ''));
    t.textContent = texto;
    t.addEventListener('click', () => t.remove());
    const caja = $('#avisos');
    caja.appendChild(t);
    while (caja.children.length > 4) caja.firstElementChild.remove();
    setTimeout(() => t.remove(), tipo ? 9000 : 4000);
  }


  // ======================================================================
  //  TABLERO DE AVANCE
  // ======================================================================
  const VERSION = '2026.11.16a';
  // Dos series validadas (daltonismo y contraste): caracterizados = azul, delimitados = verde
  const SERIE = { caracterizados: '#3f8fd8', delimitados: '#2e6e2a', sonada: '#8a6d1f', vision: '#7a4fa0' };
  const T = { dpto: '', datos: null, dptos: null, editandoMetas: false };
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const porc = (a, b) => (b > 0 ? Math.round(100 * a / b) : null);

  // ======================================================================
  //  REPORTES EN EXCEL (con los permisos de quien descarga)
  // ======================================================================
  let cargaXLSX = null;
  function cargarXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    cargaXLSX = cargaXLSX || new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = () => (window.XLSX ? ok(window.XLSX) : mal(new Error('No se pudo cargar el generador de Excel.')));
      s.onerror = () => { cargaXLSX = null; mal(new Error('No se pudo cargar el generador de Excel. Revise la conexión.')); };
      document.head.appendChild(s);
    });
    return cargaXLSX;
  }
  const UBIC = [['departamento', 'Departamento'], ['municipio', 'Municipio'], ['vereda', 'Vereda'],
    ['propietario', 'Propietario'], ['finca', 'Nombre de la finca'], ['cod_predio', 'Código predio'], ['codigo_zap', 'Código ZAP']];
  const HOJAS = [
    { nombre: 'Predios', datos: (r) => r.predios, cols: UBIC.concat([['tenencia', 'Tenencia'],
      ['area_declarada_ha', 'Área declarada (ha)', 4], ['area_sig_ha', 'Área SIG (ha)', 4], ['estado_limite', 'Límite'], ['lotes', 'Lotes']]) },
    { nombre: 'Usos del suelo', datos: (r) => r.lotes.filter((l) => l.escenario !== 'propuesto'), cols: UBIC.concat([
      ['cod_lote', 'Código lote'], ['uso', 'Uso / cultivo'], ['tipo_cobertura', 'Tipo de cobertura'], ['zona_pps', 'Zona PPS'],
      ['area_sig_ha', 'Área SIG (ha)', 4], ['latitud', 'Latitud', 6], ['longitud', 'Longitud', 6],
      ['este_9377', 'Este (Origen Nacional)', 1], ['norte_9377', 'Norte (Origen Nacional)', 1]]) },
    { nombre: 'Finca soñada - lotes', datos: (r) => r.lotes.filter((l) => l.escenario === 'propuesto'), cols: UBIC.concat([
      ['cod_lote', 'Código lote'], ['zona_pps', 'Zona PPS'], ['uso', 'Uso o cobertura propuesta'], ['cobertura_clc', 'Cobertura Corine'],
      ['area_sig_ha', 'Área SIG (ha)', 4], ['latitud', 'Latitud', 6], ['longitud', 'Longitud', 6],
      ['este_9377', 'Este (Origen Nacional)', 1], ['norte_9377', 'Norte (Origen Nacional)', 1], ['observaciones', 'Qué se quiere lograr']]) },
    { nombre: 'Finca soñada - resumen', datos: (r) => r.finca, cols: UBIC.concat([['area_predio_ha', 'Área del predio (ha)', 4],
      ['vision_familia', 'Visión (resumen)'], ['fecha_taller', 'Fecha del taller'], ['participantes_hombres', 'Participantes hombres'],
      ['participantes_mujeres', 'Participantes mujeres'], ['participantes_jovenes', 'Participantes jóvenes'],
 ['lotes_propuestos', 'Lotes propuestos'], ['ha_propuesta', 'Área propuesta (ha)', 4],
      ['ha_preservacion', 'Preservación (ha)', 4], ['ha_restauracion', 'Restauración (ha)', 4], ['ha_recuperacion', 'Recuperación (ha)', 4],
      ['ha_produccion_sostenible', 'Producción sostenible (ha)', 4], ['ha_soberania_alimentaria', 'Soberanía alimentaria (ha)', 4],
      ['ha_sin_zona', 'Sin zona (ha)', 4], ['vision_ambiental', 'Visión: ambiental'], ['vision_productiva', 'Visión: productivo'],
      ['vision_alimentacion', 'Visión: alimentación'], ['vision_infraestructura', 'Visión: infraestructura y bienestar'],
      ['vision_cambios', 'Visión: cambios prioritarios (3, 6, 10 años)'], ['vision_capacidades', 'Visión: capacidades y apoyos'],
      ['acciones', 'Acciones del plan'], ['acciones_concertadas', 'Acciones concertadas']]) },
    { nombre: 'Finca soñada - líneas', datos: (r) => (r.elementos || []).filter((e) => e.escenario === 'propuesto'), cols: UBIC.concat([
      ['geometria', 'Geometría'], ['tipo', 'Tipo'], ['nombre', 'Nombre'], ['longitud_m', 'Longitud (m)', 1],
      ['latitud', 'Latitud', 6], ['longitud', 'Longitud', 6], ['este_9377', 'Este (Origen Nacional)', 1],
      ['norte_9377', 'Norte (Origen Nacional)', 1], ['observaciones', 'Observaciones']]) },
    { nombre: 'Plan de acción', datos: (r) => r.plan, cols: UBIC.concat([['tipo', 'Tipo'], ['accion', 'Acción'], ['lote', 'Lote'], ['linea', 'Línea'],
      ['cantidad', 'Cantidad', 2], ['unidad', 'Unidad'], ['plazo', 'Plazo'], ['prioridad', 'Prioridad'], ['estado', 'Estado'],
      ['apoyos', 'Apoyos'], ['responsable', 'Responsable'], ['observaciones', 'Observaciones']]) }
  ];
  async function descargarExcel(btn) {
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Preparando…';
    try {
      const [X, r] = await Promise.all([cargarXLSX(), api.reportes()]);
      const wb = X.utils.book_new();
      const hoy = new Date();
      const alcance = api.demo ? 'Datos de demostración'
        : (S.perfil && (S.perfil.rol === 'admin' || (['coordinador', 'consulta'].includes(S.perfil.rol) && !S.perfil.cod_dpto)) ? 'Todos los departamentos'
          : (S.perfil && ['coordinador', 'consulta'].includes(S.perfil.rol) ? 'Su departamento' : 'Sus municipios asignados'));
      const info = [['Sigpredial · Reportes'], [], ['Generado', hoy.toLocaleString('es-CO')],
        ['Por', (S.perfil && S.perfil.nombre) || ''], ['Alcance', alcance],
        ['Nota', 'Áreas planas en MAGNA-SIRGAS 2018 / Origen Nacional (EPSG:9377). Ubicación de cada lote: punto interior del lote.'],
        ['Datos personales', 'Uso interno del proyecto (Ley 1581 de 2012). No se comparte con terceros sin autorización.'], []]
        .concat(HOJAS.map((h) => [h.nombre, h.datos(r).length + ' filas']));
      const wsInfo = X.utils.aoa_to_sheet(info);
      wsInfo['!cols'] = [{ wch: 22 }, { wch: 90 }];
      X.utils.book_append_sheet(wb, wsInfo, 'Información');
      HOJAS.forEach((h) => {
        const filas = h.datos(r);
        const aoa = [h.cols.map((c) => c[1])].concat(filas.map((f) => h.cols.map(([k, , dec]) => {
          const v = f[k];
          if (v == null || v === '') return null;
          if (dec != null && !Number.isNaN(Number(v))) return Number(Number(v).toFixed(dec));
          return v;
        })));
        const ws = X.utils.aoa_to_sheet(aoa);
        ws['!cols'] = h.cols.map(([k, t]) => ({ wch: Math.min(48, Math.max(t.length + 2,
          ...filas.slice(0, 300).map((f) => String(f[k] == null ? '' : f[k]).length + 1))) }));
        if (filas.length) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: filas.length, c: h.cols.length - 1 } }) };
        X.utils.book_append_sheet(wb, ws, h.nombre);
      });
      X.writeFile(wb, `Sigpredial_reportes_${hoy.toISOString().slice(0, 10)}.xlsx`);
      aviso(`Excel descargado: ${r.predios.length} predios, ${HOJAS[1].datos(r).length} lotes de uso actual y ${HOJAS[2].datos(r).length} de la finca soñada.`);
    } catch (e) { aviso(e.message, true); }
    btn.disabled = false; btn.textContent = txt;
  }

  // ---------- Exportación de tablas limpias (solo administrador)
  // Mismos datos que el Excel de reportes (con los permisos de quien descarga), en tablas con nombres
  // cortos y sin datos personales: sin propietario, responsable, observaciones ni textos de la visión.
  const TABLAS_LIMPIAS = [
    { hoja: 'predios', datos: (r) => r.predios, cols: ['departamento', 'municipio', 'vereda', 'cod_predio', 'finca', 'tenencia',
      'area_declarada_ha', 'area_sig_ha', 'estado_limite', 'lotes'] },
    { hoja: 'lotes', datos: (r) => r.lotes, cols: ['escenario', 'departamento', 'municipio', 'cod_predio', 'cod_lote', 'uso',
      'tipo_cobertura', 'zona_pps', 'area_sig_ha', 'latitud', 'longitud'] },
    { hoja: 'plan', datos: (r) => r.plan, cols: ['departamento', 'municipio', 'cod_predio', 'tipo', 'accion', 'lote', 'linea',
      'cantidad', 'unidad', 'plazo', 'prioridad', 'estado'] },
    { hoja: 'elementos', datos: (r) => r.elementos, cols: ['escenario', 'departamento', 'municipio', 'cod_predio', 'geometria',
      'grupo', 'tipo', 'nombre', 'longitud_m'] },
    { hoja: 'finca', datos: (r) => r.finca.map((f) => Object.assign({}, f, { parrafos_vision: ['vision_familia', 'vision_ambiental',
      'vision_productiva', 'vision_alimentacion', 'vision_infraestructura', 'vision_cambios', 'vision_capacidades']
      .filter((k) => f[k] && String(f[k]).trim()).length })),
      cols: ['departamento', 'municipio', 'cod_predio', 'area_predio_ha', 'fecha_taller', 'lotes_propuestos', 'ha_propuesta',
        'ha_preservacion', 'ha_restauracion', 'ha_recuperacion', 'ha_produccion_sostenible', 'ha_soberania_alimentaria',
        'ha_sin_zona', 'parrafos_vision', 'acciones', 'acciones_concertadas'] }
  ];
  async function descargarTablas(btn) {
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Preparando…';
    try {
      const [X, r] = await Promise.all([cargarXLSX(), api.reportes()]);
      const wb = X.utils.book_new();
      const hoy = new Date();
      const leame = [['Sigpredial · Tablas'], [], ['Generado', hoy.toLocaleString('es-CO')],
        ['Uso', 'Uso interno. Sin datos personales (Ley 1581 de 2012).'],
        ['Cómo abrirlo', 'En QGIS: Capa > Añadir capa > Vectorial, escoja este archivo y marque todas las hojas. Renombre cada capa con el nombre de su hoja (predios, lotes, plan, elementos, finca).'],
        ['Dónde escribir SQL', 'Base de datos > Administrador de BBDD > Capas virtuales > Capas del proyecto > botón «Ventana SQL».'],
        ['Unir tablas', 'Todas las tablas se unen por cod_predio. El plan se une con lotes por plan.lote = lotes.cod_lote.'], []]
        .concat(TABLAS_LIMPIAS.map((h) => [h.hoja, h.datos(r).length + ' filas']));
      const ws0 = X.utils.aoa_to_sheet(leame);
      ws0['!cols'] = [{ wch: 20 }, { wch: 110 }];
      X.utils.book_append_sheet(wb, ws0, 'leame');
      TABLAS_LIMPIAS.forEach((h) => {
        const aoa = [h.cols].concat(h.datos(r).map((f) => h.cols.map((k) => {
          const v = f[k];
          if (v == null || v === '') return null;
          return typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) && /_ha$|_m$|^cantidad$|^prioridad$|^latitud$|^longitud$/.test(k) ? Number(v) : v;
        })));
        X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(aoa), h.hoja);
      });
      X.writeFile(wb, `Sigpredial_tablas_${hoy.toISOString().slice(0, 10)}.xlsx`);
      aviso('Descargado.');
    } catch (e) { aviso(e.message, true); }
    btn.disabled = false; btn.textContent = txt;
  }

  // ---------- Respaldo completo de lo recolectado (solo administrador) ----------
  // Todas las tablas de trabajo y catálogos, tal como están en la base. No incluye las capas grandes de
  // referencia (determinantes y AHT), que se cargan desde sus archivos oficiales, ni las imágenes de las planchas.
  const TABLAS_RESPALDO = [
    ['productor', 'id'], ['predio', 'id'], ['lote', 'id'], ['elemento_linea', 'id'], ['elemento_punto', 'id'],
    ['elemento_area', 'id'], ['plan_accion', 'id'], ['caracterizacion', 'id'], ['correccion_predio', 'id'],
    ['ficha_predial'], ['plancha'], ['papelera', 'id'], ['usuario_app'], ['usuario_municipio'], ['usuario_invitado'],
    ['contador_predio'], ['meta_departamento'], ['departamento'], ['municipio', 'cod_mpio'], ['vereda', 'id'],
    ['cultivo', 'id'], ['tenencia', 'id'], ['tipo_elemento', 'id'], ['zona_pps', 'id'], ['catalogo_accion', 'id'],
    ['catalogo_apoyo'], ['regla_manejo']];
  async function descargarRespaldo(btn) {
    if (!confirm('El respaldo trae TODOS los datos, incluidos los personales (nombres, documentos, teléfonos). ' +
      'Guárdelo en un lugar seguro y no lo comparta (Ley 1581 de 2012). ¿Continuar?')) return;
    const txt = btn.textContent;
    btn.disabled = true;
    const hoy = new Date();
    const res = { sistema: 'Sigpredial', esquema: C.ESQUEMA || 'productores', generado: hoy.toISOString(),
      nota: 'Copia de las tablas de trabajo y catálogos. Sin capas de determinantes ni AHT, sin imágenes de planchas.', tablas: {} };
    const fallas = [];
    try {
      for (let i = 0; i < TABLAS_RESPALDO.length; i++) {
        const [t, orden] = TABLAS_RESPALDO[i];
        btn.textContent = `⏳ ${i + 1}/${TABLAS_RESPALDO.length} · ${t}`;
        try { const filas = await api.respaldoTabla(t, orden); res.tablas[t] = { filas: filas.length, datos: filas }; }
        catch (e) { fallas.push(`${t}: ${e.message}`); }
      }
      res.resumen = Object.fromEntries(Object.entries(res.tablas).map(([k, v]) => [k, v.filas]));
      if (fallas.length) res.fallas = fallas;
      const json = JSON.stringify(res);
      const nombre = `Sigpredial_respaldo_${hoy.toISOString().slice(0, 10)}.json`;
      let blob = new Blob([json], { type: 'application/json' }), archivo = nombre;
      if (window.CompressionStream) {
        blob = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
        archivo = nombre + '.gz';
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = archivo;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      const total = Object.values(res.resumen).reduce((x, y) => x + y, 0);
      aviso(fallas.length ? `Respaldo descargado, pero ${fallas.length} tabla(s) fallaron: ${fallas.join('; ')}`
        : `Respaldo descargado: ${Object.keys(res.tablas).length} tablas, ${total.toLocaleString('es-CO')} registros.`, !!fallas.length);
    } catch (e) { aviso(e.message, true); }
    finally { btn.disabled = false; btn.textContent = txt; }
  }

  // ---------- Determinantes y zonificación de todos los predios (sql/71), para el diagnóstico
  async function descargarDeterminantes(btn) {
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Calculando…';
    try {
      const [X, filas] = await Promise.all([cargarXLSX(), api.determinantesResumen(T.dpto)]);
      if (!filas.length) { aviso('No hay determinantes para los predios que usted ve.', true); return; }
      const cat = (f) => (f.tipo === 'Zonificación' ? catBTZA(f.categoria) : f.categoria);
      const n = (v) => (v == null || v === '' ? null : Number(v));
      const base = ['Departamento', 'Municipio', 'Vereda', 'Código predio', 'Finca', 'Límite', 'Área del predio (ha)'];
      const fila0 = (f) => [f.departamento, f.municipio, f.vereda, f.cod_predio, f.finca, f.estado_limite, n(f.area_predio_ha)];
      const larga = (tipo) => [base.concat(tipo === 'Zonificación' ? ['Categoría', 'Área en el predio (ha)', '% del predio', 'Fuente']
        : ['Determinante', 'Categoría', 'Nivel', 'Área en el predio (ha)', '% del predio', 'Fuente'])]
        .concat(filas.filter((f) => f.tipo === tipo).map((f) => fila0(f).concat(tipo === 'Zonificación'
          ? [cat(f), n(f.area_ha), n(f.pct_predio), f.fuente]
          : [f.grupo, f.categoria && f.categoria !== f.grupo ? f.categoria : null, f.nivel, n(f.area_ha), n(f.pct_predio), f.fuente])));
      // Cuadro: una fila por predio y una columna por categoría o determinante, con el % del predio
      const cuadro = (tipo, clave) => {
        const sel = filas.filter((f) => f.tipo === tipo);
        const cols = [...new Set(sel.map(clave))].sort((a, b) => a.localeCompare(b, 'es'));
        const predios = new Map();
        sel.forEach((f) => {
          if (!predios.has(f.cod_predio)) predios.set(f.cod_predio, { f, v: {} });
          const k = clave(f), x = predios.get(f.cod_predio).v;
          x[k] = f.area_ha == null ? 'en el punto' : Math.min(100, Math.round(((typeof x[k] === 'number' ? x[k] : 0) + n(f.pct_predio || 0)) * 10) / 10);
        });
        return [base.concat(cols.map((c) => c + ' (%)'))]
          .concat([...predios.values()].map(({ f, v }) => fila0(f).concat(cols.map((c) => (v[c] == null ? null : v[c])))));
      };
      const wb = X.utils.book_new();
      const hoy = new Date();
      const hoja = (aoa, nombre, anchos) => {
        const ws = X.utils.aoa_to_sheet(aoa);
        if (anchos) ws['!cols'] = anchos.map((w) => ({ wch: w }));
        X.utils.book_append_sheet(wb, ws, nombre);
      };
      hoja([['Sigpredial · Determinantes y zonificación ambiental por predio'], [],
        ['Generado', hoy.toLocaleString('es-CO')],
        ['Alcance', T.dpto ? ((T.dptos || []).find((x) => x[0] === T.dpto) || [])[1] || T.dpto : 'Todos los departamentos que usted ve'],
        ['Hectáreas', 'Calculadas en Origen Nacional (EPSG:9377) cruzando el límite del predio con cada capa.'],
        ['Predios sin límite', 'Salen con «en el punto»: la determinante toca el punto GPS, pero no hay hectáreas.'],
        ['Cruces', 'Si dos determinantes se cruzan, manda la de mayor protección. Los % de capas distintas no se suman.'],
        ['Escala', 'Capas a escala 1:25.000 a 1:100.000: los bordes son aproximados.'], [],
        ['Hojas'], ['Zonificación', 'Una fila por predio y categoría de la zonificación ambiental'],
        ['Cuadro zonificación', 'Una fila por predio y una columna por categoría (% del predio)'],
        ['Determinantes', 'Una fila por predio y determinante'],
        ['Cuadro determinantes', 'Una fila por predio y una columna por determinante (% del predio)']], 'Léame', [22, 100]);
      hoja(larga('Zonificación'), 'Zonificación', [12, 16, 18, 14, 22, 20, 12, 34, 12, 10, 30]);
      hoja(cuadro('Zonificación', cat), 'Cuadro zonificación');
      hoja(larga('Determinante'), 'Determinantes', [12, 16, 18, 14, 22, 20, 12, 40, 34, 12, 12, 10, 30]);
      hoja(cuadro('Determinante', (f) => f.grupo), 'Cuadro determinantes');
      X.writeFile(wb, `Sigpredial_determinantes_zonificacion_${hoy.toISOString().slice(0, 10)}.xlsx`);
      aviso('Descargado.');
    } catch (e) { aviso(e.message, true); }
    finally { btn.disabled = false; btn.textContent = txt; }
  }

  // ---------- Excel de la Visita 1 por departamento (el del predio abierto). Meta y Caquetá en archivos aparte.
  const NOMBRE_DPTO = { '18': 'Caquetá', '50': 'Meta' };
  async function descargarVisita1(btn, codDpto) {
    const V = window.SIP_VISITA1;
    if (!V) return aviso('No se cargaron las etiquetas del formulario de la Visita 1.', true);
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Preparando…';
    try {
      const [X, r] = await Promise.all([cargarXLSX(), api.visita1Excel(codDpto)]);
      const wb = X.utils.book_new();
      const hoy = new Date();
      const mpio = (c) => (c.predio && (c.predio.municipio && c.predio.municipio.nombre || c.predio.municipio)) || '';
      const base = (c) => [c.predio && c.predio.cod_predio, c.predio && c.predio.cod_humboldt, mpio(c), c.predio && c.predio.nombre,
        c.fecha_visita, c.tecnico || c.kobo_usuario, c.estado];
      const CAB = ['Código Sigpredial', 'Código Humboldt', 'Municipio', 'Predio', 'Fecha', 'Técnico', 'Estado'];
      const hoja = (nombre, aoa) => {
        const ws = X.utils.aoa_to_sheet(aoa);
        ws['!cols'] = aoa[0].map((t, i) => ({ wch: Math.min(45, Math.max(String(t).length + 2,
          ...aoa.slice(1, 300).map((f) => String(f[i] == null ? '' : f[i]).length + 1))) }));
        if (aoa.length > 1) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: aoa[0].length - 1 } }) };
        X.utils.book_append_sheet(wb, ws, nombre);
      };
      const campos = V.secciones.flatMap((s) => s.c.filter((c) => c[2] !== 'image'));
      const info = [[`Sigpredial · Visita 1 · ${NOMBRE_DPTO[codDpto] || codDpto}`], [], ['Generado', hoy.toLocaleString('es-CO')],
        ['Por', (S.perfil && S.perfil.nombre) || ''], ['Formulario', 'Anexo 1 v4 · Diagnóstico y caracterización predial'],
        ['Datos personales', 'Uso interno del proyecto (Ley 1581 de 2012). No se comparte con terceros sin autorización.'], [],
        ['Visita 1', r.visitas.length + ' encuestas'], ['Línea base', r.lineaBase.length + ' encuestas'], ['Correcciones', r.correcciones.length + ' propuestas']];
      const wsInfo = X.utils.aoa_to_sheet(info); wsInfo['!cols'] = [{ wch: 20 }, { wch: 80 }];
      X.utils.book_append_sheet(wb, wsInfo, 'Información');
      hoja('Visita 1', [CAB.concat(campos.map((c) => c[1]))].concat(r.visitas.map((c) =>
        base(c).concat(campos.map((k) => {
          const d = c.datos || {};
          const v = k[0] === 'vereda_correcta' && d[k[0]] ? (d.vereda_nombre || (d[k[0]] === 'otra' ? 'Otra: ' + (d.vereda_otra || '') : d[k[0]])) : valorV1(k, d[k[0]]);
          return v === '' ? null : v;
        })))));
      const cult = [];
      r.visitas.forEach((c) => ((c.datos || {}).cultivo || []).forEach((x) => cult.push([c.predio && c.predio.cod_predio, mpio(c), c.fecha_visita]
        .concat(V.cultivos.map((k) => (x[k[0]] == null ? null : x[k[0]]))))));
      hoja('Cultivos (V1)', [['Código Sigpredial', 'Municipio', 'Fecha'].concat(V.cultivos.map((k) => k[1]))].concat(cult));
      const ESTADO = { pendiente: 'Por aprobar', aprobada: 'Aprobada', rechazada: 'Rechazada', reemplazada: 'Reemplazada' };
      hoja('Correcciones', [['Código Sigpredial', 'Predio', 'Municipio', 'Dato', 'Antes', 'Propuesto', 'Distancia (m)', 'Motivo', 'Observación del técnico',
        'Estado', 'Nota de revisión', 'Revisó', 'Fecha de visita']].concat(r.correcciones.map((k) => [k.cod_predio, k.predio, k.municipio, k.dato_corregido,
        k.valor_actual, k.valor_nuevo, k.distancia_m, MOTIVOS_PUNTO[k.motivo] || k.motivo, k.observacion, ESTADO[k.estado] || k.estado, k.nota, k.revisado_por, k.fecha_visita])));
      const claves = [...new Set(r.lineaBase.flatMap((c) => Object.keys(c.datos || {}).filter((k) => {
        const v = c.datos[k]; return !k.startsWith('_') && v != null && typeof v !== 'object' && k !== 'fuente';
      })))];
      hoja('Línea base', [CAB.concat(claves.map((k) => ETQ_KOBO[k] || k.replace(/_/g, ' ')))].concat(r.lineaBase.map((c) =>
        base(c).concat(claves.map((k) => { const v = (c.datos || {})[k]; return v == null || v === '' ? null : valorKobo(v, k); })))));
      X.writeFile(wb, `Sigpredial_Visita1_${(NOMBRE_DPTO[codDpto] || codDpto).normalize('NFD').replace(/[\u0300-\u036f]/g, '')}_${hoy.toISOString().slice(0, 10)}.xlsx`);
      aviso(`Excel descargado: ${r.visitas.length} encuestas de la Visita 1 y ${r.lineaBase.length} de línea base del ${NOMBRE_DPTO[codDpto] || codDpto}.`);
    } catch (e) { aviso(e.message, true); }
    btn.disabled = false; btn.textContent = txt;
  }

  // ---------- Excel del plan predial: todo lo del predio abierto en un solo archivo
  // (lotes, visión, posibilidades de manejo, finca soñada, determinantes, plan de acción y las tablas 1, 2 y 4 del formato)
  // KML del predio (solo administrador): límite, lotes de hoy y lotes de la finca soñada, para Google Earth
  function descargarKmlPredio() {
    const p = S.predio;
    if (!p || !p.geojson) return aviso('El predio no tiene límite dibujado.', 'alerta');
    const x = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const anillo = (r) => r.map((c) => (+c[0]).toFixed(7) + ',' + (+c[1]).toFixed(7)).join(' ');
    const poligono = (pol) => '<Polygon><outerBoundaryIs><LinearRing><coordinates>' + anillo(pol[0]) + '</coordinates></LinearRing></outerBoundaryIs>'
      + pol.slice(1).map((h) => '<innerBoundaryIs><LinearRing><coordinates>' + anillo(h) + '</coordinates></LinearRing></innerBoundaryIs>').join('') + '</Polygon>';
    const geom = (g) => {
      if (!g) return '';
      if (g.type === 'Feature') g = g.geometry;
      if (g.type === 'FeatureCollection') return '<MultiGeometry>' + g.features.map((f) => geom(f)).join('') + '</MultiGeometry>';
      if (g.type === 'Polygon') return poligono(g.coordinates);
      if (g.type === 'MultiPolygon') return '<MultiGeometry>' + g.coordinates.map(poligono).join('') + '</MultiGeometry>';
      return '';
    };
    const marca = (nombre, estilo, g, datos) => '<Placemark><name>' + x(nombre) + '</name><styleUrl>#' + estilo + '</styleUrl>'
      + '<ExtendedData>' + Object.entries(datos).filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => '<Data name="' + x(k) + '"><value>' + x(v) + '</value></Data>').join('') + '</ExtendedData>' + geom(g) + '</Placemark>';
    const ha = (v) => (v == null || v === '' ? '' : Number(v).toFixed(2));
    const lotes = (lista) => lista.filter((l) => l.geojson).map((l) => marca(nomLote(l) + (l.cultivo ? ' · ' + l.cultivo : ''), l.escenario === 'propuesto' ? 'prop' : 'lote', l.geojson,
      { Lote: nomLote(l), Uso: l.cultivo, 'Área (ha)': ha(l.area_sig_ha), 'Zona PPS': l.escenario === 'propuesto' ? l.zona_pps : '' })).join('');
    const nombre = (p.cod_humboldt ? p.cod_humboldt + ' · ' : '') + p.cod_predio + (p.nombre ? ' · ' + p.nombre : '');
    const kml = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + x(nombre) + '</name>'
      + '<Style id="predio"><LineStyle><color>ff00d7ff</color><width>3</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>'
      + '<Style id="lote"><LineStyle><color>ffffffff</color><width>1.5</width></LineStyle><PolyStyle><color>3300ff00</color></PolyStyle></Style>'
      + '<Style id="prop"><LineStyle><color>ffff00ff</color><width>1.5</width></LineStyle><PolyStyle><color>33ff00ff</color></PolyStyle></Style>'
      + marca('Límite ' + nombre, 'predio', p.geojson, { 'Código predio': p.cod_predio, 'Código Humboldt': p.cod_humboldt, Predio: p.nombre, Vereda: p.vereda, 'Área SIG (ha)': ha(p.area_sig_ha) })
      + (S.lotes.some((l) => l.geojson) ? '<Folder><name>Lotes de hoy</name>' + lotes(S.lotes) + '</Folder>' : '')
      + (S.lotesProp.some((l) => l.geojson) ? '<Folder><name>Finca soñada</name><visibility>0</visibility>' + lotes(S.lotesProp) + '</Folder>' : '')
      + '</Document></kml>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }));
    a.download = (p.cod_humboldt ? p.cod_humboldt.replace(/[^\w-]+/g, '_') + '_' : '') + p.cod_predio + '.kml';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    aviso('KML del predio ' + p.cod_predio + ' descargado.');
  }

  async function descargarExcelPredio(btn) {
    const p = S.predio;
    if (!p || !p.id) return;
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Preparando…';
    try {
      const X = await cargarXLSX();
      const wb = X.utils.book_new();
      const hoy = new Date();
      const n = (v, d) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(Number(v).toFixed(d)));
      const area = (l) => Number(l.area_sig_ha != null ? l.area_sig_ha : (l.area_declarada_ha || 0)) || 0;
      const aPredio = Number(p.area_sig_ha) || Number(p.area_declarada_ha) || 0;
      const pct = (ha) => (aPredio > 0 && ha != null ? Number((100 * ha / aPredio).toFixed(1)) : null);
      const hoja = (nombre, aoa, anchoMax) => {
        const ws = X.utils.aoa_to_sheet(aoa);
        const cab = aoa.findIndex((f) => f.length > 1);
        ws['!cols'] = (aoa[cab] || aoa[0]).map((t, i) => ({ wch: Math.min(anchoMax || 50, Math.max(String(t == null ? '' : t).length + 2,
          ...aoa.slice(cab + 1, 300).map((f) => String(f[i] == null ? '' : f[i]).length + 1))) }));
        X.utils.book_append_sheet(wb, ws, nombre);
      };
      const titulo = (t) => [[t], [`Predio ${p.cod_predio} · ${p.nombre || ''} · ${p.municipio || ''}, vereda ${p.vereda || '—'}`], []];
      const cat = (id, a) => conOtra(((S.pps && S.pps.acciones) || []).find((x) => x.id === +id) || {}, a);
      const apoyo = (c) => (((S.pps && S.pps.apoyos) || []).find((a) => a.codigo === c) || {}).nombre || c;
      const meta = esMetaPredio(p);
      const lotesH = S.lotes || [], lotesP = S.lotesProp || [];

      // Datos del predio
      const on = p.longitud != null && p.latitud != null && window.proj4
        ? (() => { try { return window.proj4('EPSG:4326', SRC_COLOMBIA[9377][1], [Number(p.longitud), Number(p.latitud)]); } catch (e) { return null; } })() : null;
      hoja('Predio', [['Sigpredial · Plan predial del predio'], [],
        ['Código Sigpredial', p.cod_predio], ['Código Humboldt', p.cod_humboldt || p.codigo_zap || null], ['Nombre del predio', p.nombre],
        ['Departamento', NOMBRE_DPTO[String(p.cod_mpio || '').slice(0, 2)] || null], ['Municipio', p.municipio], ['Vereda', p.vereda],
        ['Tenencia', p.tenencia || null], ['Área declarada (ha)', n(p.area_declarada_ha, 4)], ['Área SIG (ha)', n(p.area_sig_ha, 4)],
        ['Lotes de hoy', lotesH.length], ['Lotes de la finca soñada', lotesP.length], ['Acciones del plan', (S.plan || []).length],
        ['Latitud / longitud (WGS84)', p.latitud != null ? `${num(p.latitud, 6)} / ${num(p.longitud, 6)}` : null],
        ['Este / Norte (Origen Nacional)', on ? `${on[0].toFixed(1)} / ${on[1].toFixed(1)}` : null],
        ['Altitud (msnm)', n(p.altitud_msnm, 0)]].concat(meta ? [['¿Interés en firmar acuerdos de conservación?',
          ({ si: 'Sí', no: 'No', ya_tiene: 'Ya tiene' })[p.acuerdo_conservacion] || null]] : [], [[],
        ['Generado', hoy.toLocaleString('es-CO')], ['Por', (S.perfil && S.perfil.nombre) || null],
        ['Nota', 'Áreas en MAGNA-SIRGAS 2018 / Origen Nacional (EPSG:9377). Los mapas actual y futuro se descargan con el botón «Mapas» del predio.'],
        ['Datos personales', 'Uso interno del proyecto (Ley 1581 de 2012).']]), 90);

      // 1. Lotes de hoy
      hoja('1. Lotes', titulo('1. Lotes del predio (usos actuales)').concat([['Lote', 'Código', 'Uso / cultivo', 'Tipo de cobertura', 'Zona PPS',
        'Área SIG (ha)', '% del predio', 'Dist. surcos (m)', 'Dist. plantas (m)', 'Trazado', 'Densidad (pl/ha)', 'Observaciones']], lotesH.map((l) => {
        const sb = window.SIP_GEO ? window.SIP_GEO.siembra(l, area(l)) : {};
        return [nomLote(l), l.cod_lote, l.cultivo, l.tipo_cobertura, l.zona_pps, n(area(l), 4), pct(area(l)),
          l.dist_surcos_m != null ? n(l.dist_surcos_m, 2) : null, l.dist_plantas_m != null ? n(l.dist_plantas_m, 2) : null,
          l.trazado || null, sb.densidad_ha || null, l.observaciones || null];
      }), [['Total', null, null, null, null, n(lotesH.reduce((t, l) => t + area(l), 0), 4),
        pct(lotesH.reduce((t, l) => t + area(l), 0)), null, null, null, null, null]]));

      // Tabla 1. Principales usos del suelo (hoy y finca soñada)
      const usos = {};
      lotesH.forEach((l) => { const k = l.cultivo || 'Sin uso definido'; usos[k] = usos[k] || { tipo: l.tipo_cobertura, h: 0, nh: 0, f: 0, nf: 0 }; usos[k].h += area(l); usos[k].nh++; });
      lotesP.forEach((l) => { const k = l.cultivo || 'Sin uso definido'; usos[k] = usos[k] || { tipo: l.tipo_cobertura, h: 0, nh: 0, f: 0, nf: 0 }; usos[k].f += area(l); usos[k].nf++; });
      const filasUso = Object.entries(usos).sort((a, b) => b[1].h - a[1].h || b[1].f - a[1].f);
      hoja('Tabla 1 Usos del suelo', titulo('Tabla 1. Principales usos del suelo').concat([['Uso o cobertura', 'Tipo', 'Lotes hoy', 'Área hoy (ha)', '% hoy',
        'Lotes finca soñada', 'Área finca soñada (ha)', '% finca soñada', 'Cambio (ha)']], filasUso.map(([u, x]) => [u, x.tipo || null, x.nh || null, n(x.h, 2), pct(x.h),
        x.nf || null, n(x.f, 2), pct(x.f), n(x.f - x.h, 2)])));

      // 2. Visión de la finca
      const v = S.ppsPredio || {};
      const etq = Object.fromEntries((CAMPOS.prospectiva || []).map((c) => [c.k, c.l]));
      hoja('2. Visión', titulo('2. Visión de la finca (finca soñada)').concat([['Aspecto', 'Lo que dice la familia']],
        CAMPOS_VISION.map((k) => [etq[k] || k, v[k] || null]),
        [['Fecha del taller', v.fecha_taller || null], ['Participantes hombres', v.participantes_hombres ?? null],
          ['Participantes mujeres', v.participantes_mujeres ?? null], ['Participantes jóvenes', v.participantes_jovenes ?? null]]), 110);

      // 3. Posibilidades de acciones de manejo
      const posib = S.posibPredio === p.id ? (S.posib || []) : [];
      const grupos = {};
      posib.forEach((x) => { const k = x.uso_hoy + '|' + x.posibilidad; (grupos[k] = grupos[k] || Object.assign({}, x, { area_ha: 0 })).area_ha += Number(x.area_ha) || 0; });
      hoja('3. Posibilidades', titulo('3. Posibilidades de acciones de manejo').concat(posib.length
        ? [['Uso de hoy', 'Posibilidad de manejo', 'Línea PDEA hoy', 'Línea PDEA posible', 'Área (ha)', '% del predio']].concat(Object.values(grupos)
          .sort((a, b) => ORDEN_POSIB.indexOf(a.clave) - ORDEN_POSIB.indexOf(b.clave) || b.area_ha - a.area_ha)
          .map((x) => [x.uso_hoy, x.posibilidad, x.linea_hoy || null, x.clave === 'franja' ? null : (x.linea_prop || null), n(x.area_ha, 2), pct(x.area_ha)]),
        [[], ['Es una guía por reglas a partir de los lotes de hoy y del agua dibujada. La familia define su finca soñada y su plan.']])
        : [['Sin posibilidades calculadas: el predio necesita límite y lotes de hoy dibujados.']]));

      // 4. Finca soñada: lotes propuestos
      hoja('4. Finca soñada', titulo('4. Cuadro de usos de la finca soñada').concat([['Lote', 'Zona PPS', 'Uso o cobertura propuesta', 'Cobertura Corine',
        'Área (ha)', '% del predio', 'Qué se quiere lograr']], lotesP.map((l) => [nomLote(l), l.zona_pps || null, l.cultivo || null, l.cobertura_clc || null,
        n(area(l), 4), pct(area(l)), l.observaciones || null]), [['Total', null, null, null, n(lotesP.reduce((t, l) => t + area(l), 0), 4),
        pct(lotesP.reduce((t, l) => t + area(l), 0)), null]]), 60);

      // Tabla 2. Determinantes y restricciones ambientales
      const det = S.detPredio === p.id ? (S.determinantes || []) : [];
      const enPunto = det.length && det.every((d) => d.en_punto);
      hoja('Tabla 2 Determinantes', titulo('Tabla 2. Principales determinantes y restricciones ambientales').concat(det.length
        ? [['Tipo', 'Determinante', 'Categoría', 'Nivel', 'Área en el predio (ha)', '% del predio', 'Acción recomendada', 'Indicación', 'Directriz de manejo', 'Fuente']]
          .concat(det.map((d) => [esBTZA(d) ? 'Zonificación ambiental' : 'Determinante ambiental', esBTZA(d) ? d.categoria : d.grupo,
            esBTZA(d) ? null : (d.categoria && d.categoria !== d.grupo ? d.categoria : null), esBTZA(d) ? null : (NIVEL_DET[d.nivel] || null),
            n(d.area_ha, 2), pct(d.area_ha), accionDet(d) || null, d.indicacion || null,
            (infoBTZA(d) && (infoBTZA(d).f + ' ' + infoBTZA(d).t)) || corpoDet(d) || null, d.fuente || null]))
          .concat(enPunto ? [[], ['El predio no tiene límite: las determinantes salen del punto GPS, sin hectáreas.']] : [])
          .concat([[], ['Si dos determinantes se cruzan, manda la de mayor protección. Escala 1:25.000 a 1:100.000: los bordes son aproximados.']])
        : [['No se encontraron determinantes para este predio.']]), 70);
      if (meta) {
        const zarp = S.zarpPredio === p.id ? (S.zarp || []) : [];
        const loteDe = (id) => lotesH.find((l) => l.id === id);
        hoja('ZARP Cormacarena', titulo('Zonificación ZARP sugerida (Cormacarena, Res. 1413 de 2024)').concat([['Lote', 'Uso de hoy', 'Zona de Cormacarena', '% del lote',
          '¿Conflicto de uso?', 'ZARP sugerida', 'Zona PPS', 'Motivo']], zarp.map((z) => [loteDe(z.lote_id) ? nomLote(loteDe(z.lote_id)) : null, z.uso || null,
          z.determinante || 'Sin instrumento de Cormacarena', n(z.pct, 0), z.conflicto == null ? null : (z.conflicto ? 'Sí' : 'No'), z.zarp || null, z.zona_pps || null, z.motivo || null])), 60);
      }

      // 5. Plan de acción (detalle)
      const plan = (S.plan || []).slice().sort((a, b) => (a.prioridad || 9) - (b.prioridad || 9)
        || TIPOS_ACCION.indexOf(cat(a.accion_id, a).tipo) - TIPOS_ACCION.indexOf(cat(b.accion_id).tipo));
      const loteTodos = (id) => todosLotes().find((l) => l.id === id);
      const linea = (a) => { const li = a.elemento_linea_id ? (S.elementosProp.lineas || []).find((x) => x.id === a.elemento_linea_id) : null; return li ? `${li.tipo} ${num(li.longitud_m, 0)} m` : null; };
      const respaldo = (c) => meta ? (c.cormacarena_ref ? 'Cormacarena ZARP: ' + c.cormacarena_ref : null) : (c.corpo_ref ? 'Corpoamazonia: ' + c.corpo_ref : null);
      hoja('5. Plan de acción', titulo('5. Plan de acción').concat([['Prioridad', 'Tipo', 'Acción', 'Lote', 'Línea', 'Cantidad', 'Unidad', 'Plazo', 'Estado',
        'Apoyos', 'Responsable', 'Observaciones', 'Respaldo de la corporación']], plan.map((a) => { const c = cat(a.accion_id, a), l = loteTodos(a.lote_id); return [
        a.prioridad || null, c.tipo || null, c.nombre || null, l ? nomLote(l) + (l.cultivo ? ' · ' + l.cultivo : '') : null, linea(a), n(a.cantidad, 2), a.unidad || null,
        PLAZO[a.plazo] || null, a.estado === 'concertado' ? 'Concertada' : 'Borrador', (a.apoyos || []).map(apoyo).join(', ') || null,
        a.responsable || null, a.observaciones || null, respaldo(c)]; })), 60);

      // Tabla 4. Principales acciones y medidas de manejo (agrupadas por acción)
      const porAcc = {};
      plan.forEach((a) => {
        const c = cat(a.accion_id, a), k = (c.nombre || '—') + '|' + (a.unidad || '');
        const g = porAcc[k] = porAcc[k] || { c, unidad: a.unidad, cant: 0, hayCant: false, lotes: new Set(), plazos: new Set(), conc: 0, n: 0, prio: 9 };
        if (a.cantidad != null) { g.cant += Number(a.cantidad) || 0; g.hayCant = true; }
        const l = loteTodos(a.lote_id); if (l) g.lotes.add(nomLote(l));
        if (a.plazo) g.plazos.add(PLAZO[a.plazo]);
        g.n++; if (a.estado === 'concertado') g.conc++;
        g.prio = Math.min(g.prio, a.prioridad || 9);
      });
      hoja('Tabla 4 Acciones de manejo', titulo('Tabla 4. Principales acciones y medidas de manejo').concat([['Tipo', 'Acción o medida de manejo', 'Cantidad', 'Unidad',
        'Dónde (lotes)', 'Plazo', 'Prioridad', 'Concertadas']], Object.values(porAcc)
        .sort((a, b) => TIPOS_ACCION.indexOf(a.c.tipo) - TIPOS_ACCION.indexOf(b.c.tipo) || a.prio - b.prio)
        .map((g) => [g.c.tipo || null, g.c.nombre || null, g.hayCant ? n(g.cant, 2) : null, g.unidad || null, [...g.lotes].join(', ') || null,
          [...g.plazos].join(', ') || null, g.prio < 9 ? g.prio : null, `${g.conc} de ${g.n}`])));

      X.writeFile(wb, `Plan_predial_${String(p.cod_predio).replace(/[^A-Za-z0-9_-]+/g, '_')}_${hoy.toISOString().slice(0, 10)}.xlsx`);
      aviso(`Excel del predio ${p.cod_predio} descargado: ${lotesH.length} lotes de hoy, ${lotesP.length} de la finca soñada y ${plan.length} acciones.`);
    } catch (e) { aviso(e.message, true); }
    btn.disabled = false; btn.textContent = txt;
  }

  // ---------- Anexo 4: Excel del plan predial ordenado como el formato (solo el equipo del Anexo 4, sql/63)
  // Cada hoja es una sección del formato. Verde claro: viene del portal (revisar). Amarillo: lo completa el equipo.
  let cargaXLSXEstilo = null;
  function cargarXLSXEstilo() {
    if (window.XLSX && window.XLSX.__estilos) return Promise.resolve(window.XLSX);
    cargaXLSXEstilo = cargaXLSXEstilo || new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
      s.onload = () => { if (window.XLSX) { window.XLSX.__estilos = true; ok(window.XLSX); } else mal(new Error('No se pudo cargar el generador de Excel.')); };
      s.onerror = () => { cargaXLSXEstilo = null; mal(new Error('No se pudo cargar el generador de Excel. Revise la conexión.')); };
      document.head.appendChild(s);
    });
    return cargaXLSXEstilo;
  }
  const esEquipoAnexo4 = () => !!(S.perfil && S.perfil.equipo_anexo4);

  function tarjetaAnexo4(p) {
    if (!p.id || !esEquipoAnexo4()) return '';
    return `<div class="tarjeta tarjeta-docs tarjeta-anexo4">
      <div class="tarjeta-cab"><h2>Anexo 4 · Plan predial</h2><span class="chip chip-borrador">Solo equipo</span></div>
      <p class="sin-datos">Excel con la información del predio ordenada como el formato del plan predial de uso y manejo sostenible:
        una hoja por sección y las tablas 1 a 6 con las mismas columnas. En verde lo que sale del portal; en amarillo lo que completa el equipo.</p>
      <div class="docs-botones"><button class="btn btn-acento btn-peq" data-accion="excel-anexo4">📥 Excel del Anexo 4</button></div>
    </div>`;
  }

  async function descargarAnexo4(btn) {
    const p = S.predio;
    if (!p || !p.id) return;
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Preparando…';
    try {
      let permitido = esEquipoAnexo4();
      if (navigator.onLine) permitido = await api.soyEquipoAnexo4();
      if (!permitido) throw new Error('Este Excel solo lo puede generar el equipo del Anexo 4.');
      const X = await cargarXLSXEstilo();
      const V = window.SIP_VISITA1 || { secciones: [], cultivos: [], opciones: {} };
      const wb = X.utils.book_new();
      const hoy = new Date();
      const meta = esMetaPredio(p);
      const dpto = NOMBRE_DPTO[String(p.cod_mpio || '').slice(0, 2)] || '';
      const corpo = meta ? 'Cormacarena' : 'Corpoamazonia';
      const ha = (v, d = 2) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(Number(v).toFixed(d)));
      const area = (l) => Number(l.area_sig_ha != null ? l.area_sig_ha : (l.area_declarada_ha || 0)) || 0;
      const aPredio = Number(p.area_sig_ha) || Number(p.area_declarada_ha) || 0;
      const pct = (x) => (aPredio > 0 && x != null ? Number((100 * x / aPredio).toFixed(1)) : null);
      const tx = (n, d = 2) => num(n, d);
      const COMPLETAR = (q) => '[Completar' + (q ? ': ' + q : '') + ']';

      // Encuesta de la Visita 1 más reciente (procesada)
      const v1 = (S.carac || []).filter((c) => esVisita1(c) && c.datos).sort((a, b) => String(b.fecha_visita || b.recibido_en).localeCompare(String(a.fecha_visita || a.recibido_en)))[0];
      const d1 = (v1 && v1.datos) || {};
      const campos = {};
      (V.secciones || []).forEach((s) => s.c.forEach((c) => { campos[c[0]] = c; }));
      const kv = (k) => { const v = d1[k]; if (v == null || v === '') return ''; return campos[k] ? valorV1(campos[k], v) : String(v); };
      const sinV1 = v1 ? '' : ' (no hay encuesta de la Visita 1 en el portal)';
      const ver = (k, q) => kv(k) || COMPLETAR(q + sinV1);
      const fuenteV1 = v1 ? `Visita 1 (Kobo)${v1.fecha_visita ? ', ' + v1.fecha_visita : ''}` : 'Visita 1 (Kobo)';

      const lotesH = (S.lotes || []).filter((l) => l.geojson || l.area_sig_ha);
      const lotesP = S.lotesProp || [];
      const lineas = (S.elementos && S.elementos.lineas) || [], puntos = (S.elementos && S.elementos.puntos) || [];
      const det = S.detPredio === p.id ? (S.determinantes || []) : [];
      const suelos = S.detPredio === p.id ? (S.suelos || []) : [];
      const posib = S.posibPredio === p.id ? (S.posib || []) : [];
      const zon = S.zonPredio === p.id ? (S.zonLotes || []) : [];
      const zarp = S.zarpPredio === p.id ? (S.zarp || []) : [];
      const vis = S.ppsPredio || {};
      const cat = (id, a) => conOtra(((S.pps && S.pps.acciones) || []).find((x) => x.id === +id) || {}, a);
      const apoyo = (c) => (((S.pps && S.pps.apoyos) || []).find((a) => a.codigo === c) || {}).nombre || c;
      const pr = S.productor || {};
      const productor = [pr.nombres, pr.apellidos].filter(Boolean).join(' ');
      const familia = pr.apellidos ? 'familia ' + pr.apellidos : COMPLETAR('nombre de la familia');
      const finca = p.nombre || COMPLETAR('nombre de la finca');

      // ---- Estilos y armado de hojas
      const borde = { top: { style: 'thin', color: { rgb: 'C9C4B5' } }, bottom: { style: 'thin', color: { rgb: 'C9C4B5' } },
        left: { style: 'thin', color: { rgb: 'C9C4B5' } }, right: { style: 'thin', color: { rgb: 'C9C4B5' } } };
      const ES = {
        tit: { font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1F3A2B' } }, alignment: { vertical: 'center' } },
        nota: { font: { italic: true, sz: 10, color: { rgb: '555555' } }, alignment: { wrapText: true, vertical: 'top' } },
        cab: { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '456A3E' } }, alignment: { wrapText: true, vertical: 'center' }, border: borde },
        sec: { font: { bold: true, color: { rgb: '1F3A2B' } }, fill: { fgColor: { rgb: 'E3EAD9' } }, alignment: { wrapText: true, vertical: 'top' }, border: borde },
        dato: { alignment: { wrapText: true, vertical: 'top' }, border: borde },
        portal: { fill: { fgColor: { rgb: 'EEF4E8' } }, alignment: { wrapText: true, vertical: 'top' }, border: borde },
        completar: { font: { italic: true, color: { rgb: '7A5C00' } }, fill: { fgColor: { rgb: 'FFF2B3' } }, alignment: { wrapText: true, vertical: 'top' }, border: borde },
        total: { font: { bold: true }, fill: { fgColor: { rgb: 'E3EAD9' } }, alignment: { vertical: 'top' }, border: borde },
        cuerpo: { alignment: { wrapText: true, vertical: 'top' } }
      };
      // filas: { tipo: 'tit'|'nota'|'cab'|'sec'|'total'|'texto'|'' , c: [...] }. En filas normales: col 0 = etiqueta, el resto = datos del portal
      const hoja = (nombre, anchos, filas) => {
        const ncol = anchos.length;
        const ws = {}, merges = [];
        filas.forEach((f, r) => {
          const celdas = f.c || [];
          const enteraFila = f.tipo === 'tit' || f.tipo === 'nota' || f.tipo === 'texto';
          for (let c = 0; c < (enteraFila ? 1 : ncol); c++) {
            let v = celdas[c];
            if (v === undefined) v = enteraFila ? '' : null;
            let s;
            if (f.tipo === 'tit') s = ES.tit;
            else if (f.tipo === 'nota') s = ES.nota;
            else if (f.tipo === 'texto') s = ES.cuerpo;
            else if (f.tipo === 'cab') s = ES.cab;
            else if (f.tipo === 'sec') s = ES.sec;
            else if (f.tipo === 'total') s = ES.total;
            else if (typeof v === 'string' && v.startsWith('[Completar')) s = ES.completar;
            else if (c < (f.etq || 1) && !f.todoPortal) s = ES.sec;
            else s = (v === null || v === '') ? ES.completar : ES.portal;
            if ((v === null || v === '') && !enteraFila && !f.tipo && c > 0) v = '[Completar]';
            const cel = typeof v === 'number' ? { v, t: 'n', s } : { v: v == null ? '' : String(v), t: 's', s };
            if (typeof v === 'number' && f.fmt && f.fmt[c]) cel.z = f.fmt[c];
            ws[X.utils.encode_cell({ r, c })] = cel;
          }
          if (enteraFila && ncol > 1) merges.push({ s: { r, c: 0 }, e: { r, c: ncol - 1 } });
        });
        ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(filas.length - 1, 0), c: ncol - 1 } });
        ws['!cols'] = anchos.map((w) => ({ wch: w }));
        ws['!merges'] = merges;
        ws['!rows'] = filas.map((f) => (f.tipo === 'tit' ? { hpt: 24 } : f.alto ? { hpt: f.alto } : f.tipo === 'texto' ? { hpt: Math.max(15, Math.ceil(String((f.c || [''])[0]).length / (anchos.reduce((a, b) => a + b, 0) * 1.1)) * 15) } : null));
        X.utils.book_append_sheet(wb, ws, nombre);
      };
      const encabezado = (t, nota) => [{ tipo: 'tit', c: [t] }, { tipo: 'nota', c: [`${finca} · ${p.cod_predio}${p.cod_humboldt ? ' · Humboldt ' + p.cod_humboldt : ''} · ${p.municipio || ''}, vereda ${p.vereda || '—'} · ${dpto}`] }]
        .concat(nota ? [{ tipo: 'nota', c: [nota], alto: 30 }] : []).concat([{ c: [] , tipo: 'texto' }]);

      // ---- 0. Cómo usar
      hoja('Cómo usar', [26, 90], [
        { tipo: 'tit', c: ['Anexo 4 · Plan predial de uso y manejo sostenible'] },
        { tipo: 'nota', c: [`${finca} · ${p.cod_predio} · ${p.municipio || ''}, ${dpto} · Generado el ${hoy.toLocaleDateString('es-CO')} por ${(S.perfil && S.perfil.nombre) || ''}`] },
        { tipo: 'texto', c: [''] },
        { tipo: 'cab', c: ['Color', 'Qué significa'] },
        { todoPortal: true, c: ['Verde claro', 'Viene del portal (Visita 1 de Kobo, lotes, finca soñada, determinantes y plan de acción). Revíselo antes de pasarlo al documento.'] },
        { c: ['[Completar]', 'Lo completa el equipo con lo que sabe de la visita y la concertación con la familia.'] },
        { tipo: 'texto', c: [''] },
        { tipo: 'cab', c: ['Hoja', 'Sección del formato (Anexo 4)'] },
        ...[['Portada', 'Portada del documento'], ['Presentación', 'Presentación del plan (introducción), con los datos del predio ya puestos'],
          ['1.1 Condiciones', '1.1 Condiciones biofísicas, sociales y productivas'], ['Tabla 1 Usos', 'Tabla 1. Principales usos del suelo'],
          ['Tabla 2 Determinantes', '1.2 Determinantes y lineamientos ambientales · Tabla 2'], ['Tabla 3 Brechas', '1.3 Análisis de brechas, conflictos y oportunidades · Tabla 3'],
          ['2 Zonificación', '2. Zonificación predial: situación actual y zonificación final'], ['3 Prospectiva', '3. Prospectiva o visión de futuro de la finca'],
          ['Tabla 4 Plan de acción', '4. Plan de acción predial · Tabla 4'], ['Tabla 5 Seguimiento', '4.1 Herramienta de seguimiento · Tabla 5'],
          ['Tabla 6 Para comenzar', '4.2 Acciones que la familia prioriza para comenzar · Tabla 6'], ['Anexos', '5. Anexos cartográficos y soportes']]
          .map((x) => ({ todoPortal: true, c: x })),
        { tipo: 'texto', c: [''] },
        { tipo: 'nota', c: [`Datos personales de uso interno del proyecto (Ley 1581 de 2012). Áreas en MAGNA-SIRGAS 2018 / Origen Nacional (EPSG:9377).${meta ? ' En el Meta, donde el formato dice Corpoamazonia, va Cormacarena (ZARP, Res. 1413 de 2024).' : ''}`], alto: 30 }]);

      // ---- Portada
      hoja('Portada', [30, 70], encabezado('Portada').concat([
        { tipo: 'cab', c: ['Dato', 'Valor'] },
        { c: ['Nombre de la finca', p.nombre || null] },
        { c: ['Familia', pr.apellidos ? 'Familia ' + pr.apellidos : null] },
        { c: ['Productor o productora', productor || null] },
        { c: ['Vereda y municipio', `${p.vereda || '—'}, ${p.municipio || '—'}, ${dpto}`] },
        { c: ['Año', '2027'] },
        { c: ['Foto de la familia en la finca', COMPLETAR('tomarla en la visita; el portal no la tiene')] }]));

      // ---- Presentación
      const presentacion = `El presente plan corresponde a la finca ${finca}, ubicada en la vereda ${p.vereda || COMPLETAR('vereda')} del municipio de ${p.municipio || COMPLETAR('municipio')}, ${dpto}. ` +
        `Tiene un área total de ${aPredio ? tx(aPredio, 2) + ' hectáreas' : COMPLETAR('área en hectáreas')} y está a cargo de ${productor || COMPLETAR('nombre del productor o productora')}, integrante de la ${familia}. ` +
        'Su formulación se realizó juntamente con la familia, a partir de la información recopilada y validada durante las visitas de campo, considerando sus conocimientos, necesidades y las características del predio. ' +
        'Su punto de partida fue la información levantada en la zonificación ambiental participativa.';
      hoja('Presentación', [110], encabezado('Presentación del plan (introducción)', 'Párrafo del formato con los datos del predio ya puestos. Los demás párrafos de la presentación son fijos; el agradecimiento va a la ' + familia + '.').concat([
        { tipo: 'cab', c: ['Párrafo con los datos del predio'] }, { c: [presentacion], todoPortal: true, alto: 75 },
        { tipo: 'cab', c: ['Agradecimiento'] }, { c: [`Agradecemos sinceramente a la ${familia} por abrirnos las puertas de su hogar, acompañarnos en los recorridos por la finca y compartir sus conocimientos, experiencias e ideas durante las visitas.`], todoPortal: true, alto: 45 }]));

      // ---- 1.1 Condiciones
      const lineaM = (re) => lineas.filter((e) => re.test(e.tipo || '') || re.test(e.grupo || '')).reduce((t, e) => t + Number(e.longitud_m || 0), 0);
      const mAgua = lineas.filter((e) => e.grupo === 'Hídrico').reduce((t, e) => t + Number(e.longitud_m || 0), 0);
      const nNac = puntos.filter((e) => /nacimiento/i.test(e.tipo || '')).length;
      const cultivosV1 = (d1.cultivo || []).map((c) => [c.cult_nombre, c.cult_area != null ? tx(c.cult_area) + ' ha' : '', c.cult_produccion ? 'producción ' + c.cult_produccion : ''].filter(Boolean).join(', ')).filter(Boolean);
      const usosTexto = (() => { const u = {}; lotesH.forEach((l) => { const k = l.cultivo || 'Sin uso definido'; u[k] = (u[k] || 0) + area(l); });
        return Object.entries(u).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${tx(v)} ha`).join('; '); })();
      const btza = [...new Set(det.filter(esBTZA).map((d) => d.categoria))];
      const g = (aspecto, filas) => filas.map((f, i) => ({ c: [i ? '' : aspecto, f[0], f[1], f[2]], tipo: '', etq: 2 }));
      const filas11 = [
        ...g('Características generales', [
          ['Área total', `${aPredio ? tx(aPredio, 2) + ' ha (SIG)' : ''}${p.area_declarada_ha ? ' · declarada ' + tx(p.area_declarada_ha, 2) + ' ha' : ''}${kv('area_total') ? ' · según la familia ' + kv('area_total') + ' ha' : ''}` || null, 'Portal y Visita 1'],
          ['Tenencia de la tierra', p.tenencia || ver('tenencia', 'tenencia'), 'Portal'],
          ['Escritura / catastro', [kv('escritura') && 'Escritura: ' + kv('escritura'), kv('catastro') && 'Catastro: ' + kv('catastro')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Ubicación', `${dpto}, ${p.municipio || '—'}, vereda ${p.vereda || '—'}${kv('dist_km') ? ` · a ${kv('dist_km')} km de la cabecera` : ''}`, 'Portal y Visita 1'],
          ['Acceso', [kv('medio_acceso'), kv('estado_via') && 'vía ' + kv('estado_via'), kv('via_fluvial')].filter(Boolean).join(', ') || COMPLETAR('acceso' + sinV1), fuenteV1],
          ['Cómo llegar', p.como_llegar || null, 'Portal']]),
        ...g('Condiciones familiares y sociales', [
          ['Integrantes del hogar', kv('n_integrantes') ? `${kv('n_integrantes')} (${kv('hombres') || 0} hombres, ${kv('mujeres') || 0} mujeres; ${kv('menores18') || 0} menores de 18 y ${kv('mayores60') || 0} mayores de 60)` : COMPLETAR('composición del hogar' + sinV1), fuenteV1],
          ['Quién trabaja el predio', ver('quien_trabaja', 'quién trabaja'), fuenteV1],
          ['Fuente principal de ingreso', [kv('ing_principal'), kv('ing_principal_cual')].filter(Boolean).join(': ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Otras fuentes de ingreso', ver('ing_secundarias', 'actividades secundarias'), fuenteV1],
          ['Organizaciones', kv('iniciativa') === 'Sí' || /^s/i.test(kv('iniciativa')) ? [kv('asociacion'), kv('rol_asociacion')].filter(Boolean).join(' · ') || 'Sí' : ver('iniciativa', 'organizaciones'), fuenteV1],
          ['Asistencia técnica', [kv('asistencia_tecnica'), kv('at_temas') && 'temas: ' + kv('at_temas'), kv('at_entidades') && 'entidades: ' + kv('at_entidades')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1]]),
        ...g('Servicios e infraestructura', [
          ['Agua para consumo', [kv('agua_consumo'), kv('fuente_agua'), kv('agua_tratada') && 'tratada: ' + kv('agua_tratada')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Energía', [kv('energia'), kv('cocina') && 'para cocinar: ' + kv('cocina')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Saneamiento y basuras', [kv('saneamiento'), kv('basuras')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Conectividad', [kv('internet') && 'Internet: ' + kv('internet'), kv('senal') && 'señal ' + kv('senal')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Vivienda', [kv('vivienda_predio') && 'Vivienda en el predio: ' + kv('vivienda_predio'), puntos.filter((e) => /vivienda/i.test(e.tipo || '')).length ? 'dibujada en el mapa' : ''].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), 'Visita 1 y elementos del mapa']]),
        ...g('Usos actuales del suelo', [['Distribución en hectáreas', usosTexto || COMPLETAR('no hay lotes de hoy dibujados'), 'Lotes del portal (ver Tabla 1)']]),
        ...g('Actividades productivas', [
          ['Cultivos principales', cultivosV1.join('; ') || COMPLETAR('cultivos' + sinV1), fuenteV1],
          ['Ganadería', /^s/i.test(kv('ganaderia')) ? [kv('n_bovinos') && kv('n_bovinos') + ' bovinos', kv('tipo_ganaderia'), kv('forma_ganado')].filter(Boolean).join(' · ') : (kv('ganaderia') || COMPLETAR(sinV1.trim())), fuenteV1],
          ['Otras especies', [kv('otras_especies'), kv('n_aves') && kv('n_aves') + ' aves', kv('n_caprinos') && kv('n_caprinos') + ' caprinos', kv('especie_otra') && kv('especie_otra') + (kv('n_especie_otra') ? ' (' + kv('n_especie_otra') + ')' : '')].filter(Boolean).join(' · ') || null, fuenteV1],
          ['Turismo', kv('turismo') ? [kv('turismo'), kv('turismo_cual')].filter(Boolean).join(': ') : null, fuenteV1]]),
        ...g('Recursos naturales', [
          ['Fuentes de agua', [kv('fuente_hidrica') && 'Tiene: ' + kv('fuente_hidrica'), kv('tipo_fuente'), kv('nombre_fuente'), mAgua ? `${tx(mAgua, 0)} m de cauces dibujados` : '', nNac ? `${nNac} nacimiento(s) dibujado(s)` : ''].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), 'Visita 1 y elementos del mapa'],
          ['Bosque nativo', [kv('bosque_nativo'), kv('area_bosque') && kv('area_bosque') + ' ha según la familia', kv('usos_bosque') && 'usos: ' + kv('usos_bosque')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Áreas de importancia ambiental', det.filter((x) => !esBTZA(x)).map((x) => x.grupo + (x.area_ha != null ? ` (${tx(x.area_ha)} ha)` : '')).join('; ') || 'Sin determinantes en el predio', 'Determinantes del portal']]),
        ...g('Prácticas de manejo', [
          ['Prácticas que aplica', [kv('practicas'), kv('practicas_otra')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1],
          ['Agroquímicos', [kv('agroquimicos'), kv('tipo_agroquimicos')].filter(Boolean).join(' · ') || COMPLETAR(sinV1.trim()), fuenteV1]]),
        ...g('Contexto en el paisaje', [
          ['Zonificación ambiental (BTZA)', btza.join('; ') || COMPLETAR('sin zonificación BTZA en el portal'), 'Zonificación PDET (MADS) en el portal'],
          ['Cuenca, AEIA, conectividad', COMPLETAR('cuenca, área de especial importancia ambiental y conectividad'), '']])];
      hoja('1.1 Condiciones', [26, 28, 70, 26], encabezado('1.1 Condiciones biofísicas, sociales y productivas', 'Insumos para redactar la sección (en promedio 2 páginas con la 1.2 y 1.3).')
        .concat([{ tipo: 'cab', c: ['Aspecto del formato', 'Dato', 'Lo que tiene el portal', 'De dónde sale'] }], filas11));

      // ---- Tabla 1. Usos del suelo (las 7 filas del formato)
      const ACFC = /patio productivo|huerta|pancoger|especies menores/i;
      const categoria = (l) => {
        const u = l.cultivo || '', t = l.tipo_cobertura || '';
        if (ACFC.test(u) || t === 'Agricultura campesina') return 'Área de ACFC';
        if (/rastrojo|descanso/i.test(u) || t === 'Descanso') return 'Rastrojos';
        if (/bosque|forestal|maderable/i.test(u) || t === 'Forestal') return 'Bosques';
        if (/vivienda|infraestructura|construc/i.test(u)) return 'Vivienda e infraestructura';
        if (t === 'Pecuario' && !/piscicultura/i.test(u)) return 'Pasto / Ganadería';
        if (['Permanente', 'Semipermanente', 'Transitorio', 'Agroforestal'].includes(t)) return 'Cultivos agrícolas';
        return 'Otros usos';
      };
      const CATS = ['Cultivos agrícolas', 'Pasto / Ganadería', 'Área de ACFC', 'Bosques', 'Rastrojos', 'Vivienda e infraestructura', 'Otros usos'];
      const porCat = {};
      CATS.forEach((c) => { porCat[c] = { ha: 0, usos: {} }; });
      lotesH.forEach((l) => { const c = porCat[categoria(l)]; c.ha += area(l); const u = l.cultivo || 'Sin uso definido'; c.usos[u] = (c.usos[u] || 0) + area(l); });
      const usosDe = (c) => Object.entries(porCat[c].usos).sort((a, b) => b[1] - a[1]).map(([u, v]) => `${u} ${tx(v)} ha`).join('; ');
      const caracteristica = {
        'Cultivos agrícolas': [usosDe('Cultivos agrícolas'), cultivosV1.length ? 'Según la familia: ' + cultivosV1.join('; ') : ''],
        'Pasto / Ganadería': [usosDe('Pasto / Ganadería'), kv('n_bovinos') ? `${kv('n_bovinos')} bovinos${kv('tipo_ganaderia') ? ', ' + kv('tipo_ganaderia') : ''}` : ''],
        'Área de ACFC': [usosDe('Área de ACFC'), [kv('otras_especies'), kv('n_aves') && kv('n_aves') + ' aves'].filter(Boolean).join(', ')],
        'Bosques': [usosDe('Bosques'), kv('usos_bosque') ? 'Usos: ' + kv('usos_bosque') : ''],
        'Rastrojos': [usosDe('Rastrojos')],
        'Vivienda e infraestructura': [usosDe('Vivienda e infraestructura'), puntos.filter((e) => e.grupo !== 'Hídrico').length ? 'Elementos dibujados: ' + [...new Set(puntos.filter((e) => e.grupo !== 'Hídrico').map((e) => e.tipo))].join(', ') : ''],
        'Otros usos': [usosDe('Otros usos')]
      };
      const tLotes = lotesH.reduce((t, l) => t + area(l), 0);
      const sinLote = aPredio - tLotes >= 0.01 ? aPredio - tLotes : 0;
      // Áreas redondeadas a 2 decimales que suman exacto el área del predio (igual que en los mapas)
      const k100 = Math.round((tLotes - aPredio > 0.02 ? tLotes : aPredio) * 100), crudos = CATS.map((c) => porCat[c].ha).concat([sinLote]);
      const base = crudos.map((v) => Math.floor(v * 100)), resto = k100 - base.reduce((x, y) => x + y, 0);
      crudos.map((v, i) => [v * 100 - Math.floor(v * 100), i]).sort((x, y) => y[0] - x[0])
        .slice(0, Math.max(0, resto)).forEach(([, i]) => { base[i] += 1; });
      const haRep = base.map((b) => b / 100);
      const pctRep = (x) => (aPredio > 0 ? Number((100 * x / aPredio).toFixed(1)) : null);
      hoja('Tabla 1 Usos', [28, 13, 15, 75], encabezado('Tabla 1. Principales usos del suelo', 'Filas del formato. Las hectáreas salen de los lotes de hoy dibujados; la última columna mezcla los usos del mapa y lo que dijo la familia en la Visita 1.')
        .concat([{ tipo: 'cab', c: ['Uso actual del suelo', 'Área (ha)', 'Porcentaje (%)', 'Actividad o características principales'] }],
          CATS.map((c, i) => ({ c: [c, haRep[i], pctRep(haRep[i]) || 0, caracteristica[c].filter(Boolean).join('\n') || (porCat[c].ha ? null : 'No hay en el predio')], fmt: { 1: '0.00', 2: '0.0' } })),
          sinLote ? [{ c: ['Área sin lote dibujado', haRep[CATS.length], pctRep(haRep[CATS.length]), COMPLETAR('dibujar o asignar uso a esta área')], fmt: { 1: '0.00', 2: '0.0' } }] : [],
          [{ tipo: 'total', c: ['Área total de la finca', ha(aPredio), 100, 'Las áreas de la tabla suman exacto el área del predio'], fmt: { 1: '0.00', 2: '0.0' } }]));

      // ---- Tabla 2. Determinantes y restricciones
      const franja = posib.filter((x) => x.clave === 'franja').reduce((t, x) => t + Number(x.area_ha || 0), 0);
      const detNoB = det.filter((x) => !esBTZA(x));
      const ley2 = det.filter((x) => x.grupo === 'Reserva Forestal Ley 2ª');
      const limSuelo = {}; suelos.forEach((s) => (s.limitantes || []).forEach((l) => { limSuelo[l] = (limSuelo[l] || 0) + Number(s.area_ha || 0); }));
      const zarpTxt = meta && zarp.length ? 'ZARP de Cormacarena por lote: ' + zarp.map((z) => { const l = lotesH.find((x) => x.id === z.lote_id); return `${l ? nomLote(l) : '—'} ${z.zarp || 'sin zona'}${z.determinante ? ' (' + z.determinante + ')' : ''}`; }).join('; ') : '';
      const t2 = [
        ['Fuentes hídricas', 'Ríos, quebradas, nacimientos o humedales y cercanía a lo productivo. Si la ronda no está acotada: 30 m a cada lado de los cauces y 100 m alrededor de los nacimientos.',
          [kv('fuente_hidrica') && 'Según la familia: ' + [kv('tipo_fuente'), kv('nombre_fuente')].filter(Boolean).join(', '), kv('dist_fuente') && 'Distancia a lo productivo: ' + kv('dist_fuente'),
            mAgua ? `Dibujados: ${tx(mAgua, 0)} m de cauces` : '', nNac ? `${nNac} nacimiento(s)` : '', franja ? `Franja de protección del agua (30 m / 100 m, Decreto 1076 de 2015): ${tx(franja)} ha` : '',
            COMPLETAR(`¿la ronda está acotada por ${corpo}?`)].filter(Boolean).join('\n'), 'Visita 1, elementos y posibilidades de manejo'],
        ['Áreas de importancia ambiental', 'Bosques nativos, áreas de conservación y relación con áreas protegidas u otras figuras, con la resolución que las declara y los usos que permite.',
          [kv('bosque_nativo') && 'Bosque nativo: ' + kv('bosque_nativo') + (kv('area_bosque') ? ' (' + kv('area_bosque') + ' ha según la familia)' : ''),
            kv('area_protegida') && 'Área protegida: ' + [kv('area_protegida'), kv('area_protegida_nombre'), kv('area_protegida_ubic')].filter(Boolean).join(', '),
            ley2.length ? 'Reserva Forestal Ley 2ª: ' + ley2.map((x) => (x.categoria || '') + (x.area_ha != null ? ' ' + tx(x.area_ha) + ' ha' : '')).join('; ') : '',
            porCat.Bosques.ha ? `Bosques dibujados: ${tx(porCat.Bosques.ha)} ha` : '', zarpTxt].filter(Boolean).join('\n') || null, 'Visita 1, determinantes y lotes'],
        ['Restricciones y riesgos ambientales', 'Zonas que se inundan, erosión, agrietamientos, movimientos en masa u otras condiciones que limiten el uso.',
          [kv('inundacion') && 'Inundación: ' + [kv('inundacion'), kv('inundacion_det')].filter(Boolean).join(', '), kv('remocion') && 'Agrietamientos o derrumbes: ' + [kv('remocion'), kv('remocion_det')].filter(Boolean).join(', '),
            kv('degradacion') && 'Suelo cansado o degradado: ' + [kv('degradacion'), kv('degradacion_det')].filter(Boolean).join(', '),
            Object.keys(limSuelo).length ? 'Suelos (IGAC): ' + Object.entries(limSuelo).map(([l, v]) => `${l} ${tx(v)} ha`).join('; ') : ''].filter(Boolean).join('\n') || null, 'Visita 1 y suelos IGAC'],
        ['Permisos ambientales', 'Permisos de uso del agua, aprovechamiento forestal u otros.', [kv('permiso_futuro'), kv('permiso_cual')].filter(Boolean).join(': ') || null, fuenteV1],
        ['Determinantes ambientales aplicables', `Figuras de ordenamiento y restricciones aplicables (Ley 2ª, determinantes de ${corpo}, rondas, entre otras), verificadas con las resoluciones vigentes.`,
          detNoB.map((x) => `${x.grupo}${x.categoria && x.categoria !== x.grupo ? ' · ' + x.categoria : ''}${x.area_ha != null ? ': ' + tx(x.area_ha) + ' ha' : ' (en el punto GPS)'}${NIVEL_DET[x.nivel] ? ' · ' + NIVEL_DET[x.nivel] : ''}${accionDet(x) ? ' · acción: ' + accionDet(x) : ''}`).join('\n') || 'No se encontraron determinantes en el predio', 'Determinantes del portal']];
      hoja('Tabla 2 Determinantes', [26, 45, 70, 24], encabezado('Tabla 2. Principales determinantes y restricciones ambientales', 'Máximo 1 página. Si dos determinantes se cruzan, manda la de mayor protección.')
        .concat([{ tipo: 'cab', c: ['Situación identificada', 'Información por registrar', 'Descripción / localización', 'De dónde sale'] }],
          t2.map((r) => ({ c: [r[0], r[1], r[2], r[3]], etq: 2 }))));

      // ---- Tabla 3. Brechas, conflictos y oportunidades
      const PRODUCTIVO = ['Pecuario', 'Permanente', 'Semipermanente', 'Transitorio'];
      const conflictos = [];
      lotesH.filter((l) => PRODUCTIVO.includes(l.tipo_cobertura)).forEach((l) => {
        zon.filter((z) => z.lote_id === l.id && Number(z.pct) >= 10 && INFO_BTZA[z.categoria] && (INFO_BTZA[z.categoria].fuera || INFO_BTZA[z.categoria].condic))
          .forEach((z) => conflictos.push(`${nomLote(l)} ${l.cultivo || ''} (${tx(area(l))} ha): ${tx(z.pct, 0)} % en ${z.categoria}${INFO_BTZA[z.categoria].fuera ? ', fuera de la frontera agrícola' : ', uso condicionado'}`));
      });
      zarp.filter((z) => z.conflicto).forEach((z) => { const l = lotesH.find((x) => x.id === z.lote_id); conflictos.push(`${l ? nomLote(l) : '—'} ${z.uso || ''}: en conflicto con ${z.determinante || 'Cormacarena'} → ZARP sugerida ${z.zarp || ''}`); });
      const posTxt = (claves) => { const g2 = {}; posib.filter((x) => claves.includes(x.clave)).forEach((x) => { g2[x.posibilidad] = (g2[x.posibilidad] || 0) + Number(x.area_ha || 0); });
        return Object.entries(g2).map(([k, v]) => `${k}: ${tx(v)} ha`).join('; '); };
      const t3 = [
        ['Problemáticas ambientales', 'Deterioro de fuentes hídricas, pérdida de cobertura, erosión, degradación del suelo, residuos u otras.',
          [kv('degradacion_det') && 'Suelo degradado: ' + kv('degradacion_det'), kv('remocion_det') && 'Agrietamientos o derrumbes: ' + kv('remocion_det'), kv('basuras') && 'Basuras: ' + kv('basuras'), kv('agroquimicos') && 'Agroquímicos: ' + [kv('agroquimicos'), kv('tipo_agroquimicos')].filter(Boolean).join(', ')].filter(Boolean).join('\n') || null],
        ['Conflictos de uso del suelo', 'Áreas donde el uso actual no corresponde con las condiciones, las restricciones o la vocación del suelo.',
          conflictos.join('\n') || 'El portal no encontró lotes productivos en zonas fuera de la frontera agrícola o de uso condicionado (revisar en campo)'],
        ['Limitaciones productivas y sociales', 'Acceso, infraestructura, servicios, asistencia técnica, capacidades o comercialización.',
          [kv('situaciones') && 'Lo que más afecta la producción: ' + [kv('situaciones'), kv('situaciones_otra')].filter(Boolean).join(', '), kv('situaciones_desc'),
            kv('estado_via') && 'Vía de acceso: ' + kv('estado_via'), /^no/i.test(kv('asistencia_tecnica')) ? 'No recibe asistencia técnica' : '', /^no/i.test(kv('internet')) ? 'Sin internet' : ''].filter(Boolean).join('\n') || null],
        ['Oportunidades de conservación y restauración', 'Protección de bosques y nacimientos, recuperación de áreas deterioradas y conectividad.',
          posTxt(['franja', 'regen', 'bosque', 'humedal']) || null],
        ['Oportunidades productivas', 'Mejorar los sistemas actuales, diversificar, agroforestales o silvopastoriles, autoconsumo y prácticas sostenibles.',
          [posTxt(['silvo', 'agrof', 'pnmb', 'cultivo', 'pancoger']), vis.vision_productiva && 'Lo que quiere la familia: ' + vis.vision_productiva].filter(Boolean).join('\n') || null],
        ['Capacidades y fortalezas de la familia', 'Conocimientos, experiencias, prácticas ambientales y participación organizativa.',
          [vis.vision_capacidades, kv('asociacion') && 'Asociación: ' + kv('asociacion'), kv('practicas') && 'Prácticas: ' + kv('practicas')].filter(Boolean).join('\n') || null]];
      hoja('Tabla 3 Brechas', [26, 40, 60, 40], encabezado('Tabla 3. Principales problemáticas, conflictos y oportunidades', 'Máximo 1 página. La recomendación la escribe el equipo con la familia.')
        .concat([{ tipo: 'cab', c: ['Situación identificada', 'Información por registrar', 'Descripción / localización', 'Oportunidad de manejo o recomendación'] }],
          t3.map((r) => ({ c: [r[0], r[1], r[2], COMPLETAR()], etq: 2 }))));

      // ---- 2. Zonificación predial
      const zonas = {};
      lotesP.forEach((l) => { const k = l.zona_pps || 'Sin zona'; (zonas[k] = zonas[k] || { ha: 0, lotes: [], usos: {} }).ha += area(l); zonas[k].lotes.push(nomLote(l)); const u = l.cultivo || 'Sin uso'; zonas[k].usos[u] = (zonas[k].usos[u] || 0) + area(l); });
      const cambios = {};
      lotesH.forEach((l) => { const k = l.cultivo || 'Sin uso definido'; (cambios[k] = cambios[k] || [0, 0])[0] += area(l); });
      lotesP.forEach((l) => { const k = l.cultivo || 'Sin uso definido'; (cambios[k] = cambios[k] || [0, 0])[1] += area(l); });
      const filasCambio = Object.entries(cambios).filter(([, [a, b]]) => Math.abs(b - a) >= 0.01).sort((a, b) => Math.abs(b[1][1] - b[1][0]) - Math.abs(a[1][1] - a[1][0]));
      hoja('2 Zonificación', [30, 14, 14, 60], encabezado('2. Zonificación predial', 'Los mapas se descargan en el portal con el botón «Mapas: hoy y finca soñada» (Documentos del plan predial).')
        .concat([{ tipo: 'cab', c: ['2.1 Situación actual', '', '', ''] },
          { c: ['Extensión total', ha(aPredio), null, 'hectáreas (SIG)'], fmt: { 1: '0.00' } },
          { c: ['Usos identificados del suelo', null, null, usosTexto || null] },
          { c: ['Determinantes ambientales', null, null, detNoB.map((x) => x.grupo + (x.area_ha != null ? ' ' + tx(x.area_ha) + ' ha' : '')).join('; ') || 'Sin determinantes en el predio'] },
          { c: ['Conflictos de uso', null, null, conflictos.join('; ') || 'Sin conflictos encontrados por el portal (revisar en campo)'] },
          { tipo: 'texto', c: [''] },
          { tipo: 'cab', c: ['2.2 Zonificación final (zonas de la finca soñada)', 'Área (ha)', '% del predio', 'Lotes y usos'] }],
          Object.keys(zonas).length ? Object.entries(zonas).sort((a, b) => b[1].ha - a[1].ha).map(([z, x]) => ({ c: [z, ha(x.ha), pct(x.ha), `${x.lotes.join(', ')} · ` + Object.entries(x.usos).map(([u, v]) => `${u} ${tx(v)} ha`).join('; ')], fmt: { 1: '0.00', 2: '0.0' } }))
            : [{ c: ['Sin finca soñada dibujada', null, null, COMPLETAR('dibujar la finca soñada en el portal')] }],
          [{ tipo: 'texto', c: [''] }, { tipo: 'cab', c: ['Principales cambios (uso)', 'Hoy (ha)', 'Finca soñada (ha)', 'Cambio'] }],
          filasCambio.length ? filasCambio.map(([u, [a, b]]) => ({ c: [u, ha(a), ha(b), `${b > a ? 'aumenta' : 'disminuye'} ${tx(Math.abs(b - a))} ha`], fmt: { 1: '0.00', 2: '0.00' } }))
            : [{ c: ['Sin cambios de uso registrados', null, null, null] }],
          [{ c: ['Descripción del mapa de zonificación final', null, null, COMPLETAR('zonas acordadas, superficies y principales acciones')] }]));

      // ---- 3. Prospectiva
      hoja('3 Prospectiva', [42, 85], encabezado('3. Prospectiva o visión de futuro de la finca', 'Lo que escribió el técnico con la familia en «La finca soñada» del portal.')
        .concat([{ tipo: 'cab', c: ['Aspecto del formato', 'Lo que dijo la familia'] }],
          [['La finca que soñamos en 10 años', 'vision_familia'], ['Ambiental', 'vision_ambiental'], ['Productivo', 'vision_productiva'],
            ['Fortalecimiento de la ACFC (alimentos para la familia)', 'vision_alimentacion'], ['Infraestructura y bienestar', 'vision_infraestructura'],
            ['Transformaciones prioritarias (3, 6 y 10 años)', 'vision_cambios'], ['Capacidades y apoyos', 'vision_capacidades']]
            .map(([t, k]) => ({ c: [t, vis[k] || null] })),
          [{ c: ['Fortalecimiento de producción sostenible: ¿qué iniciativa sostenible podría implementar en el predio?', COMPLETAR('el portal aún no tiene esta pregunta')] },
            { c: ['Fecha del taller y participantes', vis.fecha_taller ? `${vis.fecha_taller} · ${vis.participantes_hombres || 0} hombres, ${vis.participantes_mujeres || 0} mujeres, ${vis.participantes_jovenes || 0} jóvenes` : null] }]));

      // ---- Tabla 4, 5 y 6. Plan de acción
      const PLZ = { corto: 'CP (hasta 3 años)', mediano: 'MP (más de 3 y hasta 6 años)', largo: 'LP (más de 6 y hasta 10 años)' };
      const plan = (S.plan || []).slice().sort((a, b) => (a.prioridad || 9) - (b.prioridad || 9)
        || ['corto', 'mediano', 'largo'].indexOf(a.plazo) - ['corto', 'mediano', 'largo'].indexOf(b.plazo)
        || TIPOS_ACCION.indexOf(cat(a.accion_id, a).tipo) - TIPOS_ACCION.indexOf(cat(b.accion_id).tipo));
      const todosL = todosLotes();
      const lugar = (a) => {
        const l = todosL.find((x) => x.id === a.lote_id);
        const li = a.elemento_linea_id ? (S.elementosProp.lineas || []).find((x) => x.id === a.elemento_linea_id) : null;
        return [l ? `${nomLote(l)}${l.zona_pps ? ' · zona ' + l.zona_pps : ''}${l.cultivo ? ' · ' + l.cultivo : ''}` : '', li ? `${li.tipo} (${tx(li.longitud_m, 0)} m)` : ''].filter(Boolean).join(' · ') || null;
      };
      const VERIF = { 'Conservación': 'Recorrido con la familia y foto en el mismo punto; comparar con el mapa del predio',
        'Restauración': 'Conteo de árboles vivos y fotos en el mismo punto; medir el área en el mapa',
        'Producción sostenible': 'Medición del área o conteo en el recorrido; registro de producción de la familia',
        'Diversificación': 'Conteo de plantas o animales en el recorrido; registro de producción',
        'Vivienda y saneamiento': 'Visita y foto de la obra terminada y funcionando' };
      const codigo = (i) => 'A' + String(i + 1).padStart(2, '0');
      hoja('Tabla 4 Plan de acción', [8, 30, 42, 34, 26, 36], encabezado('Tabla 4. Principales acciones y medidas de manejo',
        'Plazos: CP hasta 3 años; MP más de 3 y hasta 6; LP más de 6 y hasta 10. Las fuentes de apoyo son posibilidades de gestión, no recursos aprobados.')
        .concat([{ tipo: 'cab', c: ['Código', 'Zona / lugar', 'Acción y recomendación de manejo', 'Resultado esperado / cómo verificarlo', 'Plazo y responsable', 'Necesidades y posibles apoyos'] }],
          plan.length ? plan.map((a, i) => { const c = cat(a.accion_id, a); return { c: [codigo(i), lugar(a),
            [c.nombre, a.observaciones].filter(Boolean).join('\n') + (a.estado === 'concertado' ? '' : '\n(acción en borrador, sin concertar)'),
            a.cantidad != null ? `${tx(a.cantidad)} ${a.unidad || ''} de ${String(c.nombre || '').toLowerCase()}\n${COMPLETAR('cómo verificarlo')}` : COMPLETAR('meta verificable: cantidad, área o condición'),
            [PLZ[a.plazo] || COMPLETAR('plazo'), a.responsable || COMPLETAR('responsable')].join('\n'),
            [(a.apoyos || []).map(apoyo).join(', '), COMPLETAR('posible entidad o fuente de apoyo')].filter(Boolean).join('\n')] }; })
            : [{ c: ['—', COMPLETAR('el predio aún no tiene plan de acción en el portal')] }]));
      hoja('Tabla 5 Seguimiento', [8, 30, 34, 42, 46], encabezado('Tabla 5. Herramienta de seguimiento',
        'Indicador y forma de verificar sugeridos por el portal a partir de la cantidad y el tipo de cada acción: ajústelos para cada predio.')
        .concat([{ tipo: 'cab', c: ['Código', 'Zona / componente', 'Acción', 'Indicador (sugerido)', '¿Cómo verificar? (sugerido)'] }],
          plan.length ? plan.map((a, i) => { const c = cat(a.accion_id, a); return { c: [codigo(i), lugar(a), c.nombre || null,
            a.cantidad != null ? `${a.unidad || 'Cantidad'} de ${String(c.nombre || '').toLowerCase()} establecidos (meta: ${tx(a.cantidad)} ${a.unidad || ''})` : COMPLETAR('indicador'),
            VERIF[c.tipo] || COMPLETAR('cómo verificar')] }; })
            : [{ c: ['—', COMPLETAR('sin plan de acción')] }]));
      const prim = plan.slice(0, 3);
      hoja('Tabla 6 Para comenzar', [10, 8, 40, 46, 40], encabezado('Tabla 6. Acciones que la familia prioriza para comenzar',
        'El portal propone las 3 primeras por prioridad y plazo. Confirme con la familia y registre el primer paso concreto.')
        .concat([{ tipo: 'cab', c: ['Prioridad', 'Código', 'Acción', 'Primer paso acordado', 'Quién lo impulsará / cuándo'] }],
          [0, 1, 2].map((i) => { const a = prim[i]; const c = a ? cat(a.accion_id, a) : {};
            return { c: [i + 1, a ? codigo(i) : null, a ? c.nombre : COMPLETAR(), COMPLETAR(), a ? [a.responsable || COMPLETAR('quién'), PLZ[a.plazo] ? PLZ[a.plazo].split(' ')[0] : '', COMPLETAR('cuándo')].filter(Boolean).join(' · ') : COMPLETAR()] }; })));

      // ---- Anexos
      hoja('Anexos', [34, 80], encabezado('5. Anexos cartográficos y soportes').concat([
        { tipo: 'cab', c: ['Anexo', 'Dónde se saca'] },
        { todoPortal: true, c: ['Anexo 1. Mapa actual del predio', lotesH.length ? 'Portal → predio → Documentos del plan predial → «Mapa actual» (PDF o imagen)' : COMPLETAR('dibujar los lotes de hoy')] },
        { todoPortal: true, c: ['Anexo 2. Mapa futuro', lotesP.length ? 'Portal → predio → Documentos del plan predial → «Mapa futuro» (PDF o imagen)' : COMPLETAR('dibujar la finca soñada')] },
        { todoPortal: true, c: ['Mapa social', 'Plancha de cartografía social del predio (tarjeta «Plancha» del predio en el portal)'] },
        { c: ['Foto de la familia', COMPLETAR('tomarla en la visita')] }]));

      X.writeFile(wb, `Anexo4_Plan_predial_${String(p.cod_predio).replace(/[^A-Za-z0-9_-]+/g, '_')}_${hoy.toISOString().slice(0, 10)}.xlsx`);
      aviso(`Excel del Anexo 4 del predio ${p.cod_predio} descargado.${v1 ? '' : ' Ojo: el predio no tiene encuesta de la Visita 1 en el portal.'}`);
    } catch (e) { aviso(e.message, true); }
    btn.disabled = false; btn.textContent = txt;
  }

  // ---------- Mapas del plan predial (finca hoy y finca soñada), en hoja A4 horizontal
  async function abrirMapas(cual) {
    if (!window.SIP_MAPAS) return aviso('No se pudo cargar el módulo de mapas.', true);
    const plano = (el) => (el.areas || []).map((e) => Object.assign({ geometria: 'area' }, e))
      .concat((el.lineas || []).map((e) => Object.assign({ geometria: 'linea' }, e)))
      .concat((el.puntos || []).map((e) => Object.assign({ geometria: 'punto' }, e)));
    window.SIP_MAPAS.abrir({ cual, predio: S.predio, lotes: S.lotes, lotesProp: S.lotesProp,
      elementos: plano(S.elementos), elementosProp: plano(S.elementosProp),
      tecnico: S.tecnicoPredio || (S.perfil ? S.perfil.nombre : ''), colorDe: colorLote, colorElemento });
  }

  // Tarjeta con los documentos del plan predial
  function tarjetaDocumentos(p) {
    if (!p.id) return '';
    const hoyOk = !!(p.geojson || (S.lotes || []).some((l) => l.geojson));
    const futOk = (S.lotesProp || []).some((l) => l.geojson);
    return `<div class="tarjeta tarjeta-docs">
      <div class="tarjeta-cab"><h2>Documentos del plan predial</h2></div>
      <div class="docs-botones">
        <button class="btn btn-acento btn-peq" data-accion="excel-predio" title="Lotes, visión, posibilidades, finca soñada, determinantes, plan de acción y las tablas 1, 2 y 4">📥 Excel del predio</button>
        <button class="btn btn-borde btn-peq" data-accion="mapas-predio" data-cual="ambos"${hoyOk ? '' : ' disabled'}>🗺 Mapas: hoy y finca soñada</button>
        <button class="btn btn-borde btn-peq" data-accion="mapas-predio" data-cual="actual"${hoyOk ? '' : ' disabled'}>Mapa actual</button>
        <button class="btn btn-borde btn-peq" data-accion="mapas-predio" data-cual="futuro"${futOk ? '' : ' disabled'}>Mapa futuro</button>
      </div>
      <p class="sin-datos">${hoyOk ? (futOk ? 'Mapas en A4 horizontal con el diseño del atlas de ZAP 1, listos para PDF, imagen o impresión.'
        : 'El mapa futuro se habilita cuando se dibuje la finca soñada.') : 'Los mapas se habilitan cuando el predio tenga límite o lotes dibujados.'}</p>
    </div>`;
  }

  async function abrirTablero() {
    if (S.modoGeom || S.editando) return aviso('Termine o cancele la edición antes de abrir el tablero.', true);
    if (!$('#alertasDatos').hidden) cerrarAlertas();
    $('.cuerpo').hidden = true;
    $('#tablero').hidden = false;
    const b = $('#btnTablero');
    b.textContent = '🗺 Volver al mapa'; b.setAttribute('aria-pressed', 'true');
    api.registrarUso('tablero');
    await cargarTablero();
  }
  function cerrarTablero() {
    $('#tablero').hidden = true;
    $('.cuerpo').hidden = false;
    const b = $('#btnTablero');
    b.textContent = '📊 Tablero'; b.setAttribute('aria-pressed', 'false');
    ocultarTip();
    setTimeout(() => map.invalidateSize(), 50);
  }
  async function cargarTablero() {
    const el = $('#tablero');
    if (!T.datos) el.innerHTML = '<div class="tb-cargando">Calculando indicadores…</div>';
    try {
      T.datos = await api.tablero(T.dpto);
      if (!T.dpto) T.dptos = T.datos.departamentos.map((d) => [d.cod_dpto, d.nombre]);
      renderTablero();
    } catch (e) {
      el.innerHTML = `<div class="tb-cargando"><p class="error">No se pudo calcular el tablero: ${esc(e.message)}</p>
        <button class="btn btn-borde" data-tb="actualizar">Reintentar</button></div>`;
    }
  }

  function barraAvance(etq, valor, total, unidad, color) {
    const p = porc(valor, total);
    const ancho = p == null ? 0 : Math.min(100, p);
    return `<div class="avance">
      <div class="avance-etq"><span>${esc(etq)}</span>
        <b>${num(valor, unidad ? 1 : 0)}${unidad || ''} <small>de ${total > 0 ? num(total, unidad ? 1 : 0) + (unidad || '') : '—'}</small>
        ${p == null ? '' : `<span class="avance-pct">${p} %</span>`}</b></div>
      <div class="avance-pista" role="img" aria-label="${esc(etq)}: ${p == null ? 'sin meta' : p + ' por ciento'}">
        <div class="avance-relleno" style="width:${ancho}%;background:${color || 'var(--verde-700)'}"></div></div>
    </div>`;
  }

  function graficoSemanas(semanas) {
    const W = 640, H = 210, M = { l: 34, r: 8, t: 12, b: 28 };
    const max = Math.max(1, ...semanas.map((s) => Math.max(s.caracterizados, s.delimitados)));
    const paso = Math.max(1, Math.ceil(max / 4));
    const tope = paso * Math.ceil(max / paso);
    const y = (v) => M.t + (H - M.t - M.b) * (1 - v / tope);
    const anchoGrupo = (W - M.l - M.r) / semanas.length;
    const bw = Math.min(14, (anchoGrupo - 8) / 2);
    let g = '';
    for (let v = 0; v <= tope; v += paso) {
      g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(v)}" y2="${y(v)}" class="tb-rejilla"/>
        <text x="${M.l - 6}" y="${y(v) + 4}" class="tb-eje" text-anchor="end">${v}</text>`;
    }
    semanas.forEach((s, i) => {
      const x0 = M.l + i * anchoGrupo + anchoGrupo / 2 - bw - 1;
      const f = new Date(s.semana + 'T12:00:00');
      const etq = f.getDate() + ' ' + MESES[f.getMonth()];
      [['caracterizados', 0], ['delimitados', 1]].forEach(([k, j]) => {
        const v = s[k];
        if (!v) return;
        const x = x0 + j * (bw + 2), h = y(0) - y(v), r = Math.min(3, h / 2, bw / 2);
        g += `<path d="M${x},${y(0)} v${-(h - r)} q0,${-r} ${r},${-r} h${bw - 2 * r} q${r},0 ${r},${r} v${h - r} z" fill="${SERIE[k]}"/>`;
      });
      g += `<rect x="${M.l + i * anchoGrupo}" y="${M.t}" width="${anchoGrupo}" height="${H - M.t - M.b}" class="tb-zona"
        data-tip="<b>Semana del ${esc(etq)}</b><br><span class='tip-c' style='background:${SERIE.caracterizados}'></span>Caracterizados: ${s.caracterizados}<br><span class='tip-c' style='background:${SERIE.delimitados}'></span>Delimitados: ${s.delimitados}"/>`;
      if ((semanas.length - 1 - i) % 2 === 0) {
        g += `<text x="${M.l + i * anchoGrupo + anchoGrupo / 2}" y="${H - 8}" class="tb-eje" text-anchor="middle">${esc(etq)}</text>`;
      }
    });
    g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(0)}" y2="${y(0)}" class="tb-base"/>`;
    return `<div class="tb-leyenda">
        <span><i style="background:${SERIE.caracterizados}"></i>Predios caracterizados (Kobo)</span>
        <span><i style="background:${SERIE.delimitados}"></i>Predios delimitados</span></div>
      <svg class="tb-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Avance semanal de las últimas 12 semanas">${g}</svg>`;
  }

  function graficoCultivos(cultivos) {
    if (!cultivos.length) return '<p class="sin-datos">Aún no hay lotes registrados.</p>';
    let lista = cultivos.slice(0, 9);
    if (cultivos.length > 9) {
      const resto = cultivos.slice(9);
      lista.push({ cultivo: `Otros (${resto.length})`, lotes: resto.reduce((a, c) => a + c.lotes, 0),
        ha: resto.reduce((a, c) => a + Number(c.ha), 0) });
    }
    const max = Math.max(...lista.map((c) => Number(c.ha)), 0.01);
    return `<div class="barras-h">${lista.map((c) => `
      <div class="bh-fila" data-tip="<b>${esc(c.cultivo)}</b><br>${num(c.ha, 2)} ha · ${c.lotes} lote${c.lotes === 1 ? '' : 's'}">
        <span class="bh-etq">${esc(c.cultivo)}</span>
        <span class="bh-pista"><span class="bh-barra" style="width:${Math.max(1, 100 * Number(c.ha) / max)}%"></span></span>
        <span class="bh-val">${num(c.ha, 1)} ha</span></div>`).join('')}</div>`;
  }

  function bloqueSemaforo(t, pendientes) {
    const total = t.verde + t.amarillo + t.rojo;
    const seg = (k, n) => n ? `<span class="sem-seg s-${k}" style="flex:${n}" title="${CALIDAD[k].txt}: ${n}"></span>` : '';
    return `<div class="sem-barra" role="img" aria-label="${t.verde} completos, ${t.amarillo} por revisar, ${t.rojo} incompletos">
        ${total ? seg('verde', t.verde) + seg('amarillo', t.amarillo) + seg('rojo', t.rojo) : '<span class="sem-seg vacio"></span>'}</div>
      <div class="sem-leyenda">${['verde', 'amarillo', 'rojo'].map((k) => `<span><span class="semaforo s-${k}" aria-hidden="true">${CALIDAD[k].ico}</span>
        ${CALIDAD[k].txt}: <b>${t[k]}</b>${total ? ` <small>(${porc(t[k], total)} %)</small>` : ''}</span>`).join('')}</div>
      ${pendientes.length ? `<h3>Pendientes más frecuentes</h3><ul class="tb-pend">${pendientes.slice(0, 8).map((p) => `
        <li><span class="semaforo s-${p.nivel}" aria-hidden="true">${p.nivel === 'rojo' ? '✕' : '!'}</span>
          <span class="tb-pend-txt">${esc(p.pendiente)}</span><b>${p.predios}</b>
          <button class="btn btn-borde btn-peq" data-tb="ver-pendiente" data-p="${esc(p.pendiente)}">Ver predios</button></li>`).join('')}</ul>`
        : (total ? '<p class="sin-datos">Todos los predios están completos.</p>' : '')}`;
  }

  function bloqueMetas(dptos) {
    if (!dptos.length) return '<p class="sin-datos">Aún no hay predios registrados.</p>';
    if (T.editandoMetas) {
      return `<form id="formMetas" class="tb-metas-form">
        <p class="sin-datos">Número de predios y hectáreas que el proyecto debe atender en cada departamento.</p>
        <table class="tabla"><thead><tr><th>Departamento</th><th class="num">Meta de predios</th><th class="num">Meta de hectáreas</th></tr></thead>
        <tbody>${dptos.map((d) => `<tr><td>${esc(d.nombre)}</td>
          <td class="num"><input type="number" min="0" step="1" name="p_${esc(d.cod_dpto)}" value="${d.meta_predios ?? ''}" aria-label="Meta de predios ${esc(d.nombre)}"></td>
          <td class="num"><input type="number" min="0" step="0.01" name="h_${esc(d.cod_dpto)}" value="${d.meta_hectareas ?? ''}" aria-label="Meta de hectáreas ${esc(d.nombre)}"></td></tr>`).join('')}</tbody></table>
        <div class="acciones"><button type="button" class="btn btn-borde btn-peq" data-tb="cancelar-metas">Cancelar</button>
          <button type="submit" class="btn btn-primario btn-peq">Guardar metas</button></div></form>`;
    }
    return dptos.map((d) => {
      const meta = Number(d.meta_predios) > 0 ? Number(d.meta_predios) : null;
      const base = meta || d.predios;
      return `<div class="tb-dpto">
        <div class="tb-dpto-cab"><h3>${esc(d.nombre)}</h3>
          <small>${meta ? `Meta: ${num(meta, 0)} predios${Number(d.meta_hectareas) > 0 ? ' · ' + num(d.meta_hectareas, 0) + ' ha' : ''}`
            : `Sin meta definida · avance sobre ${num(d.predios, 0)} predios registrados`}</small></div>
        ${meta ? barraAvance('Predios registrados', d.predios, meta) : ''}
        ${barraAvance('Caracterizados', d.caracterizados, base, '', SERIE.caracterizados)}
        ${barraAvance('Delimitados', d.delimitados, base, '', SERIE.delimitados)}
        ${barraAvance('Con ficha predial', d.con_ficha, base)}
        ${d.finca_sonada != null ? barraAvance('Con finca soñada', d.finca_sonada, base, '', SERIE.sonada) : ''}
        ${d.vision != null ? barraAvance('Con visión escrita', d.vision, base, '', SERIE.vision) : ''}
        ${Number(d.meta_hectareas) > 0 ? barraAvance('Hectáreas delimitadas', Number(d.ha_sig), Number(d.meta_hectareas), ' ha') : ''}
      </div>`;
    }).join('');
  }

  function renderTablero() {
    const d = T.datos, t = d.totales;
    const hora = new Date(d.generado_en).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
    const dptoNombre = T.dpto ? ((T.dptos || []).find((x) => x[0] === T.dpto) || [])[1] : '';
    const kpi = (etq, val, det, cls) => `<div class="kpi${cls ? ' ' + cls : ''}"><span>${etq}</span><b>${val}</b><small>${det || '&nbsp;'}</small></div>`;
    const pctTxt = (a) => (t.predios ? `${porc(a, t.predios)} % de los predios` : '');
    const conSonada = t.finca_sonada != null;   // la base ya trae los campos de finca soñada y visión (sql/64)
    const conCurso = (n, c) => `${n ?? 0}${c ? ` <small class="tb-curso" title="En curso">(+${c})</small>` : ''}`;
    const filtro = (T.dptos || []).length > 1
      ? `<label class="tb-filtro">Departamento <select data-tb-dpto>
          <option value="">Todos</option>${T.dptos.map(([c, n]) => `<option value="${esc(c)}"${c === T.dpto ? ' selected' : ''}>${esc(n)}</option>`).join('')}
        </select></label>` : '';
    $('#tablero').innerHTML = `<div class="tb">
      <div class="tb-cab">
        <div><h1>Avance del proyecto${dptoNombre ? ' · ' + esc(dptoNombre) : ''}</h1>
          <p class="tb-sub">Actualizado: ${esc(hora)} · Áreas en Origen Nacional (EPSG:9377)</p></div>
        <div class="tb-acciones">${filtro}
          <button class="btn btn-borde btn-peq" data-tb="actualizar">↻ Actualizar</button>
          <button class="btn btn-borde btn-peq" data-tb="imprimir">🖨 Imprimir o PDF</button>
          <button class="btn btn-borde btn-peq" data-tb="determinantes" title="Hectáreas y % de cada determinante y de la zonificación ambiental en cada predio">📥 Determinantes y zonificación</button>
          ${esAdmin() && !api.demo ? '<button class="btn btn-borde btn-peq" data-tb="tablas" title="Tablas limpias, sin datos personales">⬇ Tablas</button>' : ''}
          ${esAdmin() && !api.demo ? '<button class="btn btn-borde btn-peq" data-tb="paquete-sig" title="Un GeoPackage por departamento: predios, usos del suelo, mapa futuro, elementos, municipios y departamento, para ArcGIS Pro o QGIS (sin datos personales)">🗺 Paquete SIG</button>' : ''}
          ${esAdmin() ? '<button class="btn btn-borde btn-peq" data-tb="respaldo" title="Copia completa de lo recolectado (con datos personales): guárdela en un lugar seguro">💾 Respaldo</button>' : ''}</div>
      </div>
      <div class="kpis">
        ${kpi('Productores', num(t.productores, 0))}
        ${kpi('Predios', num(t.predios, 0), `${num(t.lotes, 0)} lotes`)}
        ${kpi('Caracterizados', num(t.caracterizados, 0), pctTxt(t.caracterizados))}
        ${kpi('Delimitados', num(t.delimitados, 0), pctTxt(t.delimitados))}
        ${kpi('Fichas prediales', num(t.con_ficha, 0), pctTxt(t.con_ficha))}
        ${t.finca_sonada != null ? kpi('Finca soñada', num(t.finca_sonada, 0),
          'con lotes propuestos dibujados', 'kpi-sonada') : ''}
        ${t.vision != null ? kpi('Visión escrita', num(t.vision, 0),
          `7 párrafos · ${num(t.vision_curso, 0)} incompleta${t.vision_curso === 1 ? '' : 's'}`, 'kpi-vision') : ''}
        ${kpi('Hectáreas SIG', num(t.ha_sig, 1), `${num(t.ha_lotes, 1)} ha en lotes`)}
      </div>
      <div class="tb-rejilla-2">
        <section class="tarjeta"><div class="tarjeta-cab"><h2>Avance frente a la meta</h2>
          ${esAdmin() && !T.editandoMetas && d.departamentos.length ? '<button class="btn btn-borde btn-peq" data-tb="editar-metas">Editar metas</button>' : ''}</div>
          ${bloqueMetas(d.departamentos)}</section>
        <section class="tarjeta"><div class="tarjeta-cab"><h2>Calidad de la información</h2></div>
          ${bloqueSemaforo(t, d.pendientes || [])}</section>
      </div>
      <div class="tb-rejilla-2">
        <section class="tarjeta"><div class="tarjeta-cab"><h2>Avance semanal</h2><small class="sin-datos">Últimas 12 semanas</small></div>
          ${graficoSemanas(d.semanas || [])}</section>
        <section class="tarjeta"><div class="tarjeta-cab"><h2>Hectáreas por cultivo o cobertura</h2><small class="sin-datos">Lotes dibujados</small></div>
          ${graficoCultivos(d.cultivos || [])}</section>
      </div>
      <section class="tarjeta"><div class="tarjeta-cab"><h2>Por municipio</h2><small class="sin-datos">Pase el mouse por un municipio para ver su gráfico de avance</small></div>
        ${d.municipios.length ? `<table class="tabla tb-tabla"><thead><tr><th>Departamento</th><th>Municipio</th><th class="num">Predios</th>
          <th class="num">Caracterizados</th><th class="num">Delimitados</th>${conSonada ? `<th class="num" title="Predios con al menos un lote propuesto (finca soñada) dibujado">Finca soñada</th>
          <th class="num" title="Los 7 párrafos de la visión escritos; entre paréntesis, los incompletos">Visión</th>` : ''}<th class="num">Con ficha</th><th class="num">Hectáreas</th>
          <th class="num" title="Predios incompletos (rojo) y por revisar (amarillo)">Por corregir</th></tr></thead><tbody>
          ${d.municipios.map((m) => `<tr class="tb-fila-radar" data-tip="${esc(radarMunicipio(m, d.municipios, conSonada))}"><td>${esc(m.departamento)}</td><td>${esc(m.municipio)}</td><td class="num">${m.predios}</td>
            <td class="num">${m.caracterizados}</td><td class="num">${m.delimitados}</td>${conSonada ? `<td class="num">${conCurso(m.finca_sonada, m.finca_sonada_curso)}</td>
            <td class="num">${conCurso(m.vision, m.vision_curso)}</td>` : ''}<td class="num">${m.con_ficha}</td>
            <td class="num">${num(m.ha_sig, 1)}</td><td class="num">${m.rojo ? `<span class="semaforo s-rojo" title="Incompletos">${m.rojo}</span> ` : ''}${m.amarillo ? `<span class="semaforo s-amarillo" title="Por revisar">${m.amarillo}</span>` : ''}${!m.rojo && !m.amarillo ? '—' : ''}</td></tr>`).join('')}
          </tbody></table>` : '<p class="sin-datos">Sin datos.</p>'}</section>
      <section class="tarjeta"><div class="tarjeta-cab"><h2>Por técnico</h2><small class="sin-datos">Pase el mouse por un técnico para ver su gráfico de avance</small></div>
        ${d.tecnicos.length ? `<table class="tabla tb-tabla"><thead><tr><th>Técnico</th><th class="num">Predios</th><th class="num">Caracterizados</th>
          <th class="num">Delimitados</th>${conSonada ? '<th class="num">Finca soñada</th><th class="num">Visión</th>' : ''}<th class="num">Con ficha</th><th class="num">Por corregir</th></tr></thead><tbody>
          ${d.tecnicos.map((x) => `<tr class="tb-fila-radar" data-tip="${esc(radarMunicipio(x, d.tecnicos, conSonada, 'Promedio de los técnicos'))}"><td>${esc(x.tecnico)}</td><td class="num">${x.predios}</td><td class="num">${x.caracterizados}</td>
            <td class="num">${x.delimitados}</td>${conSonada ? `<td class="num">${x.finca_sonada ?? '—'}</td><td class="num">${x.vision ?? '—'}</td>` : ''}<td class="num">${x.con_ficha}</td><td class="num">${x.por_corregir || '—'}</td></tr>`).join('')}
          </tbody></table>` : '<p class="sin-datos">Sin datos.</p>'}</section>
      ${esAdmin() ? `<section class="tarjeta" id="tbUso"><div class="tarjeta-cab"><h2>Uso del tablero y las alertas</h2>
        <small class="sin-datos">Solo lo ve el administrador · se registra desde el 13 dic 2026</small></div>
        <p class="sin-datos">Cargando…</p></section>` : ''}
      ${esAdmin() ? `<section class="tarjeta" id="tbKobo"><div class="tarjeta-cab"><h2>Ediciones de Kobo</h2>
        <button class="btn btn-borde btn-peq" data-tb="traer-kobo" title="Busca en Kobo las encuestas que se editaron después de enviadas y las actualiza en Sigpredial">⟳ Traer ediciones de Kobo</button></div>
        <p class="sin-datos">Kobo no reenvía las encuestas que se editan. Este botón las trae, las compara campo por campo y las vuelve a procesar.</p>
        <div id="tbKoboLista"><p class="sin-datos">Cargando…</p></div></section>` : ''}
      <p class="tb-pie">Sigpredial ${VERSION} · Corporación Biocomercio Sostenible · Información con fines de gestión del proyecto.
        Datos personales protegidos (Ley 1581 de 2012).</p>
    </div>
    <div id="tbTip" class="tb-tip" hidden></div>`;
    if (esAdmin()) { cargarUso(); cargarEdicionesKobo(); }
  }

  // ---------- Ediciones de Kobo (sql/88): lista y botón para traerlas
  async function cargarEdicionesKobo() {
    const el = $('#tbKoboLista');
    if (!el) return;
    const fecha = (f) => (f ? new Date(f).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
    const corto = (v) => { const t = v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v); return t.length > 60 ? t.slice(0, 57) + '…' : t; };
    try {
      const filas = await api.edicionesKobo(100) || [];
      el.innerHTML = filas.length ? `<table class="tabla tb-tabla"><thead><tr><th>Aplicada</th><th>Predio</th><th>Municipio</th>
        <th>Técnico</th><th>Qué cambió</th><th>Resultado</th></tr></thead><tbody>
        ${filas.map((f) => `<tr><td>${fecha(f.aplicada_en)}</td><td>${esc(f.cod_humboldt || '')} <small class="sin-datos">${esc(f.cod_predio || '')}</small></td>
          <td>${esc(f.municipio || '')}</td><td>${esc(f.tecnico || '')}</td>
          <td>${(f.campos || []).map((k) => `<span title="${esc('Antes: ' + corto(f.antes && f.antes[k]) + ' · Ahora: ' + corto(f.despues && f.despues[k]))}">${esc(k)}</span>`).join(', ') || '—'}</td>
          <td>${/revisar/.test(f.resultado || '') ? '⚠ ' : ''}${esc(f.resultado || '')}</td></tr>`).join('')}
        </tbody></table>` : '<p class="sin-datos">Todavía no se han traído ediciones.</p>';
    } catch (e) { el.innerHTML = `<p class="aviso">No se pudo cargar: ${esc(e.message)}</p>`; }
  }

  async function traerEdicionesKobo(btn) {
    const txt = btn.textContent;
    btn.disabled = true; btn.textContent = '⏳ Consultando Kobo…';
    try {
      const r = await api.traerEdicionesKobo();
      const partes = [`${r.encuestas} encuestas revisadas en ${r.formularios} formularios`, `${r.editadas} editadas en Kobo`,
        `${r.aplicadas} actualizadas ahora`];
      if (r.ya_aplicadas) partes.push(`${r.ya_aplicadas} ya estaban al día`);
      if (r.sin_cambios) partes.push(`${r.sin_cambios} sin cambios en las respuestas`);
      if (r.nuevas) partes.push(`${r.nuevas} que no habían llegado y entraron como nuevas`);
      if (r.revisar) partes.push(`${r.revisar} para revisar a mano`);
      aviso(partes.join(' · ') + (r.errores && r.errores.length ? ` · Errores: ${r.errores.join('; ')}` : ''), !!(r.errores && r.errores.length));
      cargarEdicionesKobo();
    } catch (e) { aviso('Ediciones de Kobo: ' + e.message, true); }
    finally { btn.disabled = false; btn.textContent = txt; }
  }

  // ---------- Paquete SIG (sql/89): GeoPackage en Origen Nacional para ArcGIS Pro o QGIS
  // Paquete SIG por departamento (sql/94): [clave en la respuesta, capa, geometría, descripción]
  const CAPAS_PAQUETE = [
    ['predios', 'Predios', 'MULTIPOLYGON', 'Límite de los predios delimitados en Sigpredial'],
    ['usos_suelo', 'Usos_suelo', 'MULTIPOLYGON', 'Lotes de hoy: uso o cobertura del suelo (mapa actual de la finca)'],
    ['mapa_futuro', 'Mapa_futuro', 'MULTIPOLYGON', 'Lotes de la finca soñada con su zona PPS (mapa futuro)'],
    ['elementos_lineas', 'Elementos_lineas', 'MULTILINESTRING', 'Elementos en línea (cauces, vías, cercas…), de hoy y de la finca soñada'],
    ['elementos_puntos', 'Elementos_puntos', 'POINT', 'Elementos en punto (nacimientos, vivienda…), de hoy y de la finca soñada'],
    ['elementos_areas', 'Elementos_areas', 'MULTIPOLYGON', 'Elementos en área, de hoy y de la finca soñada'],
    ['municipios', 'Municipios', 'MULTIPOLYGON', 'Límites municipales'],
    ['departamento', 'Departamento', 'MULTIPOLYGON', 'Límite del departamento']];
  const CARPETA_DPTO = { 18: 'Caqueta', 50: 'Meta' };   // sin tilde, para nombres de archivo

  function a9377Geom(g) {
    const conv = (c) => (typeof c[0] === 'number' ? window.SIP_GEO.a9377(c[0], c[1]) : c.map(conv));
    return g ? { type: g.type, coordinates: conv(g.coordinates) } : null;
  }

  function camposDe(features) {
    const tipos = {};
    for (const f of features) {
      for (const [k, v] of Object.entries(f.properties || {})) {
        if (v === null || v === undefined || v === '') { if (!(k in tipos)) tipos[k] = null; continue; }
        const t = typeof v === 'number' ? (Number.isInteger(v) && tipos[k] !== 'REAL' ? 'INTEGER' : 'REAL') : 'TEXT';
        tipos[k] = tipos[k] === 'TEXT' || t === 'TEXT' ? 'TEXT' : (tipos[k] === 'REAL' || t === 'REAL' ? 'REAL' : t);
      }
    }
    return Object.entries(tipos).map(([k, t]) => [k, t || 'TEXT']);
  }

  async function descargarPaqueteSig(btn) {
    const txt = btn.textContent;
    btn.disabled = true;
    try {
      const hoy = new Date().toISOString().slice(0, 10);
      const deps = T.dpto ? [T.dpto] : ['18', '50'];
      const zip = new window.JSZip();
      const resumenes = [];
      for (const dp of deps) {
        const dn = CARPETA_DPTO[dp], carpeta = dn + '/';
        btn.textContent = `⏳ ${dn}: calculando en la base…`;
        const d = await api.paqueteSigDpto(dp);
        btn.textContent = `⏳ ${dn}: límites…`;
        const leer = async (archivo) => {
          const r = await fetch(`capas/${dp === '18' ? 'caqueta' : 'meta'}/${archivo}.geojson?v=${VERSION}`);
          return r.ok ? (await r.json()).features : [];
        };
        d.municipios = { features: (await leer('municipios')).map((f) => ({ geometry: f.geometry,
          properties: { cod_mpio: f.properties.cod_mpio, municipio: f.properties.nombre } })) };
        d.departamento = { features: (await leer('departamento')).map((f) => ({ geometry: f.geometry, properties: f.properties })) };
        btn.textContent = `⏳ ${dn}: armando el GeoPackage…`;
        const capas = CAPAS_PAQUETE.filter(([k]) => d[k] && d[k].features && d[k].features.length).map(([k, nombre, geom, desc]) => {
          const features = d[k].features.map((f) => ({ geometry: a9377Geom(f.geometry), properties: f.properties }));
          return { nombre, geom, descripcion: desc, campos: camposDe(features), features };
        });
        const base = `Sigpredial_${dn}_${hoy}`;
        zip.file(carpeta + base + '.gpkg', await window.SIP_GPKG.crear(capas, 9377));
        for (const c of capas) {
          const archivo = c.nombre === 'Mapa_futuro' ? 'Mapa_futuro_' + dn : c.nombre;
          const r = await fetch(`descargas/arcgis/dpto/${archivo}.lyrx?v=${VERSION}`);
          if (r.ok) zip.file(`${carpeta}simbologia_ArcGIS/${c.nombre}.lyrx`, await r.blob());
        }
        resumenes.push(`${dn} (${base}.gpkg):\n` + capas.map((c) => `- ${c.nombre}: ${c.features.length} · ${c.descripcion}`).join('\n'));
      }
      zip.file('LEEME.txt', `Paquete SIG de Sigpredial · ${new Date().toLocaleString('es-CO')}\n` +
        `Un GeoPackage por departamento. Sistema de referencia: MAGNA-SIRGAS 2018 / Origen Nacional (EPSG:9377).\n` +
        `Sin datos personales: códigos del predio, nombre de la finca, municipio, vereda, usos, áreas y elementos.\n\n` +
        resumenes.join('\n\n') + `\n\n` +
        `Los elementos traen el campo «escenario»: Hoy o Finca soñada.\n` +
        `En el Meta, el mapa futuro se colorea con el equivalente ZARP de Cormacarena.\n\n` +
        `ArcGIS Pro: Mapa › Agregar datos › el .gpkg de la carpeta del departamento. Para los colores use «Aplicar simbología\n` +
        `de capa» con el archivo de simbologia_ArcGIS que tiene el mismo nombre de la capa.\n` +
        `QGIS: arrastre el .gpkg al mapa y escoja las capas.\n`);
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Sigpredial_SIG${deps.length === 1 ? '_' + CARPETA_DPTO[deps[0]] : ''}_${hoy}.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      aviso('Paquete SIG descargado: ' + deps.map((dp) => CARPETA_DPTO[dp]).join(' y ') + ', un GeoPackage por departamento.');
    } catch (e) { aviso('Paquete SIG: ' + e.message, true); }
    finally { btn.disabled = false; btn.textContent = txt; }
  }

  // Quién ha abierto el tablero y las alertas (sql/86), solo administrador
  async function cargarUso() {
    const el = $('#tbUso');
    if (!el) return;
    const fecha = (f) => (f ? new Date(f).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
    const ROL = { tecnico: 'Técnico', coordinador: 'Coordinación', consulta: 'Consulta' };
    const DPTO = { 18: 'Caquetá', 50: 'Meta' };
    try {
      let filas = await api.resumenUso() || [];
      if (T.dpto) filas = filas.filter((f) => !f.cod_dpto || f.cod_dpto === T.dpto);
      const cab = el.querySelector('.tarjeta-cab').outerHTML;
      el.innerHTML = cab + (filas.length ? `<table class="tabla tb-tabla"><thead><tr><th>Persona</th><th>Rol</th><th>Departamento</th>
        <th>Último inicio de sesión</th><th class="num">Alertas (veces)</th><th>Última vez en alertas</th>
        <th class="num">Tablero (veces)</th><th>Última vez en tablero</th></tr></thead><tbody>
        ${filas.map((f) => `<tr><td>${esc(f.nombre)}</td><td>${esc(ROL[f.rol] || f.rol)}</td><td>${esc(DPTO[f.cod_dpto] || 'Todos')}</td>
          <td>${fecha(f.ultimo_ingreso)}</td><td class="num">${f.alertas_veces || '—'}</td><td>${fecha(f.alertas_ultima)}</td>
          <td class="num">${f.tablero_veces || '—'}</td><td>${fecha(f.tablero_ultima)}</td></tr>`).join('')}
        </tbody></table>` : '<p class="sin-datos">Sin datos.</p>');
    } catch (e) {
      el.querySelector('p').textContent = 'No se pudo cargar el registro de uso: ' + e.message;
    }
  }

  // ===================== ALERTAS DE CALIDAD DE DATOS (sql/67) =====================
  // Tablero aparte: datos raros o que no concuerdan en el plan de acción, los lotes y la ficha.
  // Cada usuario ve solo los municipios que tiene asignados (la base filtra con ve_mpio).
  const AL = { datos: null, dpto: '', tec: '', grav: '', regla: '', predio: '' };
  const COLOR_GRAV = { Alta: 'var(--st-rojo)', Media: 'var(--st-amarillo)', Baja: '#9a9484' };
  const ORDEN_GRAV = { Alta: 1, Media: 2, Baja: 3 };

  async function abrirAlertas() {
    if (S.modoGeom || S.editando) return aviso('Termine o cancele la edición antes de abrir las alertas.', true);
    if (!$('#tablero').hidden) cerrarTablero();
    $('.cuerpo').hidden = true;
    $('#alertasDatos').hidden = false;
    const b = $('#btnAlertas');
    b.textContent = '🗺 Volver al mapa'; b.setAttribute('aria-pressed', 'true');
    api.registrarUso('alertas');
    await cargarAlertas();
  }
  function cerrarAlertas() {
    $('#alertasDatos').hidden = true;
    $('.cuerpo').hidden = false;
    const b = $('#btnAlertas');
    b.textContent = '⚠ Alertas'; b.setAttribute('aria-pressed', 'false');
    setTimeout(() => map.invalidateSize(), 50);
  }
  async function cargarAlertas() {
    const el = $('#alertasDatos');
    if (!AL.datos) el.innerHTML = '<div class="tb-cargando">Revisando los datos…</div>';
    try {
      AL.datos = await api.alertasDatos();
      renderAlertas();
    } catch (e) {
      el.innerHTML = `<div class="tb-cargando"><p class="error">No se pudieron calcular las alertas: ${esc(e.message)}</p>
        <button class="btn btn-borde" data-al="actualizar">Reintentar</button></div>`;
    }
  }

  function filtrarAlertas(sin) {
    return (AL.datos.alertas || []).filter((a) => (!AL.dpto || a.cod_dpto === AL.dpto)
      && (sin === 'tec' || !AL.tec || a.tecnico === AL.tec)
      && (!AL.grav || a.gravedad === AL.grav)
      && (sin === 'regla' || !AL.regla || a.regla === AL.regla)
      && (sin === 'predio' || sin === 'tec' || sin === 'regla' || !AL.predio || a.cod_predio === AL.predio));
  }

  function barrasAlertas(filas, campo, activo) {
    if (!filas.length) return '<p class="sin-datos">No hay alertas con estos filtros.</p>';
    const max = Math.max(...filas.map((f) => f.total));
    return `<div class="barras-h">${filas.map((f) => {
      const seg = ['Alta', 'Media', 'Baja'].filter((g) => f[g]).map((g) =>
        `<span class="al-seg" style="width:${(100 * f[g] / max).toFixed(2)}%;background:${COLOR_GRAV[g]}"></span>`).join('');
      const tip = `<b>${esc(f.nombre)}</b><br>${['Alta', 'Media', 'Baja'].filter((g) => f[g]).map((g) => `${g}: ${f[g]}`).join(' · ')}`;
      return `<button type="button" class="bh-fila al-fila${activo && activo !== f.nombre ? ' al-apagada' : ''}" data-al="${campo}" data-v="${esc(f.nombre)}" data-tip="${esc(tip)}">
        <span class="bh-etq">${esc(f.nombre)}</span><span class="bh-pista al-pista">${seg}</span><span class="bh-val">${f.total}</span></button>`;
    }).join('')}</div>`;
  }

  function agrupar(lista, clave) {
    const m = new Map();
    lista.forEach((a) => {
      const k = a[clave];
      if (!m.has(k)) m.set(k, { nombre: k, Alta: 0, Media: 0, Baja: 0, total: 0, a });
      const o = m.get(k); o[a.gravedad] += 1; o.total += 1;
    });
    return [...m.values()];
  }

  function renderAlertas() {
    const d = AL.datos;
    const hora = new Date(d.generado).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
    const todas = d.alertas || [];
    const dptos = [...new Map(todas.map((a) => [a.cod_dpto, (T.dptos || []).find((x) => x[0] === a.cod_dpto)?.[1]
      || ({ 18: 'Caquetá', 50: 'Meta' })[a.cod_dpto] || a.cod_dpto])).entries()].sort();
    const tecs = [...new Set(todas.filter((a) => !AL.dpto || a.cod_dpto === AL.dpto).map((a) => a.tecnico))].sort((x, y) => x.localeCompare(y));
    const reglas = (d.reglas || []).map((r) => r.regla).filter((r) => todas.some((a) => a.regla === r));
    const sel = (attr, valor, todosTxt, ops) => `<select data-al-f="${attr}"><option value="">${todosTxt}</option>
      ${ops.map(([v, t]) => `<option value="${esc(v)}"${v === valor ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;

    const f = filtrarAlertas();
    const cuenta = (g) => f.filter((a) => a.gravedad === g).length;
    const nPred = new Set(f.map((a) => a.cod_predio)).size;
    const kpi = (etq, val, det, color) => `<div class="kpi"${color ? ` style="border-top-color:${color}"` : ''}><span>${etq}</span><b>${val}</b><small>${det || '&nbsp;'}</small></div>`;

    const porTec = agrupar(filtrarAlertas('tec'), 'tecnico').sort((x, y) => y.Alta - x.Alta || y.total - x.total);
    const porRegla = agrupar(filtrarAlertas('regla'), 'regla')
      .sort((x, y) => ORDEN_GRAV[x.a.gravedad] - ORDEN_GRAV[y.a.gravedad] || y.total - x.total);
    const porPredio = agrupar(filtrarAlertas('predio'), 'cod_predio').sort((x, y) => y.Alta - x.Alta || y.total - x.total || x.nombre.localeCompare(y.nombre));
    const como = new Map((d.reglas || []).map((r) => [r.regla, r.como_corregir]));
    const predioSel = AL.predio ? todas.find((a) => a.cod_predio === AL.predio) : null;
    const chipG = (g) => `<button type="button" class="al-chip${AL.grav && AL.grav !== g ? ' al-apagada' : ''}" data-al="grav" data-v="${g}" aria-pressed="${AL.grav === g}">
      <i style="background:${COLOR_GRAV[g]}"></i>${g}</button>`;
    const punto = (g) => `<span class="al-g"><i style="background:${COLOR_GRAV[g]}"></i>${g}</span>`;

    $('#alertasDatos').innerHTML = `<div class="tb">
      <div class="tb-cab">
        <div><h1>Alertas de calidad de datos</h1>
          <p class="tb-sub">Revisado: ${esc(hora)} · Datos raros o que no concuerdan en el plan de acción, los lotes y la ficha del predio.
            Al corregir en el portal y pulsar «Actualizar», la alerta desaparece.</p></div>
        <div class="tb-acciones">
          <button class="btn btn-borde btn-peq" data-al="actualizar">↻ Actualizar</button>
          <button class="btn btn-borde btn-peq" data-al="imprimir">🖨 Imprimir o PDF</button></div>
      </div>
      <div class="al-filtros">
        ${dptos.length > 1 ? `<label class="tb-filtro">Departamento ${sel('dpto', AL.dpto, 'Todos', dptos)}</label>` : ''}
        ${tecs.length > 1 ? `<label class="tb-filtro">Técnico ${sel('tec', AL.tec, 'Todos', tecs.map((t) => [t, t]))}</label>` : ''}
        <label class="tb-filtro">Alerta ${sel('regla', AL.regla, 'Todas', reglas.map((r) => [r, r]))}</label>
        <span class="al-chips">${chipG('Alta')}${chipG('Media')}${chipG('Baja')}</span>
        ${AL.dpto || AL.tec || AL.grav || AL.regla || AL.predio ? '<button class="btn btn-borde btn-peq" data-al="limpiar">Quitar filtros</button>' : ''}
      </div>
      ${predioSel ? `<p class="al-sel">Predio elegido: <b>${esc(predioSel.predio)}</b> (${esc(predioSel.cod_predio)}) · ${esc(predioSel.municipio)}
        <button class="btn btn-acento btn-peq" data-al="abrir" data-productor="${esc(predioSel.productor_id)}" data-predio="${esc(predioSel.predio_id)}">Abrir el predio para corregir</button>
        <button class="btn btn-borde btn-peq" data-al="predio" data-v="${esc(predioSel.cod_predio)}">Ver todos</button></p>` : ''}
      <div class="kpis">
        ${kpi('Alertas', num(f.length, 0), `en ${num(nPred, 0)} predio${nPred === 1 ? '' : 's'}`)}
        ${kpi('Gravedad alta', num(cuenta('Alta'), 0), 'corregir primero', COLOR_GRAV.Alta)}
        ${kpi('Gravedad media', num(cuenta('Media'), 0), 'datos incompletos o mal puestos', COLOR_GRAV.Media)}
        ${kpi('Gravedad baja', num(cuenta('Baja'), 0), 'para completar', COLOR_GRAV.Baja)}
      </div>
      <div class="tb-rejilla-2">
        <section class="tarjeta"><div class="tarjeta-cab"><h2>Alertas por técnico</h2></div>
          <p class="sin-datos">Clic en un técnico para ver solo sus alertas.</p>${barrasAlertas(porTec, 'tec', AL.tec)}</section>
        <section class="tarjeta"><div class="tarjeta-cab"><h2>Alertas por tipo</h2></div>
          <p class="sin-datos">El color indica la gravedad. Clic en un tipo para filtrarlo.</p>${barrasAlertas(porRegla, 'regla', AL.regla)}</section>
      </div>
      <section class="tarjeta"><div class="tarjeta-cab"><h2>Predios para revisar</h2></div>
        <p class="sin-datos">Ordenados por alertas de gravedad alta y luego por total. Clic en un predio para ver sus alertas.</p>
        ${porPredio.length ? `<div class="al-tw"><table class="tabla tb-tabla"><thead><tr><th>Predio</th><th>Código</th><th>Municipio</th><th>Técnico</th>
          <th class="num">Alta</th><th class="num">Media</th><th class="num">Baja</th><th class="num">Total</th></tr></thead><tbody>
          ${porPredio.map((p) => `<tr class="al-clic${p.nombre === AL.predio ? ' al-tr-sel' : ''}" data-al="predio" data-v="${esc(p.nombre)}">
            <td>${esc(p.a.predio)}</td><td>${esc(p.nombre)}</td><td>${esc(p.a.municipio)}</td><td>${esc(p.a.tecnico)}</td>
            <td class="num">${p.Alta || ''}</td><td class="num">${p.Media || ''}</td><td class="num">${p.Baja || ''}</td><td class="num">${p.total}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="sin-datos">Sin alertas.</p>'}</section>
      <section class="tarjeta"><div class="tarjeta-cab"><h2>Detalle de alertas · ${num(f.length, 0)}</h2></div>
        <p class="sin-datos">Cada fila es un dato para revisar: dónde está (lote o línea), la acción, qué pasa y cómo corregirlo. «Abrir» lleva al predio en el mapa.</p>
        ${f.length ? `<div class="al-tw"><table class="tabla tb-tabla al-detalle"><thead><tr><th>Gravedad</th><th>Predio</th><th>Técnico</th><th>Alerta</th>
          <th>Dónde</th><th>Acción</th><th>Qué pasa</th><th>Cómo corregir</th><th></th></tr></thead><tbody>
          ${f.map((a) => `<tr><td>${punto(a.gravedad)}</td><td>${esc(a.predio)}<br><small>${esc(a.cod_predio)} · ${esc(a.municipio)}</small></td>
            <td>${esc(a.tecnico)}</td><td>${esc(a.regla)}</td><td>${esc(a.donde || 'Predio')}</td><td>${esc(a.accion)}</td>
            <td>${esc(a.detalle)}</td><td>${esc(como.get(a.regla) || '')}</td>
            <td><button class="btn btn-borde btn-peq" data-al="abrir" data-productor="${esc(a.productor_id)}" data-predio="${esc(a.predio_id)}">Abrir</button></td></tr>`).join('')}
          </tbody></table></div>` : '<p class="sin-datos">No hay alertas con estos filtros.</p>'}</section>
      <details class="tarjeta al-reglas"><summary>Qué revisa cada alerta y cómo corregirla</summary>
        <table class="tabla tb-tabla"><thead><tr><th>Gravedad</th><th>Tema</th><th>Alerta</th><th>Qué revisa</th><th>Cómo corregir</th></tr></thead><tbody>
        ${(d.reglas || []).map((r) => `<tr><td>${punto(r.gravedad)}</td><td>${esc(r.categoria)}</td><td>${esc(r.regla)}</td>
          <td>${esc(r.que_revisa)}</td><td>${esc(r.como_corregir)}</td></tr>`).join('')}</tbody></table></details>
      <p class="tb-pie">Sigpredial ${VERSION} · Corporación Biocomercio Sostenible · Información con fines de gestión del proyecto.
        Datos personales protegidos (Ley 1581 de 2012).</p>
    </div>
    <div id="alTip" class="tb-tip" hidden></div>`;
  }

  function eventosAlertas() {
    const el = $('#alertasDatos');
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-al]');
      if (!b) return;
      const a = b.dataset.al, v = b.dataset.v || '';
      if (a === 'actualizar') return cargarAlertas();
      if (a === 'imprimir') return window.print();
      if (a === 'abrir') {
        cerrarAlertas();
        if ($('.cuerpo').classList.contains('sin-izq')) alternarPanel();
        return navegar(() => abrirProductor(b.dataset.productor, b.dataset.predio));
      }
      if (a === 'limpiar') Object.assign(AL, { dpto: '', tec: '', grav: '', regla: '', predio: '' });
      else if (a === 'grav' || a === 'tec' || a === 'regla' || a === 'predio') AL[a] = AL[a] === v ? '' : v;
      renderAlertas();
      if (a === 'predio' && AL.predio) el.scrollTo({ top: 0 });
    });
    el.addEventListener('change', (e) => {
      const s = e.target.closest('[data-al-f]');
      if (!s) return;
      AL[s.dataset.alF] = s.value;
      if (s.dataset.alF === 'dpto') AL.tec = '';
      AL.predio = '';
      renderAlertas();
    });
    el.addEventListener('mousemove', (e) => {
      const z = e.target.closest('[data-tip]');
      const tip = $('#alTip');
      if (!tip) return;
      if (!z) { tip.hidden = true; return; }
      tip.innerHTML = z.dataset.tip;
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      let x = e.clientX - r.left + el.scrollLeft + 14, y = e.clientY - r.top + el.scrollTop + 14;
      if (x + tip.offsetWidth > el.clientWidth + el.scrollLeft - 8) x -= tip.offsetWidth + 28;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
  }

  // Gráfico de telaraña del avance de un municipio (en % de sus predios), con el promedio de su departamento
  function radarMunicipio(m, todos, conSonada, ref) {
    const ejes = [['caracterizados', 'Caracterizados'], ['delimitados', 'Delimitados']]
      .concat(conSonada ? [['finca_sonada', 'Finca soñada'], ['vision', 'Visión']] : [])
      .concat([['con_ficha', 'Con ficha']]);
    const pct = (x, k) => (x.predios ? Math.min(100, (Number(x[k]) || 0) / x.predios * 100) : 0);
    const pares = ref ? todos : todos.filter((x) => x.departamento === m.departamento);
    const nom = ref ? m.tecnico : m.municipio, nomProm = ref || ('Promedio ' + m.departamento);
    const prom = ejes.map(([k]) => pares.reduce((a, x) => a + pct(x, k), 0) / (pares.length || 1));
    const val = ejes.map(([k]) => pct(m, k));
    const W = 290, H = 200, cx = W / 2, cy = 104, R = 66, n = ejes.length;
    const pto = (i, v) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + Math.cos(a) * R * v / 100, cy + Math.sin(a) * R * v / 100];
    };
    const poli = (vs) => vs.map((v, i) => pto(i, v).map((c) => c.toFixed(1)).join(',')).join(' ');
    const anillos = [25, 50, 75, 100].map((v) => `<polygon points="${poli(ejes.map(() => v))}" fill="none" stroke="rgba(255,255,255,${v === 100 ? .45 : .18})"/>`).join('');
    const radios = ejes.map((_, i) => { const [x, y] = pto(i, 100); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,.18)"/>`; }).join('');
    const etiq = ejes.map(([k, l], i) => {
      const [x, y] = pto(i, 124);
      const ancla = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
      return `<text x="${x.toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="${ancla}" font-size="10" fill="#e8f3ea">${l}</text>
        <text x="${x.toFixed(1)}" y="${(y + 15).toFixed(1)}" text-anchor="${ancla}" font-size="10" font-weight="700" fill="#9be3b0">${Math.round(val[i])} %</text>`;
    }).join('');
    const puntos = val.map((v, i) => { const [x, y] = pto(i, v); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#9be3b0"/>`; }).join('');
    return `<b>${esc(nom)}</b> · avance de sus ${m.predios} predios
      <svg class="radar" width="${W}" height="${H + 18}" viewBox="0 -6 ${W} ${H + 18}" role="img" aria-label="Avance de ${esc(nom)}">
        ${anillos}${radios}
        <polygon points="${poli(prom)}" fill="none" stroke="#f5d48a" stroke-width="1.4" stroke-dasharray="4 3"/>
        <polygon points="${poli(val)}" fill="rgba(155,227,176,.35)" stroke="#9be3b0" stroke-width="2"/>
        ${puntos}${etiq}
      </svg>
      <span class="radar-ley"><i style="background:#9be3b0"></i>${esc(nom)} <i class="raya"></i>${esc(nomProm)}</span>`;
  }

  function ocultarTip() { const tip = $('#tbTip'); if (tip) tip.hidden = true; }

  function eventosTablero() {
    const el = $('#tablero');
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-tb]');
      if (!b) return;
      const a = b.dataset.tb;
      if (a === 'actualizar') cargarTablero();
      else if (a === 'imprimir') window.print();
      else if (a === 'tablas' && esAdmin()) descargarTablas(b);
      else if (a === 'respaldo' && esAdmin()) descargarRespaldo(b);
      else if (a === 'determinantes') descargarDeterminantes(b);
      else if (a === 'paquete-sig' && esAdmin()) descargarPaqueteSig(b);
      else if (a === 'traer-kobo' && esAdmin()) traerEdicionesKobo(b);
      else if (a === 'editar-metas') { T.editandoMetas = true; renderTablero(); }
      else if (a === 'cancelar-metas') { T.editandoMetas = false; renderTablero(); }
      else if (a === 'ver-pendiente') {
        cerrarTablero();
        if ($('.cuerpo').classList.contains('sin-izq')) alternarPanel();
        listarPorCorregir(b.dataset.p);
      }
    });
    el.addEventListener('change', (e) => {
      if (e.target.matches('[data-tb-dpto]')) { T.dpto = e.target.value; T.editandoMetas = false; cargarTablero(); }
    });
    el.addEventListener('submit', async (e) => {
      if (e.target.id !== 'formMetas') return;
      e.preventDefault();
      const f = new FormData(e.target);
      const valor = (k) => { const v = f.get(k); return v === '' || v == null ? null : Number(v); };
      try {
        for (const d of T.datos.departamentos) {
          await api.guardarMeta(d.cod_dpto, valor('p_' + d.cod_dpto), valor('h_' + d.cod_dpto));
        }
        T.editandoMetas = false;
        aviso('Metas guardadas.');
        cargarTablero();
      } catch (ex) { aviso(ex.message, true); }
    });
    // Tooltip de los gráficos
    el.addEventListener('mousemove', (e) => {
      const z = e.target.closest('[data-tip]');
      const tip = $('#tbTip');
      if (!tip) return;
      if (!z) { tip.hidden = true; return; }
      tip.innerHTML = z.dataset.tip;
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      let x = e.clientX - r.left + el.scrollLeft + 14, y = e.clientY - r.top + el.scrollTop + 14;
      if (x + tip.offsetWidth > el.clientWidth + el.scrollLeft - 8) x -= tip.offsetWidth + 28;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
    el.addEventListener('mouseleave', ocultarTip);
  }

  // ======================================================================
  //  AVISO DE TRATAMIENTO DE DATOS (Ley 1581 de 2012)
  // ======================================================================
  // ------------------------------------------------------- Preguntas frecuentes
  // Contenido fijo en js/preguntas.js: se abre también sin internet y antes de ingresar.
  const sinTilde = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const PQ = { tema: '' };
  function pintarPreguntas() {
    const temas = window.SIP_PREGUNTAS || [];
    const q = sinTilde($('#txtPreguntas').value).trim();
    const pal = q.split(/\s+/).filter((w) => w.length > 2);
    $('#temasPreguntas').innerHTML = [['', 'Todas']].concat(temas.map((t) => [t.tema, `${t.ico} ${t.tema}`]))
      .map(([v, l]) => `<button type="button" data-tema="${esc(v)}" aria-pressed="${PQ.tema === v}">${esc(l)}</button>`).join('');
    let n = 0;
    const html = temas.filter((t) => !PQ.tema || q || t.tema === PQ.tema).map((t) => {
      const items = t.items.filter((it) => {
        if (!pal.length) return true;
        const txt = sinTilde([it.p, it.r, it.ojo].concat(it.pasos || []).join(' '));
        return pal.every((w) => txt.includes(w));
      });
      if (!items.length) return '';
      n += items.length;
      return `<h3>${t.ico} ${esc(t.tema)}</h3>` + items.map((it) => `<details${pal.length && items.length <= 3 ? ' open' : ''}>
        <summary>${esc(it.p)}</summary>
        ${it.r ? `<p>${esc(it.r)}</p>` : ''}
        ${it.pasos ? `<ol>${it.pasos.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
        ${it.ojo ? `<p class="preg-ojo">💡 ${esc(it.ojo)}</p>` : ''}</details>`).join('');
    }).join('');
    $('#listaPreguntas').innerHTML = n ? html
      : '<p class="vacio">No hay preguntas con esas palabras. Pruebe con otra palabra (por ejemplo «lote», «GPS» o «señal»).</p>';
  }
  function abrirPreguntas() {
    $('#preguntas').hidden = false; pintarPreguntas();
    if (!window.matchMedia('(max-width: 760px)').matches) $('#txtPreguntas').focus();
  }
  function iniciarPreguntas() {
    document.addEventListener('click', (e) => { if (e.target.closest('[data-preguntas]')) { e.preventDefault(); abrirPreguntas(); } });
    $('#btnCerrarPreguntas').addEventListener('click', () => { $('#preguntas').hidden = true; });
    $('#preguntas').addEventListener('click', (e) => { if (e.target.id === 'preguntas') $('#preguntas').hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#preguntas').hidden) $('#preguntas').hidden = true; });
    $('#txtPreguntas').addEventListener('input', pintarPreguntas);
    $('#temasPreguntas').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tema]'); if (!b) return;
      PQ.tema = b.dataset.tema; $('#txtPreguntas').value = ''; pintarPreguntas();
    });
  }

  function avisoDatos(soloLeer) {
    return new Promise((resolver) => {
      const m = $('#avisoDatos'), chk = $('#chkDatos'), ok = $('#btnAceptarDatos'), no = $('#btnRechazarDatos');
      $('#avisoDatosCheck').hidden = soloLeer;
      chk.checked = false;
      ok.disabled = !soloLeer;
      ok.textContent = soloLeer ? 'Cerrar' : 'Aceptar y continuar';
      no.hidden = soloLeer;
      m.hidden = false;
      (soloLeer ? ok : chk).focus();
      const cerrar = (v) => { m.hidden = true; chk.onchange = ok.onclick = no.onclick = null; resolver(v); };
      chk.onchange = () => { ok.disabled = !chk.checked; };
      ok.onclick = () => cerrar(true);
      no.onclick = () => cerrar(false);
    });
  }

  // Primer ingreso: la clave genérica se cambia por una personal antes de entrar
  function cambioClaveObligatorio() {
    return new Promise((resolver) => {
      const m = $('#cambioClave'), c1 = $('#claveNueva'), c2 = $('#claveNueva2'), err = $('#cambioClaveError');
      const ok = $('#btnGuardarClave'), no = $('#btnSalirClave');
      c1.value = c2.value = ''; err.textContent = ''; m.hidden = false; c1.focus();
      const cerrar = (v) => { m.hidden = true; ok.onclick = no.onclick = null; resolver(v); };
      no.onclick = () => cerrar(false);
      ok.onclick = async () => {
        err.textContent = '';
        if (c1.value.length < 8) { err.textContent = 'La clave debe tener al menos 8 caracteres.'; return; }
        if (c1.value !== c2.value) { err.textContent = 'Las dos claves no coinciden.'; return; }
        ok.disabled = true;
        try { await api.cambiarClave(c1.value); cerrar(true); }
        catch (e) { err.textContent = /same|different|igual/i.test(e.message) ? 'La clave nueva debe ser distinta a la genérica.' : e.message; }
        ok.disabled = false;
      };
    });
  }

  function mostrarAliados() {
    const lista = C.LOGOS_ALIADOS || [];
    const el = $('#aliados');
    if (!el || !lista.length) return;
    el.innerHTML = '<span>Con el apoyo de</span>' + lista.map((a) =>
      `<img src="${esc(a.archivo)}" alt="${esc(a.nombre || '')}" title="${esc(a.nombre || '')}">`).join('');
    el.hidden = false;
  }

  // ======================================================================
  //  INGRESO
  // ======================================================================
  function aplicarLogo() {
    $$('[data-logo]').forEach((el) => {
      if (C.LOGO) el.style.backgroundImage = `url("${C.LOGO}")`;
      else el.classList.add('generico');
    });
  }

  async function arrancar(user) {
    const perfil = await api.perfil(user.id);
    if (!perfil || !perfil.activo) {
      await api.salir();
      throw new Error('Su usuario no está habilitado en el SIP. Pida al administrador que lo registre.');
    }
    if (!perfil.acepto_datos_en) {
      if (!(await avisoDatos(false))) { await api.salir(); location.reload(); return; }
      perfil.acepto_datos_en = await api.aceptarDatos().catch(() => new Date().toISOString());
    }
    if (perfil.debe_cambiar_clave && !api.demo) {
      if (!(await cambioClaveObligatorio())) { await api.salir(); location.reload(); return; }
      perfil.debe_cambiar_clave = false;
    }
    S.user = user; S.perfil = perfil;
    $('#usuarioNombre').textContent = perfil.nombre || user.email;
    $('#usuarioRol').textContent = ({ tecnico: 'Técnico', coordinador: 'Coordinador', admin: 'Administrador', consulta: 'Consulta' }[perfil.rol] || perfil.rol)
      + (perfil.rol === 'consulta' && perfil.seguimiento ? ' · seguimiento' : '');
    marcarConsulta();
    $('#etiquetaDemo').hidden = !api.demo;
    S.cat = await api.catalogos();
    S.cat.tiposElemento = S.cat.tiposElemento || [];
    // Finca soñada y plan de acción: solo si la base ya tiene la migración 22 (PPS)
    S.pps = api.catalogosPPS ? await api.catalogosPPS().catch(() => null) : null;
    if (api.usarCatalogos) api.usarCatalogos(S.cat, S.pps);
    logoIncrustado();   // se precarga para la ficha predial
    $('#ingreso').hidden = true;
    $('#app').hidden = false;
    map.invalidateSize();
    // Departamento del usuario en la cabecera, vista inicial y capas de referencia
    const dpto = perfil.cod_dpto && S.cat.departamentos.find((d) => d.cod_dpto === perfil.cod_dpto);
    if (dpto) $('#usuarioRol').textContent += ' · ' + dpto.nombre;
    const vista = perfil.cod_dpto && C.VISTA_DEPARTAMENTO && C.VISTA_DEPARTAMENTO[perfil.cod_dpto];
    if (vista) map.setView(vista.centro, vista.zoom);
    agregarLimites();
    // Técnico sin municipios asignados: no verá predios hasta que el administrador se los asigne
    if (perfil.rol === 'tecnico' && api.misMunicipios) {
      const mios = await api.misMunicipios().catch(() => null);
      if (mios && !mios.length) {
        aviso('Aún no tiene municipios asignados, por eso no ve predios. Pida al administrador que le asigne sus municipios.', 'alerta');
      }
    }
    await cargarMapaGeneral(true);
    if (!navigator.onLine || api.sinSenal) {
      $('#chipSinRed').hidden = false;
      aviso('Sin señal: está viendo lo guardado en este teléfono. Puede dibujar y guardar; los cambios se envían solos cuando vuelva la señal.', 'alerta');
    }
    contarErroresKobo();
    contarPruebasKobo();
    contarCorrecciones();
    cargarMetaPlanchas();
    await volverAlUltimo();
    iniciarCola();
  }

  function mostrarIngreso() {
    $('#app').hidden = true;
    $('#ingreso').hidden = false;
    $('#ingresoDemo').hidden = !api.demo;
    $('#ingClave').required = !api.demo;
    if (api.demo && !$('#ingCorreo').value) $('#ingCorreo').value = 'demo@biocomerciosostenible.org';
  }

  // ======================================================================
  //  EVENTOS
  // ======================================================================
  function eventos() {
    $('#formIngreso').addEventListener('submit', async (e) => {
      e.preventDefault();
      const err = $('#ingresoError');
      err.textContent = '';
      const btn = e.submitter || $('#formIngreso button');
      btn.disabled = true;
      try {
        const user = await api.ingresar($('#ingCorreo').value.trim(), $('#ingClave').value);
        await arrancar(user);
      } catch (ex) { err.textContent = ex.message; }
      btn.disabled = false;
    });

    $('#btnSalir').addEventListener('click', async () => {
      const n = Q.estado.total;
      if (n && !confirm(`Tiene ${n} ${n === 1 ? 'cambio' : 'cambios'} sin enviar a Sigpredial. Quedan guardados en este ` +
        'teléfono y se enviarán cuando vuelva a entrar con su usuario y haya señal.\n\n¿Cerrar sesión de todas formas?')) return;
      await api.salir();
      location.reload();
    });
    $('#btnPanel').addEventListener('click', alternarPanel);

    $('#formBuscar').addEventListener('submit', (e) => { e.preventDefault(); buscar($('#txtBuscar').value); });
    $('#btnPendientes').addEventListener('click', listarPendientes);
    document.addEventListener('change', (e) => { if (e.target.id === 'selMpioDelim') elegirMpioDelim(e.target.value); });
    document.addEventListener('change', (e) => {
      if (e.target.id === 'selTecnico') { S.tecSel = e.target.value; listarPorTecnico(); }
      if (e.target.id === 'selEstTec') { S.estTec = e.target.value; listarPorTecnico(); }
      if (e.target.id === 'selSaltoRev' && S.revision) {
        const x = S.revision.ids[+e.target.value];
        if (!x) return;
        if (S.predio) S.tabRevision = S.tab;
        navegar(() => abrirProductor(x.productor_id, x.id));
      }
    });
    $('#btnPorTecnico') && $('#btnPorTecnico').addEventListener('click', listarPorTecnico);
    $('#btnDelimitados').addEventListener('click', listarDelimitados);
    $('#btnRecientes').addEventListener('click', listarRecientes);
    $('#btnPorCorregir').addEventListener('click', () => listarPorCorregir());
    $('#btnTablero').addEventListener('click', () => ($('#tablero').hidden ? abrirTablero() : cerrarTablero()));
    $('#btnAlertas').addEventListener('click', () => ($('#alertasDatos').hidden ? abrirAlertas() : cerrarAlertas()));
    $('#btnExcel').addEventListener('click', (e) => descargarExcel(e.currentTarget));
    $('#btnPlanchas').addEventListener('click', (e) => prepararCampo(e.currentTarget));
    iniciarCampo();
    $('#btnSubirPlanchas').addEventListener('click', () => $('#archivoPlanchas').click());
    $('#archivoPlancha').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = '';
      if (f) await planchaDesdeArchivo(f);
    });
    $('#archivoPlanchas').addEventListener('change', async (e) => {
      const fs = Array.from(e.target.files || []); e.target.value = '';
      if (fs.length) await subirPlanchas(fs, $('#btnSubirPlanchas'));
    });
    $('#lnkDatos').addEventListener('click', () => avisoDatos(true));
    iniciarPreguntas();
    eventosTablero();
    eventosAlertas();
    $('#btnErroresKobo').addEventListener('click', listarErroresKobo);
    $('#btnCorrecciones').addEventListener('click', async () => { await contarCorrecciones(); listarCorrecciones(); });
    $('#btnPruebasKobo').addEventListener('click', async () => { await contarPruebasKobo(); listarPruebasKobo(false); });

    $('#archivoLocal').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) await cargarArchivos(files);
    });

    $('#btnNuevoProductor').addEventListener('click', () => esAdmin() ? nuevoProductor() : avisoSoloKobo('productores'));
    const nuevoProductor = () => navegar(() => {
      S.productor = { cod_dpto: (S.perfil && S.perfil.cod_dpto) || C.DEPARTAMENTO_INICIAL || '' };
      S.predios = []; S.predio = null; S.lotes = []; S.lote = null;
      S.elementos = { lineas: [], puntos: [], areas: [] }; S.elemento = null; limpiarPPS();
      S.tab = 'productor'; S.editando = 'productor';
      $('#resultados').innerHTML = '';
      render(); dibujarSeleccion(false);
      const f = $('#f_productor_tipo_doc'); if (f) f.focus();
    });

    // Panel de capas cargadas
    document.addEventListener('change', (e) => {
      const i = e.target.dataset && e.target.dataset.refVer;
      if (i === undefined) return;
      const r = S.refs[+i];
      r.visible = e.target.checked;
      if (r.visible) r.capa.addTo(capaRefs); else capaRefs.removeLayer(r.capa);
    });

    document.addEventListener('click', (e) => {
      const md = e.target.closest('[data-mas-datos]');
      if (md) {
        const f = md.previousElementSibling;
        f.classList.toggle('ver-todo');
        md.textContent = f.classList.contains('ver-todo') ? 'Menos datos ▴' : 'Más datos ▾';
        return;
      }
      const r = e.target.closest('[data-ref-zoom],[data-ref-quitar]');
      if (r) {
        if (r.dataset.refZoom !== undefined) {
          const b = S.refs[+r.dataset.refZoom].capa.getBounds();
          if (b.isValid()) map.fitBounds(b, { padding: [30, 30], maxZoom: 18 });
        } else {
          const i = +r.dataset.refQuitar;
          capaRefs.removeLayer(S.refs[i].capa);
          map.closePopup();
          S.refs[i] = null;
          renderRefs();
        }
        return;
      }
      if (e.target.closest('[data-rev-lista]')) return S.revision && S.revision.origen === 'tecnico' ? listarPorTecnico() : listarDelimitados();
      const t = e.target.closest('[data-accion],[data-productor],[data-predio],[data-lote],[data-elemento],[data-plan],[data-ir],[data-tab]');
      if (!t || t.disabled) return;
      // Un predio abierto desde otra lista termina la revisión de delimitados
      if (t.dataset.predioAbrir && !('revision' in t.dataset)) S.revision = null;
      // Al pasar de un predio a otro en la revisión se conserva la pestaña en la que estaba
      if (t.dataset.predioAbrir && 'revision' in t.dataset && S.predio) S.tabRevision = S.tab;
      if (t.dataset.accion) return accion(t);
      if (t.dataset.productor) {
        // Modo campo: al elegir un predio de la lista se cierra el menú (aunque sea el mismo que ya estaba abierto)
        if (t.dataset.predioAbrir) document.body.classList.remove('menu-abierto');
        return navegar(() => abrirProductor(t.dataset.productor, t.dataset.predioAbrir));
      }
      if (t.dataset.predio) return navegar(() => abrirPredio(t.dataset.predio));
      if (t.dataset.lote) return navegar(() => abrirLote(t.dataset.lote));
      if (t.dataset.plan) {
        return navegar(() => { S.accion = S.plan.find((x) => x.id === t.dataset.plan) || null; S.tab = 'plan'; render(); dibujarSeleccion(false); });
      }
      if (t.dataset.elemento) {
        const [g, id] = t.dataset.elemento.split(':');
        return navegar(() => abrirElemento(g, id));
      }
      if (t.dataset.ir === 'productor') return navegar(() => { S.tab = 'productor'; render(); });
      if (t.dataset.tab) {
        return navegar(() => {
          S.tab = t.dataset.tab;
          if (S.tab === 'predio' && !S.predio && S.predios.length === 1) return abrirPredio(S.predios[0].id);
          if (S.tab === 'plan' && S.predio && S.predio.id) return cargarZonificacion(S.predio.id).then(render);
          if (S.tab === 'finca' && S.pps && S.predio && S.predio.id) return Promise.all([cargarPosibilidades(S.predio.id), cargarZARP(S.predio.id)]).then(render);
          render();
        });
      }
    });

    // Aviso del navegador al cerrar o recargar la página con trabajo sin guardar
    window.addEventListener('beforeunload', (e) => {
      const dibujando = S.modoGeom && S.modoGeom.tipo !== 'medir';
      if (S.editando || S.geomLoteNueva || S.geomElementoNueva || dibujando) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (S.modoGeom && S.modoGeom.tipo === 'medir') terminarMedida();
      else if ($('.cuerpo').classList.contains('mapa-completo')) alternarMapaCompleto();
    });
  }

  // ======================================================================
  //  INICIO
  // ======================================================================
  async function iniciar() {
    // Guarda la aplicación en el equipo para que abra sin señal (sw.js)
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !api.demo) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    aplicarLogo();
    mostrarAliados();
    $('#versionApp').textContent = VERSION;
    definirSRC();
    iniciarMapa();
    iniciarDiseno();
    eventos();
    if (api.sinConexion) {
      // La base está configurada pero no cargó la conexión: no se deja entrar
      mostrarIngreso();
      $('#ingresoError').textContent = 'No se pudo conectar con la base de datos de Sigpredial. ' +
        'Revise la conexión a internet y recargue la página. Sin conexión no se puede registrar información.';
      $$('#formIngreso input, #formIngreso button').forEach((el) => { el.disabled = true; });
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-primario btn-bloque'; b.textContent = 'Reintentar';
      b.addEventListener('click', () => location.reload());
      $('#formIngreso').appendChild(b);
      return;
    }
    try {
      const user = await api.sesion();
      if (user) { await arrancar(user); return; }
    } catch (e) { $('#ingresoError').textContent = e.message; }
    mostrarIngreso();
  }

  iniciar();
})();
