import test from "node:test";
import assert from "node:assert/strict";
import {entorno,identidad} from "./fichaje_offline_fixture.mjs";
import {guardarContinuacionLocal,consultarContinuacionLocal} from "../../src/core/fichaje_continuacion_cola.mjs";
import {enviarContinuacionLocal} from "../../src/core/fichaje_continuacion_envio.mjs";
import {resumenContinuacionLocal,planHorasExtraContinuacion} from "../../src/core/fichaje_offline_resumen.mjs";
import {sincronizarCierreContinuacion} from "../../src/core/fichaje_continuacion_cierre.mjs";
const J="9007199254740993",Q="zentryx_backend_queue",h=t=>"2026-11-28T"+t+"Z";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const copia=x=>JSON.parse(JSON.stringify(x));
function base(){return {...identidad,completo:true,moduloActivo:true,permisoFichaje:true,comprobado_en:h("09:10:00"),valido_hasta:h("10:00:00"),jornada:{id:J,usuario_id:identidad.usuario_id,fecha:"2026-11-28",entrada:h("07:00:00"),estado:"abierta",segundos_objetivo:28800},fichajes:[{id:"1",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"entrada",created_at:h("07:00:00")},{id:"2",jornada_id:J,usuario_id:identidad.usuario_id,tipo:"inicio_descanso",created_at:h("09:00:00")}]};}
function preparar(e,b=base()){
 for(const [tipo,n,hora] of [["fin_descanso",20,"09:15:00"],["inicio_comida",21,"13:00:00"],["fin_comida",22,"14:00:00"],["salida",23,"16:15:00"]]){
  const accion={...identidad,jornada_id:J,tipo,operacion_id:uuid(n),created_at:h(hora),...(tipo==="salida"?{km_vehiculo:142}:{})};
  guardarContinuacionLocal(e.b,{identidad,accion,base:n===20?b:null});
 }
}
function remoto(datos=base()){
 const estado={online:true,ident:{...identidad},perder:null,conflicto:false,omitir:false},envios=[];
 const transporte={
  async leerContinuacion(){return copia(datos);},
  async insertarSiCoincide(p){
   if(estado.conflicto)datos.fichajes[0].created_at=h("07:00:01");
   if(JSON.stringify(datos)!==JSON.stringify(p.esperado))throw Error("conflicto transaccional");
   if(estado.omitir)return;
   assert.equal(Object.hasOwn(p.fichaje,"empresa_id"),false);
   assert.equal(p.jornada_id,J);assert.notEqual(p.fichaje.tipo,"entrada");
   const f={...copia(p.fichaje),id:String(datos.fichajes.length+1)};
   datos.fichajes.push(f);envios.push(f.tipo);
   if(estado.perder===f.tipo){estado.online=false;estado.perder=null;throw Error("respuesta perdida");}
  }
 };
 const enviar=e=>enviarContinuacionLocal(e.b,{transporte,obtenerIdentidad:()=>estado.ident,hayConexion:()=>estado.online});
 return {datos,estado,envios,transporte,enviar};
}
test("envía solo cuatro pendientes a la jornada existente",async()=>{
 const e=entorno();preparar(e);const r=remoto(),antes=e.almacen.get(Q),v=await r.enviar(e);
 assert.equal(v.recibos.length,4);assert.equal(v.pendienteCierre,true);assert.equal(r.datos.fichajes.length,6);assert.equal(r.datos.fichajes[0].id,"1");assert.equal(r.datos.fichajes.at(-1).km_vehiculo,142);assert.equal(e.almacen.get(Q),antes);
});
test("respuesta perdida y reinicio recuperan prefijo exacto sin duplicar",async()=>{
 let e=entorno();preparar(e);const r=remoto(),antes=e.almacen.get(Q);r.estado.perder="inicio_comida";
 await assert.rejects(r.enviar(e),/respuesta perdida/);assert.equal(r.datos.fichajes.length,4);assert.equal(e.almacen.get(Q),antes);
 e=entorno(e.almacen,e.contador);r.estado.online=true;
 assert.equal((await r.enviar(e)).recibos.length,4);assert.deepEqual(r.envios,["fin_descanso","inicio_comida","fin_comida","salida"]);
});
test("fichaje antiguo modificado impide todo envío",async()=>{
 const e=entorno();preparar(e);const r=remoto();r.datos.fichajes[0].created_at=h("07:00:01");
 await assert.rejects(r.enviar(e),{codigo:"ZX_CONFLICTO_REMOTO"});assert.equal(r.envios.length,0);assert.equal(e.b.queue.pending().length,4);
});
test("cierre remoto realizado en otro dispositivo detiene envío",async()=>{
 const e=entorno();preparar(e);const r=remoto();r.datos.jornada.estado="cerrada";
 await assert.rejects(r.enviar(e),{codigo:"ZX_CONFLICTO_REMOTO"});assert.equal(r.envios.length,0);
});
test("movimiento remoto nuevo no reconocido se rechaza",async()=>{
 const e=entorno();preparar(e);const r=remoto();r.datos.fichajes.push({...r.datos.fichajes[1],id:"3",tipo:"fin_descanso",created_at:h("09:15:00")});
 await assert.rejects(r.enviar(e),{codigo:"ZX_CONFLICTO_REMOTO"});assert.equal(r.envios.length,0);
});
test("cambio entre lectura e inserción requiere comparación transaccional",async()=>{
 const e=entorno();preparar(e);const r=remoto();r.estado.conflicto=true;
 await assert.rejects(r.enviar(e),/conflicto transaccional/);assert.equal(r.envios.length,0);assert.equal(e.b.queue.pending().length,4);
});
test("confirmación aparente sin escritura no retira pendientes",async()=>{
 const e=entorno();preparar(e);const r=remoto();r.estado.omitir=true;
 await assert.rejects(r.enviar(e),{codigo:"ZX_CONFLICTO_REMOTO"});assert.equal(e.b.queue.pending().length,4);
});
test("reintento con microsegundos remotos diferentes no acepta coincidencia",async()=>{
 const e=entorno();preparar(e);const r=remoto();const original=r.transporte.insertarSiCoincide;
 r.transporte.insertarSiCoincide=async p=>{await original(p);r.datos.fichajes.at(-1).created_at="2026-11-28T09:15:00.000001Z";};
 await assert.rejects(r.enviar(e),{codigo:"ZX_CONFLICTO_REMOTO"});assert.equal(r.envios.length,1);
});
test("cambio de sesión tras insertar conserva cola y detiene siguiente envío",async()=>{
 const e=entorno();preparar(e);const r=remoto(),original=r.transporte.insertarSiCoincide;
 r.transporte.insertarSiCoincide=async p=>{await original(p);r.estado.ident={...identidad,empresa_id:"otra"};};
 await assert.rejects(r.enviar(e),{codigo:"ZX_SESION_CAMBIADA"});assert.equal(r.envios.length,1);assert.equal(e.b.queue.pending().length,4);
});
test("envío simultáneo de la misma cola se bloquea",async()=>{
 const e=entorno();preparar(e);const r=remoto();let liberar;const espera=new Promise(v=>liberar=v),original=r.transporte.leerContinuacion;
 r.transporte.leerContinuacion=async()=>{await espera;return original();};
 const p=r.enviar(e);await assert.rejects(r.enviar(e),{codigo:"ZX_ENVIO_EN_CURSO"});liberar();assert.equal((await p).recibos.length,4);
});

