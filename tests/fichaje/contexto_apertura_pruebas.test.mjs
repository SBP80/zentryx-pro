// PostgreSQL efímero. Preparar con los fixtures de pausas, cierre y apertura, en ese orden.
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {after, before, test} from "node:test";
import pg from "pg";
import {crearAcreditadorAusencias, crearRegistroAcreditacionesAusencias, firmarAcreditacionAusencias}
  from "../../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs";
import {crearAperturaCandidata} from "../../server/fichaje/apertura_transaccional_candidato_v1001.mjs";
import {crearLectorCoberturaCanonica} from "../../server/fichaje/cobertura_apertura_canonica_v1001.mjs";
import {crearLectorContextoApertura} from "../../server/fichaje/contexto_apertura_pruebas_v1001.mjs";
import {planificarApertura} from "../../server/fichaje/plan_apertura_candidato_v1001.mjs";

const url = new URL(process.env.ZX_TEST_DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/zx_contexto_test");
const db = new pg.Client({connectionString: url.href});
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fecha = "2026-12-04";
const hora = h => `${fecha}T${h}:00.000Z`;
const ahora = hora("11:01");
const uid = id(81);
const otraCuenta = id(82);
const empresa = "allcalor-pruebas";
const identidad = {usuario_id: uid, empresa_id: empresa, propietario: id(71), sesion_id: id(91),
  sesion_vigente: true, fichaje_autorizado: true, entorno: "pruebas"};
const peticion = {jornada_id: id(1), operacion_id: id(2), fecha: hora("11:00"), confirmar_continuacion: false};
const laboral = {anio: 2026, lunes: 480, martes: 480, miercoles: 480, jueves: 480, viernes: 480,
  sabado: 0, domingo: 0, convenios: [], convenio_verificado: true, fuente_festivos: "oficial_verificada",
  convenio_vigencia_desde: "2026-01-01", convenio_vigencia_hasta: "2026-12-31", vacaciones: 22,
  asuntos_horas: 8, precio_extra: 15, precio_extra_nocturna: 20, precio_extra_festiva: 25,
  pais: "España", comunidad: "Madrid", provincia: "Madrid", localidad: "Fixture", convenio: "Fixture"};
const meta = {inicializado: true, hereda_jornada: true, hereda_convenio: true,
  hereda_vacaciones: true, hereda_asuntos: true, hereda_calendario: true};
const control = {user_id: uid, margen_entrada: 0, margen_salida: 5, descanso_max: 15,
  comida_max: 60, jornada_max_horas: 12};
const cobertura = {usuario_id: uid, empresa_id: empresa, fecha, calendario_completo: true,
  ausencias_completas: true, ausencias: [], controles: [control]};

// Solo se fija la hora obtenida de PostgreSQL. Las demás expresiones, consultas y roles son reales.
const conexion = {async query(sql, params) {
  const result = await db.query(sql, params);
  if (result.rows[0]?.ahora instanceof Date) result.rows[0].ahora = new Date(ahora);
  return result;
}};
const lector = (fuente = cobertura) => crearLectorContextoApertura({leerCoberturaLaboral: async (cliente, alcance) => {
  assert.equal(cliente, conexion);
  assert.deepEqual(alcance, {usuario_id: uid, empresa_id: empresa, fecha});
  return fuente;
}});
const leer = (fuente, solicitud = peticion) => lector(fuente)(conexion, {identidad, peticion: solicitud});
const insertarHorario = uid => db.query(`INSERT INTO public.horarios_usuario
  (usuario_id, activo, anio, hora_entrada, hora_salida, descanso_min, precio_extra_nocturna, precio_extra, laboral_meta) VALUES ($1, true, 2026, '08:00', '17:00', 0, NULL, 0, $2)`, [uid, meta]);
const insertarFestivo = (empresaId, ambito, localidad = "", extra = true) => db.query(`INSERT INTO public.festivos
  (empresa_id, fecha, pais, comunidad, provincia, localidad, ambito, tipo, origen, computa_extra) VALUES ($1, $2, 'España', '', '', $3, $4, $4, 'manual', $5)`, [empresaId, fecha, localidad, ambito, extra]);
const insertarCerrada = async (usuario, empresaId, operacion, snapshot) => {
  const datos = {...snapshot, usuario_id: usuario, empresa_id: empresaId, estado: "cerrada", fecha,
    entrada: hora("07:00"), salida: hora("09:00"), operacion_id: operacion, config_origen: "snapshot_jornada_v1",
    segundos_objetivo: 28800, segundos_trabajados: 7200, minutos_justificados: 0, es_festivo: false};
  const campos = Object.keys(datos);
  const {rows: [jornada]} = await db.query(`INSERT INTO public.jornadas (${campos.join(", ")})
    VALUES (${campos.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`, Object.values(datos));
  await db.query(`INSERT INTO public.fichajes (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id)
    VALUES ($1, $2, $3, 'entrada', $4, $4, $6), ($1, $2, $3, 'salida', $5, $5, $7)`,
  [usuario, empresaId, jornada.id, datos.entrada, datos.salida, id(10), id(11)]);
};

before(async () => {
  await db.connect();
  await db.query("BEGIN");
  await db.query(`CREATE TABLE public.config_empresa (empresa_id text, laboral jsonb);
    CREATE TABLE public.horarios_usuario (usuario_id text, activo boolean, anio int, hora_entrada time,
      hora_salida time, descanso_min int, precio_extra_nocturna numeric, precio_extra numeric, laboral_meta jsonb);
    CREATE TABLE public.festivos (empresa_id text, fecha date, pais text, comunidad text, provincia text,
      localidad text, ambito text, tipo text, origen text, computa_extra boolean);`);
  await db.query("INSERT INTO public.config_empresa VALUES ($1, $2)", [empresa, laboral]);
  await insertarHorario(uid);
  await insertarHorario(otraCuenta);
  await db.query("COMMIT");
  await db.query(await sql("./fixture_cobertura_apertura_v1.sql"));
  await instalarDiagnostico(fecha);
  await db.query(`REVOKE ALL ON FUNCTION zx_rls_privado.estado_avisos_pruebas_v1() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION zx_rls_privado.estado_avisos_pruebas_v1() TO zx_fixture_instalador WITH GRANT OPTION;
    ALTER ROLE zx_fichaje_apertura_prueba RENAME TO zx_fixture_apertura_suspendida`);
  try {
    await prepararInstalacion();
  } finally {
    await db.query("ALTER ROLE zx_fixture_apertura_suspendida RENAME TO zx_fichaje_apertura_prueba");
  }
});
after(async () => db.end());

function enTransaccion(nombre, fn, aislamiento = "SERIALIZABLE") {
  test(nombre, async () => {
    await db.query(`BEGIN ISOLATION LEVEL ${aislamiento}`);
    try {
      await fn();
    } finally {
      await db.query("ROLLBACK");
    }
  });
}

const noVerificadas = {codigo: "ZX_CONDICIONES_NO_VERIFICADAS"};
const historialNoVerificado = {codigo: "ZX_HISTORIAL_NO_VERIFICADO"};
const sql = ruta => readFile(new URL(ruta, import.meta.url), "utf8");
async function instalarDiagnostico(dia) {
  // Reutilizar el diagnóstico instalado V3, fijando únicamente su reloj en la base efímera.
  const definicion = await sql("../../sql/pruebas/SQL_ESTADO_AVISOS_AUSENCIAS_V3.sql");
  await db.query(definicion.replaceAll("clock_timestamp()", `timestamptz '${dia}T11:01:00Z'`));
}
const calendarioInvalido = {codigo: "ZX_CALENDARIO_INVALIDO"};
const propuesta = () => sql("../../sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql");
const retirada = () => sql("../../sql/pendientes/SQL_RETIRAR_COBERTURA_APERTURA_PRUEBAS_V1.sql");
const preflight = () => sql("../../sql/pendientes/SQL_PREFLIGHT_COBERTURA_APERTURA_PRUEBAS_V1.sql");
const rolLector = "zx_fichaje_cobertura_lector";
const rolPropietario = "zx_fichaje_cobertura_propietario";
const funcionCobertura = "zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)";

async function verificarRolesAusentes() {
  const {rows: [inicio]} = await db.query(`SELECT to_regrole('zx_fichaje_apertura_prueba') AS apertura,
    to_regrole($1) AS lector, to_regrole($2) AS propietario`, [rolLector, rolPropietario]);
  assert.deepEqual(inicio, {apertura: null, lector: null, propietario: null});
}

async function verificarCatalogoInicial() {
  await verificarRolesAusentes();
  const {rows: [inicio]} = await db.query(`SELECT to_regclass('public.control_fichajes_config') AS control,
    to_regclass('public.solicitudes_laborales') AS solicitudes, to_regnamespace('zx_fichaje_cobertura_pruebas') AS esquema`);
  assert.deepEqual(inicio, {control: null, solicitudes: null, esquema: null});
}

async function prepararInstalacion() {
  const ddl = (await propuesta()).replace("BEGIN;", "BEGIN;\nSET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';");
  await verificarCatalogoInicial();
  try {
    const inventario = (await db.query(await preflight())).flatMap(resultado => resultado.rows);
    assert.equal(inventario.find(fila => fila.relacion === "public.control_fichajes_config")?.existe, false);
    assert.equal(inventario.find(fila => fila.relacion === "public.solicitudes_laborales")?.existe, false);
    for (const [cambio, error] of [
      ["CREATE TABLE public.solicitudes_laborales (id uuid PRIMARY KEY)", /instalación parcial/],
      ["ALTER DEFAULT PRIVILEGES FOR ROLE zx_fixture_instalador GRANT SELECT ON TABLES TO zx_fichaje_escritura_prueba",
        /permisos por defecto en tablas nuevas/],
      ["GRANT SELECT ON public.usuarios TO PUBLIC", /acceso directo o privilegios generales/],
      ["GRANT CREATE ON SCHEMA extensions TO PUBLIC", /permisos de cobertura inesperados/],
      ["ALTER DEFAULT PRIVILEGES FOR ROLE zx_fixture_instalador GRANT EXECUTE ON FUNCTIONS TO zx_fichaje_escritura_prueba",
        /permisos de cobertura inesperados/],
      ["REVOKE GRANT OPTION FOR EXECUTE ON FUNCTION zx_rls_privado.estado_avisos_pruebas_v1() FROM zx_fixture_instalador",
        /permisos de cobertura inesperados/]
    ]) {
      await db.query(`BEGIN; ${cambio}; SET LOCAL ROLE zx_fixture_instalador`);
      try {
        await assert.rejects(db.query(ddl), {message: error});
      } finally {
        await db.query("ROLLBACK");
      }
      await verificarCatalogoInicial();
    }
    const crearEsquema = "CREATE SCHEMA zx_fichaje_cobertura_pruebas;";
    await db.query("SET ROLE zx_fixture_instalador");
    // En el ensayo, el instalador puede conceder USAGE al rol recién creado antes de la guardia final.
    for (const rol of [rolLector, rolPropietario]) {
      const conUso = ddl.replace(crearEsquema, `${crearEsquema}\nGRANT USAGE ON SCHEMA extensions TO ${rol};`);
      assert.notEqual(conUso, ddl);
      await assert.rejects(db.query(conUso), {message: /acceso directo o privilegios generales/});
      await db.query("ROLLBACK");
      await verificarCatalogoInicial();
    }
    await db.query(ddl);
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.query("RESET ROLE");
  }
}

enTransaccion("alimentación del plan con horario y tarifas propios, sin escritura", async () => {
  const contexto = await leer();
  const plan = planificarApertura({identidad, peticion, ...contexto});
  assert.equal(plan.jornada.segundos_objetivo, 28800);
  assert.equal(plan.jornada.config_precio_extra, 0);
  assert.equal(plan.jornada.config_precio_extra_nocturna, 20);
  assert.equal(plan.escritura_permitida, false);
  const {rows: [recuento]} = await db.query(`SELECT (SELECT count(*)::int FROM public.jornadas) AS jornadas,
    (SELECT count(*)::int FROM public.fichajes) AS fichajes`);
  assert.deepEqual(recuento, {jornadas: 0, fichajes: 0});
}, "SERIALIZABLE READ ONLY");

enTransaccion("fuente ausente, datos parciales, permisos aprobados o control ambiguo bloquean", async () => {
  await assert.rejects(crearLectorContextoApertura()(conexion, {identidad, peticion}), noVerificadas);
  for (const fuente of [null, {...cobertura, calendario_completo: false}, {...cobertura, ausencias_completas: false},
    {...cobertura, ausencias: [{tipo: "permiso"}]}, {...cobertura, controles: []},
    {...cobertura, controles: [control, control]}, {...cobertura, usuario_id: otraCuenta},
    {...cobertura, controles: [{...control, user_id: otraCuenta}]}]) {
    await assert.rejects(leer(fuente), noVerificadas);
  }
});

enTransaccion("empresa u horario ausentes o ambiguos y cuenta no autorizada bloquean", async () => {
  for (const nuevaIdentidad of [{...identidad, entorno: "produccion"}, {...identidad, fichaje_autorizado: false}]) {
    await assert.rejects(lector()(conexion, {identidad: nuevaIdentidad, peticion}), {codigo: "ZX_SESION_INVALIDA"});
  }
  await insertarHorario(uid);
  await assert.rejects(leer(), noVerificadas);
  await db.query("DELETE FROM public.horarios_usuario WHERE usuario_id = $1", [uid]);
  await assert.rejects(leer(), noVerificadas);
  await insertarHorario(uid);
  await db.query("INSERT INTO public.config_empresa SELECT * FROM public.config_empresa WHERE empresa_id = $1", [empresa]);
  await assert.rejects(leer(), noVerificadas);
  await db.query("DELETE FROM public.config_empresa WHERE empresa_id = $1", [empresa]);
  await assert.rejects(leer(), noVerificadas);
});

enTransaccion("solo aplica festivos de la empresa y geografía, con prioridad y objetivo cero", async () => {
  await insertarFestivo("otra-empresa", "empresa");
  await insertarFestivo(null, "EMPRESA");
  await insertarFestivo(empresa, "local", "Otra localidad");
  assert.equal((await leer()).condiciones.tipo_festivo, null);
  await insertarFestivo(null, "nacional");
  await insertarFestivo(empresa, "local", "Fixture");
  const contexto = await leer();
  assert.equal(contexto.condiciones.tipo_festivo, "local");
  assert.equal(planificarApertura({identidad, peticion, ...contexto}).jornada.segundos_objetivo, 0);
  await insertarFestivo(empresa, "local", "Fixture", false);
  await assert.rejects(leer(), calendarioInvalido);
});

enTransaccion("historial propio cotejado y conflicto de operación; continuidad con objetivo restante", async () => {
  const {condiciones: {snapshot}} = await leer();
  await insertarCerrada(uid, empresa, id(9), snapshot);
  await db.query(`INSERT INTO public.jornadas (usuario_id, empresa_id, estado, fecha, entrada, operacion_id)
    VALUES ($1, $2, 'abierta', $3, $4, $5), ($6, 'otra-empresa', 'abierta', $3, $4, $7)`,
  [otraCuenta, empresa, fecha, hora("08:00"), id(40), uid, id(41)]);
  const contexto = await leer();
  assert.equal(contexto.historial.jornadas_abiertas, 0);
  assert.equal(contexto.historial.cerradas.length, 1);
  assert.equal(contexto.historial.cerradas[0].salida, hora("09:00"));
  assert.throws(() => planificarApertura({identidad, peticion, ...contexto}), {codigo: "ZX_CONTINUACION_REQUIERE_CONFIRMACION"});
  const continuacion = {...peticion, confirmar_continuacion: true};
  assert.equal(planificarApertura({identidad, peticion: continuacion, ...contexto}).jornada.segundos_objetivo, 21600);
  assert.equal((await leer(cobertura, {...peticion, operacion_id: id(10)})).historial.conflicto_operacion, true);
  await db.query(`INSERT INTO public.jornadas (usuario_id, empresa_id, estado, fecha, entrada, operacion_id)
    VALUES ($1, $2, 'abierta', '2026-12-03', '2026-12-03T08:00:00Z', $3)`, [uid, empresa, id(42)]);
  assert.equal((await leer()).historial.jornadas_abiertas, 1);
  await db.query("DELETE FROM public.fichajes WHERE operacion_id = $1", [id(11)]);
  await assert.rejects(leer(), historialNoVerificado);
  await db.query("UPDATE public.jornadas SET fecha = '2026-12-03' WHERE operacion_id = $1", [id(9)]);
  await assert.rejects(leer(), historialNoVerificado);
});

enTransaccion("el historial distingue precisión no admitida de una hora válida", async () => {
  const {condiciones: {snapshot}} = await leer();
  await insertarCerrada(uid, empresa, id(9), snapshot);
  await db.query("UPDATE public.jornadas SET salida = salida + interval '1 microsecond' WHERE operacion_id = $1", [id(9)]);
  await db.query("UPDATE public.fichajes SET created_at = created_at + interval '1 microsecond' WHERE operacion_id = $1", [id(11)]);
  await assert.rejects(leer(), historialNoVerificado);
});

enTransaccion("una política que puede ocultar datos impide verificar el historial", async () => {
  await db.query("SET LOCAL ROLE zx_fichaje_apertura_prueba");
  await assert.rejects(leer(), historialNoVerificado);
});

enTransaccion("una lectura denegada por PostgreSQL nunca se interpreta como resultado vacío", async () => {
  await db.query(`ALTER TABLE public.jornadas DISABLE ROW LEVEL SECURITY;
    ALTER TABLE public.fichajes DISABLE ROW LEVEL SECURITY;
    SET LOCAL ROLE zx_fichaje_apertura_prueba`);
  await assert.rejects(leer(), {code: "42501"});
});

enTransaccion("el calendario comparte la instantánea serializable de las condiciones", async () => {
  const otraConexion = new pg.Client({connectionString: url.href});
  await otraConexion.connect();
  try {
    const leerConCambioConcurrente = crearLectorContextoApertura({leerCoberturaLaboral: async () => {
      await otraConexion.query(`INSERT INTO public.festivos (empresa_id, fecha, ambito, computa_extra)
        VALUES ($1, $2, 'nacional', true)`, [empresa, fecha]);
      return cobertura;
    }});
    const contexto = await leerConCambioConcurrente(conexion, {identidad, peticion});
    assert.equal(contexto.condiciones.festivo, false);
    const {rows: [fila]} = await otraConexion.query("SELECT count(*)::int AS n FROM public.festivos");
    assert.equal(fila.n, 1);
  } finally {
    await otraConexion.query("DELETE FROM public.festivos WHERE empresa_id = $1 AND fecha = $2", [empresa, fecha]);
    await otraConexion.end();
  }
}, "SERIALIZABLE READ ONLY");

enTransaccion("rechaza lecturas sin el aislamiento de la apertura", async () => {
  await assert.rejects(leer(), noVerificadas);
}, "READ COMMITTED");


test("la apertura existente revierte con la fuente real pendiente", async () => {
  const abrir = crearAperturaCandidata({
    verificar: async () => ({sub: identidad.propietario, session_id: identidad.sesion_id,
      role: "authenticated", is_anonymous: false}),
    conectar: async () => {
      const cliente = new pg.Client({connectionString: url.href});
      await cliente.connect();
      await cliente.query("SET ROLE zx_fichaje_apertura_prueba");
      await cliente.query("SELECT set_config('zx_fixture.sesion', $1, false)", [identidad.sesion_id]);
      return cliente;
    },
    leerContexto: crearLectorContextoApertura(),
    habilitar: true
  });
  const respuesta = await abrir({token: "fixture", body: peticion});
  assert.equal(respuesta.status, 409);
  assert.equal(respuesta.body.codigo, noVerificadas.codigo);
  const {rows: [fila]} = await db.query(`SELECT (SELECT count(*)::int FROM public.jornadas) AS jornadas,
    (SELECT count(*)::int FROM public.fichajes) AS fichajes`);
  assert.deepEqual(fila, {jornadas: 0, fichajes: 0});
});

const datosControl = [true, "07:15", "16:30", 0, 9, 18, 45, 11.5];
const insertarControl = (usuario = uid, valores = datosControl) => db.query(
  "INSERT INTO public.control_fichajes_config (usuario_id, activo, hora_entrada, hora_salida, margen_entrada_min, margen_salida_min, max_descanso_min, max_comida_min, max_jornada_horas) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [usuario, ...valores]);
const solicitud = (estado, desde, hasta, inicio = null, fin = null, usuario = uid, tipo = "permiso_retribuido") => db.query(
  "INSERT INTO public.solicitudes_laborales (usuario_id, estado, tipo, fecha_inicio, fecha_fin, hora_inicio, hora_fin) VALUES ($1,$2,$3,$4,$5,$6,$7)", [usuario, estado, tipo, desde, hasta, inicio, fin]);
const acreditarDia = async (_, alcance) => ({...alcance, ausencias_completas: true});
const leerCanonico = (solicitudApertura = peticion, acreditarAusencias = acreditarDia) => crearLectorContextoApertura({
  leerCoberturaLaboral: crearLectorCoberturaCanonica({acreditarAusencias})
})(conexion, {identidad, peticion: solicitudApertura});
const leerPrivado = async (dia = fecha) => (await db.query(
  "SELECT zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1($1::date) AS lectura", [dia])).rows[0].lectura;

async function autenticar(cuenta = identidad) {
  await db.query(`SELECT set_config('zx_fixture.sesion', $1, true), set_config('request.jwt.claims', $2, true)`,
    [cuenta.sesion_id, JSON.stringify({sub: cuenta.propietario, session_id: cuenta.sesion_id,
      role: "authenticated", is_anonymous: false})]);
}

async function prepararCanonico() {
  await autenticar();
  await db.query(`UPDATE public.config_empresa SET laboral = jsonb_set(laboral, '{localidad}', '"Alcalá de Henares"')
    WHERE empresa_id = $1`, [empresa]);
  await db.query(`UPDATE public.horarios_usuario SET pais = 'España', comunidad = 'Madrid', provincia = 'Madrid',
    localidad = 'Alcalá de Henares' WHERE usuario_id = $1`, [uid]);
  // Festivos públicos y sin datos personales. Fila independiente por fecha y ámbito en el fixture.
  await db.query(`INSERT INTO public.festivos (empresa_id, fecha, pais, comunidad, provincia, localidad,
    ambito, tipo, origen, computa_extra, anio, verificado, fuente_url)
    SELECT $1, f.fecha::date, 'España', CASE WHEN f.ambito = 'nacional' THEN '' ELSE 'Madrid' END,
      CASE WHEN f.ambito = 'local' THEN 'Madrid' ELSE '' END,
      CASE WHEN f.ambito = 'local' THEN 'Alcalá de Henares' ELSE '' END,
      f.ambito, f.ambito, 'oficial', true, 2026, true, 'https://fixture.invalid/calendario'
    FROM (VALUES ('2026-01-01','nacional'), ('2026-01-06','nacional'), ('2026-04-02','nacional'),
      ('2026-04-03','nacional'), ('2026-05-01','nacional'), ('2026-05-02','autonomico'), ('2026-08-06','local'),
      ('2026-08-15','nacional'), ('2026-10-09','local'), ('2026-10-12','nacional'), ('2026-11-02','nacional'),
      ('2026-12-07','nacional'), ('2026-12-08','nacional'), ('2026-12-25','nacional')) f(fecha, ambito)`, [empresa]);
  await insertarControl();
}

enTransaccion("control canónico: mapeo completo, decimales y exclusión de otras filas", async () => {
  await prepararCanonico();
  await insertarControl(otraCuenta, [false, ...datosControl.slice(1)]);
  await solicitud("aprobada", fecha, fecha, null, null, otraCuenta);
  await solicitud("pendiente", fecha, fecha);
  await solicitud("rechazada", fecha, fecha);
  await solicitud("aprobada", "2026-12-02", "2026-12-03");
  await solicitud("aprobada", "2026-12-05", "2026-12-06");
  const contexto = await leerCanonico();
  const plan = planificarApertura({identidad, peticion, ...contexto});
  const campos = ["hora_entrada", "hora_salida", "margen_entrada", "margen_salida", "descanso_max", "comida_max", "jornada_max_horas"];
  assert.deepEqual(campos.map(campo => plan.jornada[`config_${campo}`]), ["07:15:00", "16:30:00", 0, 9, 18, 45, 11.5]);
  assert.equal(plan.jornada.segundos_objetivo, 28800);
  assert.equal(plan.escritura_permitida, false);
});

enTransaccion("control canónico: duplicado, inactivo o límite ausente bloquean el lector", async () => {
  await prepararCanonico();
  await db.query("SAVEPOINT fixture_duplicado");
  await assert.rejects(insertarControl(), {code: "23505"});
  await db.query("ROLLBACK TO SAVEPOINT fixture_duplicado");
  await db.query("ALTER TABLE public.control_fichajes_config DROP CONSTRAINT control_fichajes_config_usuario_id_key");
  await insertarControl();
  assert.equal((await leerPrivado()).controles.length, 2);
  await assert.rejects(leerCanonico(), noVerificadas);
  await db.query("UPDATE public.control_fichajes_config SET activo = false WHERE usuario_id = $1", [uid]);
  await assert.rejects(leerCanonico(), noVerificadas);
  await db.query("DELETE FROM public.control_fichajes_config WHERE usuario_id = $1", [uid]);
  await insertarControl(uid, [true, "07:15", "16:30", 0, 9, null, 45, 11.5]);
  await assert.rejects(leerCanonico(), noVerificadas);
  await db.query("UPDATE public.control_fichajes_config SET max_descanso_min = 18, max_jornada_horas = 0 WHERE activo IS TRUE");
  await assert.rejects(leerCanonico(), noVerificadas);
});

enTransaccion("registro canónico vacío sin acreditación propia no confirma las ausencias", async () => {
  await prepararCanonico();
  assert.equal((await leerPrivado()).sin_solicitudes_aplicables, true);
  await assert.rejects(leerCanonico(peticion, () => null), noVerificadas);
  await assert.rejects(leerCanonico(peticion, (_, a) => ({...a, usuario_id: otraCuenta, ausencias_completas: true})), noVerificadas);
  await assert.rejects(leerCanonico(peticion, (_, a) => ({...a, fecha: "2026-12-03", ausencias_completas: true})), noVerificadas);
});

enTransaccion("ausencia aprobada de día completo, parcial y en los límites del intervalo bloquea", async () => {
  await prepararCanonico();
  for (const [desde, hasta, inicio, fin] of [
    [fecha, "2026-12-06", null, null], ["2026-12-02", fecha, null, null], [fecha, fecha, "14:00", "15:00"],
    ["2026-12-03", fecha, "22:00", "06:00"]
  ]) {
    await solicitud("aprobada", desde, hasta, inicio, fin);
    const lectura = await leerPrivado();
    assert.equal(lectura.sin_solicitudes_aplicables, false);
    assert.equal(lectura.intervalos_verificados, true);
    assert.equal("solicitudes" in lectura, false);
    await assert.rejects(leerCanonico(), noVerificadas);
    await db.query("DELETE FROM public.solicitudes_laborales WHERE usuario_id = $1", [uid]);
  }
});

enTransaccion("estados desconocidos e intervalos incoherentes no se omiten", async () => {
  await prepararCanonico();
  for (const [estado, desde, hasta, inicio, fin] of [
    ["desconocido", fecha, fecha, null, null], [null, fecha, fecha, null, null],
    ["aprobada", fecha, null, null, null], ["aprobada", fecha, "2026-12-03", null, null],
    ["aprobada", fecha, fecha, "15:00", null], ["aprobada", fecha, fecha, "15:00", "14:00"]
  ]) {
    await solicitud(estado, desde, hasta, inicio, fin);
    assert.equal((await leerPrivado()).intervalos_verificados, false);
    await assert.rejects(leerCanonico(), noVerificadas);
    await db.query("DELETE FROM public.solicitudes_laborales WHERE usuario_id = $1", [uid]);
  }
});

enTransaccion("calendario V3 real: día solicitado, localidad efectiva y 14 fechas completas", async () => {
  await prepararCanonico();
  assert.equal((await leerCanonico()).condiciones.festivo, false);
  assert.equal((await leerPrivado("2026-12-03")).calendario_completo, false);
  const festivo = {...peticion, fecha: "2026-12-07T11:00:00.000Z"};
  await instalarDiagnostico("2026-12-07");
  const contexto = await leerCanonico(festivo);
  assert.equal(contexto.condiciones.tipo_festivo, "nacional");
  assert.equal(contexto.condiciones.objetivo_seg, 0);
  await db.query("DELETE FROM public.festivos WHERE fecha = '2026-12-08'");
  await assert.rejects(leerCanonico(festivo), noVerificadas);
  await instalarDiagnostico(fecha);
  await db.query("UPDATE public.config_empresa SET laboral = jsonb_set(laboral, '{localidad}', '\"Otra\"') WHERE empresa_id = $1", [empresa]);
  await assert.rejects(leerCanonico(), noVerificadas);
});

enTransaccion("el rol de lectura solo puede ejecutar la pasarela de la cuenta autorizada", async () => {
  await prepararCanonico();
  await db.query("SET LOCAL ROLE zx_fichaje_cobertura_lector");
  const lectura = await leerPrivado();
  assert.equal(lectura.usuario_id, uid);
  assert.equal(lectura.controles.length, 1);
  assert.equal(lectura.calendario_completo, true);
  for (const tabla of ["public.control_fichajes_config", "public.solicitudes_laborales"]) {
    const {rows: [permiso]} = await db.query("SELECT has_table_privilege($1, 'SELECT,INSERT,UPDATE,DELETE') AS permitido", [tabla]);
    assert.equal(permiso.permitido, false);
  }
});

enTransaccion("el rol web autenticado no tiene acceso al lector privado", async () => {
  await prepararCanonico();
  await db.query("SET LOCAL ROLE authenticated");
  await assert.rejects(leerPrivado(), {code: "42501"});
});

enTransaccion("la cobertura pertenece a la sesión validada y exige los permisos del diagnóstico", async () => {
  await prepararCanonico();
  await autenticar({...identidad, sesion_id: id(92), propietario: id(72)});
  assert.equal((await leerPrivado()).usuario_id, otraCuenta);
  await assert.rejects(leerCanonico(), noVerificadas);
  await autenticar();
  await db.query("SELECT set_config('zx_fixture.sin_horas_extra', '1', true)");
  await assert.rejects(leerPrivado(), {code: "42501"});
});

enTransaccion("la falta de instalación canónica devuelve condiciones no verificadas", async () => {
  await prepararCanonico();
  await db.query("DROP FUNCTION zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)");
  await assert.rejects(leerCanonico(), noVerificadas);
});

enTransaccion("un festivo del lector que contradice al diagnóstico del día se rechaza", async () => {
  await prepararCanonico();
  // El diagnóstico cubre empresa y NULL. El lector también encuentra filas heredadas con empresa vacía.
  await insertarFestivo("", "nacional");
  assert.equal((await leerPrivado()).festivo, false);
  await assert.rejects(leerCanonico(), calendarioInvalido);
});

enTransaccion("una política posterior capaz de ocultar filas impide la acreditación", async () => {
  await prepararCanonico();
  await db.query(`CREATE POLICY fixture_oculta ON public.solicitudes_laborales
    AS RESTRICTIVE FOR SELECT TO zx_fichaje_cobertura_propietario USING (false)`);
  assert.equal(await leerPrivado(), null);
  await assert.rejects(leerCanonico(), noVerificadas);
  await db.query(`DROP POLICY fixture_oculta ON public.solicitudes_laborales;
    ALTER POLICY zx_cobertura_cuenta_propia ON public.solicitudes_laborales USING (false)`);
  assert.equal(await leerPrivado(), null);
});

test("el preflight es de solo lectura y muestra propietarios, claves y acceso efectivo", async () => {
  await db.query("SET zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz'");
  try {
    const resultados = (await db.query(await preflight())).flatMap(resultado => resultado.rows);
    assert.equal(resultados.find(fila => fila.solo_lectura)?.solo_lectura, "on");
    assert.equal(resultados.find(fila => fila.declaracion_pruebas)?.retos_pruebas, true);
    assert.equal(resultados.find(fila => fila.firma === funcionCobertura)?.propietario, rolPropietario);
    assert.equal(resultados.find(fila => fila.tabla === "public.solicitudes_laborales" && fila.conname)?.definicion, "PRIMARY KEY (id)");
    assert.equal(resultados.find(fila => fila.rol === rolLector && fila.relacion === "public.solicitudes_laborales")?.alguna_columna_select, false);
    assert.equal(resultados.find(fila => fila.rol === rolLector && fila.funcion === funcionCobertura)?.ejecutable, true);
  } finally {
    await db.query("RESET zx_fichaje.proyecto_pruebas");
  }
});

test("la instalación aplica claves, índice y propietario canónicos con permisos mínimos", async () => {
  const {rows: [metadatos]} = await db.query(`SELECT
    (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.control_fichajes_config'::regclass AND contype = 'p') AS control_pk,
    (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.solicitudes_laborales'::regclass AND contype = 'p') AS solicitudes_pk,
    (SELECT relowner::regrole::text FROM pg_class WHERE oid = 'public.solicitudes_laborales'::regclass) AS propietario,
    to_regclass('public.idx_control_fichajes_config_usuario') IS NOT NULL AS mantiene_indice,
    has_table_privilege('authenticated', 'public.solicitudes_laborales', 'SELECT,INSERT,UPDATE,DELETE') AS acceso_web,
    has_column_privilege($1, 'public.solicitudes_laborales', 'nombre', 'SELECT') AS dato_ajeno,
    has_column_privilege($1, 'public.solicitudes_laborales', 'usuario_id', 'SELECT') AS dato_necesario,
    has_schema_privilege($1, 'zx_fichaje_cobertura_pruebas', 'CREATE') AS puede_crear,
    has_function_privilege('zx_fichaje_apertura_prueba', $2, 'EXECUTE') AS apertura_puede_ejecutar`, [rolPropietario, funcionCobertura]);
  assert.deepEqual(metadatos, {control_pk: "PRIMARY KEY (id)", solicitudes_pk: "PRIMARY KEY (id)",
    propietario: "zx_fixture_instalador", mantiene_indice: true, acceso_web: false, dato_ajeno: false,
    dato_necesario: true, puede_crear: false, apertura_puede_ejecutar: false});
});

test("el ACL de las vistas de extensions se conserva y no da acceso efectivo a los roles del piloto", async () => {
  const {rows} = await db.query(`SELECT r.rol, c.relname AS vista,
    has_table_privilege(r.rol, c.oid, 'SELECT') AS select_heredado,
    has_schema_privilege(r.rol, n.oid, 'USAGE') AS usa_esquema
    FROM unnest($1::text[]) r(rol) CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'extensions' AND c.relname IN ('pg_stat_statements', 'pg_stat_statements_info')
    ORDER BY r.rol, c.relname`, [[rolLector, rolPropietario]]);
  assert.deepEqual(rows, [rolLector, rolPropietario].flatMap(rol => ["pg_stat_statements", "pg_stat_statements_info"]
    .map(vista => ({rol, vista, select_heredado: true, usa_esquema: false}))));
});

test("el catálogo instalado coincide con los campos y valores por defecto acreditados", async () => {
  const {rows} = await db.query(`SELECT c.relname AS tabla, a.attname AS columna, format_type(a.atttypid, a.atttypmod) AS tipo,
    a.attnotnull AS requerida, pg_get_expr(d.adbin, d.adrelid) AS defecto
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE c.oid IN ('public.control_fichajes_config'::regclass, 'public.solicitudes_laborales'::regclass)
      AND a.attnum > 0 AND NOT a.attisdropped ORDER BY c.relname, a.attnum`);
  const inventario = {
    control_fichajes_config: [
      ["id", "uuid", true, "gen_random_uuid()"], ["usuario_id", "text", true], ["activo", "boolean", false, "true"],
      ["hora_entrada", "time without time zone", false, "'08:00:00'::time without time zone"],
      ["hora_salida", "time without time zone", false, "'17:00:00'::time without time zone"],
      ["margen_entrada_min", "integer", false, "15"], ["margen_salida_min", "integer", false, "15"],
      ["max_descanso_min", "integer", false, "30"], ["max_comida_min", "integer", false, "60"],
      ["max_jornada_horas", "numeric", false, "12"], ["avisar_usuario", "boolean", false, "true"],
      ["avisar_admin", "boolean", false, "true"], ["crear_incidencias", "boolean", false, "true"],
      ["geolocalizacion_app_abierta", "boolean", false, "false"], ["updated_at", "timestamp with time zone", false, "now()"]
    ],
    solicitudes_laborales: [
      ["id", "uuid", true, "gen_random_uuid()"], ["usuario_id", "text", true], ["usuario", "text"], ["nombre", "text"],
      ["tipo", "text", true], ["estado", "text", false, "'pendiente'::text"], ["fecha_inicio", "date", true],
      ["fecha_fin", "date"], ["hora_inicio", "time without time zone"], ["hora_fin", "time without time zone"],
      ["total_horas", "numeric", false, "0"], ["total_dias", "numeric", false, "0"], ["motivo", "text"],
      ["respuesta_admin", "text"], ["aprobado_por", "text"], ["aprobado_at", "timestamp with time zone"],
      ["justificante_url", "text"], ["justificante_nombre", "text"], ["created_at", "timestamp with time zone", false, "now()"]
    ]
  };
  const esperado = Object.entries(inventario).flatMap(([tabla, columnas]) =>
    columnas.map(([columna, tipo, requerida = false, defecto = null]) => ({tabla, columna, tipo, requerida, defecto})));
  assert.deepEqual(rows, esperado);
});

test("la propuesta rechaza otro destino, reaplicación y nombre legado", async () => {
  const instalacion = new pg.Client({connectionString: url.href});
  await instalacion.connect();
  try {
    const ddl = await propuesta();
    await assert.rejects(instalacion.query(ddl), {message: /entorno o dependencias/});
    await instalacion.query("ROLLBACK");
    await instalacion.query("SET zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz'");
    await assert.rejects(instalacion.query(ddl), {message: /objeto legado o instalación previa/});
    await instalacion.query("ROLLBACK");
    await instalacion.query("BEGIN; ALTER TABLE public.control_fichajes_config RENAME TO config_control_fichaje");
    await assert.rejects(instalacion.query(ddl), {message: /objeto legado o instalación previa/});
    await instalacion.query("ROLLBACK");
    const {rows: [objetos]} = await instalacion.query(`SELECT
      to_regclass('public.control_fichajes_config') IS NOT NULL AS control,
      to_regclass('public.solicitudes_laborales') IS NOT NULL AS solicitudes,
      to_regclass('public.config_control_fichaje') IS NULL AS sin_alias`);
    assert.deepEqual(objetos, {control: true, solicitudes: true, sin_alias: true});
  } finally {
    await instalacion.end();
  }
});


enTransaccion("acreditación firmada, retirada y ausencias aprobadas en el lector real", async () => {
  await prepararCanonico();
  const dir = await mkdtemp(join(tmpdir(), "zx-ausencias-"));
  try {
    const registro = crearRegistroAcreditacionesAusencias(dir);
    const claves = generateKeyPairSync("ed25519");
    const acreditar = crearAcreditadorAusencias({emisores: {fixture: claves.publicKey}, usuariosPiloto: [uid],
      leerVigente: registro.leerVigente, reloj: () => Date.parse(ahora)});
    const datos = {version: 1, id: id(501), empresa_id: empresa, usuario_id: uid, fecha, emisor: "fixture",
      referencia: "ensayo-1", emitida_en: hora("08:00"), vence_en: hora("18:00")};
    await assert.rejects(leerCanonico(peticion, acreditar), noVerificadas);
    const documento = firmarAcreditacionAusencias(datos, claves.privateKey);
    await registro.publicar(documento);
    assert.equal((await leerCanonico(peticion, acreditar)).condiciones.ausencias_verificadas, true);
    await solicitud("aprobada", fecha, fecha, "14:00", "15:00");
    await assert.rejects(leerCanonico(peticion, acreditar), noVerificadas);
    await db.query("DELETE FROM public.solicitudes_laborales WHERE usuario_id = $1", [uid]);
    await registro.revocar(datos.id);
    await registro.publicar(documento);
    await assert.rejects(leerCanonico(peticion, acreditar), noVerificadas);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test("la retirada y reinstalación conservan las tablas, las claves, las políticas previas y los datos", async () => {
  const {rows: [control]} = await db.query(`INSERT INTO public.control_fichajes_config (usuario_id) VALUES ($1)
    RETURNING id, activo, hora_entrada, hora_salida, max_jornada_horas, geolocalizacion_app_abierta`, [uid]);
  const {rows: [permiso]} = await db.query(`INSERT INTO public.solicitudes_laborales (usuario_id,tipo,fecha_inicio)
    VALUES ($1,'otros','2026-12-04') RETURNING id, estado, total_dias`, [uid]);
  assert.match(control.id, /^[a-f0-9-]{36}$/);
  assert.match(permiso.id, /^[a-f0-9-]{36}$/);
  assert.deepEqual([control.activo, control.hora_entrada, control.hora_salida, control.max_jornada_horas,
    control.geolocalizacion_app_abierta, permiso.estado, permiso.total_dias], [true, "08:00:00", "17:00:00", "12", false, "pendiente", "0"]);
  await db.query(`CREATE POLICY fixture_solicitudes_previa ON public.solicitudes_laborales FOR SELECT TO authenticated USING (false);
    SET zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz'; SET ROLE zx_fixture_instalador`);
  try {
    await db.query(await retirada());
    const {rows: [sinLector]} = await db.query(`SELECT to_regrole($1) IS NULL AS sin_lector,
      to_regrole($2) IS NULL AS sin_propietario, to_regnamespace('zx_fichaje_cobertura_pruebas') IS NULL AS sin_esquema`,
    [rolLector, rolPropietario]);
    assert.deepEqual(sinLector, {sin_lector: true, sin_propietario: true, sin_esquema: true});
    await db.query("BEGIN; ALTER TABLE public.solicitudes_laborales DROP CONSTRAINT solicitudes_laborales_pkey");
    await assert.rejects(db.query(await propuesta()), {message: /clave, RLS o política/});
    await db.query("ROLLBACK");
    await db.query(await propuesta());
    const {rows: [existentes]} = await db.query(`SELECT
      (SELECT id FROM public.control_fichajes_config WHERE usuario_id = $1) AS control,
      (SELECT id FROM public.solicitudes_laborales WHERE usuario_id = $1) AS solicitud,
      EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public.solicitudes_laborales'::regclass
        AND polname = 'fixture_solicitudes_previa') AS politica`, [uid]);
    assert.deepEqual(existentes, {control: control.id, solicitud: permiso.id, politica: true});
  } finally {
    await db.query("ROLLBACK; RESET ROLE; RESET zx_fichaje.proyecto_pruebas");
  }
});
