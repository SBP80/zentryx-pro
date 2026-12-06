// Prueba del enlace sesión local + IndexedDB real. Origen y credenciales criptográficas ficticias.
import assert from "node:assert/strict";
import {webcrypto as crypto} from "node:crypto";
import {createServer} from "node:http";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {webkit} from "playwright";
const base=resolve("pruebas/fichaje-local");
const enc=new TextEncoder(),b64=b=>Buffer.from(b).toString("base64url");
const origen="https://fichaje.example.invalid",emisorId="zx-pruebas-1",now=Date.parse("2026-12-06T07:00:00Z");
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const cuenta={entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:id(90),usuario_id:id(91)},otra={...cuenta,usuario_id:id(92)};
const emisor=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const dispositivo=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const spki=Array.from(new Uint8Array(await crypto.subtle.exportKey("spki",emisor.publicKey))),credencial_spki=b64(await crypto.subtle.exportKey("spki",dispositivo.publicKey)),credencial_id=b64(crypto.getRandomValues(new Uint8Array(32)));
const vence=now+12*3600000;
async function permiso(c){
 const p={version:1,emisor:emisorId,audiencia:origen,permiso_id:id(3),cuenta:c,alcance:"fichaje_local_pruebas",emitido_ms:now-1000,vence_ms:vence,credencial_id,credencial_spki};
 const d=enc.encode(JSON.stringify(p));return {contenido:b64(d),firma:b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},emisor.privateKey,d))};
}
const sobre=await permiso(cuenta),sobreOtra=await permiso(otra);
function der(raw){
 const partes=[raw.slice(0,32),raw.slice(32)].map(a=>{let i=0;while(i<a.length-1&&a[i]===0)i++;const b=a.slice(i);return Uint8Array.from([2,b.length+(b[0]&128?1:0),...(b[0]&128?[0]:[]),...b]);});
 return Uint8Array.from([48,partes[0].length+partes[1].length,...partes[0],...partes[1]]);
}
async function prueba(reto){
 const cd=enc.encode(JSON.stringify({type:"webauthn.get",challenge:b64(reto),origin:origen,crossOrigin:false}));
 const ad=new Uint8Array(37);ad.set(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(new URL(origen).hostname))));ad[32]=5;
 const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",cd)),sig=der(new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},dispositivo.privateKey,Uint8Array.from([...ad,...hash]))));
 return {id:Array.from(Buffer.from(credencial_id,"base64url")),cd:Array.from(cd),ad:Array.from(ad),sig:Array.from(sig)};
}
const fixture=`
import {crearRegistroVinculado} from "/src/core/registro_vinculado_v1001.mjs";
import {crearRegistroSesionLocal} from "/src/core/registro_sesion_local_v1001.mjs";
import {crearAvanceRelojIDB} from "/src/core/reloj_idb_v1001.mjs";
const cfg=${JSON.stringify({origen,emisorId,spki,cuenta,now})};
let t=cfg.now,servicio=null,db=null;
const abrir=()=>new Promise((resolve,reject)=>{const r=indexedDB.open("fixture-reloj",1);r.onupgradeneeded=()=>r.result.createObjectStore("marcas");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const prepararMarca=async()=>{db=await abrir();await new Promise((resolve,reject)=>{const tx=db.transaction("marcas","readwrite");tx.objectStore("marcas").add(t,"cuenta");tx.oncomplete=resolve;tx.onabort=reject;});};
const inicializar=async()=>{const s={...cfg.cuenta,generacion:"online-ficticia"};const r=crearRegistroVinculado({indexedDB,sesion:()=>s,ahora:()=>new Date(t).toISOString(),leerServidor:async x=>({...x,version:1,leida_en:new Date(t).toISOString(),cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[]})});await r.inicializar();await prepararMarca();localStorage.setItem("zx_fichaje_local_real_v1","original-intacto");};
const abrirServicio=async()=>{servicio?.cerrar();db?.close();db=await abrir();servicio=crearRegistroSesionLocal({indexedDB,origen:cfg.origen,emisorId:cfg.emisorId,claveEmisorSPKI:Uint8Array.from(cfg.spki),avanzarMaximo:crearAvanceRelojIDB({db,almacen:"marcas",clave:"cuenta"}),reloj:()=>t});};
window.zx={inicializar,abrirServicio,clock:v=>{t=v;},preparar:async(s,c)=>Array.from((await servicio.preparar(s,c)).challenge),confirmar:r=>servicio.confirmar({type:"public-key",rawId:Uint8Array.from(r.id),response:{clientDataJSON:Uint8Array.from(r.cd),authenticatorData:Uint8Array.from(r.ad),signature:Uint8Array.from(r.sig)}}),leer:()=>servicio.leerLocal(),marcar:tipo=>servicio.marcar(tipo),cerrar:()=>servicio.cerrar()};
`;
const permitidos=new Set(["registro_vinculado","registro_sesion_local","sesion_local_persistente","sesion_local","reloj_persistente","reloj_idb","permiso_local","verificador_presencia_local","plan_movimientos"].map(x=>"/src/core/"+x+"_v1001.mjs").concat(["/original-v1001/motor.mjs","/original-v1001/estado.mjs"]));
const server=createServer(async(req,res)=>{try{
 const p=new URL(req.url,"http://127.0.0.1").pathname;res.setHeader("Cache-Control","no-store");
 if(p==="/"){res.setHeader("Content-Type","text/html");return res.end('<!doctype html><meta charset="utf-8"><script type="module" src="/fixture.mjs"></script>');}
 if(p==="/fixture.mjs"){res.setHeader("Content-Type","text/javascript");return res.end(fixture);}
 if(!permitidos.has(p)){res.writeHead(404);return res.end();}
 res.setHeader("Content-Type","text/javascript");res.end(await readFile(join(base,p.slice(1))));
}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port,dir=await mkdtemp(join(tmpdir(),"zx-sesion-local-"));
let context;const externos=[];
async function launch(){context=await webkit.launchPersistentContext(dir,{headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true});await context.route("**/*",route=>{if(new URL(route.request().url()).origin!==url){externos.push(route.request().url());return route.abort();}return route.continue();});const p=context.pages()[0]||await context.newPage();await p.goto(url);await p.waitForFunction(()=>!!window.zx);return p;}
const rechaza=async(p,fn,codigo)=>assert.equal(await p.evaluate(async f=>{try{await window.zx[f]();return "aceptada";}catch(e){return e.codigo;}},fn),codigo);
async function abrirLocal(p,s=sobre,c=cuenta){await p.evaluate(()=>zx.abrirServicio());const r=await p.evaluate(([s,c])=>zx.preparar(s,c),[s,c]);return p.evaluate(x=>zx.confirmar(x),await prueba(r));}
try{
 let p=await launch();await p.evaluate(()=>zx.inicializar());
 await context.setOffline(true);assert.equal(await p.evaluate(()=>navigator.onLine),false);
 await p.evaluate(()=>zx.abrirServicio());await rechaza(p,"leer","ZX_SESION_LOCAL_DENEGADA");
 const a=await abrirLocal(p);assert.equal(a.sesionServidor,false);assert.equal(a.envioPermitido,false);
 const movimientos=[["entrada",0],["inicio_descanso",7200000],["fin_descanso",8100000],["inicio_comida",21600000],["fin_comida",25200000],["salida",36000000]];
 for(const [tipo,ms] of movimientos){const r=await p.evaluate(async([tipo,t])=>{zx.clock(t);return zx.marcar(tipo);},[tipo,now+ms]);assert.equal(r.estado,"guardado_local");assert.equal(r.confirmado_servidor,false);}
 const original=await p.evaluate(()=>zx.leer());assert.equal(original.vinculaciones.length,6);
 await context.close();context=null;p=await launch();await p.evaluate(t=>zx.clock(t),now+36000001);await context.setOffline(true);
 await p.evaluate(()=>zx.abrirServicio());await rechaza(p,"leer","ZX_SESION_LOCAL_DENEGADA");
 await abrirLocal(p);assert.deepEqual(await p.evaluate(()=>zx.leer()),original);
 console.log("OK sesión firmada y prueba de presencia simulada, seis movimientos offline reales en IDB, reinicio de perfil sin sesión conservada");
 await p.evaluate(()=>zx.cerrar());await rechaza(p,"leer","ZX_SESION_LOCAL_DENEGADA");
 // Permiso válido para otra cuenta: sin registro previo no puede abrirse ni crearse offline.
 await p.evaluate(()=>zx.abrirServicio());const r=await p.evaluate(([s,c])=>zx.preparar(s,c),[sobreOtra,otra]);
 assert.equal(await p.evaluate(async x=>{try{await zx.confirmar(x);return "aceptada";}catch(e){return e.codigo;}},await prueba(r)),"ZX_PRIMERA_LECTURA_NECESARIA");
 await abrirLocal(p);assert.deepEqual(await p.evaluate(()=>zx.leer()),original);
 await p.evaluate(t=>zx.clock(t),now+36000000);await p.evaluate(()=>zx.abrirServicio());
 assert.equal(await p.evaluate(async([s,c])=>{try{await zx.preparar(s,c);return "aceptada";}catch(e){return e.codigo;}},[sobre,cuenta]),"ZX_SESION_LOCAL_DENEGADA");
 await p.evaluate(t=>zx.clock(t),now+36000002);await abrirLocal(p);await p.evaluate(t=>zx.clock(t),vence);await rechaza(p,"leer","ZX_SESION_LOCAL_DENEGADA");
 assert.equal(await p.evaluate(()=>localStorage.getItem("zx_fichaje_local_real_v1")),"original-intacto");assert.deepEqual(externos,[]);
 console.log("OK bloqueo por cuenta sin historial, retroceso persistente, caducidad y datos originales intactos; ninguna conexión remota");
}finally{if(context)await context.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
