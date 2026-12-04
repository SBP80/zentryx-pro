// WebKit real, perfil persistente; no utiliza Supabase ni datos de usuarios.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {webkit} from "playwright";
const base=resolve("pruebas/fichaje-local");
const permitidos=new Set(["/src/core/registro_vinculado_v1001.mjs","/src/core/coordinador_movimientos_v1001.mjs","/src/core/plan_movimientos_v1001.mjs","/original-v1001/motor.mjs","/original-v1001/estado.mjs"]);
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZX prueba local</title><script type="module" src="/fixture.mjs"></script>';
const fixture="import {crearRegistroVinculado} from \"/src/core/registro_vinculado_v1001.mjs\";\nimport {crearCoordinador} from \"/src/core/coordinador_movimientos_v1001.mjs\";\nconst id=n=>\"10000000-0000-4000-8000-\"+String(n).padStart(12,\"0\");\nlet s={entorno:\"pruebas\",empresa_id:\"allcalor-pruebas\",propietario:id(90),usuario_id:id(91),generacion:\"1\"};\nlet clock=\"2026-12-04T07:00:00.000Z\",lecturas=0,envios=0;\nconst deps={indexedDB,sesion:()=>s,online:()=>navigator.onLine,ahora:()=>clock,nuevoId:()=>crypto.randomUUID(),leerServidor:async x=>{lecturas++;return {...x,version:1,leida_en:clock,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[]};}};\nconst registro=crearRegistroVinculado(deps);\nconst coord=crearCoordinador({...deps,leerLocal:registro.leerLocal,enviar:async()=>{envios++;throw Error(\"Escritura prohibida en fixture\");}});\nwindow.zx={...registro,sincronizar:coord.sincronizar,clock:v=>{clock=\"2026-12-04T\"+v+\".000Z\";},cuenta:v=>{s=v?{...s,propietario:id(92),usuario_id:id(93),generacion:\"2\"}:{...s,propietario:id(90),usuario_id:id(91),generacion:\"3\"};},stats:()=>({lecturas,envios})};";
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,"http://127.0.0.1").pathname;
  res.setHeader("Cache-Control","no-store");
  if(path==="/"){res.setHeader("Content-Type","text/html; charset=utf-8");return res.end(html);}
  if(path==="/fixture.mjs"){res.setHeader("Content-Type","text/javascript; charset=utf-8");return res.end(fixture);}
  if(!permitidos.has(path)){res.writeHead(404);return res.end();}
  res.setHeader("Content-Type","text/javascript; charset=utf-8");res.end(await readFile(join(base,path.slice(1))));
 }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port,dir=await mkdtemp(join(tmpdir(),"zx-registro-webkit-"));
let context;
async function launch(){context=await webkit.launchPersistentContext(dir,{headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});const p=context.pages()[0]||await context.newPage();await p.goto(url);await p.waitForFunction(()=>!!window.zx);return p;}
try{
 let p=await launch();
 assert.equal((await p.evaluate(()=>zx.inicializar())).estado,"inicializado");
 await p.evaluate(()=>localStorage.setItem("zx_fichaje_local_real_v1","fixture-intacto"));
 await context.setOffline(true);
 assert.equal(await p.evaluate(()=>navigator.onLine),false);
 const mov=[["entrada","07:00:00"],["inicio_descanso","09:00:00"],["fin_descanso","09:15:00"],["inicio_comida","13:00:00"],["fin_comida","14:00:00"],["salida","17:00:00"]];
 for(const [tipo,h] of mov){const r=await p.evaluate(async([tipo,h])=>{zx.clock(h);return zx.marcar(tipo);},[tipo,h]);assert.equal(r.estado,"guardado_local");assert.equal(r.confirmado_servidor,false);}
 const original=await p.evaluate(()=>zx.leerLocal());
 assert.equal(original.local.jornadas[0].eventos.length,6);assert.equal(original.vinculaciones.length,6);
 assert.equal((await p.evaluate(()=>zx.sincronizar())).codigo,"ZX_SIN_CONEXION");
 console.log("OK 1 seis movimientos offline con IndexedDB real");
 await context.close();context=null;p=await launch();
 await p.evaluate(()=>zx.clock("18:00:00"));
 assert.deepEqual(await p.evaluate(()=>zx.leerLocal()),original);
 assert.equal((await p.evaluate(()=>zx.inicializar())).estado,"existente");
 assert.equal((await p.evaluate(()=>zx.stats())).lecturas,0);
 console.log("OK 2 cierre completo y reapertura de perfil sin JSON");
 assert.equal((await p.evaluate(()=>zx.sincronizar())).codigo,"ZX_ESCRITURA_DESACTIVADA");
 assert.equal((await p.evaluate(()=>zx.stats())).envios,0);
 console.log("OK 3 reconexión lee pendientes sin activar escritura");
 await p.evaluate(()=>zx.cuenta(true));
 assert.equal(await p.evaluate(async()=>{try{await zx.leerLocal();return false;}catch(e){return e.codigo;}}),"ZX_PRIMERA_LECTURA_NECESARIA");
 await p.evaluate(()=>zx.inicializar());
 assert.equal((await p.evaluate(()=>zx.leerLocal())).local.jornadas.length,0);
 await p.evaluate(()=>zx.cuenta(false));
 assert.deepEqual(await p.evaluate(()=>zx.leerLocal()),original);
 console.log("OK 4 aislamiento y recuperación de cuenta anterior");
 const otra=await context.newPage();await otra.goto(url);await otra.waitForFunction(()=>!!window.zx);
 await Promise.all([p.evaluate(()=>zx.clock("18:00:00")),otra.evaluate(()=>zx.clock("18:00:00"))]);
 const dos=await Promise.all([p,otra].map(page=>page.evaluate(async()=>{try{return (await zx.marcar("entrada")).estado;}catch(e){return e.codigo||"rechazado";}})));
 assert.equal(dos.filter(x=>x==="guardado_local").length,1);
 const final=await p.evaluate(()=>zx.leerLocal());
 assert.equal(final.local.jornadas.length,2);assert.equal(final.vinculaciones.length,7);
 assert.deepEqual(final.local.jornadas[0],original.local.jornadas[0]);
 assert.equal(await p.evaluate(()=>localStorage.getItem("zx_fichaje_local_real_v1")),"fixture-intacto");
 console.log("OK 5 dos pestañas concurrentes, historial y almacenamiento original intactos");
}finally{if(context)await context.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
