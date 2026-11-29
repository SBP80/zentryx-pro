// Coordinador real con consultas y emisor simulados. Sin red ni credenciales.
import test from "node:test";
import assert from "node:assert/strict";
import {crearCoordinadorAvisosVehiculos} from "../../server/vehiculos/avisos.mjs";
const uuid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const p={propietario:uuid(1),usuario_id:uuid(2),empresa_id:"empresa-ficticia",huella:"a".repeat(64)};
const op=uuid(3),fecha="2026-11-29",s={endpoint:"https://fcm.googleapis.com/fcm/send/zx-ficticio",keys:{p256dh:"ficticia",auth:"ficticia"}};
function entorno(cambio={}){
 const e={seguridad:{total:18,cerradas:true},cuenta:{propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha},permitido:true,reservado:false,estado:null,suscripcion:true,pendientes:[{operacion_id:op}],resultado:{aceptado:true},consultas:[],envios:0,fallo:"",antes:null};
 const pool={async query(q,args=[]){
  e.consultas.push([q,args]);
  if(q.includes("has_table_privilege"))return {rows:[e.seguridad]};
  if(q.includes("select t.id::text as operacion_id"))return {rows:e.pendientes};
  if(q.includes("join auth.users"))return {rows:e.cuenta?[e.cuenta]:[]};
  if(q.includes("reservar_transferencia(")){
   if(e.fallo==="reserva")throw Error("Error simulado");
   if(e.reservado)return {rows:[{reservado:false}]};
   e.reservado=true;return {rows:[{reservado:true}]};
  }
  if(q.includes("from zx_avisos_privado.registro where"))return {rows:[{vigente:e.reservado&&e.estado===null}]};
  if(q.includes("from zx_avisos_privado.suscripciones where"))return {rows:[{vigente:e.suscripcion}]};
  if(q.includes("zx_avisos_privado.registrar(")){
   if(e.fallo==="resultado")throw Error("Error simulado");
   e.estado=args[4];return {rows:[{registrado:true}]};
  }
  throw Error("Consulta inesperada");
 }};
 const fabricaEmisor=o=>({async notificar(a){
  assert.equal(o.habilitado,true);assert.equal(o.habilitarVehiculos,true);
  assert.equal(await o.autorizarAviso(a),null);
  if(e.antes)await e.antes();
  const actual=await o.autorizarTransferencia(a);
  if(!actual||!await o.autorizarDispositivoTransferencia(actual,a,s))return {rechazoDefinitivo:true};
  if(e.fallo==="emisor")throw Error("Error simulado");
  await o.fetcher(s.endpoint,{});return e.resultado;
 }});
 const coordinador=crearCoordinadorAvisosVehiculos({pool,piloto:p,habilitado:true,permitirEnvio:async()=>e.permitido,fabricaEmisor,opcionesEmisor:{async fetcher(){e.envios++;return {status:201};}},...cambio});
 return {e,coordinador};
}
test("envío confirmado y registro exacto de la operación",async()=>{
 const {e,coordinador}=entorno();assert.deepEqual(await coordinador.ejecutar(op),{estado:"aceptado"});
 assert.equal(e.envios,1);assert.equal(e.estado,"aceptado");
 assert.deepEqual(e.consultas.find(x=>x[0].includes("reservar_transferencia("))[1],[op]);
 assert.deepEqual(e.consultas.at(-1)[1],[p.empresa_id,p.usuario_id,fecha,"vehiculo_transferido:"+op,"aceptado"]);
});
test("dos ejecuciones concurrentes con la misma operación envían una vez",async()=>{
 const {e,coordinador}=entorno();const r=await Promise.all([coordinador.ejecutar(op),coordinador.ejecutar(op)]);
 assert.deepEqual(r.map(x=>x.estado).sort(),["aceptado","sin_reserva"]);assert.equal(e.envios,1);
});
test("envío incierto no se repite",async()=>{
 const {e,coordinador}=entorno();e.resultado={aceptado:false,rechazoDefinitivo:false};
 assert.equal((await coordinador.ejecutar(op)).estado,"incierto");assert.equal(e.estado,"incierto");
 assert.equal((await coordinador.ejecutar(op)).estado,"sin_reserva");assert.equal(e.envios,1);
});
test("fallo en reserva no envía",async()=>{const {e,coordinador}=entorno();e.fallo="reserva";assert.equal((await coordinador.ejecutar(op)).estado,"sin_confirmar");assert.equal(e.envios,0);});
test("fallo registrando resultado no autoriza repetir",async()=>{const {e,coordinador}=entorno();e.fallo="resultado";assert.equal((await coordinador.ejecutar(op)).estado,"sin_confirmar");assert.equal((await coordinador.ejecutar(op)).estado,"sin_reserva");assert.equal(e.envios,1);});
test("piloto ajeno, cuenta no activa o protección insuficiente no reservan",async()=>{
 for(const cambio of [{cuenta:null},{cuenta:{...p,empresa_id:"otra",fecha}},{cuenta:{...p,usuario_id:uuid(9),fecha}},{seguridad:{total:18,cerradas:false}},{seguridad:{total:16,cerradas:true}},{permitido:false}]){
 const {e,coordinador}=entorno();Object.assign(e,cambio);assert.equal((await coordinador.ejecutar(op)).estado,"omitido");assert.equal(e.reservado,false);assert.equal(e.envios,0);}
});
test("cambio de cuenta o desactivación tras reservar impiden envío",async()=>{
 for(const cambio of [{cuenta:null},{permitido:false},{seguridad:{total:18,cerradas:false}},{suscripcion:false}]){
 const {e,coordinador}=entorno();e.antes=()=>Object.assign(e,cambio);assert.equal((await coordinador.ejecutar(op)).estado,"fallido");assert.equal(e.envios,0);}
});
test("emisor falla: estado incierto sin segundo envío",async()=>{
 const {e,coordinador}=entorno();e.fallo="emisor";assert.equal((await coordinador.ejecutar(op)).estado,"incierto");
 assert.equal((await coordinador.ejecutar(op)).estado,"sin_reserva");assert.equal(e.envios,0);
});
test("desactivado por defecto y operación inválida sin consultas",async()=>{
 const {e,coordinador}=entorno({habilitado:false});assert.equal((await coordinador.ejecutar(op)).estado,"desactivado");assert.equal(e.consultas.length,0);
 const activo=entorno();assert.equal((await activo.coordinador.ejecutar("x")).estado,"invalido");assert.equal(activo.e.consultas.length,0);
});
test("piloto y permiso privado obligatorios",()=>{for(const cambio of [{piloto:null},{piloto:{...p,huella:"x"}},{permitirEnvio:null}])assert.throws(()=>entorno(cambio),/sin configurar/);});