test("cálculo compartido usa entrada y descanso remotos más los cuatro movimientos nuevos",()=>{
 const e=entorno();preparar(e);const g=consultarContinuacionLocal(e.b,identidad),r=resumenContinuacionLocal(g,identidad);
 assert.equal(r.segundos_trabajados,28800);assert.equal(r.segundos_descanso,900);assert.equal(r.segundos_comida,3600);assert.equal(r.minutos_extra,0);assert.equal(r.salida,h("16:15:00"));
 assert.deepEqual(planHorasExtraContinuacion(g,identidad),{accion:"ninguna"});
});
test("continuación conserva objetivo y tarifa original sin crear identificadores históricos",()=>{
 const e=entorno();preparar(e);const g=consultarContinuacionLocal(e.b,identidad);
 g.base.jornada.segundos_objetivo=25200;g.base.jornada.config_precio_extra=18;
 const r=resumenContinuacionLocal(g,identidad),p=planHorasExtraContinuacion(g,identidad);
 assert.equal(r.minutos_extra,60);assert.equal(p.datos.importe,18);assert.equal(p.accion,"crear");
 assert.equal(g.base.fichajes[0].id,"1");assert.equal(Object.hasOwn(g.base.fichajes[0],"operacion_id"),false);
 assert.deepEqual(planHorasExtraContinuacion(g,identidad,{estado:"pagada",importe:123}),{accion:"conservar"});
});
test("continuación abierta no genera resumen de cierre",()=>{
 const e=entorno();preparar(e);const g=consultarContinuacionLocal(e.b,identidad);g.eventos.pop();
 assert.throws(()=>resumenContinuacionLocal(g,identidad),{codigo:"ZX_JORNADA_ABIERTA"});
});
test("continuación festiva usa objetivo cero y tarifa festiva histórica",()=>{
 const e=entorno();preparar(e);const g=consultarContinuacionLocal(e.b,identidad);
 Object.assign(g.base.jornada,{segundos_objetivo:0,es_festivo:true,config_precio_extra:18,config_precio_extra_festiva:24});
 assert.equal(resumenContinuacionLocal(g,identidad).minutos_extra,480);
 assert.equal(planHorasExtraContinuacion(g,identidad).datos.importe,192);
});
test("una tarifa histórica ausente no se inventa",()=>{
 const e=entorno();preparar(e);const g=consultarContinuacionLocal(e.b,identidad);g.base.jornada.segundos_objetivo=25200;
 assert.throws(()=>planHorasExtraContinuacion(g,identidad),{codigo:"ZX_PRECIO_INVALIDO"});
});

