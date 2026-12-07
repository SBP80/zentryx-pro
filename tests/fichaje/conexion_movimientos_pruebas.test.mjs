// PostgreSQL desechable y sesión ficticia. Ningún destino real de red participa en el ciclo.
import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {IDBFactory} from "fake-indexeddb";
import pg from "pg";
import {crearAdaptadorHistorial} from "../../pruebas/fichaje-local/src/core/adaptador_historial_pruebas_v1001.mjs";
import {crearCoordinador} from "../../pruebas/fichaje-local/src/core/coordinador_movimientos_v1001.mjs";
import {crearRegistroVinculado} from "../../pruebas/fichaje-local/src/core/registro_vinculado_v1001.mjs";
import {crearAcreditadorAusencias, crearLectorAcreditacionesStorage, firmarAcreditacionAusencias}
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

const estadoCobertura = async db => (await db.query(`SELECT p.proowner::regrole::text AS propietario,
  pg_get_functiondef(p.oid) AS definicion,
  ARRAY(SELECT to_jsonb(m) FROM pg_auth_members m WHERE m.roleid = p.proowner ORDER BY m.oid) AS membresias,
  ARRAY(SELECT jsonb_build_object('otorgante', a.grantor::regrole::text, 'rol', a.grantee::regrole::text,
    'permiso', a.privilege_type, 'delegable', a.is_grantable)
    FROM aclexplode(p.proacl) a ORDER BY a.grantee, a.grantor, a.privilege_type, a.is_grantable) AS permisos
  FROM pg_proc p WHERE p.oid = 'zx_fichaje_cobertura_pruebas.cobertura_apertura_pruebas_v1(date)'::regprocedure`)).rows[0];

