// V1001 - Ejecuta los cuatro archivos reales, en el mismo orden de app.html.
// Sin red real, con datos ficticios y reloj controlado.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createContext,runInContext} from "node:vm";
const archivos=["src/core/session.js","src/core/backend.js","src/core/backend_queue_fix.js","src/app.js"];
const sources=archivos.map(p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8"));
const S="zentryx_session",Q="zentryx_backend_queue",QA="zentryx_offline_queue";
const A={id:"u-a",usuario:"ficticio-a",empresa_id:"e-a",rol:"Usuario"};
const B={id:"u-b",usuario:"ficticio-b",empresa_id:"e-b",rol:"Usuario"};
function entorno({store=new Map(),clock={t:1795880000000}}={}){
 class Reloj extends Date{constructor(...a){super(...(a.length?a:[clock.t]));}static now(){return clock.t;}}
 const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
 const navigator={onLine:false},eventos={},docEventos={},redirecciones=[],llamadas=[],respuestas=[];
 const location={pathname:"/prueba.html",search:"",replace:u=>redirecciones.push(u)};
 const document={hidden:false,readyState:"loading",body:null,addEventListener:(k,fn)=>(docEventos[k]??=[]).push(fn)};
 const window={ZX_VERSION:"3688",addEventListener:(k,fn)=>(eventos[k]??=[]).push(fn),dispatchEvent(){},setInterval:()=>1};
 window.sb={__zx_wrapped_client:true,from(tabla){return {insert(data){llamadas.push({tabla,datos:JSON.parse(JSON.stringify(data)),actor:window.ZENTRYX_readSession()?.id});return new Promise((ok,no)=>respuestas.push({ok,no}));}}}};
 const ctx=createContext({window,document,localStorage,navigator,location,Date:Reloj,Math,URLSearchParams,console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){return 1},clearTimeout(){}});
 sources.forEach((s,i)=>runInContext(s,ctx,{filename:archivos[i]}));
 return {window,store,clock,location,navigator,redirecciones,llamadas,respuestas,b:window.ZENTRYX_BACKEND,a:window.ZENTRYX,
  login:u=>window.ZENTRYX_createSession(u),logout:()=>window.ZENTRYX_logout(),
  evento:(k,v)=>{for(const fn of eventos[k]??[])fn(v);},
  cola:k=>JSON.parse(store.get(k)||"[]")};
}
const ids=r=>Array.from(r,x=>x.data?.id??x.data?.[0]?.id);
function resolver(e,idx){e.respuestas[idx].ok({error:null});}
async function peticiones(e,n){for(let i=0;i<60&&e.llamadas.length<n;i++)await Promise.resolve();assert.equal(e.llamadas.length,n);}
test("sesión real y ambas colas conservan los propietarios al salir y volver a entrar",async()=>{
 const e=entorno();assert.equal(e.login(A),true);
 await e.b.insert("clientes",{id:"a-backend"});await e.a.insert("clientes",{id:"a-app"});
 e.logout();assert.equal(e.window.ZENTRYX_sessionValid(),false);
 assert.deepEqual(ids(e.cola(Q)),["a-backend"]);assert.deepEqual(ids(e.cola(QA)),["a-app"]);
 assert.equal(e.login(B),true);await e.b.insert("clientes",{id:"b-backend"});await e.a.insert("clientes",{id:"b-app"});
 e.navigator.onLine=true;
 const p=e.b.sync();await peticiones(e,1);assert.equal(e.llamadas[0].actor,B.id);assert.equal(e.llamadas[0].datos[0].id,"b-backend");resolver(e,0);assert.equal((await p).blocked_identity,1);
 const q=e.a.syncOfflineQueue();await peticiones(e,2);assert.equal(e.llamadas[1].actor,B.id);assert.equal(e.llamadas[1].datos[0].id,"b-app");resolver(e,1);assert.equal((await q).blocked_identity,1);
 assert.deepEqual(ids(e.cola(Q).filter(x=>x.status==="pending")),["a-backend"]);
 assert.deepEqual(ids(e.cola(QA).filter(x=>x.estado==="pendiente")),["a-app"]);
 assert.equal(e.login(A),true);
 const r=e.b.sync();await peticiones(e,3);resolver(e,2);assert.equal((await r).synced,1);
 const s=e.a.syncOfflineQueue();await peticiones(e,4);resolver(e,3);assert.equal((await s).sincronizados,1);
 assert.deepEqual(e.llamadas.map(x=>x.actor),[B.id,B.id,A.id,A.id]);
 assert.equal(e.cola(Q).filter(x=>x.status==="pending").length,0);
 assert.equal(e.cola(QA).filter(x=>x.estado==="pendiente").length,0);
});
test("la caducidad real detiene ambos sincronizadores sin borrar pendientes",async()=>{
 const e=entorno();e.login(A);await e.b.insert("clientes",{id:"a-backend"});await e.a.insert("clientes",{id:"a-app"});
 const antes=[e.store.get(Q),e.store.get(QA)];
 e.clock.t+=90*60000;e.navigator.onLine=true;assert.equal(e.window.ZENTRYX_sessionStatus().reason,"inactive");
 assert.equal((await e.b.sync()).session_required,true);
 assert.equal((await e.a.syncOfflineQueue()).session_required,true);
 assert.equal(e.llamadas.length,0);assert.deepEqual([e.store.get(Q),e.store.get(QA)],antes);
});
test("dos escrituras en vuelo y cambio real de sesión conservan dueño original tras fallo de red",async()=>{
 const e=entorno();e.login(A);e.navigator.onLine=true;
 const a=e.b.insert("clientes",{id:"remoto-a1"}),b=e.a.insert("clientes",{id:"remoto-a2"});
 await peticiones(e,2);e.login(B);
 e.respuestas[0].no(Error("network failed"));e.respuestas[1].no(Error("network failed"));
 for(const r of await Promise.all([a,b])){assert.equal(r.error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(r.queued,true);assert.equal(r.data,null);}
 const x=e.cola(Q)[0],y=e.cola(QA)[0];
 assert.equal(x.user_id,A.id);assert.equal(x.empresa_id,A.empresa_id);
 assert.equal(y.usuario_id,A.id);assert.equal(y.empresa_id,A.empresa_id);
 assert.equal((await e.b.sync()).blocked_identity,1);assert.equal((await e.a.syncOfflineQueue()).blocked_identity,1);
 assert.equal(e.llamadas.length,2);
});
test("pendiente: otra pestaña con sesión sustituida debe abandonar la pantalla anterior",{todo:"V3158 redirige por logout pero no por cambio de identidad en almacenamiento"},()=>{
 const primera=entorno();primera.login(A);primera.location.pathname="/app.html";
 const segunda=entorno({store:primera.store,clock:primera.clock});const anterior=primera.store.get(S);segunda.login(B);
 primera.evento("storage",{key:S,oldValue:anterior,newValue:primera.store.get(S)});
 assert.equal(primera.redirecciones.length,1);
});
