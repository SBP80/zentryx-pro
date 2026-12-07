// Lecturas del candidato de apertura, dentro de la transacción serializable del llamador.
import {estadoInicial, fechaLocal, revisar} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
import {aplicaFestivoAvisos} from "../informes/fuentes_laborales.mjs";
import {resolverSnapshotApertura} from "./condiciones_laborales_candidato_v1001.mjs";

export const ZX_VERSION = "1001";
const EMPRESA = "allcalor-pruebas";
const CONDICIONES = "ZX_CONDICIONES_NO_VERIFICADAS";
const HISTORIAL = "ZX_HISTORIAL_NO_VERIFICADO";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const AMBITOS = ["empresa", "local", "provincial", "autonomico", "nacional"];
const GEO = {local: "localidad", provincial: "provincia", autonomico: "comunidad"};

const CAMPOS_HORARIO = ["empresa_id", "usuario_id", "activo", "anio", "laboral_meta", "entrada", "hora_entrada",
  "salida", "hora_salida", "descanso_min", "minutos_descanso", "precio_extra", "precio_extra_nocturna", "precio_extra_festiva"];

async function leerHorarios(db, usuarioId, rolAcotado) {
  let horario = "to_jsonb(h)";
  if (rolAcotado) {
    // Conserva variantes históricas de nombre sin solicitar SELECT de la fila entera.
    const {rows} = await db.query(`SELECT attname FROM pg_attribute
      WHERE attrelid = 'public.horarios_usuario'::regclass AND attnum > 0 AND NOT attisdropped`);
    const disponibles = new Set(rows.map(({attname}) => attname));
    const campos = CAMPOS_HORARIO.filter(campo => disponibles.has(campo));
    horario = `jsonb_build_object(${campos.map(campo => `'${campo}', h.${campo}`).join(", ")})`;
  }
  return (await db.query(`SELECT ${horario} AS horario FROM public.horarios_usuario h
    WHERE h.usuario_id = $1 AND h.activo IS TRUE LIMIT 2`, [usuarioId])).rows;
}

function fallar(codigo) {
  throw Object.assign(Error(codigo), {codigo});
}

