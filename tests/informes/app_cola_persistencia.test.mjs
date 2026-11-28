import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/app.js",import.meta.url),"utf8");
const Q="zentryx_offline_queue",C="zentryx_cache_clientes";
const original=[{id:"ficticio",nombre:"Anterior"}],pendiente={id:"pendiente-previo",estado:"pendiente",tabla:"clientes",operacion:"insert",data:[{id:"otro"}]};
function entorno({online=false,remoto=null,almacen=new Map([[Q,JSON.stringify([pendiente])],[C,JSON.stringify(original)]])}={}){
 const estado={fallo:null,id:"u1",empresa:"e1",usuario:"ficticio",sesion:"s1",valida:true},escrituras=[];
 const localStorage={getItem(k){if(k===Q&&estado.fallo==="leer")throw Error("Storage blocked");return almacen.has(k)?almacen.get(k):null;},setItem(k,v){escrituras.push(k);if(k===Q&&estado.fallo==="cuota")throw Error("QuotaExceededError");if(k===Q&&estado.fallo==="ignorar")return;almacen.set(k,v);},removeItem(k){almacen.delete(k);}};
 const window={sb:remoto,ZENTRYX_sessionValid:()=>estado.valida,ZENTRYX_readSession:()=>({id:estado.id,empresa_id:estado.empresa,usuario:estado.usuario,session_id:estado.sesion})},document={readyState:"loading",body:null,addEventListener(){}};
 runInNewContext(src,{window,document,localStorage,navigator:{onLine:online},console:{log(){},warn(){}},setTimeout(){return 1},clearTimeout(){},Date,Math});
 return {app:window.ZENTRYX,estado,almacen,escrituras};
}
const operaciones=[
 ["insert",a=>a.insert("clientes",{id:"nuevo",nombre:"Nuevo"})],
 ["update",a=>a.update("clientes",{nombre:"Cambio"},"id","ficticio")],
 ["upsert",a=>a.upsert("clientes",{id:"ficticio",nombre:"Cambio"})],
 ["delete",a=>a.remove("clientes","id","ficticio")]
];
const redFallida=()=>({__zx_wrapped_client:true,from(){const fallo=()=>Promise.reject(Error("network failed"));return {insert:fallo,upsert:fallo,update(){return {eq:fallo}},delete(){return {eq:fallo}}}}});
test("Cola antigua: las cuatro escrituras offline confirman cola antes de cambiar caché",async()=>{
 for(const [tipo,fn] of operaciones){
  const e=entorno();const r=await fn(e.app);assert.equal(r.error,null,tipo);assert.equal(r.offline,true,tipo);
  const q=JSON.parse(e.almacen.get(Q));assert.equal(q.length,2,tipo);assert.deepEqual(q[0],pendiente);assert.equal(q[1].operacion,tipo);
  assert.equal(e.escrituras[0],Q);assert.equal(e.escrituras[1],C);assert.notDeepEqual(JSON.parse(e.almacen.get(C)),original);
  assert.equal(entorno({almacen:e.almacen}).app.colaPendiente().length,2);
 }
});
test("Cola antigua: cuota agotada o escritura ignorada nunca confirma ninguna de las cuatro operaciones",async()=>{
 for(const fallo of ["cuota","ignorar"])for(const [tipo,fn] of operaciones){
  const e=entorno();e.estado.fallo=fallo;const antes=e.almacen.get(Q);const r=await fn(e.app);
  assert.equal(r.error?.codigo,"ZX_QUEUE_STORAGE",tipo+" "+fallo);assert.equal(r.queued,false);assert.equal(r.data,null);
  assert.equal(e.almacen.get(Q),antes);assert.equal(e.almacen.get(C),JSON.stringify(original));assert.ok(!e.escrituras.includes(C));
 }
});
test("Cola antigua: datos ilegibles o lectura bloqueada no se reemplazan por una cola vacía",async()=>{
 for(const contenido of ["{mal","{}","null",""]){
  const e=entorno();e.almacen.set(Q,contenido);const r=await operaciones[0][1](e.app);
  assert.equal(r.error?.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.almacen.get(Q),contenido);assert.equal(e.almacen.get(C),JSON.stringify(original));assert.equal(e.escrituras.length,0);
 }
 const e=entorno();e.estado.fallo="leer";assert.equal((await operaciones[0][1](e.app)).error?.codigo,"ZX_QUEUE_STORAGE");assert.equal(e.escrituras.length,0);
});
test("Cola antigua: fallo de red y fallo local no confirman guardado ni cambian caché",async()=>{
 for(const [tipo,fn] of operaciones){const e=entorno({online:true,remoto:redFallida()});e.estado.fallo="cuota";const r=await fn(e.app);assert.equal(r.error?.codigo,"ZX_QUEUE_STORAGE",tipo);assert.equal(e.almacen.get(Q),JSON.stringify([pendiente]));assert.equal(e.almacen.get(C),JSON.stringify(original));}
});
test("Cola antigua: fallo de red con almacenamiento correcto conserva las cuatro operaciones",async()=>{
 for(const [tipo,fn] of operaciones){const e=entorno({online:true,remoto:redFallida()});const r=await fn(e.app);assert.equal(r.error,null,tipo);assert.equal(r.degradada,true);assert.equal(JSON.parse(e.almacen.get(Q))[1].operacion,tipo);assert.equal(e.escrituras[0],Q);assert.equal(e.escrituras[1],C);}
});
test("Cola antigua: servicios directos tampoco ocultan un fallo de persistencia",()=>{
 const e=entorno();e.estado.fallo="cuota";
 assert.throws(()=>e.app.services.offline.queue({tabla:"clientes",operacion:"insert",data:[{id:"nuevo"}]}),{codigo:"ZX_QUEUE_STORAGE"});
 assert.throws(()=>e.app.guardarOffline("clientes","insert",{id:"nuevo"}),{codigo:"ZX_QUEUE_STORAGE"});
 assert.equal(e.almacen.get(Q),JSON.stringify([pendiente]));
});
test("Cola antigua: una operación idéntica confirmada no se vuelve a guardar ni duplicar",async()=>{
 const e=entorno();await operaciones[0][1](e.app);e.estado.fallo="cuota";
 const r=await operaciones[0][1](e.app);assert.equal(r.error,null);assert.equal(JSON.parse(e.almacen.get(Q)).length,2);
});

