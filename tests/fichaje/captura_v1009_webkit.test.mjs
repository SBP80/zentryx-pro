import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import {extname,join,resolve} from "node:path";
import {test} from "node:test";
import {devices,webkit} from "playwright";

const destino="https://vgjojudvojnhmnmmlhnz.supabase.co";
const piloto="/rest/v1/rpc/zx_historial_movimientos_pruebas_v1";
const propio="/rest/v1/rpc/zx_historial_propio_pruebas_v1";
const tokenUrl="/auth/v1/token";
const reloj="2026-12-09T15:00:00.000Z";
const perfiles=[
 {correo:"a@example.invalid",fecha:"2026-12-01"},
 {correo:"b@example.invalid",fecha:"2026-12-02"}
].map((c,i)=>({...c,auth:`10000000-0000-4000-8000-00000000008${i}`,
 usuario:`20000000-0000-4000-8000-00000000008${i}`,token:`fixture.${i}.test`}));
const respuesta=(c,leida_en)=>({
 version:1,entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:c.auth,usuario_id:c.usuario,
 leida_en,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,
 borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,
 jornadas:c.fecha?[{id:"30000000-0000-4000-8000-000000000001",fecha:c.fecha,festivo:false,eventos:[
  {id:"30000000-0000-4000-8000-000000000002",tipo:"entrada",fecha:c.fecha+"T07:00:00.000Z"},
  {id:"30000000-0000-4000-8000-000000000003",tipo:"salida",fecha:c.fecha+"T15:00:00.000Z"}
 ]}]:[]
});
const sinPermiso={code:"42501",message:"Sesion o permiso no valido"};