const normalizar = valor => String(valor ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const mismoDia = (fila, alcance) => fila?.usuario_id === alcance.usuario_id &&
  fila.empresa_id === alcance.empresa_id && fila.fecha === alcance.fecha;

function festivoPrincipal(filas, geo) {
  const aplicables = [];
  for (const fila of filas) {
    const ambito = normalizar(fila.ambito || fila.tipo || (fila.origen === "empresa" ? "empresa" : "nacional"));
    if (!fila.empresa_id && (ambito === "empresa" || normalizar(fila.origen) === "empresa")) continue;
    const campo = GEO[ambito];
    if (!AMBITOS.includes(ambito) || (campo && !normalizar(fila[campo]))) fallar("ZX_CALENDARIO_INVALIDO");
    if (aplicaFestivoAvisos(fila, geo)) aplicables.push({...fila, ambito});
  }
  aplicables.sort((a, b) => AMBITOS.indexOf(a.ambito) - AMBITOS.indexOf(b.ambito));
  const [principal, siguiente] = aplicables;
  // El plan actual solo representa festivos que computan como tales, con un ámbito inequívoco.
  if (principal && (principal.computa_extra !== true || principal.ambito === siguiente?.ambito)) {
    fallar("ZX_CALENDARIO_INVALIDO");
  }
  return principal?.ambito ?? null;
}

function aMilisegundos(instante) {
  // El plan actual exige precisión de milisegundos. Una fecha más precisa requiere revisión.
  if (typeof instante !== "string" || !/\.\d{3}000Z$/.test(instante)) fallar(HISTORIAL);
  return instante.slice(0, -4) + "Z";
}

// La función autenticada de historial acredita cobertura bajo RLS en la misma transacción.
async function consultarHistorial(db, identidad) {
  const {rows: [fila]} = await db.query("SELECT public.zx_historial_movimientos_pruebas_v1() AS historial");
  const historial = fila?.historial;
  if (historial?.version !== 1 || historial.entorno !== identidad.entorno ||
      historial.propietario !== identidad.propietario || historial.usuario_id !== identidad.usuario_id ||
      historial.empresa_id !== identidad.empresa_id || historial.cobertura_completa !== true ||
      historial.otras_jornadas_abiertas !== false || historial.escritura_permitida !== false ||
      historial.borrado_local_permitido !== false || historial.sincronizacion_dispositivo_verificada !== false) {
    fallar(HISTORIAL);
  }
  let estado;
  try {
    estado = revisar({...estadoInicial(), jornadas: historial.jornadas});
  } catch {
    fallar(HISTORIAL);
  }
  return {jornadas: historial.jornadas, abiertas: estado.abierta ? 1 : 0};
}

// La fuente del servidor debe acreditar la cobertura para esta identidad y fecha, en la misma conexión.
export function crearLectorContextoApertura({leerCoberturaLaboral, cotejarHistorialConRls = false, rolAcotado = false} = {}) {
  return async function leerContexto(db, {identidad, peticion}) {
    const {usuario_id, empresa_id, propietario, sesion_id} = identidad ?? {};
    if (identidad?.entorno !== "pruebas" || empresa_id !== EMPRESA ||
        ![usuario_id, propietario, sesion_id].every(id => typeof id === "string" && UUID.test(id)) ||
        identidad.sesion_vigente !== true || identidad.fichaje_autorizado !== true) {
      fallar("ZX_SESION_INVALIDA");
    }
    if (typeof leerCoberturaLaboral !== "function") fallar(CONDICIONES);

    const [entorno] = (await db.query(`SELECT transaction_timestamp() AS ahora,
      current_setting('transaction_isolation') = 'serializable' AS serializable,
      NOT (row_security_active('public.config_empresa') OR row_security_active('public.horarios_usuario')
        OR row_security_active('public.festivos')) AS laboral_completa,
      NOT (row_security_active('public.jornadas') OR row_security_active('public.fichajes')) AS historial_completo`)).rows;
    // Una política que puede ocultar filas impide distinguir un resultado vacío de una lectura parcial.
    if (entorno?.serializable !== true) fallar(CONDICIONES);
    if (rolAcotado) {
      const {rows: [fuentes]} = await db.query("SELECT zx_fichaje_apertura_privada.fuentes_laborales_completas() AS completas");
      if (fuentes?.completas !== true) fallar(CONDICIONES);
    } else if (entorno.laboral_completa !== true) fallar(CONDICIONES);
    let historialAcreditado = null;
    if (rolAcotado || entorno.historial_completo !== true) {
      if (cotejarHistorialConRls !== true) fallar(HISTORIAL);
      historialAcreditado = await consultarHistorial(db, identidad);
    }
    const leida_en = entorno.ahora.toISOString();
    const fecha = fechaLocal(peticion.fecha);
    const alcance = Object.freeze({usuario_id, empresa_id, fecha});

    const empresas = (await db.query(`SELECT empresa_id, laboral FROM public.config_empresa
      WHERE empresa_id = $1 LIMIT 2`, [empresa_id])).rows;
    // horarios_usuario se vincula al UUID de usuario resuelto por el autorizador de empresa.
    const horarios = await leerHorarios(db, usuario_id, rolAcotado);
    if (empresas.length !== 1 || horarios.length !== 1) fallar(CONDICIONES);

    const empresa = empresas[0];
    const {horario} = horarios[0];
    const cobertura = await leerCoberturaLaboral(db, alcance, {identidad, empresa, horario});
    if (!mismoDia(cobertura, alcance) || cobertura.calendario_completo !== true ||
        cobertura.ausencias_completas !== true || !Array.isArray(cobertura.ausencias) ||
        cobertura.ausencias.length !== 0 || !Array.isArray(cobertura.controles) || cobertura.controles.length !== 1) {
      fallar(CONDICIONES);
    }
    let snapshot;
    try {
      snapshot = resolverSnapshotApertura({empresa, horario, control: cobertura.controles[0], fecha});
    } catch (error) {
      if (error?.codigo === "ZX_CONFIG_NO_VERIFICADA") fallar(CONDICIONES);
      throw error;
    }
    const geo = {pais: snapshot.config_pais, comunidad: snapshot.config_comunidad,
      provincia: snapshot.config_provincia, localidad: snapshot.config_localidad};
    const festivos = (await db.query(`SELECT empresa_id, pais, comunidad, provincia, localidad, ambito, tipo, origen, computa_extra
      FROM public.festivos WHERE fecha = $1::date
      AND (empresa_id = $2 OR empresa_id IS NULL OR empresa_id = '')`,
    [fecha, empresa_id])).rows;
    const tipo_festivo = festivoPrincipal(festivos, geo);
    const festivo = tipo_festivo !== null;
    if (cobertura.festivo !== undefined && cobertura.festivo !== festivo) fallar("ZX_CALENDARIO_INVALIDO");

    const params = [usuario_id, empresa_id, fecha];
    const [estado] = (await db.query(`SELECT
      (SELECT count(*)::int FROM public.jornadas WHERE usuario_id = $1 AND empresa_id = $2
        AND estado = 'abierta') AS jornadas_abiertas,
      (EXISTS (SELECT 1 FROM public.jornadas WHERE usuario_id = $1 AND empresa_id = $2
        AND operacion_id IN ($4::uuid, $5::uuid)) OR EXISTS (SELECT 1 FROM public.fichajes
        WHERE usuario_id = $1 AND empresa_id = $2 AND operacion_id IN ($4::uuid, $5::uuid))) AS conflicto_operacion,
      EXISTS (SELECT 1 FROM public.fichajes f LEFT JOIN public.jornadas j
        ON j.id = f.jornada_id AND j.usuario_id = f.usuario_id AND j.empresa_id = f.empresa_id
        WHERE f.usuario_id = $1 AND f.empresa_id = $2
        AND ((f.created_at AT TIME ZONE 'Europe/Madrid')::date = $3::date
          OR (f.fecha AT TIME ZONE 'Europe/Madrid')::date = $3::date)
        AND (j.fecha IS DISTINCT FROM $3::date OR f.fecha IS DISTINCT FROM f.created_at)) AS fichaje_incoherente`,
    [...params, peticion.jornada_id, peticion.operacion_id])).rows;
    if (estado.fichaje_incoherente) fallar(HISTORIAL);

    const camposJornada = [...Object.keys(snapshot), "usuario_id", "empresa_id", "fecha", "estado", "operacion_id",
      "config_origen", "segundos_objetivo", "segundos_trabajados", "tipo_ausencia", "minutos_justificados", "es_festivo"];
    const jornadaJson = `jsonb_build_object(${camposJornada.map(campo => `'${campo}', j.${campo}`).join(", ")})`;
    const jornadas = (await db.query(`SELECT ${jornadaJson} AS jornada,
      to_char(j.entrada AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS entrada,
      to_char(j.salida AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS salida,
      (SELECT count(*) FILTER (WHERE f.tipo = 'entrada') = 1
          AND count(*) FILTER (WHERE f.tipo = 'entrada' AND f.created_at = j.entrada) = 1
          AND count(*) FILTER (WHERE f.tipo = 'salida') = 1
          AND count(*) FILTER (WHERE f.tipo = 'salida' AND f.created_at = j.salida) = 1
        FROM public.fichajes f WHERE f.jornada_id = j.id AND f.usuario_id = j.usuario_id
          AND f.empresa_id = j.empresa_id) AS extremos_cotejados
      FROM public.jornadas j WHERE j.usuario_id = $1 AND j.empresa_id = $2
        AND (j.fecha = $3::date OR (j.entrada AT TIME ZONE 'Europe/Madrid')::date = $3::date)
      ORDER BY j.entrada, j.id`, params)).rows;
    const acreditadas = historialAcreditado && new Map(historialAcreditado.jornadas
      .filter(jornada => jornada.fecha === fecha).map(jornada => [jornada.id, jornada]));
    if (acreditadas && (acreditadas.size !== jornadas.length || historialAcreditado.abiertas !== estado.jornadas_abiertas)) {
      fallar(HISTORIAL);
    }
    const cerradas = [];
    for (const {jornada, entrada, salida, extremos_cotejados} of jornadas) {
      if (acreditadas) {
        const acreditada = acreditadas.get(jornada.operacion_id);
        const ultimo = acreditada?.eventos.at(-1);
        if (!acreditada || acreditada.eventos[0].fecha !== entrada || acreditada.festivo !== jornada.es_festivo ||
            (ultimo.tipo === "salida" ? ultimo.fecha : null) !== salida) fallar(HISTORIAL);
        acreditadas.delete(jornada.operacion_id);
      }
      if (!mismoDia(jornada, alcance) || fechaLocal(aMilisegundos(entrada)) !== fecha) fallar(HISTORIAL);
      if (jornada.estado === "abierta") continue;
      if (jornada.estado !== "cerrada" || extremos_cotejados !== true) fallar(HISTORIAL);
      const configuracion = Object.fromEntries(Object.keys(snapshot).map(campo => [campo, jornada[campo]]));
      cerradas.push({...configuracion, ...alcance, entrada: aMilisegundos(entrada), salida: aMilisegundos(salida),
        estado: jornada.estado, operacion_id: jornada.operacion_id, config_origen: jornada.config_origen,
        segundos_objetivo: jornada.segundos_objetivo, segundos_trabajados: jornada.segundos_trabajados,
        tipo_ausencia: jornada.tipo_ausencia, minutos_justificados: jornada.minutos_justificados, es_festivo: jornada.es_festivo});
    }

    const idsSolicitados = new Set([peticion.jornada_id, peticion.operacion_id]);
    const conflictoAcreditado = historialAcreditado?.jornadas.some(jornada => idsSolicitados.has(jornada.id) ||
      jornada.eventos.some(evento => idsSolicitados.has(evento.id))) ?? false;
    const {rows: [reloj]} = await db.query("SELECT clock_timestamp() AS ahora");
    const leido = {...alcance, leida_en, verificado: true};
    return {ahora: reloj.ahora.toISOString(), condiciones: {...leido, horario_verificado: true, calendario_verificado: true,
      ausencias_verificadas: true, sin_ausencias: true, bloquear_fichaje: false, festivo, tipo_festivo,
      objetivo_seg: festivo ? 0 : snapshot.config_minutos_dia * 60, snapshot},
    historial: {...leido, cobertura_completa: true, jornadas_abiertas: estado.jornadas_abiertas,
      conflicto_operacion: estado.conflicto_operacion || conflictoAcreditado, cerradas}};
  };
}