async function prepararBase(db, t) {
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
  // Sustituye el rol provisional del fixture por el SQL propuesto.
  await db.query(`DROP OWNED BY zx_fichaje_apertura_prueba;
    DROP ROLE zx_fichaje_apertura_prueba;
    ALTER TABLE public.config_empresa ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.horarios_usuario ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.festivos ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA zx_rls_privado TO authenticated;
    ALTER TABLE public.config_empresa OWNER TO zx_fixture_instalador;
    ALTER TABLE public.horarios_usuario OWNER TO zx_fixture_instalador;
    ALTER TABLE public.festivos OWNER TO zx_fixture_instalador;
    ALTER TABLE public.usuarios OWNER TO zx_fixture_instalador;
    ALTER TABLE public.jornadas OWNER TO zx_fixture_instalador;
    ALTER TABLE public.fichajes OWNER TO zx_fixture_instalador;
    GRANT USAGE ON SCHEMA zx_fichaje_retos_prueba TO zx_fixture_instalador;
    GRANT USAGE ON SCHEMA zx_fichaje_cobertura_pruebas TO zx_fixture_instalador WITH GRANT OPTION;
    GRANT EXECUTE ON FUNCTION public.zx_historial_movimientos_pruebas_v1(), zx_rls_privado.historial_movimientos_pruebas_v1()
      TO zx_fixture_instalador WITH GRANT OPTION;
    ALTER ROLE zx_fixture_instalador LOGIN PASSWORD 'local_fixture_only';
    CREATE ROLE supabase_admin NOLOGIN CREATEROLE NOSUPERUSER NOINHERIT;
    GRANT zx_fichaje_cobertura_propietario TO supabase_admin WITH ADMIN TRUE, SET FALSE, INHERIT FALSE
  `);
  const instalacion = await sql("../../sql/pendientes/SQL_AUTORIZACION_APERTURA_INACTIVA_V1.sql");
  const guardia = "BEGIN; SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';";
  const preflight = await sql("../../sql/pendientes/SQL_PREFLIGHT_AUTORIZACION_APERTURA_PRUEBAS_V1.sql");
  await t.test("delegación de cobertura desde ADMIN sin SET, con COMMIT y ROLLBACK", async () => {
    const urlOperador = new URL(url);
    urlOperador.username = "zx_fixture_instalador";
    const operador = await conectar(urlOperador);
    const ensayo = instalacion.replace("BEGIN;", guardia).replace("COMMIT;", "ROLLBACK;");
    try {
      const datosCobertura = resultado => resultado[4].rows.find(r => r.firma.includes("cobertura_apertura_pruebas"));
      const sinAdmin = await estadoCobertura(operador);
      assert.equal(datosCobertura(await operador.query(preflight)).puede_delegar_como_propietario, false);
      await assert.rejects(operador.query(ensayo), {message: "ZX delegación administrativa de cobertura no acreditada"});
      await operador.query("ROLLBACK");
      assert.deepEqual(await estadoCobertura(operador), sinAdmin);

      // Igual que en Pruebas: un tercero otorga ADMIN al instalador, sin SET ni INHERIT.
      await db.query(`SET ROLE supabase_admin;
        GRANT zx_fichaje_cobertura_propietario TO zx_fixture_instalador
          WITH ADMIN TRUE, SET FALSE, INHERIT FALSE GRANTED BY supabase_admin;
        RESET ROLE`);
      const original = await estadoCobertura(operador);
      assert.equal(original.propietario, "zx_fichaje_cobertura_propietario");
      const antes = await operador.query(preflight);
      assert.equal(antes[2].rows[0].empresa_pruebas, true);
      assert.equal(antes[2].rows[0].esquema_apertura, false);
      const delegacion = datosCobertura(antes);
      assert.equal(delegacion.puede_conceder_exec, false);
      assert.equal(delegacion.puede_delegar_como_propietario, true);
      assert.deepEqual(delegacion.membresias_operador, ["supabase_admin: ADMIN=t SET=f INHERIT=f"]);

      await assert.rejects(operador.query(instalacion), {message: "ZX destino exclusivo de Pruebas no acreditado"});
      await operador.query("ROLLBACK");
      await operador.query(ensayo);
      const {rows: [objetos]} = await operador.query(`SELECT to_regrole('zx_fichaje_apertura_prueba') AS apertura,
        to_regrole('zx_fichaje_cotejo_apertura_prueba') AS cotejo, to_regnamespace('zx_fichaje_apertura_privada') AS esquema`);
      assert.deepEqual(objetos, {apertura: null, cotejo: null, esquema: null});
      assert.deepEqual(await estadoCobertura(operador), original);

      await operador.query(instalacion.replace("BEGIN;", guardia));
      const instalado = await estadoCobertura(operador);
      const apertura = instalado.permisos.filter(permiso => permiso.rol === "zx_fichaje_apertura_prueba");
      assert.deepEqual(apertura, [{otorgante: original.propietario, rol: "zx_fichaje_apertura_prueba",
        permiso: "EXECUTE", delegable: false}]);
      assert.deepEqual({...instalado, permisos: instalado.permisos.filter(permiso => permiso.rol !== apertura[0].rol)}, original);
      const despues = await operador.query(preflight);
      assert.equal(despues[2].rows[0].esquema_apertura, true);
      assert.deepEqual(datosCobertura(despues), delegacion);
      assert.deepEqual(despues[5].rows.filter(r => !r.rolname.includes("apertura")), antes[5].rows);
      assert.deepEqual(despues[6].rows.filter(r => !r.rolname.includes("apertura") && !r.firma.includes("uuids_libres")), antes[6].rows);
    } finally {
      await operador.end();
    }
  });
}

