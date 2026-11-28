// Auditoría reproducible V1001 de session.js V3157.
// No altera código operativo. Casos TODO = criterios deseados pendientes de corrección.
// Reloj, usuarios, almacenamiento y navegador ficticios; no utiliza Supabase.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/core/session.js",import.meta.url),"utf8");
const S="zentryx_session",U="usuario",G="zentryx_logout_guard",Q="zentryx_backend_queue",H=3600000,M=60000;
const inicio=Date.parse("2026-11-28T07:00:00Z");
const trabajador={id:"u-ficticio",usuario:"prueba",empresa_id:"e-ficticia",rol:"Usuario"};
function entorno(){
 let t=inicio;
 class Reloj extends Date{constructor(...a){super(...(a.length?a:[t]));}static now(){return t;}}
 const store=new Map(),eventos={},docEventos={},redirecciones=[];
 const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
 const location={pathname:"/prueba.html",search:"",replace:u=>redirecciones.push(u)};
 const document={hidden:false,addEventListener:(k,fn)=>(docEventos[k]??=[]).push(fn)};
 const window={ZX_VERSION:"3688",addEventListener:(k,fn)=>(eventos[k]??=[]).push(fn),setInterval:()=>1};
 runInNewContext(src,{window,document,location,localStorage,Date:Reloj,Math,URLSearchParams,console:{log(){}}});
 const e={window,store,location,document,redirecciones,avanzar:ms=>{t+=ms;},tiempo:()=>t,
  login:()=>window.ZENTRYX_createSession(trabajador),estado:()=>window.ZENTRYX_sessionStatus(),
  leer:()=>JSON.parse(store.get(S)??"null"),cambiar:obj=>store.set(S,JSON.stringify(obj)),
  ocultar(){document.hidden=true;for(const f of docEventos.visibilitychange??[])f();},
  mostrar(){document.hidden=false;for(const f of docEventos.visibilitychange??[])f();},
  evento:(k,v)=>{for(const f of eventos[k]??[])f(v);}
 };
 return e;
}
test("sesión V3157: sin login no hay sesión válida",()=>{const e=entorno();assert.equal(e.estado().valid,false);});
test("sesión V3157: login crea identidad estable, 12 h absolutas y conserva la cola",()=>{
 const e=entorno();e.store.set(Q,"cola anterior");assert.equal(e.login(),true);const s=e.leer();
 assert.equal(s.created_at,inicio);assert.equal(s.expires_at,inicio+12*H);assert.equal(s.empresa_id,trabajador.empresa_id);assert.ok(s.session_id);
 assert.equal(e.window.ZENTRYX_readSession().session_id,s.session_id);assert.equal(e.store.get(Q),"cola anterior");
});
test("sesión V3157: caduca tras 90 minutos de inactividad en primer plano",()=>{
 const e=entorno();e.login();e.avanzar(90*M-1);assert.equal(e.estado().valid,true);
 e.avanzar(1);assert.equal(e.estado().reason,"inactive");assert.equal(e.window.ZENTRYX_updateActivity(true),false);
});
test("sesión V3157: actividad frecuente no prolonga las 12 horas",()=>{
 const e=entorno();e.login();for(let i=0;i<11;i++){e.avanzar(H);assert.equal(e.window.ZENTRYX_updateActivity(true),true);assert.equal(e.leer().expires_at,inicio+12*H);}
 e.avanzar(H);assert.equal(e.estado().reason,"expired");
});
test("sesión V3157: suspensión de iPhone no cuenta como inactividad, dentro del límite absoluto",()=>{
 const e=entorno();e.login();e.location.pathname="/app.html";e.avanzar(10*M);e.ocultar();e.avanzar(3*H);
 assert.equal(e.estado().reason,"background");e.mostrar();assert.equal(e.estado().reason,"ok");assert.equal(e.leer().expires_at,inicio+12*H);
});
test("sesión V3157: suspensión de iPhone tampoco supera las 12 horas",()=>{
 const e=entorno();e.login();e.location.pathname="/app.html";e.ocultar();e.avanzar(12*H);assert.equal(e.estado().reason,"expired");
 e.mostrar();assert.equal(e.estado().valid,false);assert.equal(e.redirecciones.length,1);
});
test("sesión V3157: cierre manual elimina identidad, conserva cola y bloquea restauración",()=>{
 const e=entorno();e.login();e.store.set(Q,"pendientes ficticios");e.window.ZENTRYX_logout();
 assert.equal(e.store.has(S),false);assert.equal(e.store.has(U),false);assert.equal(e.store.get(Q),"pendientes ficticios");assert.ok(e.store.has(G));
 assert.equal(e.window.ZENTRYX_logoutGuardActive(),true);assert.equal(e.login(),true);assert.equal(e.window.ZENTRYX_logoutGuardActive(),false);
});
test("sesión V3157: ficha de otro trabajador invalida la sesión",()=>{
 const e=entorno();e.login();e.store.set(U,JSON.stringify({...trabajador,id:"otro"}));assert.equal(e.estado().reason,"user_mismatch");
});
// Estos criterios fallan en V3157. Se marcan TODO deliberadamente, no como éxitos.
// Al corregir cada fallo se quitará TODO y pasará a ser un requisito obligatorio.
test("pendiente: sesión incompleta sin fecha de inicio no debe adquirir una nueva fecha",{todo:"V3157 asigna el reloj actual si falta el inicio"},()=>{
 const e=entorno();e.login();const s=e.leer();delete s.created_at;delete s.inicio;delete s.last_activity;delete s.actividad;delete s.expires_at;e.cambiar(s);
 assert.equal(e.estado().valid,false);
});
test("pendiente: una caducidad anterior no debe ampliarse al registrar actividad",{todo:"V3157 restablece el máximo absoluto"},()=>{
 const e=entorno();e.login();e.cambiar({...e.leer(),expires_at:inicio+30*M});e.avanzar(M);assert.equal(e.window.ZENTRYX_updateActivity(true),true);
 assert.equal(e.leer().expires_at,inicio+30*M);
});
test("pendiente: ocultar la página después de caducar por inactividad no debe reactivar la sesión",{todo:"V3157 comprueba solo la caducidad absoluta al ocultar"},()=>{
 const e=entorno();e.login();e.location.pathname="/app.html";e.avanzar(91*M);assert.equal(e.estado().reason,"inactive");e.ocultar();assert.equal(e.estado().valid,false);
});
test("pendiente: una sesión sin identificador persistente no debe crear otro en cada lectura",{todo:"V3157 genera identificadores al leer"},()=>{
 const e=entorno();e.login();const s=e.leer();delete s.session_id;e.cambiar(s);assert.equal(e.estado().valid,false);
});
test("pendiente: un cambio de empresa en la ficha local debe invalidar la sesión",{todo:"V3157 compara solo el id de trabajador"},()=>{
 const e=entorno();e.login();e.store.set(U,JSON.stringify({...trabajador,empresa_id:"otra-ficticia"}));assert.equal(e.estado().valid,false);
});
