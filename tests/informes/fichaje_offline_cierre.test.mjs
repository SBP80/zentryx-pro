import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {guardarMovimientoLocal,consultarJornadasLocales} from "../../src/core/fichaje_offline_cola.mjs";
import {sincronizarCierreLocal} from "../../src/core/fichaje_offline_cierre.mjs";
const src=readFileSync(new URL("../../src/core/backend.js",import.meta.url),"utf8"),U="ficticio",E="empresa-ficticia",s={usuario_id:U,empresa_id:E},Q="zentryx_backend_queue";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),J=uuid(1);
function entorno(){
 const almacen=new Map(),estado={online:true,ident:{...s},fallo:false,perder:false,omitir:false,cuota:false},jornadas=new Map(),fichajes=new Map(),extras=[],agenda=[];
 const localStorage={getItem:k=>almacen.has(k)?almacen.get(k):null,setItem:(k,v)=>{if(k===Q&&estado.cuota)throw Error("cuota");almacen.set(k,v);},removeItem:k=>almacen.delete(k)};
 const window={ZENTRYX_sessionValid:()=>!!estado.ident,ZENTRYX_readSession:()=>({id:estado.ident?.usuario_id,empresa_id:estado.ident?.empresa_id,session_id:"prueba"}),ZENTRYX:{usuarioActual:()=>({id:estado.ident.usuario_id,empresa_id:estado.ident.empresa_id})},addEventListener(){},dispatchEvent(){}};
 runInNewContext(src,{window,localStorage,navigator:{onLine:false},console:{log(){},warn(){}},CustomEvent:class{},setTimeout(){},clearTimeout(){},Date,Math});
 const b=window.ZENTRYX_BACKEND;
 const copia=v=>JSON.parse(JSON.stringify(v));
 const transporte={
  async buscarJornada(op){return jornadas.get(op)??null;},
  async insertarJornada(p){const r={...p,id:"10"};jornadas.set(p.operacion_id,r);return r;},
  async buscarFichaje(op){return fichajes.get(op)??null;},
  async insertarFichaje(p){const r={...p,id:String(fichajes.size+1)};fichajes.set(p.operacion_id,r);return r;},
  async leerCierre(){return copia({jornada:jornadas.get(J),fichajes:[...fichajes.values()],horasExtra:extras,agenda});},
  async aplicarCierre(p){
   if(estado.fallo)throw Error("fallo antes de cierre");
   if(estado.omitir)return;
   Object.assign(jornadas.get(J),p.resumen);
   if(p.horasExtra.accion==="crear")extras.push({id:"20",jornada_id:"10",usuario_id:U,estado:"pendiente",...p.horasExtra.datos});
   if(p.horasExtra.accion==="actualizar")Object.assign(extras[0],p.horasExtra.datos);
   if(p.horasExtra.accion==="eliminar")extras.splice(0);
   if(p.agenda)agenda.push({id:"30",...p.agenda});
   if(estado.perder){estado.online=false;throw Error("respuesta perdida");}
  }
 };
 const cerrar=(zonaHoraria="Europe/Madrid")=>sincronizarCierreLocal(b,{transporte,obtenerIdentidad:()=>estado.ident,hayConexion:()=>estado.online,zonaHoraria});
 const registrar=(tipo,n,h,detalles={})=>{
  const created_at="2026-11-28T"+h+":00Z",accion={operacion_id:uuid(n),jornada_operacion_id:J,usuario_id:U,tipo,created_at,...detalles};
  const args={identidad:s,accion};if(tipo==="entrada"){args.jornada={operacion_id:J,usuario_id:U,fecha:"2026-11-28",entrada:created_at,estado:"abierta",segundos_objetivo:27000,config_precio_extra:18,vehiculo_id:detalles.vehiculo_id??null,vehiculo_matricula:detalles.vehiculo_matricula??null,km_entrada:detalles.km_vehiculo??null,km_salida:null};args.entradaAutorizada=true;args.sinJornadaRemotaVerificada=true;}
  return guardarMovimientoLocal(b,args);
 };
 const completa=()=>[["entrada",2,"07:00"],["inicio_descanso",3,"09:00"],["fin_descanso",4,"09:15"],["inicio_comida",5,"13:00"],["fin_comida",6,"14:00"],["salida",7,"16:15"]].forEach(a=>registrar(...a));
 return {b,estado,jornadas,fichajes,extras,agenda,almacen,transporte,cerrar,registrar,completa};
}
test("cierre verificado confirma los seis movimientos juntos y conserva otros módulos",async()=>{
 const e=entorno();e.completa();const otro=e.b.queue.add({table:"trabajos",action:"insert",data:{id:"otro"}});
 const r=await e.cerrar();assert.equal(r.confirmados,6);assert.equal(e.b.queue.pending().length,1);assert.equal(e.b.queue.pending()[0].id,otro.id);
 assert.equal(e.b.queue.getStrict().filter(x=>x.status==="synced").length,6);
 assert.equal(consultarJornadasLocales(e.b,s).length,0);
 assert.equal(e.jornadas.get(J).segundos_trabajados,28800);assert.equal(e.extras[0].importe,9);assert.equal(e.agenda.length,1);assert.equal(e.extras[0].estado,"pendiente");assert.equal(e.extras[0].fecha,"2026-11-28");assert.equal(e.agenda[0].fecha_inicio,"2026-11-28");assert.equal(e.agenda[0].hora_inicio,"08:00:00");assert.equal(e.agenda[0].hora_fin,"17:15:00");assert.ok(e.agenda[0].titulo);
});
test("fallo del cierre conserva los seis registros aunque se hayan enviado",async()=>{
 const e=entorno();e.completa();e.estado.fallo=true;const antes=e.almacen.get(Q);await assert.rejects(e.cerrar(),/fallo antes/);assert.equal(e.fichajes.size,6);assert.equal(e.almacen.get(Q),antes);
});
test("respuesta perdida del cierre se recupera sin duplicar jornada, extras ni agenda",async()=>{
 const e=entorno();e.completa();e.estado.perder=true;await assert.rejects(e.cerrar());assert.equal(e.b.queue.pending().length,6);
 e.estado.perder=false;e.estado.online=true;assert.equal((await e.cerrar()).confirmados,6);
 assert.equal(e.jornadas.size,1);assert.equal(e.fichajes.size,6);assert.equal(e.extras.length,1);assert.equal(e.agenda.length,1);
});
test("respuesta de escritura sin resumen confirmado no retira pendientes",async()=>{
 const e=entorno();e.completa();e.estado.omitir=true;await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,6);
});
test("un fichaje remoto ausente impide cerrar",async()=>{
 const e=entorno();e.completa();const leer=e.transporte.leerCierre;e.transporte.leerCierre=async()=>{const r=await leer();r.fichajes.pop();return r;};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.extras.length,0);assert.equal(e.b.queue.pending().length,6);
});
test("extra pagada se conserva sin alterar el importe",async()=>{
 const e=entorno();e.completa();const pagada={id:"20",jornada_id:"10",usuario_id:U,estado:"pagada",importe:123,precio_hora:25};e.extras.push(pagada);
 assert.equal((await e.cerrar()).confirmados,6);assert.deepEqual(e.extras,[pagada]);
});
test("no confirma una jornada abierta",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00");assert.equal((await e.cerrar()).motivo,"jornada_abierta");assert.equal(e.fichajes.size,0);assert.equal(e.b.queue.pending().length,1);
});
test("fallo de almacenamiento tras confirmación remota permite reintentar",async()=>{
 const e=entorno();e.completa();e.estado.cuota=true;await assert.rejects(e.cerrar(),{codigo:"ZX_QUEUE_STORAGE"});assert.equal(e.b.queue.pending().length,6);
 e.estado.cuota=false;assert.equal((await e.cerrar()).confirmados,6);assert.equal(e.extras.length,1);
});
test("no puede volver a registrar una operación de jornada confirmada",async()=>{
 const e=entorno();e.completa();await e.cerrar();assert.throws(()=>e.registrar("entrada",2,"07:00"),{codigo:"ZX_JORNADA_CONFIRMADA"});
});
test("cambio de sesión durante cierre mantiene pendientes",async()=>{
 const e=entorno();e.completa();const aplicar=e.transporte.aplicarCierre;e.transporte.aplicarCierre=async p=>{await aplicar(p);e.estado.ident={...s,empresa_id:"otra"};};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,6);
});
test("no confirma si el servidor altera un movimiento",async()=>{
 const e=entorno();e.completa();const leer=e.transporte.leerCierre;e.transporte.leerCierre=async()=>{const r=await leer();r.fichajes[0].created_at="2026-11-28T08:00:00Z";return r;};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,6);
});

