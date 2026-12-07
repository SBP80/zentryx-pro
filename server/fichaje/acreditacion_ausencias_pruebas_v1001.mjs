// Acreditación de servidor para el piloto. La clave privada pertenece al emisor autorizado.
import {createPrivateKey, createPublicKey, KeyObject, sign, verify} from "node:crypto";
import {constants} from "node:fs";
import {lstat, mkdtemp, open, rename, rm, writeFile} from "node:fs/promises";
import {isAbsolute, join} from "node:path";
import {fechaLocal} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";

const EMPRESA = "allcalor-pruebas";
const DOMINIO = "ZX-FICHAJE-AUSENCIAS-PRUEBAS-V1";
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const REFERENCIA = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CAMPOS = ["version", "id", "empresa_id", "usuario_id", "fecha", "emisor", "referencia", "emitida_en", "vence_en"];
const MAX_BYTES = 4096;

function clavesExactas(objeto, claves) {
  return objeto && typeof objeto === "object" && Object.keys(objeto).length === claves.length &&
    claves.every(clave => Object.hasOwn(objeto, clave));
}

const coincide = (valor, patron) => typeof valor === "string" && patron.test(valor);
const alcanceValido = a => a?.empresa_id === EMPRESA && coincide(a.usuario_id, UUID) && coincide(a.fecha, FECHA);

function instante(valor) {
  if (!coincide(valor, INSTANTE)) return NaN;
  const tiempo = Date.parse(valor);
  return Number.isFinite(tiempo) && new Date(tiempo).toISOString() === valor ? tiempo : NaN;
}

function periodo(datos) {
  if (!clavesExactas(datos, CAMPOS) || datos.version !== 1 || !alcanceValido(datos) ||
      !coincide(datos.id, UUID) || !coincide(datos.emisor, REFERENCIA) || !coincide(datos.referencia, REFERENCIA)) return null;
  const desde = instante(datos.emitida_en), hasta = instante(datos.vence_en);
  if (!Number.isFinite(desde) || !Number.isFinite(hasta) || hasta <= desde || hasta - desde > 86_400_000 ||
      fechaLocal(desde) !== datos.fecha || fechaLocal(hasta - 1) !== datos.fecha) return null;
  return {desde, hasta};
}

const mensaje = datos => Buffer.from(JSON.stringify([DOMINIO, ...CAMPOS.map(campo => datos[campo])]), "utf8");

export function firmarAcreditacionAusencias(datos, clavePrivada) {
  if (!periodo(datos)) throw new TypeError("Acreditación de ausencias no válida");
  const clave = clavePrivada instanceof KeyObject ? clavePrivada : createPrivateKey(clavePrivada);
  if (clave.type !== "private" || clave.asymmetricKeyType !== "ed25519") throw new TypeError("Clave privada Ed25519 requerida");
  return {datos: {...datos}, firma: sign(null, mensaje(datos), clave).toString("base64url")};
}

function cargarClavePublica(entrada) {
  if (!(entrada instanceof KeyObject) && (typeof entrada !== "string" || !entrada.startsWith("-----BEGIN PUBLIC KEY-----"))) {
    throw new TypeError("Clave pública Ed25519 requerida");
  }
  const clave = entrada instanceof KeyObject ? entrada : createPublicKey(entrada);
  if (clave.type !== "public" || clave.asymmetricKeyType !== "ed25519") throw new TypeError("Clave pública Ed25519 requerida");
  return clave;
}

export function crearAcreditadorAusencias({emisores, usuariosPiloto, leerVigente, reloj = Date.now}) {
  if (typeof leerVigente !== "function" || typeof reloj !== "function" || !Array.isArray(usuariosPiloto) ||
      !usuariosPiloto.length || !usuariosPiloto.every(id => coincide(id, UUID))) throw new TypeError("Piloto de ausencias no configurado");
  const usuarios = new Set(usuariosPiloto);
  const claves = new Map(Object.entries(emisores ?? {}).map(([id, clave]) => [id, cargarClavePublica(clave)]));
  if (!claves.size) throw new TypeError("Emisor de acreditaciones no configurado");

  return async function acreditarAusencias(db, alcance) {
    if (!alcanceValido(alcance) || !usuarios.has(alcance.usuario_id)) return null;
    try {
      const documento = await leerVigente(db, alcance);
      if (!clavesExactas(documento, ["datos", "firma"])) return null;
      const {datos, firma} = documento;
      const vigencia = periodo(datos), clave = claves.get(datos?.emisor), ahora = reloj();
      if (!vigencia || !clave || !Number.isFinite(ahora) || ahora < vigencia.desde || ahora >= vigencia.hasta ||
          datos.usuario_id !== alcance.usuario_id || datos.fecha !== alcance.fecha || !coincide(firma, /^[A-Za-z0-9_-]{86}$/)) {
        return null;
      }
      const bytes = Buffer.from(firma, "base64url");
      if (bytes.toString("base64url") !== firma || !verify(null, mensaje(datos), clave, bytes)) return null;
      return {empresa_id: EMPRESA, usuario_id: alcance.usuario_id, fecha: alcance.fecha, ausencias_completas: true};
    } catch {
      return null;
    }
  };
}

