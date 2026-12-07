// PostgreSQL desechable y sesión ficticia. Ningún destino real de red participa en el ciclo.
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {IDBFactory} from "fake-indexeddb";
import pg from "pg";
import {crearAdaptadorHistorial} from "../../pruebas/fichaje-local/src/core/adaptador_historial_pruebas_v1001.mjs";
import {crearCoordinador} from "../../pruebas/fichaje-local/src/core/coordinador_movimientos_v1001.mjs";
import {crearRegistroVinculado} from "../../pruebas/fichaje-local/src/core/registro_vinculado_v1001.mjs";
import {crearAcreditadorAusencias, crearRegistroAcreditacionesAusencias, firmarAcreditacionAusencias}
  from "../../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs";
import {crearConexionMovimientosPruebas} from "../../server/fichaje/conexion_movimientos_pruebas_v1001.mjs";

const url = new URL(process.env.ZX_TEST_DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/zx_contexto_test");
const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fecha = "2026-12-04";
const hora = valor => `${fecha}T${valor}:00.000Z`;
const cierreReloj = hora("18:00");
const empresa = "allcalor-pruebas";
const uid = id(81);
const claims = {sub: id(71), session_id: id(91), role: "authenticated", aud: "authenticated",
  iss: "https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1", is_anonymous: false, exp: 4102444800};
const token = `fixture.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.fixture`;
const sql = ruta => readFile(new URL(ruta, import.meta.url), "utf8");

async function conectar(urlConexion = url) {
  const cliente = new pg.Client({connectionString: urlConexion.href});
  await cliente.connect();
  return cliente;
}

async function prepararBase(db) {
  await db.query(await sql("./fixture_cobertura_apertura_v1.sql"));
  const laboral = {anio: 2026, lunes: 480, martes: 480, miercoles: 480, jueves: 480, viernes: 480,
    sabado: 0, domingo: 0, convenios: [], convenio_verificado: true, fuente_festivos: "oficial_verificada",
    convenio_vigencia_desde: "2026-01-01", convenio_vigencia_hasta: "2026-12-31", vacaciones: 22,
    asuntos_horas: 8, precio_extra: 15, precio_extra_nocturna: 20, precio_extra_festiva: 25,
    pais: "España", comunidad: "Madrid", provincia: "Madrid", localidad: "Alcalá de Henares", convenio: "Fixture"};
  const meta = {inicializado: true, hereda_jornada: true, hereda_convenio: true, hereda_vacaciones: true,
    hereda_asuntos: true, hereda_calendario: true};
  await db.query("INSERT INTO public.config_empresa VALUES ($1, $2)", [empresa, laboral]);
  await db.query(`INSERT INTO public.horarios_usuario (usuario_id, activo, anio, hora_entrada, hora_salida, descanso_min,
    laboral_meta, pais, comunidad, provincia, localidad) VALUES
    ($1, true, 2026, '08:00', '17:00', 15, $2, 'España', 'Madrid', 'Madrid', 'Alcalá de Henares')`, [uid, meta]);
  await db.query(`INSERT INTO public.festivos (empresa_id, fecha, pais, comunidad, provincia, localidad,
    ambito, tipo, origen, computa_extra, anio, verificado, fuente_url)
    SELECT $1, f.fecha::date, 'España', CASE WHEN f.ambito = 'nacional' THEN '' ELSE 'Madrid' END,
      CASE WHEN f.ambito = 'local' THEN 'Madrid' ELSE '' END, CASE WHEN f.ambito = 'local' THEN 'Alcalá de Henares' ELSE '' END,
      f.ambito, f.ambito, 'oficial', true, 2026, true, 'https://fixture.invalid/calendario'
    FROM (VALUES ('2026-01-01','nacional'), ('2026-01-06','nacional'), ('2026-04-02','nacional'),
      ('2026-04-03','nacional'), ('2026-05-01','nacional'), ('2026-05-02','autonomico'), ('2026-08-06','local'),
      ('2026-08-15','nacional'), ('2026-10-09','local'), ('2026-10-12','nacional'), ('2026-11-02','nacional'),
      ('2026-12-07','nacional'), ('2026-12-08','nacional'), ('2026-12-25','nacional')) f(fecha, ambito)`, [empresa]);
  const relojSql = `timestamptz '${cierreReloj}'`;
  const diagnostico = await sql("../../sql/pruebas/SQL_ESTADO_AVISOS_AUSENCIAS_V3.sql");
  await db.query(diagnostico.replaceAll("clock_timestamp()", relojSql));
  await db.query("REVOKE ALL ON FUNCTION zx_rls_privado.estado_avisos_pruebas_v1() FROM PUBLIC");
  // Recrear únicamente en esta base efímera los objetos ya instalados del punto 4.
  const cobertura = await sql("../../sql/pendientes/SQL_COBERTURA_APERTURA_PRUEBAS_V1.sql");
  await db.query(cobertura.replace("BEGIN;", "BEGIN; SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';"));
  await db.query(`INSERT INTO public.control_fichajes_config (usuario_id, max_descanso_min) VALUES ($1, 15)`, [uid]);
  const historial = await sql("../../sql/pruebas/SQL_HISTORIAL_MOVIMIENTOS_PRUEBAS_V1.sql");
  await db.query(historial.replaceAll("statement_timestamp()", relojSql));
  const pausas = await sql("../../sql/pendientes/SQL_PAUSAS_CANDIDATA_PRUEBAS_V1.sql");
  await db.query(pausas.replaceAll("clock_timestamp()", relojSql));
  await db.query(await sql("../../sql/pendientes/SQL_PAUSA_TRANSPORTE_CANDIDATA_V1.sql"));
  await db.query(await sql("./fixture_ciclo_jornada_v1.sql"));
  // Autorizaciones ficticias del punto 5. No son una propuesta de permisos remotos.
  await db.query(`GRANT USAGE ON SCHEMA zx_rls_privado TO authenticated, zx_fichaje_apertura_prueba;
    GRANT USAGE ON SCHEMA zx_fichaje_cobertura_pruebas TO zx_fichaje_apertura_prueba;
    GRANT EXECUTE ON FUNCTION public.zx_historial_movimientos_pruebas_v1(), zx_rls_privado.historial_movimientos_pruebas_v1(),
      zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date) TO zx_fichaje_apertura_prueba;
    GRANT SELECT ON public.config_empresa, public.horarios_usuario, public.festivos TO zx_fichaje_apertura_prueba`);
}

test("conexión de seis movimientos, con cobertura firmada, historial bajo RLS y registro local vinculado", async () => {
  const db = await conectar();
  const directorio = await mkdtemp(join(tmpdir(), "zx-piloto-movimientos-"));
  try {
    await prepararBase(db);
    let reloj = cierreReloj, online = true, generacion = "1", perderPausa = false, perderCierre = false, perderLectura = false;
    let authLlamadas = 0;
    const envios = [];
    const auth = {clavePublica: "sb_publishable_ficticia", decodificar: texto => JSON.parse(Buffer.from(texto, "base64url")),
      fetcher: async (ruta, init) => {
        authLlamadas++;
        assert.equal(ruta, `${claims.iss}/user`);
        assert.equal(init.headers.Authorization, `Bearer ${token}`);
        return {ok: true, json: async () => ({id: claims.sub, role: "authenticated", is_anonymous: false, email_confirmed_at: fecha})};
      }};
    const conectarRol = rol => async () => {
      const cliente = await conectar();
      await cliente.query(`SET ROLE ${rol}`);
      await cliente.query("SELECT set_config('zx_fixture.sesion', $1, false)", [claims.session_id]);
      return {end: () => cliente.end(), async query(texto, params) {
        // Fijación exclusiva del reloj de la prueba, conservando el SQL de negocio.
        const consulta = texto.replaceAll("transaction_timestamp()", `timestamptz '${cierreReloj}'`)
          .replaceAll("clock_timestamp()", `timestamptz '${cierreReloj}'`);
        const resultado = await cliente.query(consulta, params);
        if (rol === "zx_fichaje_cierre_prueba" && texto === "COMMIT" && perderCierre) {
          perderCierre = false;
          perderLectura = true;
          throw Error("Respuesta de cierre perdida tras COMMIT (fixture)");
        }
        return resultado;
      }};
    };
    async function conectarPausas() {
      const origen = new URL(url);
      origen.username = "zx_fichaje_transporte_prueba";
      origen.password = "local_fixture_only";
      const cliente = await conectar(origen);
      await cliente.query("SELECT set_config('zx_fixture.sesion', $1, false)", [claims.session_id]);
      return {end: () => cliente.end(), async query(texto, params) {
        const resultado = await cliente.query(texto, params);
        if (texto === "COMMIT" && perderPausa) {
          perderPausa = false;
          perderLectura = true;
          throw Error("Respuesta perdida tras COMMIT (fixture)");
        }
        return resultado;
      }};
    }
    const firma = generateKeyPairSync("ed25519");
    const opciones = {auth, conectarApertura: conectarRol("zx_fichaje_apertura_prueba"),
      conectarCierre: conectarRol("zx_fichaje_cierre_prueba"), conectarPausas};
    const indexado = new IDBFactory();
    let siguienteId = 100;
    const ahora = () => reloj;
    const crear = async (habilitar = false) => {
      const registroAusencias = crearRegistroAcreditacionesAusencias(directorio);
      const acreditarAusencias = crearAcreditadorAusencias({emisores: {fixture: firma.publicKey}, usuariosPiloto: [uid],
        leerVigente: registroAusencias.leerVigente, reloj: () => Date.parse(reloj)});
      const transporte = crearConexionMovimientosPruebas({...opciones, acreditarAusencias, habilitar});
      const historial = crearAdaptadorHistorial({sesion: () => ({entorno: "pruebas", propietario: claims.sub, vigente: true, generacion}), ahora,
        async rpc(nombre, cuerpo, sesion) {
          assert.equal(nombre, "zx_historial_movimientos_pruebas_v1");
          assert.deepEqual(cuerpo, {});
          assert.equal(sesion, generacion);
          if (perderLectura) { perderLectura = false; throw Error("Lectura perdida (fixture)"); }
          const conexion = await conectarRol("authenticated")();
          try {
            await conexion.query("BEGIN READ ONLY");
            await conexion.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
            return (await conexion.query("SELECT public.zx_historial_movimientos_pruebas_v1() AS historial")).rows[0].historial;
          } finally {
            await conexion.query("ROLLBACK");
            await conexion.end();
          }
        }});
      const registro = crearRegistroVinculado({indexedDB: indexado, sesion: historial.cuenta, leerServidor: historial.leerServidor,
        online: () => online, ahora, nuevoId: () => id(siguienteId++)});
      await historial.cargar();
      await registro.inicializar();
      const coordinador = crearCoordinador({sesion: historial.cuenta, leerServidor: historial.leerServidor,
        leerLocal: registro.leerLocal, online: () => online, ahora, habilitar: true,
        async enviar(ruta, body, sesion) {
          assert.deepEqual(sesion, historial.cuenta());
          const respuesta = await transporte[ruta]({token, body});
          envios.push({ruta, body, respuesta});
          return respuesta;
        }});
      return {registroAusencias, registro, historial, coordinador, transporte};
    };
    const total = async () => (await db.query(`SELECT (SELECT count(*)::int FROM public.jornadas) AS jornadas,
      (SELECT count(*)::int FROM public.fichajes) AS fichajes, (SELECT count(*)::int FROM public.horas_extra_pro) AS extras`)).rows[0];

    let flujo = await crear();
    online = false;
    const marcas = [["entrada", "07:00"], ["inicio_descanso", "09:00"], ["fin_descanso", "09:15"],
      ["inicio_comida", "13:00"], ["fin_comida", "14:00"], ["salida", "17:00"]];
    for (const [tipo, tiempo] of marcas) {
      reloj = hora(tiempo);
      await flujo.registro.marcar(tipo);
    }
    const copia = await flujo.registro.leerLocal(flujo.historial.cuenta());
    assert.equal(copia.vinculaciones.length, 6);
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_SIN_CONEXION");
    online = true;
    reloj = cierreReloj;
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios.pop().respuesta.body.codigo, "ZX_APERTURA_DESACTIVADA");
    assert.equal(authLlamadas, 0);

    flujo = await crear(true);
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios.pop().respuesta.body.codigo, "ZX_CONDICIONES_NO_VERIFICADAS");
    assert.deepEqual(await total(), {jornadas: 0, fichajes: 0, extras: 0});
    const documento = firmarAcreditacionAusencias({version: 1, id: id(500), empresa_id: empresa, usuario_id: uid, fecha,
      emisor: "fixture", referencia: "ensayo-5", emitida_en: hora("07:00"), vence_en: hora("21:00")}, firma.privateKey);
    await flujo.registroAusencias.publicar(documento);
    await db.query(`INSERT INTO public.solicitudes_laborales (usuario_id,tipo,estado,fecha_inicio,fecha_fin)
      VALUES ($1,'otros','aprobada',$2::date,$2::date)`, [uid, fecha]);
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios.pop().respuesta.body.codigo, "ZX_CONDICIONES_NO_VERIFICADAS");
    await db.query("DELETE FROM public.solicitudes_laborales WHERE usuario_id = $1", [uid]);
    await flujo.registroAusencias.revocar(documento.datos.id);
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios.pop().respuesta.body.codigo, "ZX_CONDICIONES_NO_VERIFICADAS");
    assert.deepEqual(await total(), {jornadas: 0, fichajes: 0, extras: 0});
    await flujo.registroAusencias.publicar(firmarAcreditacionAusencias({...documento.datos, id: id(501)}, firma.privateKey));

    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_MOVIMIENTO_COTEJADO");
    assert.equal(envios[0].respuesta.body.codigo, "ZX_APERTURA_GUARDADA");
    perderPausa = true;
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios[1].respuesta.body.codigo, "ZX_CONFIRMACION_INCIERTA");
    assert.deepEqual(await total(), {jornadas: 1, fichajes: 2, extras: 0});
    generacion = "2";
    flujo = await crear(true);
    for (let n = 0; n < 3; n++) assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_MOVIMIENTO_COTEJADO");
    perderCierre = true;
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios.at(-1).respuesta.body.codigo, "ZX_CONFIRMACION_INCIERTA");
    assert.deepEqual(await total(), {jornadas: 1, fichajes: 6, extras: 1});
    generacion = "3";
    flujo = await crear(true);
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_HISTORIAL_COINCIDE");
    assert.deepEqual(envios.map(({body}) => body.operacion_id), copia.vinculaciones.map(v => v.operacion_id));
    assert.deepEqual(envios.map(({ruta}) => ruta), ["apertura", "pausas", "pausas", "pausas", "pausas", "cierre"]);
    assert.deepEqual(await flujo.registro.leerLocal(flujo.historial.cuenta()), copia);
    assert.deepEqual(await total(), {jornadas: 1, fichajes: 6, extras: 1});
    const {rows: [jornada]} = await db.query(`SELECT estado, segundos_trabajados, segundos_descanso, segundos_comida,
      segundos_extra FROM public.jornadas WHERE usuario_id = $1`, [uid]);
    assert.deepEqual(jornada, {estado: "cerrada", segundos_trabajados: 31500, segundos_descanso: 900,
      segundos_comida: 3600, segundos_extra: 2700});

    const entradaAdicional = {jornada_id: id(301), operacion_id: id(302), fecha: hora("17:05"), confirmar_continuacion: false};
    const exigeConfirmacion = await flujo.transporte.apertura({token, body: entradaAdicional});
    assert.equal(exigeConfirmacion.body.codigo, "ZX_CONTINUACION_REQUIERE_CONFIRMACION");
    await db.query(`CREATE POLICY fixture_oculta_apertura ON public.jornadas AS RESTRICTIVE
      FOR SELECT TO zx_fichaje_apertura_prueba USING (false)`);
    const incompleta = await flujo.transporte.apertura({token, body: {...entradaAdicional, confirmar_continuacion: true}});
    assert.equal(incompleta.body.codigo, "ZX_HISTORIAL_NO_VERIFICADO");
    assert.deepEqual(await total(), {jornadas: 1, fichajes: 6, extras: 1});
  } finally {
    await rm(directorio, {recursive: true, force: true});
    await db.end();
  }
});
