// V1001 - Reintentos de transferencia usando el manejador real V3227.
// Datos y transporte ficticios. TODO identifica defectos, no éxitos.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/modules/vehiculos.js",import.meta.url),"utf8");
function entorno(){
 const avisos=[],escrituras=[],campos=new Map(),e={avisos,escrituras,campos,falloConsulta:null,transferenciaExistente:false};
 const v={id:"veh-ficticio",matricula:"0000ZZZ",km_actual:80,activo:true,estado_flota:"en_uso",usuario_actual_id:"u-a",usuario_actual_nombre:"A",uso_actual_id:"uso-a"};
 e.uso={id:"uso-b",vehiculo_id:v.id,usuario_id:"u-b",uso_anterior_id:"uso-a",estado:"en_uso",km_inicio:100,inicio_at:"2026-11-28T08:00:00Z"};
 const cliente={from(tabla){const q={select(){return q;},eq(){return q;},in(){return q;},order(){return q;},async limit(){
   if(e.falloConsulta===tabla)return {data:null,error:Error("consulta no confirmada")};
   return {data:tabla==="usos_vehiculos"?(e.uso?[e.uso]:[]):(e.transferenciaExistente?[{id:"tr-previa"}]:[]),error:null};
 }};return q;}};
 const window={ZX_GPS_GLOBAL_VEHICULOS_INSTALADO:true,__v:v,__e:e,sb:cliente};
 const document={getElementById:id=>campos.get(id)||null};
 for(const id of ["veh_devolver_cancelar","veh_transferir_abrir","veh_transferir_panel","veh_transferir_cancelar","veh_devolver_ok","veh_transferir_ok","veh_km_salida","veh_transferir_usuario","veh_transferir_motivo"])campos.set(id,{value:"",style:{}});
 campos.get("veh_km_salida").value="100";campos.get("veh_transferir_usuario").value="u-b";campos.get("veh_transferir_motivo").value="Entrega ficticia";
 const marca='console.log("ZENTRYX vehiculos.js V"+ZX_VERSION+" cargado");';
 assert.equal(src.split(marca).length,2);
 const codigo=src.replace(marca,`
  vehiculoPorId=()=>window.__v;
  identidadActual=()=>({id:"u-a",nombre:"A",empresa_id:"e"});
  esAdmin=()=>true;
  cargarUsuariosActivosVehiculo=async()=>[{id:"u-b",nombre:"B"}];
  modal=()=>1;cerrarModal=()=>{};detenerSeguimientoGPS=()=>{};recargarVehiculosActual=async()=>{};
  obtenerPosicion=async()=>({lat:null,lng:null});
  ahoraISO=()=>"2026-11-28T09:00:00Z";uuid=()=>"id-ficticio";
  zxUpdate=async(tabla,data,campo,valor)=>{window.__e.escrituras.push({accion:"update",tabla,data:JSON.parse(JSON.stringify(data)),valor});return {error:null};};
  zxInsert=async(tabla,data)=>{window.__e.escrituras.push({accion:"insert",tabla,data:JSON.parse(JSON.stringify(data))});return {error:null};};
  registrarAuditoriaVehiculo=async()=>{};insertarNotificacion=async()=>{};
  window.__prueba={devolverVehiculo};
 `);
 runInNewContext(codigo,{window,document,localStorage:{getItem:()=>null},navigator:{onLine:true,userAgent:"prueba"},alert:m=>avisos.push(m),confirm:()=>true,console:{log(){},warn(){}},setTimeout(){},setInterval(){}});
 e.ejecutar=async()=>{await window.__prueba.devolverVehiculo(v.id);await campos.get("veh_transferir_ok").onclick();};
 return e;
}
test("control: reintento con los mismos km reutiliza el uso existente",async()=>{
 const e=entorno();await e.ejecutar();
 assert.equal(e.avisos.length,0);assert.equal(e.escrituras.filter(x=>x.tabla==="usos_vehiculos").length,0);
 const t=e.escrituras.find(x=>x.tabla==="transferencias_vehiculos");assert.equal(t.data.uso_nuevo_id,"uso-b");assert.equal(t.data.km_transferencia,100);
 assert.equal(e.escrituras.find(x=>x.tabla==="vehiculos").data.km_actual,100);
});
test("control: registro de transferencia existente no se inserta de nuevo",async()=>{
 const e=entorno();e.transferenciaExistente=true;await e.ejecutar();
 assert.equal(e.escrituras.filter(x=>x.tabla==="transferencias_vehiculos").length,0);assert.equal(e.escrituras.filter(x=>x.tabla==="vehiculos").length,1);
});
test("pendiente: reintento con km distintos no debe modificar la transferencia",{todo:"V3227 reutiliza el uso con otro kilometraje sin comprobarlo"},async()=>{
 const e=entorno();e.campos.get("veh_km_salida").value="120";await e.ejecutar();
 assert.equal(e.escrituras.length,0);assert.ok(e.avisos.length);
});
test("pendiente: uso recuperado de otro vehículo no se adopta",{todo:"V3227 no valida el vehículo del uso recuperado"},async()=>{
 const e=entorno();e.uso.vehiculo_id="otro-vehiculo";await e.ejecutar();
 assert.equal(e.escrituras.length,0);assert.ok(e.avisos.length);
});
test("pendiente: fallo al consultar uso existente no inicia una transferencia nueva",{todo:"V3227 ignora el error de consulta"},async()=>{
 const e=entorno();e.falloConsulta="usos_vehiculos";await e.ejecutar();
 assert.equal(e.escrituras.length,0);assert.ok(e.avisos.length);
});
test("pendiente: fallo al consultar transferencia previa no crea otro registro",{todo:"V3227 interpreta error como ausencia de transferencia"},async()=>{
 const e=entorno();e.falloConsulta="transferencias_vehiculos";await e.ejecutar();
 assert.equal(e.escrituras.length,0);assert.ok(e.avisos.length);
});