function remotoDiferido(){
 const llamadas=[],respuestas=[];
 return {__zx_wrapped_client:true,llamadas,respuestas,from(tabla){return {insert(data){llamadas.push({tabla,data});return new Promise((ok,no)=>respuestas.push({ok,no}));}}}};
}
const itemSync=id=>({id,estado:"pendiente",usuario_id:"u1",empresa_id:"e1",usuario:"ficticio",tabla:"clientes",operacion:"insert",data:[{id}]});
const almacenSync=(...ids)=>new Map([[Q,JSON.stringify(ids.map(itemSync))]]);
test("Sync antiguo: dos llamadas simultáneas de la misma página comparten una sola petición",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:almacenSync("uno")});
 const a=e.app.syncOfflineQueue(),b=e.app.syncOfflineQueue();
 assert.equal(a,b);assert.equal(remote.llamadas.length,1);remote.respuestas[0].ok({error:null});
 assert.equal((await a).sincronizados,1);assert.equal((await b).pendientes,0);
});
test("Sync antiguo: una nueva operación durante la espera permanece guardada",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:almacenSync("uno")});
 const p=e.app.syncOfflineQueue();e.app.services.offline.queue({tabla:"clientes",operacion:"insert",data:[{id:"nuevo"}]});
 remote.respuestas[0].ok({error:null});const r=await p;
 assert.equal(r.sincronizados,1);assert.equal(r.pendientes,1);
 assert.equal(JSON.parse(e.almacen.get(Q))[1].data[0].id,"nuevo");
});
test("Sync antiguo: confirma cada respuesta antes de iniciar la siguiente",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:almacenSync("uno","dos")});
 const p=e.app.syncOfflineQueue();remote.respuestas[0].ok({error:null});
 for(let i=0;i<30&&remote.llamadas.length<2;i++)await Promise.resolve();
 assert.equal(remote.llamadas.length,2);
 const reabierto=entorno({almacen:e.almacen});
 assert.equal(reabierto.app.colaLeer()[0].estado,"sincronizado");assert.equal(reabierto.app.colaPendiente().length,1);
 remote.respuestas[1].ok({error:null});assert.equal((await p).sincronizados,2);
});
test("Sync antiguo: fallo al conservar la respuesta detiene el envío restante",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:almacenSync("uno","dos")});
 const p=e.app.syncOfflineQueue();e.estado.fallo="cuota";remote.respuestas[0].ok({error:null});
 const r=await p;assert.equal(r.ok,false);assert.equal(r.storage_error,true);assert.equal(r.sincronizados,0);
 assert.equal(remote.llamadas.length,1);assert.equal(e.app.colaPendiente().length,2);
});
test("Sync antiguo: cola ilegible o identificadores duplicados no se envían ni se borran",async()=>{
 for(const contenido of ["{mal",JSON.stringify([itemSync("uno"),itemSync("uno")])]){
  const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:new Map([[Q,contenido]])});
  const r=await e.app.syncOfflineQueue();assert.equal(r.storage_error,true);assert.equal(remote.llamadas.length,0);assert.equal(e.almacen.get(Q),contenido);
 }
});
test("Sync antiguo: pérdida de red conserva el error y las operaciones nuevas",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:almacenSync("uno")});
 const p=e.app.syncOfflineQueue();e.app.services.offline.queue({tabla:"clientes",operacion:"insert",data:[{id:"nuevo"}]});
 remote.respuestas[0].no(Error("network failed"));const r=await p;
 assert.equal(r.sincronizados,0);assert.equal(r.pendientes,2);assert.equal(e.app.colaPendiente()[0].intentos,1);
});