test("zona horaria ausente o inválida no envía datos",async()=>{
 const e=entorno();e.completa();for(const z of [null,"Zona/Incorrecta"])await assert.rejects(e.cerrar(z),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});
 assert.equal(e.jornadas.size,0);assert.equal(e.b.queue.pending().length,6);
});
test("hora de agenda incorrecta impide confirmar el lote",async()=>{
 const e=entorno();e.completa();const aplicar=e.transporte.aplicarCierre;e.transporte.aplicarCierre=async p=>{await aplicar(p);e.agenda[0].hora_inicio="07:00:00";};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,6);
});
test("estado antiguo incompatible de horas extra no confirma",async()=>{
 const e=entorno();e.completa();const aplicar=e.transporte.aplicarCierre;e.transporte.aplicarCierre=async p=>{await aplicar(p);e.extras[0].estado="pendiente_trabajador";};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,6);
});
test("agenda contempla jornada que finaliza al día siguiente en hora local",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00");e.registrar("salida",3,"23:30");
 assert.equal((await e.cerrar()).confirmados,2);
 assert.equal(e.agenda[0].fecha_inicio,"2026-11-28");assert.equal(e.agenda[0].fecha_fin,"2026-11-29");assert.equal(e.agenda[0].hora_fin,"00:30:00");
 assert.equal(Object.hasOwn(e.agenda[0],"fecha"),false);assert.equal(Object.hasOwn(e.agenda[0],"inicio"),false);
});
test("fecha laboral incompatible con zona horaria detiene envío",async()=>{
 const e=entorno();e.completa();await assert.rejects(e.cerrar("Pacific/Honolulu"),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.jornadas.size,0);
});

