import assert from "node:assert/strict";
import {test} from "node:test";
import {IDBFactory} from "fake-indexeddb";
import {crearAccesoHistorialPropioPruebas} from "../../pruebas/fichaje-local/src/core/acceso_historial_pruebas_v1007.mjs";
import {crearAdaptadorHistorialPropio} from "../../pruebas/fichaje-local/src/core/adaptador_historial_pruebas_v1001.mjs";
import {crearRegistroVinculado} from "../../pruebas/fichaje-local/src/core/registro_vinculado_v1001.mjs";
import {crearCoordinador} from "../../pruebas/fichaje-local/src/core/coordinador_movimientos_v1001.mjs";

const base = "https://vgjojudvojnhmnmmlhnz.supabase.co";
const rpc = "/rest/v1/rpc/zx_historial_propio_pruebas_v1";
const empresa = "allcalor-pruebas";
const inicio = Date.parse("2026-12-10T07:00:00Z");
const id = n => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const perfiles = [
  {correo: "operario-a@example.invalid", auth: id(81), usuario: id(91), fecha: "2026-12-01", token: "fixture.a.pruebas"},
  {correo: "operario-b@example.invalid", auth: id(82), usuario: id(92), fecha: "2026-12-02", token: "fixture.b.pruebas"}
];

function preparar() {
  let instante = inicio;
  let conectado = true;
  let secuencia = 100;
  const indexedDB = new IDBFactory();
  const peticiones = [];
  let intentosEnvio = 0;
  const ahora = () => new Date(instante).toISOString();
  const historial = perfil => ({
    version: 1, entorno: "pruebas", empresa_id: empresa, propietario: perfil.auth,
    usuario_id: perfil.usuario, leida_en: ahora(), cobertura_completa: true,
    otras_jornadas_abiertas: false, escritura_permitida: false, borrado_local_permitido: false,
    sincronizacion_dispositivo_verificada: false,
    jornadas: [{
      id: id(11), fecha: perfil.fecha, festivo: false,
      eventos: [
        {id: id(12), tipo: "entrada", fecha: perfil.fecha + "T07:00:00.000Z"},
        {id: id(13), tipo: "salida", fecha: perfil.fecha + "T15:00:00.000Z"}
      ]
    }]
  });
  const acceso = crearAccesoHistorialPropioPruebas({
    clavePublica: "sb_publishable_ficticia", reloj: () => instante,
    fetcher: async (url, opts) => {
      assert.equal(conectado, true, "la captura local no debe intentar conectarse");
      const destino = new URL(url);
      assert.equal(destino.origin, base);
      assert.equal(opts.method, "POST");
      peticiones.push(destino.pathname);
      if (destino.pathname === "/auth/v1/token") {
        assert.equal(destino.search, "?grant_type=password");
        const perfil = perfiles.find(p => p.correo === JSON.parse(opts.body).email);
        assert.ok(perfil);
        return Response.json({
          user: {id: perfil.auth, role: "authenticated", is_anonymous: false},
          access_token: perfil.token, expires_in: 3600
        });
      }
      assert.equal(destino.pathname, rpc);
      assert.deepEqual(JSON.parse(opts.body), {});
      const perfil = perfiles.find(p => "Bearer " + p.token === opts.headers.Authorization);
      assert.ok(perfil);
      return Response.json(historial(perfil));
    }
  });
  const propio = crearAdaptadorHistorialPropio({sesion: acceso.sesion, rpc: acceso.rpc, ahora});
  const deps = {indexedDB, sesion: propio.cuenta, leerServidor: propio.leerServidor, ahora,
    online: () => conectado, nuevoId: () => id(++secuencia)};
  const abrirRegistro = () => crearRegistroVinculado(deps);
  const cotejar = registro => crearCoordinador({
    ...deps, leerLocal: registro.leerLocal,
    enviar: async () => { intentosEnvio++; throw Error("El ensayo no envía fichajes"); }
  });
  async function entrar(perfil) {
    await acceso.entrar(perfil.correo, "fixture");
    await propio.cargar();
    const registro = abrirRegistro();
    await registro.inicializar();
    return registro;
  }
  return {entrar, abrirRegistro, cotejar, peticiones, acceso, propio,
    cambiarRed: valor => { conectado = valor; },
    avanzar: minutos => { instante += minutos * 60_000; },
    envios: () => intentosEnvio};
}

test("un operario puede preparar la captura local desde su historial sin permisos de escritura", async () => {
  const p = preparar();
  const registro = await p.entrar(perfiles[0]);
  const anterior = (await registro.leerLocal()).local.jornadas;
  assert.deepEqual(anterior.map(j => j.fecha), ["2026-12-01"]);
  assert.deepEqual((await registro.leerLocal()).vinculaciones, []);
  const lecturas = p.peticiones.length;
  const entrada = await registro.marcar("entrada");
  assert.equal(entrada.confirmado_servidor, false);

  p.cambiarRed(false);
  for (const tipo of ["inicio_descanso", "fin_descanso", "inicio_comida", "fin_comida", "salida"]) {
    p.avanzar(5);
    const movimiento = await registro.marcar(tipo);
    assert.equal(movimiento.estado, "guardado_local");
    assert.equal(movimiento.confirmado_servidor, false);
  }
  const captura = await registro.leerLocal();
  assert.deepEqual(captura.local.jornadas.slice(0, 1), anterior);
  assert.equal(captura.vinculaciones.length, 6);
  assert.ok(captura.vinculaciones.every(v => v.propietario === perfiles[0].auth && v.usuario_id === perfiles[0].usuario));
  assert.equal(new Set(captura.vinculaciones.map(v => v.operacion_id)).size, 6);
  assert.equal((await p.cotejar(registro).sincronizar()).codigo, "ZX_SIN_CONEXION");
  assert.equal(p.peticiones.length, lecturas);

  p.avanzar(60);
  assert.equal(p.acceso.sesion(), null);
  await assert.rejects(registro.leerLocal(), {codigo: "ZX_SESION_INVALIDA"});
  await assert.rejects(registro.marcar("entrada"), {codigo: "ZX_SESION_INVALIDA"});
  assert.equal(p.peticiones.length, lecturas);

  p.cambiarRed(true);
  p.acceso.cerrarLocal();
  const otro = await p.entrar(perfiles[1]);
  assert.deepEqual((await otro.leerLocal()).local.jornadas.map(j => j.fecha), ["2026-12-02"]);
  assert.deepEqual((await otro.leerLocal()).vinculaciones, []);
  p.acceso.cerrarLocal();
  const recuperado = await p.entrar(perfiles[0]);
  assert.deepEqual(await recuperado.leerLocal(), captura);
  const estado = await p.cotejar(recuperado).sincronizar();
  assert.equal(estado.codigo, "ZX_ESCRITURA_DESACTIVADA");
  assert.equal(estado.pendientes, 6);
  assert.equal(estado.borrado_local_permitido, false);
  assert.deepEqual(await recuperado.leerLocal(), captura);
  assert.equal(p.envios(), 0);
});

test("sin una primera sesión verificada la apertura offline no crea un registro", async () => {
  const p = preparar();
  p.cambiarRed(false);
  const registro = p.abrirRegistro();
  await assert.rejects(registro.inicializar(), {codigo: "ZX_SESION_INVALIDA"});
  await assert.rejects(registro.marcar("entrada"), {codigo: "ZX_SESION_INVALIDA"});
  assert.equal(p.peticiones.length, 0);
  assert.equal(p.envios(), 0);
});