function casoCierre(){
 const b=base();Object.assign(b.jornada,{segundos_objetivo:25200,config_precio_extra:18});
 return b;
}
function remotoCierre(b=casoCierre()){
 const r=remoto(copia(b)),extras=[],agenda=[];let cierres=0;
 r.estado.perderCierre=false;r.estado.falloCierre=false;
 r.transporte.leerCierreContinuacion=async()=>copia({...r.datos,horasExtra:extras,agenda});
 r.transporte.aplicarCierreContinuacion=async p=>{
  assert.deepEqual(await r.transporte.leerCierreContinuacion(),p.esperado);
  if(r.estado.falloCierre)throw Error("fallo cierre");
  cierres++;Object.assign(r.datos.jornada,copia(p.resumen));
  if(p.horasExtra.accion==="crear")extras.push({id:"extra-1",...copia(p.horasExtra.datos)});
  if(p.horasExtra.accion==="actualizar")Object.assign(extras[0],copia(p.horasExtra.datos));
  if(p.horasExtra.accion==="eliminar")extras.splice(0);
  if(p.agenda)agenda.push({id:"agenda-1",...copia(p.agenda)});
  if(r.estado.perderCierre){r.estado.online=false;r.estado.perderCierre=false;throw Error("respuesta cierre perdida");}
 };
 return {...r,extras,agenda,cierres:()=>cierres,cerrar:e=>sincronizarCierreContinuacion(e.b,{transporte:r.transporte,obtenerIdentidad:()=>r.estado.ident,hayConexion:()=>r.estado.online,zonaHoraria:"Europe/Madrid"})};
}
test("cierre de continuación confirma cuatro pendientes sin duplicar entrada",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);
 const v=await r.cerrar(e);assert.equal(v.confirmados,4);assert.equal(v.jornada_id,J);assert.equal(e.b.queue.pending().length,0);
 assert.equal(r.datos.fichajes.length,6);assert.equal(r.datos.fichajes[0].id,"1");assert.equal(r.datos.jornada.estado,"cerrada");assert.equal(r.extras[0].importe,18);assert.equal(r.agenda.length,1);assert.equal(r.cierres(),1);
});
test("respuesta perdida del cierre recupera resultado sin volver a escribir",async()=>{
 let e=entorno();const b=casoCierre(),r=remotoCierre(b);preparar(e,b);const antes=e.almacen.get(Q);r.estado.perderCierre=true;
 await assert.rejects(r.cerrar(e),/respuesta cierre perdida/);assert.equal(e.almacen.get(Q),antes);
 e=entorno(e.almacen,e.contador);r.estado.online=true;
 const v=await r.cerrar(e);assert.equal(v.confirmados,4);assert.equal(v.recuperado,true);assert.equal(r.cierres(),1);assert.equal(r.extras.length,1);assert.equal(r.agenda.length,1);
});
test("fallo antes del cierre conserva pendientes aun con movimientos ya escritos",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);r.estado.falloCierre=true;
 await assert.rejects(r.cerrar(e),/fallo cierre/);assert.equal(e.b.queue.pending().length,4);assert.equal(r.datos.fichajes.length,6);assert.equal(r.extras.length,0);
 r.estado.falloCierre=false;assert.equal((await r.cerrar(e)).confirmados,4);
});
test("cierre ajeno sin los movimientos propios no se confirma",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);r.datos.jornada.estado="cerrada";
 await assert.rejects(r.cerrar(e));assert.equal(e.b.queue.pending().length,4);assert.equal(r.cierres(),0);
});
test("cierre recuperado con horas extra ausentes conserva pendientes",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);r.estado.perderCierre=true;await assert.rejects(r.cerrar(e));
 r.estado.online=true;r.extras.splice(0);await assert.rejects(r.cerrar(e),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,4);assert.equal(r.cierres(),1);
});
test("cierre recuperado con historial antiguo modificado no se confirma",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);r.estado.perderCierre=true;await assert.rejects(r.cerrar(e));r.estado.online=true;r.datos.fichajes[0].created_at=h("07:00:01");
 await assert.rejects(r.cerrar(e));assert.equal(e.b.queue.pending().length,4);
});
test("fallo al confirmar la cola permite recuperar cierre sin repetir escritura",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);e.estado.fallo=true;await assert.rejects(r.cerrar(e),{codigo:"ZX_QUEUE_STORAGE"});
 assert.equal(e.b.queue.pending().length,4);e.estado.fallo=false;assert.equal((await r.cerrar(e)).confirmados,4);assert.equal(r.cierres(),1);
});
test("continuación cerrada con importe ya pagado no lo altera",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);
 const pagada={id:"extra-1",jornada_id:J,usuario_id:identidad.usuario_id,estado:"pagada",importe:123,precio_hora:25};r.extras.push(pagada);
 assert.equal((await r.cerrar(e)).confirmados,4);assert.deepEqual(r.extras,[pagada]);
});