test("cierre conserva vehículo y kilometraje de entrada y salida",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00",{vehiculo_id:"vehiculo-1",vehiculo_matricula:"TEST",km_vehiculo:0});e.registrar("salida",3,"16:15",{vehiculo_id:"vehiculo-1",vehiculo_matricula:"TEST",km_vehiculo:42});
 assert.equal((await e.cerrar()).confirmados,2);const j=e.jornadas.get(J);assert.equal(j.vehiculo_id,"vehiculo-1");assert.equal(j.vehiculo_matricula,"TEST");assert.equal(j.km_entrada,0);assert.equal(j.km_salida,42);
});
test("sin lectura de salida no inventa kilometraje",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00",{vehiculo_id:"vehiculo-1",vehiculo_matricula:"TEST",km_vehiculo:100});e.registrar("salida",3,"16:15");
 assert.equal((await e.cerrar()).confirmados,2);assert.equal(e.jornadas.get(J).km_salida,null);assert.equal(e.jornadas.get(J).vehiculo_id,"vehiculo-1");
});
test("vehículo de salida distinto no inicia envío",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00",{vehiculo_id:"vehiculo-1",vehiculo_matricula:"TEST",km_vehiculo:100});e.registrar("salida",3,"16:15",{vehiculo_id:"vehiculo-2",vehiculo_matricula:"OTRO",km_vehiculo:200});
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.jornadas.size,0);assert.equal(e.b.queue.pending().length,2);
});
test("si servidor modifica kilometraje conserva movimientos pendientes",async()=>{
 const e=entorno();e.registrar("entrada",2,"07:00",{vehiculo_id:"vehiculo-1",vehiculo_matricula:"TEST",km_vehiculo:100});e.registrar("salida",3,"16:15",{vehiculo_id:"vehiculo-1",vehiculo_matricula:"TEST",km_vehiculo:130});
 const aplicar=e.transporte.aplicarCierre;e.transporte.aplicarCierre=async p=>{await aplicar(p);e.jornadas.get(J).km_salida=131;};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,2);
});

test("recuperación de cierre local rechaza Agenda alterada y no vuelve a escribir",async()=>{
 const e=entorno();e.completa();e.estado.perder=true;
 await assert.rejects(e.cerrar(),/respuesta perdida/);
 assert.equal(e.jornadas.get(J).estado,"cerrada");assert.equal(e.agenda.length,1);
 const antes=e.almacen.get(Q);e.estado.perder=false;e.estado.online=true;e.agenda[0].hora_inicio="07:00:00";
 let escrituras=0;const aplicar=e.transporte.aplicarCierre;
 e.transporte.aplicarCierre=async p=>{escrituras++;return aplicar(p);};
 await assert.rejects(e.cerrar(),{codigo:"ZX_CIERRE_NO_CONFIRMADO",message:"Agenda recuperada distinta del cierre esperado"});
 assert.equal(escrituras,0);assert.equal(e.almacen.get(Q),antes);assert.equal(e.b.queue.pending().length,6);
});
