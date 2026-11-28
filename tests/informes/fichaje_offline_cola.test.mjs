import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {guardarMovimientoLocal,consultarJornadasLocales} from "../../src/core/fichaje_offline_cola.mjs";
const src=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8"),Q="zentryx_backend_queue";
const U="usuario-ficticio",E="empresa-ficticia",identidad={usuario_id:U,empresa_id:E};
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),J=uuid(1);
const hora="2026-11-28T07:00:00Z";
const jornada={operacion_id:J,usuario_id:U,fecha:"2026-11-28",entrada:hora,estado:"abierta",segundos_objetivo:0};
const evento=(tipo,n,h="07:00",j=J)=>({operacion_id:uuid(n),jornada_operacion_id:j,usuario_id:U,tipo,created_at:"2026-11-28T"+h+":00Z"});
function entorno(almacen=new Map()){
 const estado={fallo:false,escrituras:0};
 const localStorage={getItem:k=>almacen.has(k)?almacen.get(k):null,setItem(k,v){if(k===Q){if(estado.fallo)throw Error("cuota");estado.escrituras++;}almacen.set(k,v);},removeItem:k=>almacen.delete(k)};
 const window={ZENTRYX_sessionValid:()=>true,ZENTRYX_readSession:()=>({id:U,empresa_id:E,session_id:"prueba"}),ZENTRYX:{usuarioActual:()=>({id:U,empresa_id:E})},addEventListener(){},dispatchEvent(){}};
 runInNewContext(src,{window,localStorage,navigator:{onLine:false},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){},clearTimeout(){},Date,Math});
 return {b:window.ZENTRYX_BACKEND,almacen,estado};
}
const guardar=(e,accion,extra={})=>guardarMovimientoLocal(e.b,{identidad,accion,...extra});
const entrada=(e,extra={})=>guardar(e,evento("entrada",2),{jornada,entradaAutorizada:true,sinJornadaRemotaVerificada:true,...extra});
test("entrada y jornada en una única escritura de la cola real",()=>{
 const e=entorno(),r=entrada(e);assert.equal(r.guardado,true);assert.equal(r.estado,"dentro");assert.equal(e.estado.escrituras,1);
 const item=e.b.queue.getStrict()[0];assert.equal(item.data.jornada.entrada,hora);assert.equal(item.data.evento.created_at,hora);assert.equal(item.status,"pending");
});
test("jornada completa se reconstruye después de cerrar y abrir",()=>{
 let e=entorno();entrada(e);
 for(const [tipo,n,h,estado] of [["inicio_descanso",3,"09:00","descanso"],["fin_descanso",4,"09:15","dentro"],["inicio_comida",5,"13:00","comida"],["fin_comida",6,"14:00","dentro"],["salida",7,"16:15","fuera"]]){
  e=entorno(e.almacen);assert.equal(guardar(e,evento(tipo,n,h)).estado,estado);
 }
 const g=consultarJornadasLocales(e.b,identidad)[0];assert.equal(g.eventos.length,6);assert.equal(g.estado.cerrada,true);assert.equal(e.b.queue.pending().length,6);
});
test("fallo de almacenamiento no deja una jornada a medias",()=>{
 const e=entorno();e.estado.fallo=true;assert.throws(()=>entrada(e),{codigo:"ZX_QUEUE_STORAGE"});assert.equal(e.b.queue.getStrict().length,0);
});
test("entrada repetida no añade otro registro",()=>{
 const e=entorno();entrada(e);assert.equal(entrada(e).repetido,true);assert.equal(e.estado.escrituras,1);
});
test("no inicia jornada sin autorización y estado remoto comprobado",()=>{
 const e=entorno();assert.throws(()=>entrada(e,{entradaAutorizada:false}),{codigo:"ZX_ENTRADA_NO_VERIFICADA"});assert.throws(()=>entrada(e,{sinJornadaRemotaVerificada:false}),{codigo:"ZX_JORNADA_NO_VERIFICADA"});assert.equal(e.estado.escrituras,0);
});
test("segunda jornada abierta local no se guarda",()=>{
 const e=entorno();entrada(e);const j=uuid(10);assert.throws(()=>guardar(e,evento("entrada",11,"07:00",j),{jornada:{...jornada,operacion_id:j},entradaAutorizada:true,sinJornadaRemotaVerificada:true}),{codigo:"ZX_JORNADA_ABIERTA"});
});
test("no permite salida durante comida ni un movimiento de jornada inexistente",()=>{
 const e=entorno();entrada(e);guardar(e,evento("inicio_comida",3,"13:00"));
 assert.throws(()=>guardar(e,evento("salida",4,"14:00")),{codigo:"ZX_TRANSICION_INVALIDA"});
 assert.throws(()=>guardar(e,evento("fin_comida",4,"14:00",uuid(9))),{codigo:"ZX_JORNADA_PENDIENTE"});assert.equal(e.b.queue.pending().length,2);
});
test("datos de otra empresa no aparecen en consulta",()=>{
 const e=entorno();entrada(e);assert.equal(consultarJornadasLocales(e.b,{...identidad,empresa_id:"otra"}).length,0);
});
test("reintento con ubicación diferente no sustituye el original",()=>{
 const e=entorno();entrada(e);const a={...evento("inicio_descanso",3,"09:00"),lat:40,lng:-3};guardar(e,a);
 assert.throws(()=>guardar(e,{...a,lat:41}),{codigo:"ZX_CONFLICTO_OPERACION"});assert.equal(e.b.queue.getStrict().find(x=>x.id===a.operacion_id).data.detalles.lat,40);
});
test("una operación anterior de otro módulo se conserva",()=>{
 const e=entorno();const anterior=e.b.queue.add({table:"trabajos",action:"insert",data:{id:"ficticio"}});
 entrada(e);assert.equal(e.b.queue.pending().length,2);assert.equal(e.b.queue.pending()[0].id,anterior.id);
});