test("recuperación: entrega confirmada pendiente se procesa sin solicitar otra transferencia",async()=>{
 const {e,coordinador}=entorno();
 const r=await coordinador.ejecutarPendientes();
 assert.deepEqual(r,{estado:"completado",procesadas:1,aceptados:1,fallidos:0,inciertos:0,omitidos:0,errores:0});
 assert.deepEqual(e.consultas.find(x=>x[0].includes("select t.id::text as operacion_id"))[1],[p.empresa_id,p.usuario_id,10]);
 assert.equal(e.envios,1);
 e.pendientes=[];assert.equal((await coordinador.ejecutarPendientes()).procesadas,0);assert.equal(e.envios,1);
});
test("recuperación no empieza si el piloto está apagado o las tablas no están protegidas",async()=>{
 for(const cambio of [{permitido:false},{seguridad:{total:18,cerradas:false}}]){
 const {e,coordinador}=entorno();Object.assign(e,cambio);
 const r=await coordinador.ejecutarPendientes();assert.ok(["desactivado","bloqueado"].includes(r.estado));assert.equal(e.envios,0);assert.equal(e.reservado,false);
 assert.equal(e.consultas.some(x=>x[0].includes("select t.id::text as operacion_id")),false);}
});
test("no procesa una lista inválida, duplicada o superior al límite",async()=>{
 for(const pendientes of [null,[{operacion_id:"x"}],[{operacion_id:op},{operacion_id:op}],Array.from({length:11},(_,n)=>({operacion_id:uuid(20+n)}))]){
 const {e,coordinador}=entorno();e.pendientes=pendientes;assert.equal((await coordinador.ejecutarPendientes()).estado,"error");assert.equal(e.reservado,false);}
});
test("dos ciclos del mismo proceso no se solapan",async()=>{
 const {e,coordinador}=entorno();
 const a=coordinador.ejecutarPendientes();const b=await coordinador.ejecutarPendientes();assert.equal(b.estado,"en_curso");assert.equal((await a).aceptados,1);assert.equal(e.envios,1);
});
test("recuperación respeta límite de tiempo y no reserva al vencer",async()=>{
 let n=0;const {e,coordinador}=entorno({reloj:()=>n++===0?0:1000,maxDuracionMs:1000});
 const r=await coordinador.ejecutarPendientes();assert.equal(r.estado,"limite_tiempo");assert.equal(r.procesadas,0);assert.equal(e.reservado,false);
});
test("fallo de envío o de confirmación no convierte el ciclo en un segundo envío",async()=>{
 const {e,coordinador}=entorno();e.fallo="resultado";const a=await coordinador.ejecutarPendientes();assert.equal(a.errores,1);
 const b=await coordinador.ejecutarPendientes();assert.equal(b.omitidos,1);assert.equal(e.envios,1);
});
test("límites de recuperación y estado desactivado",async()=>{
 for(const cambio of [{maxOperaciones:0},{maxOperaciones:21},{maxDuracionMs:999},{maxDuracionMs:60001},{reloj:null}])assert.throws(()=>entorno(cambio),/Límites/);
 const {e,coordinador}=entorno({habilitado:false});assert.equal((await coordinador.ejecutarPendientes()).estado,"desactivado");assert.equal(e.consultas.length,0);
});
