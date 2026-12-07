// PostgreSQL efímero. Preparar con los fixtures de pausas, cierre y apertura, en ese orden.
import assert from "node:assert/strict";
import {after, before, test} from "node:test";
import pg from "pg";
import {crearAperturaCandidata} from "../../server/fichaje/apertura_transaccional_candidato_v1001.mjs";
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
  VALUES ($1, true, 2026, '08:00', '17:00', 0, NULL, 0, $2)`, [uid, meta]);
const insertarFestivo = (empresaId, ambito, localidad = "", extra = true) => db.query(`INSERT INTO public.festivos
  VALUES ($1, $2, 'España', '', '', $3, $4, $4, 'manual', $5)`, [empresaId, fecha, localidad, ambito, extra]);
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
  await db.query("INSERT INTO public.config_empresa VALUES ($1, $2), ('otra-empresa', '{}')", [empresa, laboral]);
  await insertarHorario(uid);
  await insertarHorario(otraCuenta);
  await db.query("COMMIT");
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
const calendarioInvalido = {codigo: "ZX_CALENDARIO_INVALIDO"};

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
