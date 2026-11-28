import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8");
const Q="zentryx_backend_queue",C="zentryx_backend_cache_fichajes";
const dato={id:"ficticio-1",tipo:"entrada",created_at:"2026-11-28T08:00:00.000Z"};
function entorno({online=false,remote=null,almacen=new Map()}={}){
 const estado={fallo:null,usuario:"u1",empresa:"empresa-prueba",valida:true,sesion:"s1"};
 const localStorage={getItem(k){if(estado.fallo==="leer"&&k===Q)throw Error("Storage blocked");return almacen.has(k)?almacen.get(k):null;},setItem(k,v){if(k===Q&&estado.fallo==="cuota")throw Error("QuotaExceededError");if(k===Q&&estado.fallo==="ignorar")return;almacen.set(k,v);},removeItem(k){almacen.delete(k);}};
 const window={ZENTRYX_sessionValid:()=>estado.valida,ZENTRYX_readSession:()=>({id:estado.usuario,empresa_id:estado.empresa,session_id:estado.sesion}),ZENTRYX:{usuarioActual:()=>({id:estado.usuario,usuario:estado.usuario,empresa_id:estado.empresa})},sb:remote,addEventListener(){},dispatchEvent(){}};
 runInNewContext(src,{window,localStorage,navigator:{onLine:online},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){return 1},clearTimeout(){},Date,Math});
 return {b:window.ZENTRYX_BACKEND,estado,almacen};
}
test("01 guarda operación y conserva fecha original al reconstruir el backend",async()=>{
 const e=entorno();const r=await e.b.insert("fichajes",dato);
 assert.equal(r.queued,true);assert.equal(r.error,null);
 const nuevo=entorno({almacen:e.almacen});assert.equal(nuevo.b.queue.pending().length,1);assert.equal(nuevo.b.queue.pending()[0].data.created_at,dato.created_at);
 assert.equal(nuevo.b.cache.get("fichajes")[0].id,dato.id);
});
test("02 cuota agotada no confirma ni modifica la caché visual",async()=>{
 const e=entorno();e.estado.fallo="cuota";const r=await e.b.insert("fichajes",dato);
 assert.equal(r.queued,false);assert.equal(r.error.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.almacen.has(C),false);assert.equal(e.b.queue.pending().length,0);
});
test("03 escritura ignorada se detecta al releer",async()=>{
 const e=entorno();e.estado.fallo="ignorar";const r=await e.b.insert("fichajes",dato);assert.equal(r.queued,false);assert.equal(r.error.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.almacen.has(C),false);
});
test("04 cola dañada o inaccesible no se sustituye por una vacía",async()=>{
 for(const contenido of ["{mal","{}"]){const e=entorno({almacen:new Map([[Q,contenido]])});const r=await e.b.insert("fichajes",dato);assert.equal(r.queued,false);assert.equal(e.almacen.get(Q),contenido);}
 const e=entorno();e.estado.fallo="leer";assert.equal((await e.b.insert("fichajes",dato)).queued,false);
});
test("05 operación repetida devuelve el identificador previamente guardado",()=>{
 const e=entorno();const op={table:"fichajes",action:"insert",data:dato};
 const a=e.b.queue.add(op),b=e.b.queue.add(op);assert.equal(a.id,b.id);assert.equal(e.b.queue.pending().length,1);
});
test("06 fallo de red y fallo local no confirman guardado",async()=>{
 const e=entorno({online:true,remote:{from(){return {insert(){return Promise.reject(Error("network failed"))}}}}});e.estado.fallo="cuota";
 const r=await e.b.insert("fichajes",dato);assert.equal(r.queued,false);assert.equal(r.error.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.almacen.has(C),false);
});
test("07 fallo de red con almacenamiento correcto conserva operación",async()=>{
 const e=entorno({online:true,remote:{from(){return {insert(){return Promise.reject(Error("network failed"))}}}}});
 const r=await e.b.insert("fichajes",dato);assert.equal(r.queued,true);assert.equal(r.degraded,true);assert.equal(e.b.queue.pending()[0].data.created_at,dato.created_at);
});
test("08 una operación idéntica de otro usuario o empresa no se confunde al añadir",()=>{
 const e=entorno();const op={table:"fichajes",action:"insert",data:dato};e.b.queue.add(op);e.estado.usuario="u2";e.b.queue.add(op);e.estado.empresa="otra";e.b.queue.add(op);assert.equal(e.b.queue.pending().length,3);
});
test("09 error local no elimina operaciones anteriores",async()=>{
 const e=entorno();await e.b.insert("fichajes",dato);const anterior=e.almacen.get(Q);e.estado.fallo="cuota";const r=await e.b.insert("fichajes",{...dato,id:"ficticio-2"});assert.equal(r.queued,false);assert.equal(e.almacen.get(Q),anterior);assert.equal(e.b.cache.get("fichajes").length,1);
});

