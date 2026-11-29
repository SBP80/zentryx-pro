// V1002: servicio real, conexión y autenticación simuladas.
// La función SQL se comprueba por separado en PostgreSQL.
import test from "node:test";
import assert from "node:assert/strict";
import {crearServicioTransferencia} from "../../server/vehiculos/transferir.mjs";
const uuid=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const ident={verificado:true,propietario:uuid(1),usuario_id:uuid(2),empresa_id:"empresa-ficticia"};
const p={operacion_id:uuid(3),vehiculo_id:uuid(4),uso_anterior_id:uuid(5),usuario_nuevo_id:uuid(6),km:110,motivo:"Entrega",lat:40,lng:-3,dispositivo:"Prueba"};
const recibo={id:p.operacion_id,vehiculo_id:p.vehiculo_id,empresa_id:ident.empresa_id,uso_anterior_id:p.uso_anterior_id,usuario_anterior_id:ident.usuario_id,usuario_nuevo_id:p.usuario_nuevo_id,nombre_nuevo:"Nombre anterior",usuario_nuevo:"anterior",km:"110",lat:40,lng:-3,motivo:"Entrega",dispositivo:"Prueba",estado:"confirmada",uso_nuevo_id:uuid(7),actor_id:ident.usuario_id,auditoria_accion:"transferir_vehiculo",auditoria_vehiculo_id:p.vehiculo_id,auditoria_datos:{empresa_id:ident.empresa_id,operacion_id:p.operacion_id,uso_anterior_id:p.uso_anterior_id,uso_nuevo_id:uuid(7),usuario_anterior_id:ident.usuario_id,usuario_nuevo_id:p.usuario_nuevo_id,motivo:p.motivo,km_transferencia:p.km}};
function entorno(){
 const e={llamadas:[],credenciales:[],auth:ident,authFinal:ident,authN:0,conexiones:0,liberado:null,vehiculo:true,proteccion:{total:2,cerradas:true},receptor:{id:p.usuario_nuevo_id,empresa_id:ident.empresa_id,nombre:"Nombre real",usuario:"real",activo:true,estado:"Activo",rol:"operario"},recibo:null,fallo:null,aplicado:false,confirmado:false};
 const c={async query(q,args){
  e.llamadas.push([q,args]);
  if(q===e.fallo)throw Object.assign(Error("detalle interno"),{code:e.codigo});
  if(q==="BEGIN")return {};
  if(q==="ROLLBACK"){e.aplicado=false;return {};}
  if(q==="COMMIT"){e.confirmado=true;return {};}
  if(q.includes("has_table_privilege"))return {rows:[e.proteccion]};
  if(q.includes("from public.vehiculos"))return {rows:e.vehiculo?[{id:p.vehiculo_id}]:[]};
  if(q.includes("from public.transferencias_vehiculos"))return {rows:e.recibo?[e.recibo]:e.aplicado?[{...recibo}]:[]};
  if(q.includes("from public.usuarios"))return {rows:e.receptor?[e.receptor]:[]};
  if(q.includes("zx_vehiculos_privado.transferir")){if(e.fallo==="transferir")throw Object.assign(Error("detalle interno"),{code:e.codigo});e.aplicado=true;return {rows:[{uso_nuevo_id:uuid(7)}]};}
  throw Error("Consulta inesperada");
 },async release(x){e.liberado=x;}};
 const servicio=crearServicioTransferencia({pool:{async connect(){e.conexiones++;return c;}},autenticar:async credencial=>{e.credenciales.push(credencial);return ++e.authN===1?e.auth:e.authFinal;}});
 return {e,servicio};
}
const falla=async(fn,codigo)=>assert.rejects(fn,e=>e.codigo===codigo&&!e.message.includes("detalle interno"));
test("transacción completa, nombre de la base y parámetros",async()=>{
 const {e,servicio}=entorno();assert.deepEqual(await servicio("token",p),{ok:true,operacion_id:p.operacion_id,uso_nuevo_id:uuid(7)});
 const q=e.llamadas.find(x=>x[0].includes("zx_vehiculos_privado.transferir"));assert.deepEqual(q[1],[p.operacion_id,p.vehiculo_id,p.uso_anterior_id,ident.empresa_id,ident.usuario_id,p.usuario_nuevo_id,"Nombre real","real",110,"Entrega",40,-3,"Prueba"]);
 assert.deepEqual(e.credenciales,["token","token"]);assert.equal(e.confirmado,true);assert.equal(e.liberado,false);
});
test("no acepta identidad, nombre o empresa del navegador",async()=>{
 for(const extra of [{empresa_id:"otra"},{usuario_anterior_id:uuid(9)},{nombre_nuevo:"falso"},{identidad:ident}]){
  const {e,servicio}=entorno();await falla(()=>servicio("token",{...p,...extra}),"ZX_DATOS_INVALIDOS");assert.equal(e.conexiones,0);
 }
});
test("datos incorrectos, kilometraje o GPS",async()=>{
 for(const cambio of [{operacion_id:"x"},{vehiculo_id:null},{km:null},{km:"110"},{km:110.1},{km:-1},{km:2147483648},{lat:91},{lng:null},{lat:NaN},{motivo:"  "},{dispositivo:"x".repeat(1001)}]){
  const {e,servicio}=entorno();await falla(()=>servicio("token",{...p,...cambio}),"ZX_DATOS_INVALIDOS");assert.equal(e.conexiones,0);
 }
});
test("identidad no verificada sin abrir transacción",async()=>{
 for(const auth of [null,{...ident,verificado:false},{...ident,usuario_id:"x"}]){const {e,servicio}=entorno();e.auth=auth;await falla(()=>servicio("token",p),"ZX_ACCESO_DENEGADO");assert.equal(e.conexiones,0);}
});
test("vehículo de otra empresa o ausente",async()=>{const {e,servicio}=entorno();e.vehiculo=false;await falla(()=>servicio("token",p),"ZX_ACCESO_DENEGADO");assert.equal(e.llamadas.at(-1)[0],"ROLLBACK");assert.equal(e.aplicado,false);});
test("receptor ausente, inactivo, invitado o de otra empresa",async()=>{
 for(const cambio of [null,{activo:false},{estado:"baja"},{empresa_id:"otra"},{rol:"invitado"},{id:uuid(8)}]){
  const {e,servicio}=entorno();e.receptor=cambio===null?null:{...e.receptor,...cambio};await falla(()=>servicio("token",p),"ZX_ACCESO_DENEGADO");assert.equal(e.aplicado,false);
 }
});
test("reintento devuelve el recibo anterior, aun con nombre cambiado o receptor dado de baja",async()=>{
 const {e,servicio}=entorno();e.recibo=recibo;e.receptor=null;assert.deepEqual(await servicio("token",p),{ok:true,operacion_id:p.operacion_id,uso_nuevo_id:uuid(7)});assert.ok(!e.llamadas.some(x=>x[0].includes("from public.usuarios")));const q=e.llamadas.find(x=>x[0].includes("zx_vehiculos_privado.transferir"));assert.equal(q[1][6],recibo.nombre_nuevo);assert.equal(q[1][7],recibo.usuario_nuevo);
});
test("recibo ajeno o incompatible no se reutiliza",async()=>{
 for(const cambio of [{empresa_id:"otra"},{usuario_anterior_id:uuid(8)},{actor_id:uuid(8)},{usuario_nuevo_id:uuid(8)},{vehiculo_id:uuid(8)},{uso_anterior_id:uuid(8)},{km:"120"},{km:null},{lat:null},{motivo:"otro"},{estado:"pendiente"},{uso_nuevo_id:null}]){
  const {e,servicio}=entorno();e.recibo={...recibo,...cambio};await falla(()=>servicio("token",p),"ZX_CONFLICTO_REMOTO");assert.equal(e.aplicado,false);
 }
});
test("revocación o cambio de identidad antes de commit revierte la operación",async()=>{
 for(const authFinal of [null,{...ident,empresa_id:"otra"},{...ident,propietario:uuid(8)}]){const {e,servicio}=entorno();e.authFinal=authFinal;await falla(()=>servicio("token",p),"ZX_ACCESO_DENEGADO");assert.equal(e.confirmado,false);assert.equal(e.aplicado,false);assert.equal(e.llamadas.at(-1)[0],"ROLLBACK");}
});
test("fallos SQL y de commit no confirman ni exponen detalles",async()=>{
 for(const [fallo,codigo,esperado] of [["transferir","42501","ZX_ACCESO_DENEGADO"],["transferir","22023","ZX_DATOS_INVALIDOS"],["transferir","40001","ZX_CONFLICTO_REMOTO"],["transferir","23505","ZX_CONFLICTO_REMOTO"],["transferir","40P01","ZX_CONFLICTO_REMOTO"],["transferir","XX000","ZX_SIN_CONFIRMAR"],["COMMIT","08006","ZX_SIN_CONFIRMAR"]]){
  const {e,servicio}=entorno();e.fallo=fallo;e.codigo=codigo;await falla(()=>servicio("token",p),esperado);assert.equal(e.confirmado,false);assert.equal(e.llamadas.at(-1)[0],"ROLLBACK");assert.equal(e.liberado,false);
 }
});
test("configuración obligatoria",()=>assert.throws(()=>crearServicioTransferencia({}),/sin configurar/));