test("cierre recuperado con hora de Agenda alterada no confirma",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);r.estado.perderCierre=true;await assert.rejects(r.cerrar(e));
 r.estado.online=true;r.agenda[0].hora_inicio="07:00:00";
 await assert.rejects(r.cerrar(e),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,4);assert.equal(r.cierres(),1);
});
test("mutación del mismo objeto de identidad detiene envío",async()=>{
 const e=entorno();preparar(e);const r=remoto(),original=r.transporte.insertarSiCoincide;
 r.transporte.insertarSiCoincide=async p=>{await original(p);r.estado.ident.empresa_id="otra";};
 await assert.rejects(r.enviar(e),{codigo:"ZX_SESION_CAMBIADA"});assert.equal(r.envios.length,1);assert.equal(e.b.queue.pending().length,4);
});
test("mutación de la sesión tras cierre no confirma pendientes",async()=>{
 const e=entorno(),b=casoCierre(),r=remotoCierre(b);preparar(e,b);const aplicar=r.transporte.aplicarCierreContinuacion;
 r.transporte.aplicarCierreContinuacion=async p=>{await aplicar(p);r.estado.ident.empresa_id="otra";};
 await assert.rejects(r.cerrar(e),{codigo:"ZX_CIERRE_NO_CONFIRMADO"});assert.equal(e.b.queue.pending().length,4);
});
