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
 {correo:"piloto@example.invalid",fecha:null},
 {correo:"a@example.invalid",fecha:"2026-12-01"},
 {correo:"b@example.invalid",fecha:"2026-12-02"}
].map((c,i)=>({...c,auth:`10000000-0000-4000-8000-00000000008${i}`,
 usuario:`20000000-0000-4000-8000-00000000008${i}`,token:`fixture.${i}.test`}));
const respuesta=c=>({
 version:1,entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:c.auth,usuario_id:c.usuario,
 leida_en:reloj,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,
 borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,
 jornadas:c.fecha?[{id:"30000000-0000-4000-8000-000000000001",fecha:c.fecha,festivo:false,eventos:[
  {id:"30000000-0000-4000-8000-000000000002",tipo:"entrada",fecha:c.fecha+"T07:00:00.000Z"},
  {id:"30000000-0000-4000-8000-000000000003",tipo:"salida",fecha:c.fecha+"T15:00:00.000Z"}
 ]}]:[]
});
const sinPermiso={code:"42501",message:"Sesion o permiso no valido"};

test("V1008 integra las dos cuentas de solo lectura y conserva el flujo del piloto en Safari móvil",async t=>{
 const temporal=await mkdtemp(join(tmpdir(),"zx-v1008-webkit-"));
 t.after(()=>rm(temporal,{recursive:true,force:true}));
 const clave=join(temporal,"key.pem"),cert=join(temporal,"cert.pem");
 execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost",
  "-addext","subjectAltName=IP:127.0.0.1","-keyout",clave,"-out",cert],{stdio:"ignore"});
 const contenido=resolve("pruebas/fichaje-local");
 const tipos={".js":"application/javascript",".mjs":"application/javascript",".css":"text/css",
  ".html":"text/html",".webmanifest":"application/manifest+json",".svg":"image/svg+xml"};
 const estaticos=[];
 const server=createServer({key:await readFile(clave),cert:await readFile(cert)},async (req,res)=>{
  const u=new URL(req.url,"https://127.0.0.1");
  const ruta=u.pathname.slice(1);
  if(req.method!=="GET"||! /^(?:vinculado-v1008|original-v1001|src\/core)\/[a-z0-9._-]+$/.test(ruta)){
   res.writeHead(404).end();return;
  }
  try{
   const archivo=await readFile(join(contenido,ruta),"utf8");
   estaticos.push(u.pathname+u.search);
   res.writeHead(200,{"Cache-Control":"no-store","Content-Type":tipos[extname(ruta)]});
   res.end(ruta==="vinculado-v1008/config.js"?archivo.replace('clavePublica:""','clavePublica:"sb_publishable_ficticia"'):archivo);
  }catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const browser=await webkit.launch();
 t.after(()=>browser.close());
 const context=await browser.newContext({...devices["iPhone 13"],ignoreHTTPSErrors:true});
 let modo="normal";
 const peticiones=[],inesperadas=[];
 await context.exposeBinding("zxPeticionFixture",async (_source,{url,method,headers,cuerpo})=>{
  const u=new URL(url);
  if(u.origin!==destino||method!=="POST"){inesperadas.push(u.pathname);return {status:500};}
  peticiones.push(u.pathname);
  if(u.pathname===tokenUrl&&u.searchParams.get("grant_type")==="password"){
   const c=perfiles.find(p=>p.correo===cuerpo.email);
   assert.ok(c);
   assert.equal(headers.authorization,undefined);
   return {status:200,datos:{user:{id:c.auth,is_anonymous:false,role:"authenticated"},access_token:c.token,expires_in:3600}};
  }
  const c=perfiles.find(p=>headers.authorization==="Bearer "+p.token);
  assert.ok(c);
  assert.deepEqual(cuerpo,{});
  if(u.pathname===piloto){
   if(modo==="error")return {status:503,datos:{}};
   if(modo==="sesionCaducada")return {status:401,datos:sinPermiso};
   return c.fecha?{status:403,datos:sinPermiso}:{status:200,datos:respuesta(c)};
  }
  if(u.pathname===propio&&c.fecha){
   return {status:200,datos:respuesta(modo==="otraCuenta"?perfiles[1]:c)};
  }
  inesperadas.push(u.pathname);return {status:500};
 });
 await context.addInitScript(fecha=>{
  const RealDate=Date;
  Date=class extends RealDate{
   constructor(...args){super(...(args.length?args:[fecha]));}
   static now(){return RealDate.parse(fecha);}
  };
  window.fetch=async (url,opciones)=>{
   if(new URL(url,location.href).origin===location.origin)throw Error("Petición de escritura inesperada");
   const r=await window.zxPeticionFixture({
    url,method:opciones?.method,headers:Object.fromEntries(new Headers(opciones?.headers)),
    cuerpo:JSON.parse(opciones?.body??"null")
   });
   return new Response(JSON.stringify(r.datos??{}),{status:r.status});
  };
 },reloj);
 await context.route(destino+"/**",r=>{inesperadas.push(r.request().url());return r.abort();});
 const page=await context.newPage();
 const errores=[];
 page.on("pageerror",error=>errores.push(error.message));
 const aviso=(id,esperado)=>page.waitForFunction(([id,esperado])=>document.getElementById(id).textContent.includes(esperado),[id,esperado]);
 const entrar=async c=>{
  await page.locator("#correo").fill(c.correo);
  await page.locator("#clave").fill(randomBytes(18).toString("base64url"));
  await page.locator("#entrar").click();
 };
 const salir=async()=>{
  await page.locator("#salir").click();
  await page.locator("#acceso").waitFor({state:"visible"});
  assert.equal(await page.locator("#dias").textContent(),"");
 };
 const comoTrabajador=async (c,esperado)=>{
  const antes=peticiones.length;
  await entrar(c);
  await aviso("aviso","Historial propio verificado.");
  assert.deepEqual(await page.locator("#dias summary").allTextContents(),[esperado]);
  assert.equal(await page.locator("#panel-registro").isVisible(),false);
  assert.equal(await page.locator("#cotejar").isVisible(),false);
  assert.equal(await page.locator("#vincular").isVisible(),false);
  assert.deepEqual(peticiones.slice(antes),[tokenUrl,piloto,propio]);
  assert.deepEqual(await page.evaluate(()=>indexedDB.databases()),[]);
 };
 await page.goto("https://127.0.0.1:"+server.address().port+"/vinculado-v1008/index.html?prueba=1008");
 await aviso("offline","Interfaz preparada para abrir");
 for(const p of ["/vinculado-v1008/sw.js?v=1008","/vinculado-v1008/app.mjs?v=1008",
  "/vinculado-v1008/config.js?v=1008","/vinculado-v1008/manifest.webmanifest?v=1008",
  "/vinculado-v1008/icon.svg?v=1008","/src/core/acceso_v1007.mjs?v=1008",
  "/original-v1001/style.css?v=1001","/vinculado-v1008/vista.css?v=1001"])assert.ok(estaticos.includes(p),p);

 await comoTrabajador(perfiles[1],"2026-12-01");
 await salir();
 modo="otraCuenta";
 await entrar(perfiles[2]);
 await aviso("aviso","No se pudo completar");
 assert.equal(await page.locator("#dias").textContent(),"");
 modo="normal";
 await comoTrabajador(perfiles[2],"2026-12-02");
 await salir();

 for(const fallo of ["error","sesionCaducada"]){
  const antes=peticiones.length;
  modo=fallo;
  await entrar(perfiles[1]);
  await page.waitForFunction(()=>!document.getElementById("entrar").disabled);
  assert.deepEqual(peticiones.slice(antes),[tokenUrl,piloto]);
  assert.equal(await page.locator("#registro").isVisible(),false);
 }

 modo="normal";
 const antes=peticiones.length;
 await entrar(perfiles[0]);
 await aviso("aviso","Sesión de Pruebas verificada.");
 assert.deepEqual(peticiones.slice(antes),[tokenUrl,piloto,piloto]);
 assert.equal(await page.locator("#panel-registro").isVisible(),true);
 assert.equal(await page.locator("#vincular").isVisible(),false);
 await page.locator("#cotejar").click();
 await aviso("aviso","El historial consultado coincide.");
 await page.locator('button[data-tipo="entrada"]').click();
 await aviso("aviso","guardado localmente");
 await page.locator("#cotejar").click();
 await aviso("aviso","Envío desactivado");
 await salir();
 assert.deepEqual(inesperadas,[]);
 assert.deepEqual(errores,[]);
});