test("V1009 conserva seis fichajes provisionales por operario al reabrir WebKit", async t => {
  const temporal = await mkdtemp(join(tmpdir(), "zx-v1009-webkit-"));
  const clave = join(temporal, "key.pem"), cert = join(temporal, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
    "-keyout", clave, "-out", cert], {stdio: "ignore"});

  const contenido = resolve("pruebas/fichaje-local");
  const tipos = {".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css",
    ".html": "text/html", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml"};
  const estaticos = [];
  const server = createServer({key: await readFile(clave), cert: await readFile(cert)}, async (req, res) => {
    const u = new URL(req.url, "https://127.0.0.1");
    const ruta = u.pathname.slice(1);
    if (req.method !== "GET" || !/^(?:vinculado-v1009|original-v1001|src\/core)\/[a-z0-9._-]+$/.test(ruta)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const texto = await readFile(join(contenido, ruta), "utf8");
      estaticos.push(u.pathname + u.search);
      res.writeHead(200, {"Cache-Control": "no-store", "Content-Type": tipos[extname(ruta)]});
      res.end(ruta.endsWith("/config.js") ? texto.replace('clavePublica:""', 'clavePublica:"sb_publishable_ficticia"') : texto);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origen = "https://127.0.0.1:" + server.address().port;
  const peticiones = [], inesperadas = [], errores = [];
  let context;
  t.after(async () => {
    if (context) await context.close();
    await new Promise(resolve => server.close(resolve));
    await rm(temporal, {recursive: true, force: true});
  });

  async function abrirPerfil() {
    context = await webkit.launchPersistentContext(join(temporal, "perfil"), {
      ...devices["iPhone 13"], ignoreHTTPSErrors: true
    });
    await context.exposeBinding("zxPeticionFixture", async (_source, {url, method, headers, cuerpo, ahora}) => {
      const u = new URL(url);
      if (u.origin !== destino || method !== "POST") {
        inesperadas.push(u.pathname);
        return {status: 500};
      }
      peticiones.push(u.pathname);
      if (u.pathname === tokenUrl && u.searchParams.get("grant_type") === "password") {
        const c = perfiles.find(p => p.correo === cuerpo.email);
        assert.ok(c);
        assert.equal(headers.authorization, undefined);
        return {status: 200, datos: {
          user: {id: c.auth, is_anonymous: false, role: "authenticated"}, access_token: c.token, expires_in: 3600
        }};
      }
      const c = perfiles.find(p => headers.authorization === "Bearer " + p.token);
      assert.ok(c);
      assert.deepEqual(cuerpo, {});
      if (u.pathname === piloto) return {status: 403, datos: sinPermiso};
      if (u.pathname === propio) return {status: 200, datos: respuesta(c, ahora)};
      inesperadas.push(u.pathname);
      return {status: 500};
    });
    await context.addInitScript(fecha => {
      const RealDate = Date, inicio = RealDate.parse(fecha);
      window.zxMinutos = 0;
      Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [inicio + window.zxMinutos * 60_000])); }
        static now() { return inicio + window.zxMinutos * 60_000; }
      };
      window.fetch = async (url, opciones) => {
        const r = await window.zxPeticionFixture({
          url, method: opciones?.method, headers: Object.fromEntries(new Headers(opciones?.headers)),
          cuerpo: JSON.parse(opciones?.body ?? "null"), ahora: new Date().toISOString()
        });
        return new Response(JSON.stringify(r.datos ?? {}), {status: r.status});
      };
    }, reloj);
    await context.route(destino + "/**", r => {
      inesperadas.push(r.request().url());
      return r.abort();
    });
    const page = context.pages()[0] ?? await context.newPage();
    page.on("pageerror", error => errores.push(error.message));
    await page.goto(origen + "/vinculado-v1009/index.html?prueba=1009");
    return page;
  }

  const aviso = (p, id, mensaje) => p.waitForFunction(([selector, esperado]) =>
    document.getElementById(selector).textContent.includes(esperado), [id, mensaje]);
  async function entrar(p, perfil) {
    await p.locator("#correo").fill(perfil.correo);
    await p.locator("#clave").fill(randomBytes(18).toString("base64url"));
    await p.locator("#entrar").click();
    await aviso(p, "aviso", "Captura provisional disponible.");
    assert.equal(await p.locator("#cotejar").isVisible(), false);
    assert.equal(await p.locator("#vincular").isVisible(), false);
  }
  async function marcarJornada(p) {
    const movimientos = ["entrada", "inicio_descanso", "fin_descanso", "inicio_comida", "fin_comida", "salida"];
    for (const [i, tipo] of movimientos.entries()) {
      await p.evaluate(minutos => { window.zxMinutos = minutos; }, i + 1);
      const boton = p.locator(`#acciones [data-tipo="${tipo}"]`);
      await boton.waitFor({state: "visible"});
      // El segundo clic se entrega incluso si el render ya ha reemplazado el botón.
      await boton.evaluate(el => { el.click(); el.dispatchEvent(new MouseEvent("click", {bubbles: true})); });
      await aviso(p, "pendientes", `${i + 1} movimientos pendientes de envío.`);
      assert.equal(await p.locator('[data-estado="pendiente"]').count(), i + 1);
    }
    await aviso(p, "estado", "Fuera de jornada");
  }

  let p = await abrirPerfil();
  await aviso(p, "offline", "Interfaz preparada para abrir");
  for (const q of ["/vinculado-v1009/sw.js?v=1009", "/vinculado-v1009/vista.css?v=1009",
    "/src/core/acceso_v1007.mjs?v=1009", "/original-v1001/style.css?v=1001"]) assert.ok(estaticos.includes(q), q);

  await entrar(p, perfiles[0]);
  assert.equal(await p.locator('[data-estado="confirmado"]').count(), 2);
  assert.deepEqual(await p.locator("#dias summary").allTextContents(), ["2026-12-01"]);
  const antes = peticiones.length;
  await context.setOffline(true);
  await aviso(p, "conexion", "Sin conexión");
  await marcarJornada(p);
  assert.equal(peticiones.length, antes);
  assert.equal(await p.locator('[data-estado="confirmado"]').count(), 2);
  const filasGuardadas = await p.locator('[data-estado="pendiente"]').allTextContents();

  await context.close();
  context = null;
  p = await abrirPerfil();
  assert.equal(await p.locator("#registro").isVisible(), false);
  assert.equal(await p.locator("#abrir-local").isVisible(), false);
  assert.equal(await p.locator("#dias").textContent(), "");

  await entrar(p, perfiles[1]);
  assert.deepEqual(await p.locator("#dias summary").allTextContents(), ["2026-12-02"]);
  assert.equal(await p.locator('[data-estado="pendiente"]').count(), 0);
  const antesB = peticiones.length;
  await marcarJornada(p);
  assert.equal(peticiones.length, antesB);
  await p.locator("#salir").click();
  assert.equal(await p.locator("#dias").textContent(), "");

  await entrar(p, perfiles[0]);
  assert.deepEqual(await p.locator("#dias summary").allTextContents(), ["2026-12-09", "2026-12-01"]);
  assert.deepEqual(await p.locator('[data-estado="pendiente"]').allTextContents(), filasGuardadas);
  await context.setOffline(true);
  await p.evaluate(() => { window.zxMinutos += 61; });
  await aviso(p, "aviso", "Sesión caducada");
  assert.equal(await p.locator("#dias").textContent(), "");
  assert.equal(await p.locator("#abrir-local").isVisible(), false);
  assert.deepEqual(inesperadas, []);
  assert.deepEqual(errores, []);
});