test("Cola antigua: sin sesión válida no acepta escrituras ni envía registros",async()=>{
 const e=entorno({online:true,remoto:remotoDiferido(),almacen:almacenSync("uno")});e.estado.valida=false;const antes=e.almacen.get(Q);
 for(const [,fn] of operaciones){const r=await fn(e.app);assert.equal(r.error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(r.queued,false);}
 assert.equal((await e.app.syncOfflineQueue()).session_required,true);assert.equal(e.almacen.get(Q),antes);
});
test("Cola antigua: el llamante no puede sobrescribir el propietario de una operación nueva",()=>{
 const e=entorno();e.app.services.offline.queue({tabla:"clientes",operacion:"insert",data:[{id:"nuevo"}],usuario_id:"otro",empresa_id:"otra"});
 const n=JSON.parse(e.almacen.get(Q)).at(-1);assert.equal(n.usuario_id,"u1");assert.equal(n.empresa_id,"e1");
});
test("Cola antigua: el cambio de sesión conserva la confirmación y detiene el segundo envío",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:almacenSync("uno","dos")});
 const p=e.app.syncOfflineQueue();assert.equal(remote.llamadas.length,1);e.estado.id="u2";e.estado.sesion="s2";remote.respuestas[0].ok({error:null});
 const r=await p;assert.equal(r.session_changed,true);assert.equal(r.sincronizados,1);assert.equal(remote.llamadas.length,1);assert.equal(e.app.colaPendiente()[0].id,"dos");
});
test("Cola antigua: operación histórica sin identificador de dueño permanece sin enviar",async()=>{
 const remote=remotoDiferido(),raw=JSON.stringify([{...itemSync("historico"),usuario_id:""}]),e=entorno({online:true,remoto:remote,almacen:new Map([[Q,raw]])});
 const r=await e.app.syncOfflineQueue();assert.equal(r.blocked_identity,1);assert.equal(remote.llamadas.length,0);assert.equal(e.almacen.get(Q),raw);
});
test("Cola antigua: fallo de red tras cambiar usuario guarda la operación de A sin mostrarla a B",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:new Map([[Q,"[]"],[C,JSON.stringify(original)]])});
 const p=e.app.insert("clientes",{id:"operacion-a"});assert.equal(remote.llamadas.length,1);
 e.estado.id="u2";e.estado.empresa="e2";e.estado.sesion="s2";remote.respuestas[0].no(Error("network failed"));
 const r=await p;assert.equal(r.error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(r.queued,true);assert.equal(r.data,null);
 const n=JSON.parse(e.almacen.get(Q))[0];assert.equal(n.usuario_id,"u1");assert.equal(n.empresa_id,"e1");assert.equal(e.almacen.get(C),JSON.stringify(original));
});
test("Cola antigua: éxito remoto tras cambiar sesión no entrega datos ni atribuye auditoría a B",async()=>{
 const remote=remotoDiferido(),e=entorno({online:true,remoto:remote,almacen:new Map([[Q,"[]"]])});
 const p=e.app.insert("clientes",{id:"operacion-a"});e.estado.id="u2";e.estado.sesion="s2";remote.respuestas[0].ok({data:[{id:"operacion-a"}],error:null});
 const r=await p;assert.equal(r.error?.codigo,"ZX_QUEUE_IDENTITY");assert.equal(r.data,null);assert.equal(r.resultado_remoto_no_mostrado,true);assert.equal(e.almacen.get(Q),"[]");
});