function remoto(){const llamadas=[],respuestas=[];return {llamadas,respuestas,from(table){return {insert(data){llamadas.push({table,data});return new Promise(r=>respuestas.push(r));}}}};}
const op=(id)=>({table:"fichajes",action:"insert",data:{...dato,id}});
test("10 las operaciones añadidas mientras se espera al servidor permanecen pendientes",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));const p=e.b.sync();assert.equal(remote.llamadas.length,1);e.b.queue.add(op("dos"));remote.respuestas[0]({error:null});const r=await p;
 assert.equal(r.synced,1);assert.equal(r.pending,1);assert.equal(e.b.queue.pending()[0].data.id,"dos");
});
test("11 cada respuesta correcta se conserva antes de iniciar la siguiente operación",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));e.b.queue.add(op("dos"));const p=e.b.sync();remote.respuestas[0]({error:null});while(remote.llamadas.length<2)await Promise.resolve();
 const reabierto=entorno({almacen:e.almacen});assert.equal(reabierto.b.queue.get().find(x=>x.data.id==="uno").status,"synced");assert.equal(reabierto.b.queue.pending()[0].data.id,"dos");
 remote.respuestas[1]({error:null});assert.equal((await p).synced,2);
});
test("12 confirmación remota sin almacenamiento local no se da por sincronizada",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));e.b.queue.add(op("dos"));const p=e.b.sync();e.estado.fallo="cuota";remote.respuestas[0]({error:null});const r=await p;assert.equal(r.ok,false);assert.equal(r.storage_error,true);assert.equal(r.synced,0);assert.equal(e.b.queue.pending().length,2);assert.equal(remote.llamadas.length,1);
});
test("13 fallo de red mantiene registro y operaciones nuevas",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));const p=e.b.sync();e.b.queue.add(op("dos"));remote.respuestas[0]({error:Error("network failed")});const r=await p;assert.equal(r.synced,0);assert.equal(r.pending,2);assert.equal(e.b.queue.pending()[0].attempts,1);
});
test("14 cola ilegible no se borra al intentar sincronizar",async()=>{
 const remote=remoto(),e=entorno({online:true,remote,almacen:new Map([[Q,"{mal"]])});const r=await e.b.sync();assert.equal(r.ok,false);assert.equal(r.storage_error,true);assert.equal(e.almacen.get(Q),"{mal");assert.equal(remote.llamadas.length,0);
});

test("15 el sincronizador antiguo conserva los fichajes locales compuestos sin enviarlos",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});
 const item=e.b.queue.add({table:"fichajes",action:"fichaje_local_v1",data:{id:"local-ficticio"}});
 const r=await e.b.sync();assert.equal(r.ok,false);assert.equal(r.pending,1);assert.equal(r.synced,0);
 assert.equal(remote.llamadas.length,0);assert.equal(e.b.queue.getStrict()[0].id,item.id);assert.equal(e.b.queue.pending()[0].attempts,0);
});

test("16 sync no envía operaciones ajenas ni antiguas sin propietario verificable",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});
 e.b.queue.add(op("propia"));e.estado.usuario="u2";e.b.queue.add(op("ajena"));e.estado.usuario="u1";e.estado.empresa="otra";e.b.queue.add(op("otra-empresa"));e.estado.empresa="empresa-prueba";
 const lista=JSON.parse(e.almacen.get(Q));lista.push({...lista[0],id:"sin-dueno",user_id:"",data:{id:"historica"}});e.almacen.set(Q,JSON.stringify(lista));
 const p=e.b.sync();assert.equal(remote.llamadas.length,1);remote.respuestas[0]({error:null});const r=await p;
 assert.equal(r.synced,1);assert.equal(r.pending,3);assert.equal(r.blocked_identity,3);assert.equal(remote.llamadas.length,1);
 const actual=JSON.parse(e.almacen.get(Q));for(const original of lista.filter(x=>x.data.id!=="propia"))assert.deepEqual(actual.find(x=>x.id===original.id),original);assert.equal(actual.find(x=>x.data.id==="propia").status,"synced");
});
test("17 sync sin sesión válida no envía ni cambia operaciones",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));const antes=e.almacen.get(Q);e.estado.valida=false;
 const r=await e.b.sync();assert.equal(r.session_required,true);assert.equal(remote.llamadas.length,0);assert.equal(e.almacen.get(Q),antes);
});
test("18 cambio de sesión durante respuesta detiene el resto sin perder confirmación",async()=>{
 for(const cambio of [{usuario:"u2"},{empresa:"otra"},{sesion:"s2"},{valida:false}]){
  const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));e.b.queue.add(op("dos"));
  const p=e.b.sync();Object.assign(e.estado,cambio);remote.respuestas[0]({error:null});const r=await p;
  assert.equal(r.session_changed,true);assert.equal(r.synced,1);assert.equal(r.pending,1);assert.equal(remote.llamadas.length,1);
  assert.equal(JSON.parse(e.almacen.get(Q)).find(x=>x.data.id==="dos").attempts,0);
 }
});
test("19 el trabajador original puede recuperar su operación al iniciar una sesión nueva",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));e.estado.usuario="u2";
 assert.equal((await e.b.sync()).blocked_identity,1);assert.equal(remote.llamadas.length,0);
 e.estado.usuario="u1";e.estado.sesion="otra-sesion";const p=e.b.sync();remote.respuestas[0]({error:null});assert.equal((await p).synced,1);
});
test("20 una operación modificada durante la respuesta no se confirma",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.b.queue.add(op("uno"));const p=e.b.sync();
 const lista=JSON.parse(e.almacen.get(Q));lista[0].data.id="distinto";e.almacen.set(Q,JSON.stringify(lista));remote.respuestas[0]({error:null});
 const r=await p;assert.equal(r.storage_error,true);assert.equal(r.synced,0);assert.deepEqual(JSON.parse(e.almacen.get(Q)),lista);
});

