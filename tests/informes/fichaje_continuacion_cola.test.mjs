import test from "node:test";
import assert from "node:assert/strict";
import {entorno,identidad,caso} from "./fichaje_offline_fixture.mjs";
import {guardarContinuacionLocal,consultarContinuacionLocal} from "../../src/core/fichaje_continuacion_cola.mjs";
const J="9007199254740993",Q="zentryx_backend_queue",h=t=>"2026-11-28T"+t+"Z";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
function base(){
 const jornada={id:J,usuario_id:identidad.usuario_id,fecha:"2026-11-28",entrada:h("07:00:00"),estado:"abierta",segundos_objetivo:28800};
 return {...identidad,jornada,completo:true,moduloActivo:true,permisoFichaje:true,comprobado_en:h("09:10:00"),valido_hasta:h("10:00:00"),fichajes:[{id:"1",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"entrada",created_at:h("07:00:00")},{id:"2",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"inicio_descanso",created_at:h("09:00:00")}]};
}
const accion=(tipo,n,hora)=>({...identidad,jornada_id:J,tipo,operacion_id:uuid(n),created_at:h(hora)});
const guardar=(e,a,b=null)=>guardarContinuacionLocal(e.b,{identidad,accion:a,base:b});
test("primera continuación conserva base y movimiento en un solo registro",()=>{
 const e=entorno();const r=guardar(e,accion("fin_descanso",20,"09:15:00"),base());
 assert.equal(r.estado,"dentro");const c=consultarContinuacionLocal(e.b,identidad);assert.equal(c.confirmados,2);assert.equal(c.pendientes,1);
 assert.equal(e.b.queue.pending().length,1);assert.equal(c.base.jornada.id,J);
});
test("cuatro movimientos sobreviven a reinicios sin duplicar la entrada",()=>{
 let e=entorno();guardar(e,accion("fin_descanso",20,"09:15:00"),base());
 for(const [tipo,n,hora] of [["inicio_comida",21,"13:00:00"],["fin_comida",22,"14:00:00"],["salida",23,"16:15:00"]]){
  e=entorno(e.almacen,e.contador);guardar(e,accion(tipo,n,hora));
 }
 const c=consultarContinuacionLocal(e.b,identidad);assert.equal(c.cerrada,true);assert.equal(c.confirmados,2);assert.equal(c.pendientes,4);assert.equal(c.datos.filter(d=>d.base!==null).length,1);
 assert.equal(e.b.queue.pending().length,4);
});
test("reintento exacto conserva una sola operación",()=>{
 const e=entorno(),a=accion("fin_descanso",20,"09:15:00");guardar(e,a,base());const antes=e.almacen.get(Q);
 assert.equal(guardar(e,a).repetido,true);assert.equal(e.almacen.get(Q),antes);
});
test("no sustituye la base pendiente con una lectura diferente",()=>{
 const e=entorno();guardar(e,accion("fin_descanso",20,"09:15:00"),base());const b=base();b.jornada.segundos_objetivo=0;
 assert.throws(()=>guardar(e,accion("inicio_comida",21,"13:00:00"),b),{codigo:"ZX_CONFLICTO_REMOTO"});
});
test("cuota agotada no declara movimiento guardado",()=>{
 const e=entorno();e.estado.fallo=true;assert.throws(()=>guardar(e,accion("fin_descanso",20,"09:15:00"),base()),{codigo:"ZX_QUEUE_STORAGE"});assert.equal(consultarContinuacionLocal(e.b,identidad),null);
});
test("reparador y limpieza no alteran continuación",()=>{
 const e=entorno();guardar(e,accion("fin_descanso",20,"09:15:00"),base());const antes=e.almacen.get(Q);
 e.b.queue.prune();e.b.queue.retryErrors();assert.equal(e.almacen.get(Q),antes);
});
test("no permite iniciar otra jornada mientras exista continuación pendiente",()=>{
 const e=entorno();guardar(e,accion("fin_descanso",20,"09:15:00"),base());
 assert.throws(()=>e.registrar("entrada","07:00:00",{contexto:caso().contexto}),{codigo:"ZX_CONTINUACION_PENDIENTE"});assert.equal(e.b.queue.pending().length,1);
});
test("jornada iniciada localmente bloquea otra continuación remota",()=>{
 const e=entorno();e.registrar("entrada","07:00:00",{contexto:caso().contexto});
 assert.throws(()=>guardar(e,accion("fin_descanso",20,"09:15:00"),base()),{codigo:"ZX_JORNADA_LOCAL_PENDIENTE"});
});
test("otras empresas no ven los registros de continuación",()=>{
 const e=entorno();guardar(e,accion("fin_descanso",20,"09:15:00"),base());assert.equal(consultarContinuacionLocal(e.b,{...identidad,empresa_id:"otra"}),null);
});
test("historial sin base no se interpreta como ausencia de jornada",()=>{
 const e=entorno();guardar(e,accion("fin_descanso",20,"09:15:00"),base());const lista=e.b.queue.getStrict();lista[0].data.base=null;e.almacen.set(Q,JSON.stringify(lista));
 assert.throws(()=>consultarContinuacionLocal(e.b,identidad),{codigo:"ZX_COLA_CONFLICTO"});
});
