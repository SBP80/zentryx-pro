import assert from "node:assert/strict";
import {generateKeyPairSync} from "node:crypto";
import {mkdtemp, rm, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {crearAcreditadorAusencias, crearLectorAcreditacionesStorage, crearRegistroAcreditacionesAusencias, firmarAcreditacionAusencias}
  from "../../server/fichaje/acreditacion_ausencias_pruebas_v1001.mjs";

const usuario_id = "10000000-0000-4000-8000-000000000081";
const otraCuenta = "10000000-0000-4000-8000-000000000082";
const alcance = {empresa_id: "allcalor-pruebas", usuario_id, fecha: "2026-12-07"};
const datos = {version: 1, id: "10000000-0000-4000-8000-000000000501", ...alcance,
  emisor: "responsable-fixture", referencia: "control-23", emitida_en: "2026-12-07T08:00:00.000Z",
  vence_en: "2026-12-07T18:00:00.000Z"};
const claves = generateKeyPairSync("ed25519");
const firmado = firmarAcreditacionAusencias(datos, claves.privateKey);
const configuracion = {emisores: {[datos.emisor]: claves.publicKey}, usuariosPiloto: [usuario_id, otraCuenta],
  reloj: () => Date.parse("2026-12-07T09:00:00.000Z")};
const acreditar = (documento, opciones = {}) => crearAcreditadorAusencias({...configuracion,
  leerVigente: async () => documento, ...opciones});
const verificada = {...alcance, ausencias_completas: true};

test("firma Ed25519 válida, emisor configurado y cuenta y fecha exactas", async () => {
  assert.deepEqual(await acreditar(firmado)(null, alcance), verificada);
  assert.equal(await acreditar(firmado)(null, {...alcance, usuario_id: otraCuenta}), null);
  assert.equal(await acreditar(firmado)(null, {...alcance, fecha: "2026-12-08"}), null);
  assert.equal(await acreditar(firmado)(null, {...alcance, empresa_id: "allcalor"}), null);
  assert.equal(await acreditar(firmado, {usuariosPiloto: [otraCuenta]})(null, alcance), null);
});

test("rechaza documento manipulado, emisor ajeno, firma incorrecta y campos extra", async () => {
  const otraClave = generateKeyPairSync("ed25519");
  for (const documento of [
    null, {...firmado, datos: {...datos, referencia: "alterada"}},
    firmarAcreditacionAusencias(datos, otraClave.privateKey),
    firmarAcreditacionAusencias({...datos, emisor: "otro"}, claves.privateKey),
    {...firmado, firma: `${firmado.firma}=`}, {...firmado, extra: true}
  ]) {
    assert.equal(await acreditar(documento)(null, alcance), null);
  }
  assert.throws(() => acreditar(firmado, {emisores: {[datos.emisor]: claves.privateKey}}), /Clave pública/);
});

test("emisión inclusiva y vencimiento exclusivo dentro del día civil de Madrid", async () => {
  const desde = Date.parse(datos.emitida_en), hasta = Date.parse(datos.vence_en);
  assert.equal(await acreditar(firmado, {reloj: () => desde - 1})(null, alcance), null);
  assert.deepEqual(await acreditar(firmado, {reloj: () => desde})(null, alcance), verificada);
  assert.deepEqual(await acreditar(firmado, {reloj: () => hasta - 1})(null, alcance), verificada);
  assert.equal(await acreditar(firmado, {reloj: () => hasta})(null, alcance), null);
  assert.doesNotThrow(() => firmarAcreditacionAusencias({...datos, vence_en: "2026-12-07T23:00:00.000Z"}, claves.privateKey));
  assert.throws(() => firmarAcreditacionAusencias({...datos, vence_en: "2026-12-07T23:00:00.001Z"}, claves.privateKey));
  assert.throws(() => firmarAcreditacionAusencias({...datos, emitida_en: "2026-12-06T22:59:59.999Z"}, claves.privateKey));
  assert.throws(() => firmarAcreditacionAusencias({...datos, fecha: "2026-02-30"}, claves.privateKey));
});

test("el registro se consulta en cada intento y una revocación impide restaurar el documento anterior", async t => {
  const directorio = await mkdtemp(join(tmpdir(), "zx-registro-ausencias-"));
  t.after(() => rm(directorio, {recursive: true, force: true}));
  const registro = crearRegistroAcreditacionesAusencias(directorio);
  const consultar = crearAcreditadorAusencias({...configuracion, leerVigente: registro.leerVigente});
  assert.equal(await consultar(null, alcance), null);
  await registro.publicar(firmado);
  assert.deepEqual(await consultar(null, alcance), verificada);
  await registro.revocar(datos.id);
  await registro.revocar(datos.id);
  await registro.publicar(firmado);
  assert.equal(await consultar(null, alcance), null);
  await registro.publicar(firmarAcreditacionAusencias({...datos, id: "10000000-0000-4000-8000-000000000502"}, claves.privateKey));
  assert.deepEqual(await consultar(null, alcance), verificada);
});

test("un archivo malformado, sobredimensionado o enlazado bloquea el intento", async t => {
  const directorio = await mkdtemp(join(tmpdir(), "zx-registro-ausencias-"));
  t.after(() => rm(directorio, {recursive: true, force: true}));
  const registro = crearRegistroAcreditacionesAusencias(directorio);
  const consultar = crearAcreditadorAusencias({...configuracion, leerVigente: registro.leerVigente});
  const ruta = join(directorio, `${usuario_id}.${datos.fecha}.json`);
  await writeFile(ruta, "[");
  assert.equal(await consultar(null, alcance), null);
  await writeFile(ruta, " ".repeat(4097));
  assert.equal(await consultar(null, alcance), null);
  await rm(ruta);
  const fuente = join(directorio, "fixture.json");
  await writeFile(fuente, JSON.stringify(firmado));
  await symlink(fuente, ruta);
  assert.equal(await consultar(null, alcance), null);
});

const lectorId = "10000000-0000-4000-8000-000000000057";
const baseStorage = "https://vgjojudvojnhmnmmlhnz.supabase.co/storage/v1/object/authenticated/zx-fichaje-acreditaciones-pruebas";
const rutaStorage = `${usuario_id}/${datos.fecha}.json`;
const claimsLector = {iss: "https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1",
  sub: lectorId, role: "authenticated", is_anonymous: false};
const tokenFixture = claims => `ejemplo.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.firma`;

function lectorFixture({objetos, token = tokenFixture(claimsLector)} = {}) {
  const llamadas = [];
  const leerVigente = crearLectorAcreditacionesStorage({lectorId, clavePublica: "sb_publishable_fixture",
    obtenerToken: async () => token,
    async fetcher(ruta, opciones) {
      llamadas.push({ruta, opciones});
      const objeto = objetos.get(ruta);
      return objeto === undefined ? new Response("", {status: 404}) : new Response(objeto);
    }});
  return {llamadas, comprobar: crearAcreditadorAusencias({...configuracion, leerVigente})};
}

test("el registro persistente se relee entre instancias y la revocación impide restaurar una firma anterior", async () => {
  const acreditacion = `${baseStorage}/acreditaciones/${rutaStorage}`;
  const revocaciones = `${baseStorage}/revocaciones/${rutaStorage}`;
  const objetos = new Map([[acreditacion, JSON.stringify(firmado)]]);
  const primero = lectorFixture({objetos});
  assert.equal(await primero.comprobar(null, alcance), null);
  objetos.set(revocaciones, JSON.stringify({version: 1, revocadas: []}));
  assert.deepEqual(await primero.comprobar(null, alcance), verificada);
  objetos.set(revocaciones, JSON.stringify({version: 1, revocadas: [datos.id.toUpperCase()]}));
  objetos.set(acreditacion, JSON.stringify(firmado));
  const segundo = lectorFixture({objetos});
  assert.equal(await segundo.comprobar(null, alcance), null);
  for (const {opciones} of [...primero.llamadas, ...segundo.llamadas]) {
    assert.equal(opciones.method, "GET");
    assert.equal(opciones.cache, "no-store");
    assert.equal(opciones.redirect, "error");
    assert.equal(opciones.headers.Authorization, `Bearer ${tokenFixture(claimsLector)}`);
  }
});

test("el lector privado rechaza el índice incompleto, objetos demasiado grandes y credenciales ajenas", async () => {
  const acreditacion = `${baseStorage}/acreditaciones/${rutaStorage}`;
  const revocaciones = `${baseStorage}/revocaciones/${rutaStorage}`;
  const objetos = new Map([[acreditacion, JSON.stringify(firmado)]]);
  const lector = lectorFixture({objetos});
  for (const indice of ["[", "{}", " ".repeat(16385), JSON.stringify({version: 1, revocadas: [null]})]) {
    objetos.set(revocaciones, indice);
    assert.equal(await lector.comprobar(null, alcance), null);
  }
  objetos.set(revocaciones, JSON.stringify({version: 1, revocadas: []}));
  objetos.set(acreditacion, " ".repeat(4097));
  assert.equal(await lector.comprobar(null, alcance), null);
  for (const cambios of [{role: "service_role"}, {iss: "https://fixture.invalid/auth/v1"}, {sub: otraCuenta}, {is_anonymous: true}]) {
    const ajeno = lectorFixture({objetos, token: tokenFixture({...claimsLector, ...cambios})});
    assert.equal(await ajeno.comprobar(null, alcance), null);
    assert.deepEqual(ajeno.llamadas, []);
  }
});
