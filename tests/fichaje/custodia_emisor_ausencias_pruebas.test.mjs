import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";
import test from "node:test";

import {crearAcreditadorAusencias} from "../../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs";
import {cargarEmisorAusencias, provisionarClaveEmisorAusencias}
  from "../../server/fichaje/custodia_emisor_ausencias_pruebas_v1001.mjs";

const usuario_id = "10000000-0000-4000-8000-000000000081";
const alcance = {empresa_id: "allcalor-pruebas", usuario_id, fecha: "2026-12-09"};
const emisor = "zx-ausencias-pruebas-fixture";
const datos = {version: 1, id: "10000000-0000-4000-8000-000000000501", ...alcance, emisor,
  referencia: "revision-ficticia", emitida_en: "2026-12-09T08:00:00.000Z", vence_en: "2026-12-09T18:00:00.000Z"};

async function custodia(t) {
  const directorio = await mkdtemp(join("/tmp", "zx-custodia-fixture-"));
  const secreto = randomBytes(32);
  t.after(async () => {
    secreto.fill(0);
    await rm(directorio, {recursive: true, force: true});
  });
  return {directorio, obtenerSecreto: async () => secreto};
}

test("creación exclusiva y cifrada; el firmante recargado devuelve solo firma, clave pública y huella", async t => {
  const opciones = await custodia(t);
  const resultados = await Promise.allSettled([provisionarClaveEmisorAusencias(opciones), provisionarClaveEmisorAusencias(opciones)]);
  assert.equal(resultados.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(resultados.find(r => r.status === "rejected").reason.code, "EEXIST");
  const publico = resultados.find(r => r.status === "fulfilled").value;
  assert.deepEqual(Object.keys(publico).sort(), ["clavePublica", "huella"]);
  assert.match(publico.clavePublica, /^-----BEGIN PUBLIC KEY-----/);
  const archivos = await readdir(opciones.directorio);
  assert.equal(archivos.length, 1);
  const ruta = join(opciones.directorio, archivos[0]);
  assert.equal((await stat(ruta)).mode & 0o777, 0o600);
  const cabeceraCifrada = (await readFile(ruta, "ascii")).startsWith("-----BEGIN ENCRYPTED PRIVATE KEY-----");
  assert.equal(cabeceraCifrada, true);

  const habilitado = await cargarEmisorAusencias({...opciones, emisor,
    autorizar: async p => p.referencia === "revision-ficticia" && p.usuario_id === usuario_id});
  assert.equal(habilitado.huella, publico.huella);
  assert.deepEqual(Object.keys(habilitado).sort(), ["clavePublica", "firmar", "huella"]);
  await assert.rejects(habilitado.firmar({...datos, referencia: "sin-revision"}), /Emisión no autorizada/);
  await assert.rejects(habilitado.firmar({...datos, emisor: "otro"}), /Emisión no autorizada/);
  const documento = await habilitado.firmar(datos);
  const acreditar = crearAcreditadorAusencias({usuariosPiloto: [usuario_id], emisores: {[emisor]: publico.clavePublica},
    leerVigente: async () => documento, reloj: () => Date.parse("2026-12-09T09:00:00.000Z")});
  assert.deepEqual(await acreditar(null, alcance), {...alcance, ausencias_completas: true});
});

test("rechaza directorios abiertos, permisos de archivo excesivos, enlaces y secreto incorrecto", async t => {
  const opciones = await custodia(t);
  await chmod(opciones.directorio, 0o755);
  await assert.rejects(provisionarClaveEmisorAusencias(opciones), /Custodia privada/);
  await chmod(opciones.directorio, 0o700);
  await assert.rejects(provisionarClaveEmisorAusencias({...opciones, obtenerSecreto: async () => Buffer.alloc(20)}), /32 bytes/);
  await provisionarClaveEmisorAusencias(opciones);
  const [nombre] = await readdir(opciones.directorio);
  const ruta = join(opciones.directorio, nombre);
  const cargar = {...opciones, emisor, autorizar: async () => false};
  await chmod(ruta, 0o640);
  await assert.rejects(cargarEmisorAusencias(cargar), /Archivo de custodia/);
  await chmod(ruta, 0o600);
  await assert.rejects(cargarEmisorAusencias({...cargar, obtenerSecreto: async () => randomBytes(32)}), /desbloquear/);
  const otro = join(opciones.directorio, "otro.pem");
  await rm(ruta);
  await symlink(otro, ruta);
  await assert.rejects(cargarEmisorAusencias(cargar), {code: "ELOOP"});
});


test("la custodia aborta dentro de un repositorio antes de generar la clave", async t => {
  const opciones = await custodia(t);
  await mkdir(join(opciones.directorio, ".git"));
  await writeFile(join(opciones.directorio, ".git", "HEAD"), "ref: refs/heads/fixture\n");
  const privada = join(opciones.directorio, "separada");
  await mkdir(privada, {mode: 0o700});
  await assert.rejects(provisionarClaveEmisorAusencias({...opciones, directorio: privada}), /fuera de cualquier repositorio/);
  assert.deepEqual(await readdir(privada), []);
});