async function autorizarCierre(db) {
  await db.query(await sql("./fixture_catalogo_cierre_pruebas_v1.sql"));
  const instalacion = await sql("../../sql/pendientes/SQL_AUTORIZACION_CIERRE_INACTIVA_V1.sql");
  const preflight = await sql("../../sql/pendientes/SQL_PREFLIGHT_AUTORIZACION_CIERRE_PRUEBAS_V1.sql");
  const guardia = "BEGIN; SET LOCAL zx_fichaje.proyecto_pruebas = 'vgjojudvojnhmnmmlhnz';";
  const destino = new URL(url);
  destino.username = "zx_fixture_instalador";
  const operador = await conectar(destino);
  const catalogo = async () => (await db.query(`WITH tablas(oid) AS (VALUES ('public.jornadas'::regclass),
    ('public.fichajes'::regclass), ('public.horas_extra_pro'::regclass),
    ('public.usuarios'::regclass), ('public.agenda_eventos'::regclass)),
  permisos AS (
    SELECT c.oid AS relacion, 0 AS columna, a.* FROM tablas t JOIN pg_class c USING (oid), aclexplode(c.relacl) a
    UNION ALL SELECT c.attrelid, c.attnum, a.* FROM tablas t JOIN pg_attribute c ON c.attrelid = t.oid, aclexplode(c.attacl) a
  )
  SELECT ARRAY(SELECT to_jsonb(p) FROM permisos p ORDER BY relacion, columna, grantor, grantee, privilege_type) AS acl,
    ARRAY(SELECT to_jsonb(p) FROM pg_policy p WHERE p.polrelid IN (SELECT oid FROM tablas) ORDER BY p.oid) AS politicas,
    to_regrole('zx_fichaje_cierre_transaccional_prueba')::oid::text AS rol_aislado`)).rows[0];
  async function lecturaExtraAnterior() {
    await db.query("BEGIN");
    try {
      await db.query(`WITH j AS (INSERT INTO public.jornadas (usuario_id, empresa_id, estado)
        VALUES ($1, 'allcalor-pruebas', 'cerrada'), ($1, 'otra-empresa', 'cerrada') RETURNING id, usuario_id, empresa_id)
        INSERT INTO public.horas_extra_pro (usuario_id, empresa_id, jornada_id, estado)
        SELECT usuario_id, empresa_id, id::text, empresa_id FROM j`, [uid]);
      await db.query("SET LOCAL ROLE authenticated");
      return (await db.query("SELECT estado FROM public.horas_extra_pro ORDER BY estado")).rows;
    } finally {
      await db.query("ROLLBACK");
    }
  }
  async function accesoHistorico() {
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL ROLE zx_fichaje_cierre_prueba");
      const usuarios = (await db.query("SELECT id, empresa_id, activo, estado FROM public.usuarios ORDER BY id")).rows;
      await db.query("INSERT INTO public.agenda_eventos VALUES ('allcalor-pruebas', 'fichaje_extra')");
      const agenda = (await db.query("SELECT empresa_id, origen FROM public.agenda_eventos")).rows;
      await assert.rejects(db.query("INSERT INTO public.agenda_eventos VALUES ('allcalor-pruebas', 'otro')"), {code: "42501"});
      return {usuarios, agenda};
    } finally {
      await db.query("ROLLBACK");
    }
  }
  try {
    const antes = await operador.query(preflight);
    const preexistente = await catalogo();
    const lecturaAnterior = await lecturaExtraAnterior();
    const historico = await accesoHistorico();
    assert.deepEqual(lecturaAnterior, [{estado: "allcalor-pruebas"}]);
    assert.ok(historico.usuarios.some(u => u.id === uid && u.activo));
    assert.deepEqual(historico.agenda, [{empresa_id: empresa, origen: "fichaje_extra"}]);
    assert.equal(antes[2].rows[0].empresa_pruebas, true);
    assert.equal(antes[2].rows[0].esquema_cierre, false);
    assert.equal(antes[2].rows[0].rol_cierre_transaccional, false);
    const cotejo = datos => datos[5].rows.find(r => r.firma.includes("uuids_libres"));
    assert.equal(cotejo(antes).puede_conceder_exec, false);
    assert.equal(cotejo(antes).puede_delegar_como_propietario, true);
    await assert.rejects(operador.query(instalacion), {message: "ZX destino exclusivo de Pruebas no acreditado"});
    await operador.query("ROLLBACK");

    const aplicacion = instalacion.replace("BEGIN;", guardia);
    await db.query("CREATE ROLE zx_fichaje_cierre_transaccional_prueba NOLOGIN NOINHERIT NOBYPASSRLS");
    try {
      const detectado = await operador.query(preflight);
      assert.equal(detectado[2].rows[0].rol_cierre_transaccional, true);
      await assert.rejects(operador.query(aplicacion), {message: "ZX rol aislado o esquema de cierre ya existente: revisar catálogo"});
      await operador.query("ROLLBACK");
    } finally {
      await db.query("DROP ROLE zx_fichaje_cierre_transaccional_prueba");
    }
    await db.query("GRANT SELECT ON public.agenda_eventos TO PUBLIC");
    try {
      await assert.rejects(operador.query(aplicacion), {message: "ZX privilegios efectivos de cierre incompatibles"});
      await operador.query("ROLLBACK");
      assert.equal((await operador.query(preflight))[2].rows[0].rol_cierre_transaccional, false);
    } finally {
      await db.query("REVOKE SELECT ON public.agenda_eventos FROM PUBLIC");
    }

    assert.deepEqual(await catalogo(), preexistente);
    await operador.query(aplicacion.replace("COMMIT;", "ROLLBACK;"));
    assert.deepEqual((await operador.query(preflight)).map(r => r.rows), antes.map(r => r.rows));
    assert.deepEqual(await catalogo(), preexistente);
    assert.deepEqual(await accesoHistorico(), historico);

    await operador.query(aplicacion);
    const instalado = await catalogo();
    assert.deepEqual(instalado.acl.filter(a => a.grantee !== instalado.rol_aislado), preexistente.acl);
    assert.deepEqual(instalado.politicas.filter(p => !p.polroles.includes(instalado.rol_aislado)), preexistente.politicas);
    assert.deepEqual(await lecturaExtraAnterior(), lecturaAnterior);
    assert.deepEqual(await accesoHistorico(), historico);

    const despues = await operador.query(preflight);
    assert.equal(despues[2].rows[0].esquema_cierre, true);
    assert.equal(despues[2].rows[0].rol_cierre_transaccional, true);
    const rolAislado = "zx_fichaje_cierre_transaccional_prueba";
    const originales = filas => filas.filter(r => (r.rolname ?? r.rol) !== rolAislado);
    for (const indice of [3, 6, 8]) assert.deepEqual(originales(despues[indice].rows), antes[indice].rows);
    const rol = despues[3].rows.find(r => r.rolname === rolAislado);
    assert.ok(!rol.rolcanlogin && !rol.rolinherit && !rol.rolbypassrls && !rol.rolsuper);
    assert.ok(rol.membresias.every(m => m.endsWith("ADMIN=t SET=f INHERIT=f")));
    const tablas = datos => datos[4].rows.map(({cierre_usa_secuencia, ...tabla}) => tabla);
    assert.deepEqual(tablas(despues), tablas(antes));
    assert.deepEqual(despues[4].rows.filter(r => r.cierre_usa_secuencia === true).map(r => r.nombre), ["public.fichajes"]);
    assert.equal(cotejo(despues).propietario, cotejo(antes).propietario);
    assert.ok(cotejo(despues).acl.includes(`${rolAislado}=X/zx_fichaje_cotejo_apertura_prueba`));
    const permisos = despues[6].rows.filter(r => r.rol === rolAislado);
    assert.ok(permisos.every(r => r.permiso_de_tabla === false));
    assert.deepEqual(permisos.filter(r => r.permisos_columnas.length > 0).map(r => r.relacion),
      ["public.fichajes", "public.horas_extra_pro", "public.jornadas"]);
  } finally {
    await operador.end();
  }
}