test("21 respuestas tardías de escritura se conservan para el dueño inicial, no para el nuevo",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});const p=e.b.insert("fichajes",{...dato,id:"operacion-a"});
 e.estado.usuario="u2";e.estado.empresa="otra";e.estado.sesion="s2";remote.respuestas[0]({error:Error("network failed")});
 const r=await p;assert.equal(r.error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(r.queued,true);assert.equal(r.data,null);
 const n=e.b.queue.getStrict()[0];assert.equal(n.user_id,"u1");assert.equal(n.empresa_id,"empresa-prueba");assert.equal(e.almacen.has(C),false);
});
test("22 una respuesta correcta de escritura tras cambiar sesión no entrega datos ni altera caché",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});const p=e.b.insert("fichajes",dato);
 e.estado.sesion="s2";remote.respuestas[0]({data:[dato],error:null});const r=await p;
 assert.equal(r.error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(r.resultado_remoto_no_mostrado,true);assert.equal(r.data,null);assert.equal(e.almacen.has(C),false);assert.equal(e.b.queue.pending().length,0);
});
test("23 una sesión inválida no consulta ni genera registros nuevos",async()=>{
 const remote=remoto(),e=entorno({online:true,remote});e.estado.valida=false;
 assert.equal((await e.b.get("fichajes")).error?.codigo,"ZX_QUEUE_IDENTITY");
 assert.equal((await e.b.insert("fichajes",dato)).error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(remote.llamadas.length,0);assert.equal(e.b.queue.pending().length,0);
});
test("24 denegación remota con mensaje failed nunca se interpreta como fallo de red",async()=>{
 const error={message:"authorization failed",code:"42501"};
 const remote={from(){return {select(){return Promise.resolve({error,status:403});},insert(){return Promise.resolve({error,status:403});}}}};
 const e=entorno({online:true,remote,almacen:new Map([[C,JSON.stringify([dato])]])});
 const r=await e.b.get("fichajes");assert.equal(r.error.code,"42501");assert.equal(r.data.length,0);
 const w=await e.b.insert("fichajes",dato);assert.equal(w.error.code,"42501");assert.equal(w.queued,false);assert.equal(e.b.queue.pending().length,0);
});

test("25 la cola pública requiere sesión válida incluso sin conexión",()=>{
 const e=entorno();e.estado.valida=false;assert.throws(()=>e.b.queue.add(op("uno")),{codigo:"ZX_QUEUE_IDENTITY"});assert.equal(e.almacen.has(Q),false);
});
test("26 la cola pública rechaza propietario ajeno y conserva el original",()=>{
 const e=entorno();const a=e.b.queue.add(op("uno"));const antes=e.almacen.get(Q);
 for(const cambio of [{user_id:"otro"},{empresa_id:"otra"},{user_id:""}])assert.throws(()=>e.b.queue.add({...op("dos"),...cambio}),{codigo:"ZX_QUEUE_IDENTITY"});
 assert.equal(e.almacen.get(Q),antes);assert.equal(a.user_id,"u1");
});
test("27 datos de presentación del llamante no sustituyen el nombre del propietario",()=>{
 const e=entorno();const a=e.b.queue.add({...op("uno"),user:"ajeno",user_id:"u1",empresa_id:"empresa-prueba"});
 assert.equal(a.user,"u1");assert.equal(a.user_id,"u1");
});
test("28 confirmaciones directas de grupos no actúan sin sesión válida",()=>{
 const e=entorno();e.b.queue.add(op("uno"));const antes=e.almacen.get(Q);e.estado.valida=false;
 for(const fn of [e.b.queue.confirmarFichajeGrupo,e.b.queue.confirmarContinuacionGrupo])assert.throws(()=>fn({usuario_id:"u1",empresa_id:"empresa-prueba",datos:[],recibos:[]}),{codigo:"ZX_QUEUE_STORAGE"});
 assert.equal(e.almacen.get(Q),antes);
});
