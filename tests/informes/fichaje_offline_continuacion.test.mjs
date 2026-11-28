import test from "node:test";
import assert from "node:assert/strict";
import {prepararContinuacionRemota,reconstruirContinuacionRemota,verificarBaseAntesDeEnvio} from "../../src/core/fichaje_offline_continuacion.mjs";
const identidad={usuario_id:"ficticio",empresa_id:"empresa-ficticia"},J="9007199254740993";
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const hora=h=>"2026-11-28T"+h+"Z";
function caso(){
 const jornada={id:J,usuario_id:identidad.usuario_id,fecha:"2026-11-28",entrada:hora("07:00:00"),estado:"abierta",segundos_objetivo:28800,operacion_id:null};
 const f=(id,tipo,h)=>({id,jornada_id:J,usuario_id:identidad.usuario_id,tipo,created_at:hora(h),operacion_id:null,modificado_en:null});
 return {...identidad,jornada,completo:true,moduloActivo:true,permisoFichaje:true,comprobado_en:hora("09:10:00"),valido_hasta:hora("10:00:00"),fichajes:[f("9007199254740994","entrada","07:00:00"),f("9007199254740995","inicio_descanso","09:00:00")]};
}
const accion=(tipo,n,h)=>({...identidad,jornada_id:J,tipo,operacion_id:uuid(n),created_at:hora(h)});
const preparar=(base,a,pendientes=[])=>prepararContinuacionRemota({base,identidad,pendientes,accion:a});
test("jornada antigua sin UUID conserva bigint y continúa desde descanso",()=>{
 const base=caso(),a=accion("fin_descanso",1,"09:15:00"),r=preparar(base,a);
 assert.equal(r.estado,"dentro");assert.equal(r.evento.jornada_id,J);assert.equal(r.evento.tipo,"fin_descanso");assert.equal(Object.hasOwn(r.evento,"id"),false);
 assert.equal(base.fichajes.length,2);
});
test("reconstruye pausa comida y salida sin crear otra entrada",()=>{
 const base=caso(),pendientes=[];
 for(const [tipo,n,h,estado] of [["fin_descanso",1,"09:15:00","dentro"],["inicio_comida",2,"13:00:00","comida"],["fin_comida",3,"14:00:00","dentro"],["salida",4,"16:15:00","fuera"]]){
  const r=preparar(base,accion(tipo,n,h),pendientes);assert.equal(r.estado,estado);pendientes.push(r.evento);
 }
 const r=reconstruirContinuacionRemota({base,identidad,pendientes});assert.equal(r.cerrada,true);assert.equal(r.confirmados,2);assert.equal(r.pendientes,4);
});
test("no crea una entrada adicional ni permite salida durante descanso",()=>{
 const base=caso();for(const tipo of ["entrada","salida","fin_comida"])assert.throws(()=>preparar(base,accion(tipo,1,"09:15:00")),{codigo:"ZX_TRANSICION_INVALIDA"});
});
test("base caducada o anterior a la lectura no inicia movimientos",()=>{
 const base=caso();for(const h of ["09:05:00","10:00:00"])assert.throws(()=>preparar(base,accion("fin_descanso",1,h)),{codigo:"ZX_BASE_CADUCADA"});
});
test("historial sin entrada, incompleto o sin permiso no se usa",()=>{
 const b=caso();b.fichajes.shift();assert.throws(()=>preparar(b,accion("fin_descanso",1,"09:15:00")));
 for(const k of ["completo","moduloActivo","permisoFichaje"]){const c=caso();c[k]=false;assert.throws(()=>preparar(c,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_BASE_NO_VERIFICADA"});}
});
test("rechaza datos de otra empresa o trabajador",()=>{
 const b=caso();b.empresa_id="otra";assert.throws(()=>preparar(b,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_BASE_NO_VERIFICADA"});
 const c=caso();c.fichajes[1].usuario_id="otro";assert.throws(()=>preparar(c,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_CONFLICTO_IDENTIDAD"});
});
test("identificadores numéricos fuera del rango exacto no se redondean",()=>{
 const base=caso();base.jornada.id=9007199254740992;assert.throws(()=>preparar(base,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_ID_INVALIDO"});
});
test("reintento exacto no añade evento; modificación de hora se rechaza",()=>{
 const base=caso(),a=accion("fin_descanso",1,"09:15:00"),r=preparar(base,a);
 assert.equal(preparar(base,a,[r.evento]).repetido,true);
 assert.throws(()=>preparar(base,{...a,created_at:hora("09:16:00")},[r.evento]),{codigo:"ZX_CONFLICTO_OPERACION"});
});
test("retroceso de reloj durante continuación se rechaza",()=>{
 const base=caso(),a=preparar(base,accion("fin_descanso",1,"09:15:00")).evento;
 assert.throws(()=>preparar(base,accion("inicio_comida",2,"09:14:00"),[a]),{codigo:"ZX_RELOJ_INVALIDO"});
});
test("lectura remota idéntica confirma la referencia sin escribir",()=>{
 const base=caso(),r=verificarBaseAntesDeEnvio({base,identidad,lectura:JSON.parse(JSON.stringify(base))});
 assert.deepEqual(r,{ok:true,jornada_id:J,confirmados:2});
});
test("edición de un movimiento remoto impide enviar",()=>{
 const base=caso(),lectura=JSON.parse(JSON.stringify(base));lectura.fichajes[1].created_at=hora("09:00:01");
 assert.throws(()=>verificarBaseAntesDeEnvio({base,identidad,lectura}),{codigo:"ZX_CONFLICTO_REMOTO"});
});
test("jornada cerrada desde otro dispositivo o nuevo movimiento genera conflicto",()=>{
 const base=caso(),lectura=JSON.parse(JSON.stringify(base));lectura.jornada.estado="cerrada";
 assert.throws(()=>verificarBaseAntesDeEnvio({base,identidad,lectura}),{codigo:"ZX_CONFLICTO_REMOTO"});
 const otra=JSON.parse(JSON.stringify(base));otra.fichajes.push({...otra.fichajes[1],id:"9007199254740996",tipo:"fin_descanso"});
 assert.throws(()=>verificarBaseAntesDeEnvio({base,identidad,lectura:otra}),{codigo:"ZX_CONFLICTO_REMOTO"});
});

test("continuación: entrada remota distinta en un microsegundo no es verificable",()=>{
 const b=caso();b.jornada.entrada=hora("07:00:00.000123");b.fichajes[0].created_at=hora("07:00:00.000124");
 assert.throws(()=>preparar(b,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_BASE_NO_VERIFICADA"});
});
test("continuación: lectura y caducidad se comprueban con microsegundos exactos",()=>{
 const b=caso();b.comprobado_en=hora("09:10:00.000123");b.valido_hasta=hora("10:00:00.000123");
 for(const h of ["09:10:00.000122","10:00:00.000123"])assert.throws(()=>preparar(b,accion("fin_descanso",1,h)),{codigo:"ZX_BASE_CADUCADA"});
 for(const h of ["09:10:00.000123","10:00:00.000122"])assert.equal(preparar(b,accion("fin_descanso",1,h)).estado,"dentro");
});
test("continuación: retroceso dentro del mismo milisegundo se rechaza",()=>{
 const b=caso(),a=preparar(b,accion("fin_descanso",1,"09:15:00.000999")).evento;
 assert.throws(()=>preparar(b,accion("inicio_comida",2,"09:15:00.000001"),[a]),{codigo:"ZX_RELOJ_INVALIDO"});
 const r=preparar(b,accion("inicio_comida",2,"09:15:00.001000"),[a]);
 assert.equal(reconstruirContinuacionRemota({base:b,identidad,pendientes:[a,r.evento]}).ultimo,Date.parse(r.evento.created_at));
});
test("continuación: fechas inexistentes y fechas sin zona se rechazan",()=>{
 const b=caso();b.jornada.fecha="2026-02-30";
 assert.throws(()=>preparar(b,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_FECHA_INVALIDA"});
 const c=caso();c.fichajes[1].created_at="2026-11-28T09:00:00";
 assert.throws(()=>preparar(c,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_FECHA_INVALIDA"});
});
test("continuación: un evento remoto posterior a la lectura por un microsegundo no se acepta",()=>{
 const b=caso();b.comprobado_en=hora("09:10:00.000123");b.fichajes[1].created_at=hora("09:10:00.000124");
 assert.throws(()=>preparar(b,accion("fin_descanso",1,"09:15:00")),{codigo:"ZX_HISTORIAL_INVALIDO"});
});
