import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {guardarMovimientoLocal} from "../../src/core/fichaje_offline_cola.mjs";
import {enviarFichajesLocales} from "../../src/core/fichaje_offline_envio.mjs";
const src=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8"),U="ficticio",E="empresa-ficticia",s={usuario_id:U,empresa_id:E},Q="zentryx_backend_queue";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),J=uuid(1);
function entorno(){
 const almacen=new Map(),estado={online:true,ident:{...s},perder:null,fallar:null,esperar:null,recuperar:false},jornadas=new Map(),fichajes=new Map(),envios=[];
 const localStorage={getItem:k=>almacen.has(k)?almacen.get(k):null,setItem:(k,v)=>almacen.set(k,v),removeItem:k=>almacen.delete(k)};
 const window={ZENTRYX_sessionValid:()=>true,ZENTRYX_readSession:()=>({id:U,empresa_id:E,session_id:"prueba"}),ZENTRYX:{usuarioActual:()=>({id:U,empresa_id:E})},addEventListener(){},dispatchEvent(){}};
 runInNewContext(src,{window,localStorage,navigator:{onLine:false},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){},clearTimeout(){},Date,Math});
 const b=window.ZENTRYX_BACKEND;
 const transporte={
  async buscarJornada(op){return jornadas.get(op)??null;},
  async insertarJornada(p){envios.push("jornada");const r={...p,id:"10"};jornadas.set(p.operacion_id,r);return r;},
  async buscarFichaje(op){return fichajes.get(op)??null;},
  async insertarFichaje(p){
   if(estado.esperar)await estado.esperar;
   envios.push(p.tipo);
   if(estado.fallar===p.tipo)throw Error("fallo antes de escritura");
   assert.equal(p.jornada_id,"10");
   const r={...p,id:String(fichajes.size+1)};fichajes.set(p.operacion_id,r);
   if(estado.perder===p.tipo){estado.online=false;throw Error("respuesta perdida");}
   return r;
  }
 };
 const enviar=()=>enviarFichajesLocales(b,{transporte,obtenerIdentidad:()=>estado.ident,hayConexion:()=>estado.online});
 const registrar=(tipo,n,h,j=J)=>{
  const created_at="2026-11-28T"+h+":00Z",accion={operacion_id:uuid(n),jornada_operacion_id:j,usuario_id:U,tipo,created_at};
  const args={identidad:s,accion};if(tipo==="entrada"){args.jornada={operacion_id:j,usuario_id:U,fecha:"2026-11-28",entrada:created_at,estado:"abierta",segundos_objetivo:0};args.entradaAutorizada=true;args.sinJornadaRemotaVerificada=true;}
  return guardarMovimientoLocal(b,args);
 };
 const completa=()=>[["entrada",2,"07:00"],["inicio_descanso",3,"09:00"],["fin_descanso",4,"09:15"],["inicio_comida",5,"13:00"],["fin_comida",6,"14:00"],["salida",7,"16:15"]].forEach(a=>registrar(...a));
 return {b,estado,jornadas,fichajes,envios,almacen,transporte,enviar,registrar,completa};
}
test("envía seis movimientos en orden y mantiene la fecha original",async()=>{
 const e=entorno();e.completa();const r=await e.enviar();assert.equal(r.recibos[0].registros.length,6);assert.equal(r.recibos[0].cerrada,true);assert.equal(r.pendienteFinalizacion,true);
 assert.deepEqual(e.envios,["jornada","entrada","inicio_descanso","fin_descanso","inicio_comida","fin_comida","salida"]);
 assert.equal(e.fichajes.get(uuid(2)).created_at,"2026-11-28T07:00:00Z");
 assert.equal(e.b.queue.pending().length,6);
});
test("respuesta perdida conserva cola y reintento no duplica movimientos",async()=>{
 const e=entorno();e.completa();e.estado.perder="inicio_comida";
 const antes=e.almacen.get(Q);await assert.rejects(e.enviar());assert.equal(e.fichajes.size,4);assert.equal(e.almacen.get(Q),antes);
 e.estado.online=true;e.estado.perder=null;const r=await e.enviar();assert.equal(r.recibos[0].registros.length,6);assert.equal(e.fichajes.size,6);assert.equal(e.envios.filter(x=>x==="inicio_comida").length,1);assert.equal(e.jornadas.size,1);
});
test("fallo antes de insertar detiene los movimientos posteriores",async()=>{
 const e=entorno();e.completa();e.estado.fallar="inicio_descanso";await assert.rejects(e.enviar());assert.equal(e.fichajes.size,1);
 assert.equal(e.envios.includes("salida"),false);assert.equal(e.b.queue.pending().length,6);
});
test("sin conexión no se inicia envío",async()=>{
 const e=entorno();e.completa();e.estado.online=false;await assert.rejects(e.enviar(),{codigo:"ZX_SIN_CONEXION"});assert.equal(e.envios.length,0);
});
test("cambio de sesión detiene el envío antes del siguiente movimiento",async()=>{
 const e=entorno();e.completa();const original=e.transporte.insertarFichaje;e.transporte.insertarFichaje=async p=>{const r=await original(p);e.estado.ident={...s,empresa_id:"otra"};return r;};
 await assert.rejects(e.enviar(),{codigo:"ZX_SESION_CAMBIADA"});assert.equal(e.fichajes.size,1);assert.equal(e.b.queue.pending().length,6);
});
test("dos envíos simultáneos de la misma cola se bloquean",async()=>{
 const e=entorno();e.completa();let liberar;e.estado.esperar=new Promise(r=>liberar=r);
 const p=e.enviar();await assert.rejects(e.enviar(),{codigo:"ZX_ENVIO_EN_CURSO"});liberar();await p;
 assert.equal(e.fichajes.size,6);
});
test("jornada abierta puede entregar sus movimientos sin declararla cerrada",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00");e.registrar("inicio_comida",3,"13:00");const r=await e.enviar();assert.equal(r.recibos[0].cerrada,false);assert.equal(r.recibos[0].registros.length,2);assert.equal(e.b.queue.pending().length,2);
});
test("no envía una jornada posterior mientras la primera espera finalización",async()=>{
 const e=entorno();e.completa();e.registrar("entrada",12,"17:00",uuid(11));const r=await e.enviar();assert.equal(r.recibos.length,1);assert.equal(e.jornadas.size,1);assert.equal(e.b.queue.pending().length,7);
});
test("otra empresa no recibe registros locales",async()=>{
 const e=entorno();e.completa();e.estado.ident={...s,empresa_id:"otra"};const r=await e.enviar();assert.equal(r.recibos.length,0);assert.equal(e.envios.length,0);
});
test("sin confirmar cálculos nunca cambia los registros a sincronizados",async()=>{
 const e=entorno();e.completa();const antes=e.almacen.get(Q);await e.enviar();await e.enviar();assert.equal(e.almacen.get(Q),antes);assert.equal(e.envios.length,7);
});
