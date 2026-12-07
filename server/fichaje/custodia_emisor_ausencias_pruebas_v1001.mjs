// Provisionamiento y firma en el servidor de Pruebas. El secreto de cifrado se inyecta por separado.
import {createHash, createPrivateKey, createPublicKey, generateKeyPairSync} from "node:crypto";
import {constants} from "node:fs";
import {link, lstat, mkdtemp, open, realpath, rm, writeFile} from "node:fs/promises";
import {dirname, isAbsolute, join} from "node:path";
import {firmarAcreditacionAusencias} from "./acreditacion_ausencias_pruebas_v1001.mjs";

const ARCHIVO = "emisor-ed25519.pk8.pem";
const MAX_PEM = 4096;
const EMISOR = /^zx-ausencias-pruebas-[a-z0-9][a-z0-9-]{0,40}$/;

function propietarioPrivado(stat, modo) {
  return typeof process.getuid === "function" && stat.uid === process.getuid() && (stat.mode & 0o777) === modo;
}

async function rutaCustodia(directorio) {
  if (typeof directorio !== "string" || !isAbsolute(directorio)) throw new TypeError("Se requiere una ruta absoluta de custodia");
  const stat = await lstat(directorio);
  if (!stat.isDirectory() || !propietarioPrivado(stat, 0o700)) throw new Error("Custodia privada del servidor no verificada");
  const resuelto = await realpath(directorio);
  let carpeta = resuelto;
  for (;;) {
    try {
      const marca = await lstat(join(carpeta, ".git"));
      if (marca.isDirectory()) await lstat(join(carpeta, ".git", "HEAD"));
      throw new Error("La custodia debe quedar fuera de cualquier repositorio");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    const padre = dirname(carpeta);
    if (padre === carpeta) break;
    carpeta = padre;
  }
  return join(resuelto, ARCHIVO);
}

async function obtenerFrase(obtenerSecreto) {
  if (typeof obtenerSecreto !== "function") throw new TypeError("Proveedor de secreto de servidor requerido");
  const secreto = await obtenerSecreto();
  if (!Buffer.isBuffer(secreto) || secreto.length < 32 || secreto.length > 256) {
    throw new TypeError("Se requiere un secreto aleatorio de servidor de al menos 32 bytes");
  }
  return Buffer.from(secreto);
}

function datosPublicos(clave) {
  const huella = createHash("sha256").update(clave.export({type: "spki", format: "der"})).digest("base64url");
  return Object.freeze({clavePublica: clave.export({type: "spki", format: "pem"}), huella});
}

export async function provisionarClaveEmisorAusencias({directorio, obtenerSecreto}) {
  const destino = await rutaCustodia(directorio);
  const frase = await obtenerFrase(obtenerSecreto);
  let temporal;
  try {
    temporal = await mkdtemp(join(dirname(destino), ".emisor-"));
    const {privateKey, publicKey} = generateKeyPairSync("ed25519");
    const cifrada = privateKey.export({type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: frase});
    const archivo = join(temporal, ARCHIVO);
    await writeFile(archivo, cifrada, {mode: 0o600, flag: "wx", flush: true});
    // El enlace publica la clave de forma atómica y falla si ya existe un destino.
    await link(archivo, destino);
    const carpeta = await open(dirname(destino), constants.O_RDONLY | constants.O_DIRECTORY);
    try {
      await carpeta.sync();
    } finally {
      await carpeta.close();
    }
    return datosPublicos(publicKey);
  } finally {
    frase.fill(0);
    if (temporal) await rm(temporal, {recursive: true, force: true});
  }
}

export async function cargarEmisorAusencias({directorio, obtenerSecreto, emisor, autorizar}) {
  if (typeof emisor !== "string" || !EMISOR.test(emisor) || typeof autorizar !== "function") {
    throw new TypeError("Emisor de Pruebas y autorización privada requeridos");
  }
  const ruta = await rutaCustodia(directorio);
  const archivo = await open(ruta, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let privada;
  try {
    const stat = await archivo.stat();
    if (!stat.isFile() || !propietarioPrivado(stat, 0o600) || stat.size > MAX_PEM) throw new Error("Archivo de custodia no verificado");
    const cifrada = Buffer.alloc(MAX_PEM + 1);
    const {bytesRead} = await archivo.read(cifrada);
    if (bytesRead > MAX_PEM || !cifrada.subarray(0, bytesRead).toString("ascii").startsWith("-----BEGIN ENCRYPTED PRIVATE KEY-----")) {
      throw new Error("Se requiere una clave PKCS#8 cifrada");
    }
    const frase = await obtenerFrase(obtenerSecreto);
    try {
      privada = createPrivateKey({key: cifrada.subarray(0, bytesRead), passphrase: frase});
      if (privada.asymmetricKeyType !== "ed25519") throw new Error("Tipo de clave incompatible");
    } catch {
      throw new Error("No se pudo desbloquear la clave de custodia");
    } finally {
      frase.fill(0);
    }
  } finally {
    await archivo.close();
  }

  return Object.freeze({...datosPublicos(createPublicKey(privada)),
    async firmar(datos) {
      const peticion = Object.freeze({...datos});
      if (peticion.emisor !== emisor || await autorizar(peticion) !== true) throw new Error("Emisión no autorizada");
      return firmarAcreditacionAusencias(peticion, privada);
    }});
}
