// V1001 - Validación común ejecutada con el módulo Fichaje real.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const core=readFileSync(new URL("../../src/core/vehiculos_odometro.js",import.meta.url),"utf8");
const src=readFileSync(new URL("../../src/modules/fichaje.js",import.meta.url),"utf8");
function entorno({cargarCore=true}={}){
 const avisos=[],escrituras=[],campos=new Map(),e={avisos,escrituras,campos};
 const v={id:"veh-ficticio",matricula:"0000ZZZ",km_actual:0,activo:true,estado_flota:"libre",uso_actual_id:"uso-ficticio"};
 const window={__e:e,addEventListener(){}};
 const document={getElementById:id=>campos.get(id)||null,addEventListener(){}};
 const poner=(id,value="")=>{const el={value,style:{}};campos.set(id,el);return el;};
 for(const id of ["zx_vehicle_use_cancel","zx_vehicle_use_ok","zx_vehicle_km_start","zx_vehicle_return_cancel","zx_vehicle_return_ok","zx_vehicle_km_end","zx_start_cancel","zx_start_without_vehicle","zx_start_with_vehicle","zx_start_vehicle_km"])poner(id);
 const marca="window.ZX_fichaje=window.ZX_fichaje_real;";
 assert.equal(src.split(marca).length,2);
 const codigo=src.replace(marca,marca+`
  insertarModalVehiculoRapido=()=>{};cerrarModalVehiculoRapido=()=>{};
  identidadVehiculoRapido=()=>({id:"ficticio",nombre:"Ficticio",empresa_id:"e"});
  posicionVehiculoRapido=async()=>{window.__e.escrituras.push("gps");throw Error("Prueba: no debe llegar a GPS");};
  registrar=async()=>{window.__e.escrituras.push("fichaje");return true;};
  window.__prueba={lecturaOdometro,vehiculoSnapshotRapido,asignarVehiculoRapido,usarVehiculoRapido,devolverVehiculoRapido,abrirInicioJornadaSimple};
 `);
 runInNewContext((cargarCore?core:"")+"\n"+codigo,{window,document,localStorage:{getItem:()=>null},navigator:{onLine:false},alert:m=>avisos.push(m),confirm:()=>true,console:{log(){},warn(){},error(){}},setTimeout(){},setInterval(){}});
 return {...e,v,p:window.__prueba,poner,core:window.ZENTRYX_ODOMETRO};
}
test("Fichaje: mismo validador V1001 y distinción entre cero y lectura desconocida",()=>{
 const e=entorno();assert.equal(e.core.version,"1001");
 for(const [x,n] of [["0",0],["123",123],["123,00",123],["",null],[null,null],["1.5",null],["1e3",null],[-1,null],["2147483648",null]]){
  assert.equal(e.p.lecturaOdometro(x),n);assert.equal(e.p.vehiculoSnapshotRapido({...e.v,km_actual:x}).km,n);
 }
});
test("Fichaje: asignación directa rechaza lecturas inválidas antes de GPS",async()=>{
 const e=entorno();for(const km of [null,"","texto",1.5,-1,2147483648])await assert.rejects(e.p.asignarVehiculoRapido(e.v,{},km,false),/lectura válida/);
 assert.deepEqual(e.escrituras,[]);
});
test("Fichaje: recogida rápida vacía no escribe ni obtiene GPS",async()=>{
 const e=entorno();await e.p.usarVehiculoRapido(e.v.id,{vehiculos:[e.v]});await e.campos.get("zx_vehicle_use_ok").onclick();
 assert.equal(e.avisos.length,1);assert.deepEqual(e.escrituras,[]);
});
test("Fichaje: devolución rápida vacía o decimal no escribe ni obtiene GPS",async()=>{
 const e=entorno();await e.p.devolverVehiculoRapido({actual:e.v});
 for(const x of ["","1.5"]){e.campos.get("zx_vehicle_km_end").value=x;await e.campos.get("zx_vehicle_return_ok").onclick();}
 assert.equal(e.avisos.length,2);assert.deepEqual(e.escrituras,[]);
});
test("Fichaje: inicio de jornada con vehículo y lectura vacía no crea uso ni fichaje",async()=>{
 const e=entorno();e.p.abrirInicioJornadaSimple({vehiculos:[e.v],recomendado:e.v});await e.campos.get("zx_start_with_vehicle").onclick();
 assert.equal(e.avisos.length,1);assert.deepEqual(e.escrituras,[]);
});
test("Fichaje: inicio sin vehículo continúa sin exigir odómetro",async()=>{
 const e=entorno();e.p.abrirInicioJornadaSimple({vehiculos:[]});await e.campos.get("zx_start_without_vehicle").onclick();
 assert.deepEqual(e.escrituras,["fichaje"]);
});
test("Fichaje: si falta la versión común, no acepta nuevas lecturas",async()=>{
 const e=entorno({cargarCore:false});assert.equal(e.p.lecturaOdometro(100),null);
 await assert.rejects(e.p.asignarVehiculoRapido(e.v,{},100,false),/lectura válida/);assert.deepEqual(e.escrituras,[]);
});
