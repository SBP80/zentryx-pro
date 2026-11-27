import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/core/avisos_dispositivos.js",import.meta.url),"utf8");
const scope="https://prueba.example.invalid/zentryx/";
const url=scope+"sw-avisos.js";
const key=Buffer.concat([Buffer.from([4]),Buffer.alloc(64,7)]).toString("base64url");
function entorno(){
 let s={id:"usuario-a",empresa_id:"empresa-a"};
 const calls=[],control={sub:null,config:{habilitado:true,usuario_id:s.id,empresa_id:s.empresa_id,clave_publica:key},registrado:true,revocado:true,otro:false,inactivo:false};
 const sub={endpoint:"https://push.example.invalid/solo-prueba",toJSON(){return {endpoint:this.endpoint,keys:{p256dh:"ficticia",auth:"ficticia"}};},async unsubscribe(){calls.push("unsubscribe");control.sub=null;return true;}};
 const reg={scope,active:{scriptURL:url},pushManager:{async subscribe(o){calls.push("subscribe");assert.equal(o.userVisibleOnly,true);assert.equal(o.applicationServerKey.length,65);control.sub=sub;return sub;},async getSubscription(){calls.push("getSubscription");return control.sub;}}};
 const navigator={serviceWorker:{async getRegistration(){calls.push("getRegistration");return control.otro?{scope,active:{scriptURL:scope+"sw-anterior.js"}}:undefined;},async register(u,o){calls.push("register");assert.equal(u,url);assert.equal(o.scope,scope);return control.inactivo?{...reg,active:null}:reg;}}};
 const t={simulacion:true,async configuracion(){calls.push("configuracion");return control.config;},async registrar(r){calls.push("registrar");assert.equal(r.suscripcion.endpoint,sub.endpoint);return {ok:control.registrado,usuario_id:s.id,empresa_id:s.empresa_id};},async revocar(r){calls.push("revocar");assert.equal(r.endpoint,sub.endpoint);return {ok:control.revocado};}};
 const window={isSecureContext:true,PushManager:function(){},Notification:{permission:"default"},ZX_AVISOS_DISPOSITIVOS_TRANSPORTE:t};
 runInNewContext(src,{window,navigator,location:{href:scope+"app.html?v=3670"},localStorage:{getItem(){return JSON.stringify(s);}},atob,Uint8Array,URL});
 return {api:window.ZX_AVISOS_DISPOSITIVOS,window,control,calls,cambiarSesion:v=>{s=v;}};
}
test("01 sin transporte no registra ni pide permiso",async()=>{
 const e=entorno();delete e.window.ZX_AVISOS_DISPOSITIVOS_TRANSPORTE;assert.equal(e.api.disponible(),false);await assert.rejects(e.api.preparar(),/no conectado/);assert.equal(e.calls.length,0);
});
test("02 requiere contexto seguro y navegador compatible",async()=>{
 const e=entorno();e.window.isSecureContext=false;assert.equal(e.api.compatible(),false);await assert.rejects(e.api.preparar(),/compatible/);assert.equal(e.calls.length,0);
});
test("03 prepara receptor sin suscribir",async()=>{
 const e=entorno();await e.api.preparar();assert.equal(e.calls.join(","),"configuracion,getRegistration,register");
});
test("04 no sustituye otro service worker",async()=>{
 const e=entorno();e.control.otro=true;await assert.rejects(e.api.preparar(),/No se modificará/);assert.ok(!e.calls.includes("register"));
});
test("05 no se suscribe si receptor no está activo",async()=>{
 const e=entorno();e.control.inactivo=true;await assert.rejects(e.api.preparar(),/Vuelve a abrir/);assert.ok(!e.calls.includes("subscribe"));
});
test("06 activación directa desde toque antes de operaciones remotas",async()=>{
 const e=entorno(),p=await e.api.preparar();const tarea=p.activar();assert.equal(e.calls.at(-1),"subscribe");
 const r=await tarea;assert.equal(r.ok,true);assert.equal(r.simulacion,true);assert.equal(e.calls.at(-1),"registrar");
});
test("07 permiso denegado no intenta suscripción",async()=>{
 const e=entorno(),p=await e.api.preparar();e.window.Notification.permission="denied";await assert.rejects(p.activar(),/Permiso denegado/);assert.ok(!e.calls.includes("subscribe"));
});
test("08 servidor exige identidad coincidente",async()=>{
 const e=entorno();e.control.config.usuario_id="otro";await assert.rejects(e.api.preparar(),/no autorizado/);assert.ok(!e.calls.includes("register"));
});
test("09 clave pública inválida bloquea registro",async()=>{
 const e=entorno();e.control.config.clave_publica="incorrecta";await assert.rejects(e.api.preparar(),/Clave pública/);assert.ok(!e.calls.includes("register"));
});
test("10 cambio de sesión bloquea activación",async()=>{
 const e=entorno(),p=await e.api.preparar();e.cambiarSesion({id:"otro",empresa_id:"empresa-a"});await assert.rejects(p.activar(),/Registro no disponible/);assert.ok(!e.calls.includes("subscribe"));
});
test("11 registro no confirmado no figura activado",async()=>{
 const e=entorno(),p=await e.api.preparar();e.control.registrado=false;await assert.rejects(p.activar(),/no ha confirmado/);
});
test("12 doble toque solo realiza una suscripción",async()=>{
 const e=entorno(),p=await e.api.preparar();const r=await Promise.allSettled([p.activar(),p.activar()]);assert.equal(r.filter(x=>x.status==="fulfilled").length,1);assert.equal(e.calls.filter(x=>x==="subscribe").length,1);
});
test("13 revocación en servidor antes de baja local",async()=>{
 const e=entorno(),p=await e.api.preparar();await p.activar();assert.equal((await p.desactivar()).ok,true);assert.equal(e.calls.slice(-3).join(","),"getSubscription,revocar,unsubscribe");
});
test("14 baja no confirmada no declara éxito",async()=>{
 const e=entorno(),p=await e.api.preparar();await p.activar();e.control.revocado=false;await assert.rejects(p.desactivar(),/no se ha confirmado/i);assert.ok(!e.calls.includes("unsubscribe"));
});