test("conexión de seis movimientos, con cobertura firmada, historial bajo RLS y registro local vinculado", async t => {
  const db = await conectar();
  try {
    await prepararBase(db, t);
    await t.test("autorización aislada de cierre, COMMIT, ROLLBACK y acceso histórico", () => autorizarCierre(db));
    let reloj = cierreReloj, online = true, generacion = "1", perderPausa = false, perderCierre = false, perderLectura = false, fallarExtra = false;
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
        if (rol === "zx_fichaje_cierre_transaccional_prueba" && texto.startsWith("INSERT INTO public.horas_extra_pro") && fallarExtra) {
          throw Error("Fallo posterior a la tercera escritura (fixture)");
        }
        if (rol === "zx_fichaje_cierre_transaccional_prueba" && texto === "COMMIT" && perderCierre) {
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
    const lectorId = id(75);
    const tokenLector = `fixture.${Buffer.from(JSON.stringify({...claims, sub: lectorId})).toString("base64url")}.fixture`;
    const storage = "https://vgjojudvojnhmnmmlhnz.supabase.co/storage/v1/object/authenticated/zx-fichaje-acreditaciones-pruebas";
    const rutaDia = `${uid}/${fecha}.json`;
    const objetos = new Map();
    const revocadas = new Set();
    const registrarRevocaciones = () => objetos.set(`${storage}/revocaciones/${rutaDia}`,
      JSON.stringify({version: 1, revocadas: [...revocadas]}));
    const registroAusencias = {
      publicar(documento) {
        objetos.set(`${storage}/acreditaciones/${rutaDia}`, JSON.stringify(documento));
        registrarRevocaciones();
      },
      revocar(idDocumento) {
        revocadas.add(idDocumento);
        registrarRevocaciones();
      }
    };
    const opciones = {auth, conectarApertura: conectarRol("zx_fichaje_apertura_prueba"),
      conectarCierre: conectarRol("zx_fichaje_cierre_transaccional_prueba"), conectarPausas};
    const indexado = new IDBFactory();
    let siguienteId = 100;
    const ahora = () => reloj;
    const crear = async (habilitar = false) => {
      const leerVigente = crearLectorAcreditacionesStorage({lectorId, clavePublica: "sb_publishable_ficticia",
        obtenerToken: async () => tokenLector,
        async fetcher(ruta, opciones) {
          assert.equal(opciones.headers.Authorization, `Bearer ${tokenLector}`);
          assert.equal(opciones.cache, "no-store");
          return objetos.has(ruta) ? new Response(objetos.get(ruta)) : new Response("", {status: 404});
        }});
      const acreditarAusencias = crearAcreditadorAusencias({emisores: {fixture: firma.publicKey}, usuariosPiloto: [uid],
        leerVigente, reloj: () => Date.parse(reloj)});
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
    assert.equal((await flujo.transporte.cierre({token})).body.codigo, "ZX_CIERRE_DESACTIVADO");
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

    await t.test("permisos por columna y alcance de cuenta, empresa y sesión", async () => {
      const otro = id(82), jornadaAjena = id(601), entradaAjena = id(602);
      const {rows: [ajena]} = await db.query(`INSERT INTO public.jornadas
        (usuario_id, empresa_id, estado, fecha, entrada, operacion_id)
        VALUES ($1, $2, 'abierta', $3, $4, $5) RETURNING id`, [otro, empresa, fecha, hora("08:00"), jornadaAjena]);
      await db.query(`INSERT INTO public.fichajes (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id)
        VALUES ($1, $2, $3, 'entrada', $4, $4, $5)`, [otro, empresa, ajena.id, hora("08:00"), entradaAjena]);
      // Una política histórica permisiva de PUBLIC tampoco amplía el alcance de apertura.
      await db.query("CREATE POLICY fixture_lectura_publica ON public.jornadas FOR SELECT TO PUBLIC USING (true)");
      const cliente = await conectarRol("zx_fichaje_apertura_prueba")();
      async function conSesion(claimsDb, run) {
        await cliente.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        try {
          await cliente.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claimsDb)]);
          await run();
        } finally {
          await cliente.query("ROLLBACK");
        }
      }
      const ver = "SELECT usuario_id FROM public.jornadas";
      const denegar = async (consulta, params) => conSesion(claims,
        () => assert.rejects(cliente.query(consulta, params), {code: "42501"}));
      try {
        await conSesion(claims, async () => {
          assert.deepEqual((await cliente.query(ver)).rows, []);
          assert.deepEqual((await cliente.query("SELECT id FROM public.usuarios")).rows, [{id: uid}]);
          const {rows: [hist]} = await cliente.query("SELECT public.zx_historial_movimientos_pruebas_v1() AS datos");
          assert.equal(hist.datos.cobertura_completa, true);
          assert.deepEqual(hist.datos.jornadas, []);
        });
        await conSesion({...claims, session_id: id(92)}, async () => {
          assert.deepEqual((await cliente.query(ver)).rows, []);
          const {rows: [cotejo]} = await cliente.query(
            "SELECT zx_fichaje_apertura_privada.uuids_libres($1,$2) AS libres", [id(611), id(612)]);
          assert.equal(cotejo.libres, false);
        });
        await conSesion({...claims, sub: id(72)}, async () => {
          assert.deepEqual((await cliente.query(ver)).rows, []);
        });
        for (const consulta of ["SELECT nombre FROM public.jornadas", "SELECT fuente_url FROM public.festivos",
          "SELECT * FROM public.solicitudes_laborales", "SELECT * FROM public.control_fichajes_config",
          "UPDATE public.jornadas SET estado = 'cerrada'", "DELETE FROM public.fichajes",
          "SELECT * FROM public.jornadas_id_seq"]) await denegar(consulta);

        const insertar = `INSERT INTO public.jornadas
          (usuario_id, empresa_id, estado, fecha, entrada, created_at, operacion_id)
          VALUES ($1, $2, 'abierta', $3, $4, $4, $5)`;
        await denegar(insertar, [otro, empresa, fecha, hora("17:05"), id(613)]);
        await denegar(insertar, [uid, "otra-empresa", fecha, hora("17:05"), id(613)]);
        await denegar(insertar, [uid, empresa, fecha, hora("17:05"), entradaAjena]);
        await denegar(`INSERT INTO public.fichajes (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id)
          VALUES ($1, $2, $3, 'entrada', $4, $4, $5)`, [uid, empresa, ajena.id, hora("08:00"), id(614)]);
        for (const ids of [{jornada_id: entradaAjena}, {operacion_id: jornadaAjena}, {jornada_id: jornadaAjena}]) {
          const resultado = await flujo.transporte.apertura({token,
            body: {jornada_id: id(301), operacion_id: id(302), fecha: hora("07:00"), confirmar_continuacion: false, ...ids}});
          assert.equal(resultado.status, 409);
          assert.equal(resultado.body.codigo, "ZX_APERTURA_REQUIERE_COTEJO");
        }
        assert.deepEqual(await total(), {jornadas: 1, fichajes: 1, extras: 0});
        await db.query("ALTER POLICY zx_cotejo_apertura_limite ON public.jornadas USING (false)");
        try {
          await conSesion(claims, async () => {
            const {rows: [cotejo]} = await cliente.query(
              "SELECT zx_fichaje_apertura_privada.uuids_libres($1,$2) AS libres", [id(611), id(612)]);
            assert.equal(cotejo.libres, false);
          });
        } finally {
          await db.query(`ALTER POLICY zx_cotejo_apertura_limite ON public.jornadas
            USING (empresa_id = 'allcalor-pruebas' AND (SELECT zx_fichaje_apertura_privada.cuenta()) IS NOT NULL)`);
        }
      } finally {
        await cliente.end();
        await db.query("DROP POLICY fixture_lectura_publica ON public.jornadas");
        await db.query("DELETE FROM public.fichajes WHERE usuario_id = $1", [otro]);
        await db.query("DELETE FROM public.jornadas WHERE usuario_id = $1", [otro]);
      }
    });

    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_MOVIMIENTO_COTEJADO");
    assert.equal(envios[0].respuesta.body.codigo, "ZX_APERTURA_GUARDADA");
    perderPausa = true;
    assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_CONFIRMACION_PENDIENTE");
    assert.equal(envios[1].respuesta.body.codigo, "ZX_CONFIRMACION_INCIERTA");
    assert.deepEqual(await total(), {jornadas: 1, fichajes: 2, extras: 0});
    generacion = "2";
    flujo = await crear(true);
    for (let n = 0; n < 3; n++) assert.equal((await flujo.coordinador.sincronizar()).codigo, "ZX_MOVIMIENTO_COTEJADO");
    const ultima = copia.vinculaciones.at(-1);
    const peticionCierre = {jornada_id: ultima.jornada_id, operacion_id: ultima.operacion_id,
      previo_id: copia.vinculaciones.at(-2).operacion_id, fecha: ultima.fecha};
    await t.test("cierre limita cuenta, sesión, tipo de escritura y UUID; revierte las tres escrituras", async () => {
      const fixtureAjeno = id(651), fixtureEmpresa = id(652);
      const {rows: [ajena, otraEmpresa]} = await db.query(`INSERT INTO public.jornadas
        (usuario_id, empresa_id, estado, fecha, entrada, operacion_id)
        VALUES ($1, $2, 'abierta', $3, $4, $5), ($6, 'otra-empresa', 'abierta', $3, $4, $7)
        RETURNING id`, [id(82), empresa, fecha, hora("08:00"), fixtureAjeno, uid, fixtureEmpresa]);
      const {rows: [propia]} = await db.query("SELECT id FROM public.jornadas WHERE operacion_id = $1", [ultima.jornada_id]);
      await db.query(`CREATE POLICY fixture_jornadas_publica ON public.jornadas FOR ALL TO PUBLIC USING (true);
        CREATE POLICY fixture_fichajes_publica ON public.fichajes FOR ALL TO PUBLIC USING (true)`);
      const cliente = await conectarRol("zx_fichaje_cierre_transaccional_prueba")();
      async function conSesion(claimsDb, run) {
        await cliente.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        try {
          await cliente.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claimsDb)]);
          await run();
        } finally {
          await cliente.query("ROLLBACK");
        }
      }
      const ver = "SELECT id::text FROM public.jornadas ORDER BY id";
      const denegar = async (consulta, params) => conSesion(claims,
        () => assert.rejects(cliente.query(consulta, params), {code: "42501"}));
      const insertarSalida = `INSERT INTO public.fichajes (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id)
        VALUES ($1, $2, $3, $4, $5, $5, $6)`;
      try {
        await conSesion(claims, async () => {
          assert.deepEqual((await cliente.query(ver)).rows, [{id: propia.id}]);
          assert.equal((await cliente.query("UPDATE public.jornadas SET estado = 'cerrada' WHERE id IN ($1, $2)",
            [ajena.id, otraEmpresa.id])).rowCount, 0);
        });
        await conSesion({...claims, session_id: id(92)}, async () => {
          assert.deepEqual((await cliente.query(ver)).rows, []);
        });
        for (const consulta of ["SELECT config_localidad FROM public.jornadas",
          "UPDATE public.jornadas SET usuario_id = 'otro'", "UPDATE public.jornadas SET km_salida = 1",
          "INSERT INTO public.jornadas DEFAULT VALUES", "DELETE FROM public.fichajes", "DELETE FROM public.horas_extra_pro",
          "UPDATE public.horas_extra_pro SET estado = 'pagada'", "UPDATE public.horas_extra_pro SET observacion = 'fixture'",
          "SELECT id FROM public.usuarios", "SELECT origen FROM public.agenda_eventos",
          "INSERT INTO public.agenda_eventos VALUES ('allcalor-pruebas', 'fichaje_extra')",
          "SELECT * FROM public.fichajes_id_seq", "SELECT zx_fichaje_apertura_privada.fuentes_laborales_completas()"]) {
          await denegar(consulta);
        }
        await denegar(insertarSalida, [uid, empresa, ajena.id, "salida", ultima.fecha, id(654)]);
        await denegar(insertarSalida, [uid, empresa, propia.id, "entrada", ultima.fecha, id(654)]);
        await denegar(insertarSalida, [uid, empresa, propia.id, "salida", ultima.fecha, fixtureAjeno]);
        await denegar(insertarSalida + ", ($1, $2, $3, $4, $5, $5, $7)",
          [uid, empresa, propia.id, "salida", ultima.fecha, id(654), id(655)]);
        await denegar("UPDATE public.jornadas SET estado = 'cerrada', salida = $1 WHERE id = $2", [ultima.fecha, propia.id]);
        await denegar(`INSERT INTO public.horas_extra_pro (usuario_id, empresa_id, jornada_id, fecha, estado, tipo, minutos)
          VALUES ($1, $2, $3, $4, 'pendiente_trabajador', 'normal', 45)`, [uid, empresa, propia.id, fecha]);

        const colision = await flujo.transporte.cierre({token, body: {...peticionCierre, operacion_id: fixtureAjeno}});
        assert.equal(colision.body.codigo, "ZX_CIERRE_REQUIERE_COTEJO");
        const cierreHistorico = crearConexionMovimientosPruebas({...opciones, habilitar: true,
          conectarCierre: conectarRol("zx_fichaje_cierre_prueba"), acreditarAusencias: async () => null});
        const ajeno = await cierreHistorico.cierre({token, body: peticionCierre});
        assert.equal(ajeno.body.codigo, "ZX_SERVIDOR_NO_VALIDO");
        await db.query(`CREATE POLICY cierre_fixture_oculto ON public.fichajes AS RESTRICTIVE
          FOR SELECT TO zx_fichaje_cierre_transaccional_prueba USING (false)`);
        try {
          const parcial = await flujo.transporte.cierre({token, body: peticionCierre});
          assert.equal(parcial.body.codigo, "ZX_HISTORIAL_INVALIDO");
        } finally {
          await db.query("DROP POLICY cierre_fixture_oculto ON public.fichajes");
        }
        fallarExtra = true;
        const fallo = await flujo.transporte.cierre({token, body: peticionCierre});
        assert.equal(fallo.body.codigo, "ZX_SERVICIO_NO_DISPONIBLE");
        assert.deepEqual(await total(), {jornadas: 3, fichajes: 5, extras: 0});
        assert.equal((await db.query("SELECT estado FROM public.jornadas WHERE id = $1", [propia.id])).rows[0].estado, "abierta");
      } finally {
        fallarExtra = false;
        await cliente.end();
        await db.query(`DROP POLICY fixture_jornadas_publica ON public.jornadas;
          DROP POLICY fixture_fichajes_publica ON public.fichajes`);
        await db.query("DELETE FROM public.jornadas WHERE operacion_id IN ($1, $2)", [fixtureAjeno, fixtureEmpresa]);
      }
    });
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

    assert.equal((await flujo.transporte.cierre({token, body: peticionCierre})).body.codigo, "ZX_CIERRE_REQUIERE_COTEJO");
    const entradaAdicional = {jornada_id: id(301), operacion_id: id(302), fecha: hora("17:05"), confirmar_continuacion: false};
    const exigeConfirmacion = await flujo.transporte.apertura({token, body: entradaAdicional});
    assert.equal(exigeConfirmacion.body.codigo, "ZX_CONTINUACION_REQUIERE_CONFIRMACION");
    await t.test("dos cuentas no pueden confirmar UUID cruzados simultáneamente", async () => {
      const cuentas = [claims, {...claims, sub: id(72), session_id: id(92)}];
      const ids = [id(621), id(622)];
      const clientes = await Promise.all(cuentas.map(() => conectar()));
      try {
        await Promise.all(clientes.map(async (cliente, i) => {
          await cliente.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
          await cliente.query("SET LOCAL ROLE zx_fichaje_apertura_prueba");
          await cliente.query("SELECT set_config('request.jwt.claims', $1, true), set_config('zx_fixture.sesion', $2, true)",
            [JSON.stringify(cuentas[i]), cuentas[i].session_id]);
          assert.equal((await cliente.query("SELECT zx_fichaje_apertura_privada.uuids_libres($1,$2) AS libres", ids)).rows[0].libres, true);
        }));
        const jornadas = await Promise.all(clientes.map(async (cliente, i) => {
          const {rows: [fila]} = await cliente.query(`INSERT INTO public.jornadas
            (usuario_id, empresa_id, estado, fecha, entrada, created_at, operacion_id)
            VALUES ($1, $2, 'abierta', $3, $4, $4, $5) RETURNING id`, [id(81 + i), empresa, fecha, hora("17:05"), ids[i]]);
          return fila.id;
        }));
        const resultados = await Promise.allSettled(clientes.map(async (cliente, i) => {
          await cliente.query(`INSERT INTO public.fichajes (usuario_id, empresa_id, jornada_id, tipo, created_at, fecha, operacion_id)
            VALUES ($1, $2, $3, 'entrada', $4, $4, $5)`, [id(81 + i), empresa, jornadas[i], hora("17:05"), ids[1 - i]]);
          await cliente.query("COMMIT");
        }));
        assert.equal(resultados.filter(r => r.status === "fulfilled").length, 1);
        assert.equal(resultados.find(r => r.status === "rejected")?.reason.code, "40001");
        assert.deepEqual(await total(), {jornadas: 2, fichajes: 7, extras: 1});
      } finally {
        await Promise.all(clientes.map(async cliente => {
          await cliente.query("ROLLBACK");
          await cliente.end();
        }));
        await db.query("DELETE FROM public.fichajes WHERE operacion_id = ANY($1::uuid[])", [ids]);
        await db.query("DELETE FROM public.jornadas WHERE operacion_id = ANY($1::uuid[])", [ids]);
      }
    });
    await db.query(`CREATE POLICY fixture_oculta_festivos ON public.festivos AS RESTRICTIVE
      FOR SELECT TO zx_fichaje_apertura_prueba USING (false)`);
    const calendarioParcial = await flujo.transporte.apertura({token, body: {...entradaAdicional, confirmar_continuacion: true}});
    assert.equal(calendarioParcial.body.codigo, "ZX_CONDICIONES_NO_VERIFICADAS");
    await db.query("DROP POLICY fixture_oculta_festivos ON public.festivos");
    await db.query(`CREATE POLICY fixture_oculta_apertura ON public.jornadas AS RESTRICTIVE
      FOR SELECT TO zx_fichaje_apertura_prueba USING (false)`);
    const incompleta = await flujo.transporte.apertura({token, body: {...entradaAdicional, confirmar_continuacion: true}});
    assert.equal(incompleta.body.codigo, "ZX_HISTORIAL_NO_VERIFICADO");
    assert.deepEqual(await total(), {jornadas: 1, fichajes: 6, extras: 1});
  } finally {
    await db.end();
  }
});
