// Pantalla real en WebKit; intercepta todas las peticiones de Supabase.
// No utiliza credenciales ni datos reales.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {webkit} from "playwright";
const base=resolve("pruebas/fichaje-local");
const permitidos=new Set(["vinculado-v1001/index.html","vinculado-v1001/app.mjs","vinculado-v1001/vista.css","vinculado-v1001/config.js","vinculado-v1001/sw.js","vinculado-v1001/offline.mjs","vinculado-v1001/manifest.webmanifest","vinculado-v1001/icon.svg","original-v1001/style.css","original-v1001/motor.mjs","original-v1001/estado.mjs",...["acceso_historial_pruebas","enlace_registro_pruebas","adaptador_historial_pruebas","registro_vinculado","coordinador_movimientos","plan_movimientos"].map(n=>"src/core/"+n+"_v1001.mjs")]);
let redServidor=true;
const server=createServer(async(req,res)=>{
 if(!redServidor){res.writeHead(503,{"Cache-Control":"no-store"});return res.end();}
 try{
  const path=new URL(req.url,"http://127.0.0.1").pathname.slice(1);
  if(!permitidos.has(path)){res.writeHead(404);return res.end();}
  res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type",path.endsWith(".html")?"text/html; charset=utf-8":path.endsWith(".css")?"text/css; charset=utf-8":path.endsWith(".webmanifest")?"application/manifest+json":path.endsWith(".svg")?"image/svg+xml":"text/javascript; charset=utf-8");
  if(path==="vinculado-v1001/config.js")return res.end('window.ZX_FICHAJE_PRUEBAS_CONFIG={clavePublica:"sb_publishable_ficticia"};');
  res.end(await readFile(join(base,path)));
 }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,dir=await mkdtemp(join(tmpdir(),"zx-pantalla-webkit-"));
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
let context,lecturas=0,escrituras=0,errores=[],cuenta=1;
async function lanzar(){
 context=await webkit.launchPersistentContext(dir,{headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 // El Service Worker real debe quedar activo. La simulación se hace en fetch
 // de la página, no en context.route, que puede perder peticiones bajo SW.
 await context.exposeBinding("zxRespuestaPrueba",async(_source,{url,method,headers,body})=>{
  const u=new URL(url);
  if(u.origin!=="https://vgjojudvojnhmnmmlhnz.supabase.co"||method!=="POST"){escrituras++;throw Error("Solicitud no permitida");}
  let d;
  if(u.pathname==="/auth/v1/token"&&u.searchParams.get("grant_type")==="password"){
   const email=body.email;cuenta=email.startsWith("otra")?2:1;
   d={user:{id:id(90+cuenta),is_anonymous:false,role:"authenticated"},access_token:"fake.jwt.token",expires_in:3600};
  }else if(u.pathname==="/rest/v1/rpc/zx_historial_movimientos_pruebas_v1"){
   lecturas++;assert.equal(headers.authorization,"Bearer fake.jwt.token");assert.deepEqual(body,{});
   d={version:1,entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:id(90+cuenta),usuario_id:id(100+cuenta),leida_en:new Date().toISOString(),cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[]};
  }else{escrituras++;throw Error("Escritura prohibida");}
  return d;
 });
 await context.addInitScript(()=>{
  window.fetch=async(input,init={})=>{
   const url=new URL(typeof input==="string"?input:input.url,location.href);
   if(!navigator.onLine)throw new TypeError("Sin conexión de prueba");
   if(url.origin!=="https://vgjojudvojnhmnmmlhnz.supabase.co")throw Error("Origen no admitido en fixture");
   const d=await window.zxRespuestaPrueba({url:url.href,method:init.method,headers:Object.fromEntries(new Headers(init.headers)),body:JSON.parse(init.body)});
   return new Response(JSON.stringify(d),{status:200,headers:{"Content-Type":"application/json"}});
  };
 });
 // Defensa adicional: ninguna solicitud externa debe salir realmente.
 await context.route("https://**/*",route=>{escrituras++;return route.abort();});
 const p=context.pages()[0]||await context.newPage();p.on("pageerror",e=>errores.push(e.message));await p.goto(origin+"/vinculado-v1001/index.html");
 await p.locator("#entrar").waitFor({state:"visible"});return p;
}
async function entrar(p,correo="demo@example.invalid"){
 await p.locator("#correo").fill(correo);await p.locator("#clave").fill("ficticia");await p.locator("#entrar").click();
 try{await p.locator("#registro").waitFor({state:"visible",timeout:10000});}catch(e){console.error("Diagnóstico acceso:",await p.locator("#aviso").textContent(),"lecturas:",lecturas,"errores:",errores);throw e;}assert.equal(await p.locator("#clave").inputValue(),"");
}
const ver=async(p,id,texto)=>{await p.waitForFunction(([id,t])=>document.getElementById(id).textContent.includes(t),[id,texto]);};
try{
 let p=await lanzar();assert.equal(await p.locator("#registro").isVisible(),false);
 await p.evaluate(()=>localStorage.setItem("zx_fichaje_local_real_v1","original-intacto"));
 await entrar(p);await ver(p,"estado","Fuera de jornada");console.log("OK 1 acceso y pantalla autenticada");
 await context.setOffline(true);await ver(p,"conexion","Sin conexión");
 for(const [tipo,estado] of [["entrada","Trabajando"],["inicio_descanso","Descanso"],["fin_descanso","Trabajando"],["inicio_comida","Comida"],["fin_comida","Trabajando"],["salida","Fuera de jornada"]]){
  await p.locator('button[data-tipo="'+tipo+'"]').click();await ver(p,"estado",estado);await ver(p,"aviso","guardado localmente");
 }
 await ver(p,"pendientes","6 movimientos");assert.equal(await p.locator("#cotejar").isDisabled(),true);console.log("OK 2 seis movimientos en pantalla sin red");
 await context.setOffline(false);await ver(p,"pendientes","6 movimientos pendientes de envío");assert.equal(escrituras,0);console.log("OK 3 reconexión y cotejo sin envío");
 await p.locator("#salir").click();await p.locator("#acceso").waitFor({state:"visible"});assert.equal(await p.locator("#dias").textContent(),"");assert.equal(await p.locator("#pendientes").textContent(),"");
 await entrar(p,"otra@example.invalid");await ver(p,"pendientes","0 movimientos");await p.locator("#salir").click();await entrar(p);await ver(p,"pendientes","6 movimientos");console.log("OK 4 cambio de cuenta sin exposición de historial");
 await context.close();context=null;p=await lanzar();assert.equal(await p.locator("#registro").isVisible(),false);await entrar(p);await ver(p,"pendientes","6 movimientos");assert.equal(await p.evaluate(()=>localStorage.getItem("zx_fichaje_local_real_v1")),"original-intacto");assert.equal(escrituras,0);assert.ok(lecturas>=5);assert.deepEqual(errores,[]);console.log("OK 5 reinicio, recuperación y original intacto");
 await ver(p,"offline","Interfaz preparada");
 const cache=await p.evaluate(async()=>{const c=await caches.open("zx-fichaje-vinculado-estatico-v1004");return (await c.keys()).map(q=>q.url);});console.log("Recursos de caché visibles en la página:",cache.length);assert.equal(cache.length,16);assert.ok(cache.every(x=>x.startsWith(origin)&&!x.includes("/auth/")&&!x.includes("/rpc/")));
 redServidor=false;await p.reload();await p.locator("#login").waitFor({state:"visible"});await ver(p,"offline","Interfaz preparada");await context.setOffline(true);await ver(p,"offline","Para iniciar una sesión nueva necesitas Internet");assert.equal(await p.locator("#registro").isVisible(),false);assert.equal(await p.locator("#dias").textContent(),"");console.log("OK 6 apertura con servidor no disponible y aviso offline, sin reutilizar sesión ni exponer datos");
 redServidor=true;await context.setOffline(false);await entrar(p);await ver(p,"pendientes","6 movimientos");assert.deepEqual(errores,[]);assert.equal(escrituras,0);console.log("OK 7 recuperación de los pendientes tras la apertura offline");
}finally{if(context)await context.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
