import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import {extname,join,resolve} from "node:path";
import {test} from "node:test";
import {devices,webkit} from "playwright";

test("V1007 permite sesión y cotejo online sin emisor, con la captura offline desactivada",async t=>{
 const temporal=await mkdtemp(join(tmpdir(),"zx-acceso-online-webkit-"));
 t.after(()=>rm(temporal,{recursive:true,force:true}));
 const key=join(temporal,"fixture-key.pem"),cert=join(temporal,"fixture-cert.pem");
 execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost",
  "-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",cert],{stdio:"ignore"});
 const raiz=resolve("pruebas/fichaje-local");
 const tipos={".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".html":"text/html",
  ".webmanifest":"application/manifest+json",".svg":"image/svg+xml"};
 const server=createServer({key:await readFile(key),cert:await readFile(cert)},async (req,res)=>{
  const ruta=new URL(req.url,"https://127.0.0.1").pathname.slice(1);
  if(req.method!=="GET"||! /^(?:vinculado-v1007|original-v1001|src\/core)\/[a-z0-9._-]+$/.test(ruta)){
   res.writeHead(404).end();return;
  }
  try{
   const contenido=await readFile(join(raiz,ruta));
   res.writeHead(200,{"Cache-Control":"no-store","Content-Type":tipos[extname(ruta)]});
   res.end(ruta==="vinculado-v1007/config.js"?contenido.toString().replace('clavePublica:""','clavePublica:"sb_publishable_ficticia"'):contenido);
  }catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origen="https://127.0.0.1:"+server.address().port;
 const browser=await webkit.launch();
 t.after(()=>browser.close());
 const context=await browser.newContext({...devices["iPhone 13"],ignoreHTTPSErrors:true});
 const errores=[],peticiones=[],inesperadas=[];
 const authId="10000000-0000-4000-8000-000000000075";
 const usuarioId="10000000-0000-4000-8000-000000000076";
 const token=Array.from({length:3},()=>randomBytes(12).toString("base64url")).join(".");
 const fecha="2026-12-09T08:30:00.000Z";
 let denegarHistorial=true;
 await context.exposeBinding("zxPeticionFixture",async (_source,{url,method,headers,cuerpo})=>{
  const u=new URL(url);
  if(u.origin!=="https://vgjojudvojnhmnmmlhnz.supabase.co"||method!=="POST"){
   inesperadas.push(u.pathname);return {status:500};
  }
  peticiones.push(u.pathname);
  if(u.pathname==="/auth/v1/token"&&u.searchParams.get("grant_type")==="password"){
   assert.equal(cuerpo.email,"piloto@example.invalid");
   assert.equal(headers.authorization,undefined);
   return {status:200,datos:{user:{id:authId,is_anonymous:false,role:"authenticated"},access_token:token,expires_in:3600}};
  }
  if(u.pathname==="/rest/v1/rpc/zx_historial_movimientos_pruebas_v1"){
   assert.equal(headers.authorization,"Bearer "+token);
   assert.deepEqual(cuerpo,{});
   if(denegarHistorial)return {status:403,datos:{}};
   return {status:200,datos:{
    version:1,entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:authId,usuario_id:usuarioId,
    leida_en:fecha,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,
    borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[]
   }};
  }
  inesperadas.push(u.pathname);return {status:500};
 });
 await context.addInitScript(({fecha,authId,usuarioId})=>{
  const RealDate=Date;
  Date=class extends RealDate{
   constructor(...args){super(...(args.length?args:[fecha]));}
   static now(){return RealDate.parse(fecha);}
  };
  localStorage.setItem("zx_fichaje_cuenta_v1007",JSON.stringify({
   entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:authId,usuario_id:usuarioId
  }));
  window.fetch=async (url,opciones)=>{
   const r=await window.zxPeticionFixture({
    url,method:opciones?.method,headers:Object.fromEntries(new Headers(opciones?.headers)),
    cuerpo:JSON.parse(opciones?.body??"null")
   });
   return new Response(JSON.stringify(r.datos??{}),{status:r.status});
  };
 },{fecha,authId,usuarioId});
 await context.route("https://vgjojudvojnhmnmmlhnz.supabase.co/**",route=>{
  inesperadas.push(new URL(route.request().url()).pathname);
  return route.abort();
 });
 const page=await context.newPage();
 page.on("pageerror",error=>errores.push(error.message));
 await page.goto(origen+"/vinculado-v1007/index.html");
 const texto=(id,esperado)=>page.waitForFunction(([id,esperado])=>document.getElementById(id).textContent.includes(esperado),[id,esperado]);
 const acceso=async()=>{
  await page.locator("#correo").fill("piloto@example.invalid");
  await page.locator("#clave").fill(randomBytes(18).toString("base64url"));
  await page.locator("#entrar").click();
 };
 assert.equal(await page.locator("#abrir-local").isVisible(),false);
 await texto("offline","Interfaz preparada para abrir");
 assert.equal(await page.locator("#entrar").isEnabled(),true);
 await acceso();
 await texto("aviso","Sesión no válida");
 assert.equal(await page.locator("#registro").isVisible(),false);

 denegarHistorial=false;
 await acceso();
 await page.locator("#registro").waitFor({state:"visible"});
 await texto("aviso","Sesión de Pruebas verificada");
 assert.equal(await page.locator("#vincular").isVisible(),false);
 assert.equal(await page.locator("#clave").inputValue(),"");
 await page.locator('button[data-tipo="entrada"]').click();
 await texto("aviso","guardado localmente");
 assert.equal(await page.locator("#cotejar").isEnabled(),true);
 await page.locator("#cotejar").click();
 await texto("aviso","Envío desactivado");

 await context.setOffline(true);
 await texto("conexion","Sin conexión");
 await texto("offline","Conéctate a Internet para fichar");
 assert.equal(await page.locator('button[data-tipo="salida"]').isDisabled(),true);
 assert.equal(await page.locator("#cotejar").isDisabled(),true);
 await page.locator("#salir").click();
 assert.equal(await page.locator("#abrir-local").isVisible(),false);
 await context.setOffline(false);
 await acceso();
 await texto("estado","Trabajando");
 await texto("pendientes","1 movimientos guardados");
 assert.ok(peticiones.filter(x=>x.startsWith("/rest/v1/rpc/")).length>=4);
 assert.deepEqual(inesperadas,[]);
 assert.deepEqual(errores,[]);
});