test("auditoría ausente, ajena o manipulada: no confirma",async()=>{
 for(const cambio of [{actor_id:null},{auditoria_accion:"otra"},{auditoria_vehiculo_id:uuid(99)},{auditoria_datos:null},{auditoria_datos:{...recibo.auditoria_datos,motivo:"otro"}},{auditoria_datos:{...recibo.auditoria_datos,km_transferencia:120}}]){
  const {e,servicio}=entorno();e.recibo={...recibo,...cambio};await falla(()=>servicio("token",p),"ZX_CONFLICTO_REMOTO");assert.equal(e.confirmado,false);
 }
});
test("el SQL decide si un mando puede transferir a sí mismo",async()=>{
 const {e,servicio}=entorno();const destino=ident.usuario_id,anterior=uuid(99);
 e.receptor={...e.receptor,id:destino};e.recibo={...recibo,usuario_anterior_id:anterior,usuario_nuevo_id:destino,auditoria_datos:{...recibo.auditoria_datos,usuario_anterior_id:anterior,usuario_nuevo_id:destino}};
 assert.equal((await servicio("token",{...p,usuario_nuevo_id:destino})).ok,true);
});
test("auditoría no protegida o ausente: operación denegada",async()=>{
 for(const proteccion of [{total:0,cerradas:true},{total:2,cerradas:false},{total:2,cerradas:"true"}]){
 const {e,servicio}=entorno();e.proteccion=proteccion;await falla(()=>servicio("token",p),"ZX_ACCESO_DENEGADO");assert.equal(e.aplicado,false);
 }
});
test("mando puede confirmar recibo con responsable anterior distinto",async()=>{
 const {e,servicio}=entorno();const anterior=uuid(99);e.recibo={...recibo,usuario_anterior_id:anterior,auditoria_datos:{...recibo.auditoria_datos,usuario_anterior_id:anterior}};
 assert.equal((await servicio("token",p)).ok,true);
});
