import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {extname} from "node:path";
import {test} from "node:test";
import {devices, webkit} from "playwright";

const sitio = new URL("../../pruebas/fichaje-local/", import.meta.url);
const ruta = "/historial-propio-pruebas/index.html";
const supabase = "https://vgjojudvojnhmnmmlhnz.supabase.co";
const rpc = "/rest/v1/rpc/zx_historial_propio_pruebas_v1";
const cuentas = [
  {email: "a@example.invalid", auth: "10000000-0000-4000-8000-000000000081", usuario: "20000000-0000-4000-8000-000000000081", dia: "2026-12-01"},
  {email: "b@example.invalid", auth: "10000000-0000-4000-8000-000000000082", usuario: "20000000-0000-4000-8000-000000000082", dia: "2026-12-02"}
].map(cuenta => ({...cuenta, token: randomBytes(12).toString("base64url") + ".fixture.local"}));
const reloj = "2026-12-09T15:00:00.000Z";
const movimiento = (dia, tipo, hora, id) => ({
  id: `30000000-0000-4000-8000-00000000000${id}`, tipo, fecha: `${dia}T${hora}:00.000Z`
});
const cuerpo = cuenta => ({
  version: 1, entorno: "pruebas", empresa_id: "allcalor-pruebas", propietario: cuenta.auth,
  usuario_id: cuenta.usuario, leida_en: reloj, cobertura_completa: true, otras_jornadas_abiertas: false,
  escritura_permitida: false, borrado_local_permitido: false, sincronizacion_dispositivo_verificada: false,
  jornadas: [{id: "40000000-0000-4000-8000-000000000001", fecha: cuenta.dia, festivo: false,
    eventos: [movimiento(cuenta.dia, "entrada", "08:00", 1), movimiento(cuenta.dia, "salida", "16:00", 2)]}]
});

test("Safari móvil presenta solo el historial propio y lo elimina al cerrar la sesión", async t => {
  const servidor = createServer(async (req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    if (req.method !== "GET" || !/^\/(?:historial-propio-pruebas|src\/core|original-v1001)\/[a-z0-9._-]+$/.test(path)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const archivo = await readFile(new URL(path.slice(1), sitio), "utf8");
      const tipos = {".mjs": "text/javascript", ".html": "text/html", ".css": "text/css"};
      res.writeHead(200, {"Content-Type": tipos[extname(path)], "Cache-Control": "no-store"});
      res.end(path.endsWith("config.mjs") ? 'export const clavePublica = "sb_publishable_ficticia";' : archivo);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => servidor.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => servidor.close(resolve)));
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const context = await browser.newContext(devices["iPhone 13"]);
  let devolverCuentaAjena = false;
  let bloqueado = null;
  let liberar = null;
  let notificarConsulta = null;
  const peticiones = [];
  const inesperadas = [];
  await context.exposeBinding("zxHistorialFixture", async (_source, {url, method, headers, body}) => {
    const u = new URL(url);
    if (u.origin !== supabase || method !== "POST") {
      inesperadas.push(u.pathname);
      return {status: 500};
    }
    peticiones.push(u.pathname);
    if (u.pathname === "/auth/v1/token" && u.searchParams.get("grant_type") === "password") {
      const cuenta = cuentas.find(item => item.email === body.email);
      assert.ok(cuenta);
      assert.equal(headers.authorization, undefined);
      return {status: 200, datos: {
        user: {id: cuenta.auth, is_anonymous: false, role: "authenticated"},
        access_token: cuenta.token, expires_in: 3600
      }};
    }
    if (u.pathname === rpc) {
      const cuenta = cuentas.find(item => headers.authorization === `Bearer ${item.token}`);
      assert.ok(cuenta);
      assert.deepEqual(body, {});
      if (bloqueado) {
        notificarConsulta();
        await bloqueado;
      }
      return {status: 200, datos: cuerpo(devolverCuentaAjena ? cuentas[0] : cuenta)};
    }
    inesperadas.push(u.pathname);
    return {status: 500};
  });
  await context.addInitScript(fecha => {
    const RealDate = Date;
    Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [fecha])); }
      static now() { return RealDate.parse(fecha); }
    };
    globalThis.fetch = async (url, opciones) => {
      const r = await window.zxHistorialFixture({
        url, method: opciones?.method, headers: Object.fromEntries(new Headers(opciones?.headers)),
        body: JSON.parse(opciones?.body ?? "null")
      });
      return new Response(JSON.stringify(r.datos ?? {}), {status: r.status});
    };
  }, reloj);
  await context.route(`${supabase}/**`, r => { inesperadas.push(r.request().url()); return r.abort(); });
  const page = await context.newPage();
  const errores = [];
  page.on("pageerror", error => errores.push(error.message));
  await page.goto(`http://127.0.0.1:${servidor.address().port}${ruta}`);
  const aviso = mensaje => page.getByRole("status").getByText(mensaje, {exact: true}).waitFor();
  const acceder = async cuenta => {
    await page.getByLabel("Correo de la cuenta ficticia").fill(cuenta.email);
    await page.getByLabel("Contraseña").fill(randomBytes(18).toString("base64url"));
    await page.getByRole("button", {name: "Entrar y consultar"}).click();
  };
  const vacio = async () => {
    assert.equal(await page.locator("#historial").isVisible(), false);
    assert.equal(await page.locator("#jornadas").textContent(), "");
    assert.equal(await page.locator("#clave").inputValue(), "");
  };

  await acceder(cuentas[0]);
  await aviso("Historial propio verificado.");
  assert.deepEqual(await page.locator("#jornadas h3").allTextContents(), ["01/12/2026"]);
  await page.getByRole("button", {name: "Cerrar sesión"}).click();
  await aviso("Sesión cerrada.");
  await vacio();

  devolverCuentaAjena = true;
  await acceder(cuentas[1]);
  await aviso("No se pudo verificar el historial de esta cuenta.");
  await vacio();
  devolverCuentaAjena = false;
  await acceder(cuentas[1]);
  await aviso("Historial propio verificado.");
  assert.deepEqual(await page.locator("#jornadas h3").allTextContents(), ["02/12/2026"]);
  await page.getByRole("button", {name: "Cerrar sesión"}).click();
  await vacio();

  bloqueado = new Promise(resolve => { liberar = resolve; });
  const consultaPendiente = new Promise(resolve => { notificarConsulta = resolve; });
  t.after(() => liberar());
  await acceder(cuentas[0]);
  await consultaPendiente;
  await page.getByRole("button", {name: "Cerrar sesión"}).click();
  liberar();
  await aviso("Sesión cerrada.");
  await vacio();
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  assert.equal(peticiones.filter(path => path === rpc).length, 4);
  assert.deepEqual(inesperadas, []);
  assert.deepEqual(errores, []);
});