// Registro privado del servidor. La lectura consulta el fichero y su marca de revocación en cada intento.
export function crearRegistroAcreditacionesAusencias(directorio) {
  if (!isAbsolute(directorio)) throw new TypeError("Ruta absoluta del registro de ausencias requerida");
  const ruta = alcance => join(directorio, `${alcance.usuario_id}.${alcance.fecha}.json`);
  const marca = id => join(directorio, `${id}.revocada`);

  async function leerVigente(_, alcance) {
    if (!alcanceValido(alcance)) return null;
    const archivo = await open(ruta(alcance), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let documento;
    try {
      const stat = await archivo.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) return null;
      const bytes = Buffer.alloc(MAX_BYTES + 1);
      const {bytesRead} = await archivo.read(bytes);
      if (bytesRead > MAX_BYTES) return null;
      documento = JSON.parse(bytes.toString("utf8", 0, bytesRead));
    } finally {
      await archivo.close();
    }
    if (!coincide(documento?.datos?.id, UUID)) return null;
    try {
      await lstat(marca(documento.datos.id));
      return null;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      return documento;
    }
  }

  async function publicar(documento) {
    if (!clavesExactas(documento, ["datos", "firma"]) || !periodo(documento.datos) ||
        !coincide(documento.firma, /^[A-Za-z0-9_-]{86}$/)) throw new TypeError("Documento de ausencias no válido");
    const temporal = await mkdtemp(join(directorio, ".acreditacion-"));
    try {
      const archivo = join(temporal, "acreditacion.json");
      await writeFile(archivo, JSON.stringify(documento), {mode: 0o640, flag: "wx"});
      await rename(archivo, ruta(documento.datos));
    } finally {
      await rm(temporal, {recursive: true, force: true});
    }
  }

  async function revocar(id) {
    if (!coincide(id, UUID)) throw new TypeError("Identificador de acreditación no válido");
    try {
      await writeFile(marca(id), "", {mode: 0o640, flag: "wx"});
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }
  }

  return Object.freeze({leerVigente, publicar, revocar});
}

// Lector para un bucket privado de Pruebas. El servidor obtiene la sesión del lector restringido.
const BASE_AUTH = "https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1";
const BASE_STORAGE = "https://vgjojudvojnhmnmmlhnz.supabase.co/storage/v1/object/authenticated/zx-fichaje-acreditaciones-pruebas";
const MAX_REVOCACIONES_BYTES = 16_384;

async function descargarJson(fetcher, ruta, headers, maxBytes) {
  const respuesta = await fetcher(`${BASE_STORAGE}/${ruta}`, {
    method: "GET", headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3000)
  });
  const cuerpo = respuesta.body?.getReader();
  if (!cuerpo) return null;
  try {
    if (!respuesta.ok || Number(respuesta.headers.get("content-length")) > maxBytes) return null;
    const partes = [];
    let total = 0;
    for (;;) {
      const {done, value} = await cuerpo.read();
      if (done) return JSON.parse(Buffer.concat(partes, total).toString("utf8"));
      total += value.byteLength;
      if (total > maxBytes) return null;
      partes.push(value);
    }
  } finally {
    await cuerpo.cancel();
  }
}

export function crearLectorAcreditacionesStorage({lectorId, clavePublica, obtenerToken, fetcher = globalThis.fetch} = {}) {
  if (!coincide(lectorId, UUID) || !coincide(clavePublica, /^sb_publishable_[A-Za-z0-9_-]+$/) ||
      typeof obtenerToken !== "function" || typeof fetcher !== "function") {
    throw new TypeError("El lector privado de acreditaciones de Pruebas requiere una identidad de servidor");
  }

  return async function leerVigente(_, alcance) {
    if (!alcanceValido(alcance)) return null;
    try {
      const token = await obtenerToken();
      if (!coincide(token, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)) return null;
      // Supabase verifica la firma del JWT. Aquí se delimita qué credencial puede enviar el lector.
      const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
      if (claims.iss !== BASE_AUTH || claims.sub !== lectorId ||
          claims.role !== "authenticated" || claims.is_anonymous !== false) return null;
      const headers = {apikey: clavePublica, Authorization: `Bearer ${token}`, "Cache-Control": "no-cache"};
      const ruta = `${alcance.usuario_id}/${alcance.fecha}.json`;
      const documento = await descargarJson(fetcher, `acreditaciones/${ruta}`, headers, MAX_BYTES);
      if (!coincide(documento?.datos?.id, UUID)) return null;
      // Ausencia e inaccesibilidad del índice de revocaciones bloquean la acreditación.
      const indice = await descargarJson(fetcher, `revocaciones/${ruta}`, headers, MAX_REVOCACIONES_BYTES);
      if (!clavesExactas(indice, ["version", "revocadas"]) || indice.version !== 1 ||
          !Array.isArray(indice.revocadas) || !indice.revocadas.every(id => coincide(id, UUID))) return null;
      return indice.revocadas.some(id => id.toLowerCase() === documento.datos.id.toLowerCase()) ? null : documento;
    } catch {
      return null;
    }
  };
}
