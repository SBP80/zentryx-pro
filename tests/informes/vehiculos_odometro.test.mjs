// V1001 - Ejecuta el módulo real V3229 en un entorno ficticio, sin red ni GPS.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/core/vehiculos_odometro.js",import.meta.url),"utf8")+"\n"+readFileSync(new URL("../../src/modules/vehiculos.js",import.meta.url),"utf8");
function entorno(){
 const avisos=[],campos=new Map(),escrituras=[];
 const window={ZX_GPS_GLOBAL_VEHICULOS_INSTALADO:true};
 const document={getElementById:id=>campos.get(id)||null};
 const poner=(id,value="")=>{const el={value,style:{},files:[]};campos.set(id,el);return el;};
 const v={id:"veh-ficticio",matricula:"0000ZZZ",km_actual:0,activo:true,estado_flota:"libre",usuario_actual_id:"u-ficticio",uso_actual_id:"uso-ficticio"};
 const marca='console.log("ZENTRYX vehiculos.js V"+ZX_VERSION+" cargado");';
 assert.equal(src.split(marca).length,2);
 const codigo=src.replace(marca,`
   // Solo sustituciones de infraestructura de la prueba; las acciones y validación son reales.
   vehiculoPorId=()=>window.__v;
   existeMatriculaDuplicada=async()=>false;
   cargarIncidenciasVehiculo=async()=>[];
   cargarUsuariosActivosVehiculo=async()=>[{id:"otro",nombre:"Otro"}];
   cargarDetalleVehiculo=async()=>({usos:[{id:"uso-ficticio",estado:"en_uso",km_inicio:0}]});
   identidadActual=()=>({id:"u-ficticio",nombre:"Ficticio",empresa_id:"e"});
   esAdmin=()=>true;
   modal=()=>1;
   obtenerPosicion=async()=>{window.__escrituras.push("gps");throw Error("No debe iniciar GPS");};
   subirDocumento=async()=>{window.__escrituras.push("archivo");throw Error("No debe subir archivo");};
   zxUpdate=async()=>{window.__escrituras.push("update");throw Error("No debe escribir");};
   zxInsert=async()=>{window.__escrituras.push("insert");throw Error("No debe escribir");};
   pedirMotivoObligatorio=()=>{window.__escrituras.push("motivo");return null;};
   window.__prueba={lecturaOdometro,validarOdometro,guardarVehiculo,tomarVehiculo,devolverVehiculo,cerrarUsoPendiente,version:ZX_VERSION};
 `);
 window.__v=v;window.__escrituras=escrituras;
 let respuestaPrompt="";
 runInNewContext(codigo,{window,document,localStorage:{getItem:()=>null},navigator:{onLine:false},alert:m=>avisos.push(m),prompt:()=>respuestaPrompt,console:{log(){},warn(){}},setTimeout(){},setInterval(){}});
 return {p:window.__prueba,avisos,escrituras,poner,campos,v,prompt:x=>respuestaPrompt=x};
}
test("Vehículos V3229: cero explícito y km enteros válidos",()=>{
 const e=entorno();assert.equal(e.p.version,"3229");
 for(const [x,n] of [["0",0],[0,0],["000123",123],[" 123 ",123],["123.0",123],["123,00",123],["2147483647",2147483647]])assert.equal(e.p.lecturaOdometro(x),n);
});
test("Vehículos: lectura ausente, no numérica, fraccionaria o fuera de rango no es cero",()=>{
 const e=entorno();
 for(const x of [""," ",null,undefined,false,{},[],NaN,Infinity,-1,"-1","1.5","1,5","1e3","0x10","1 000","2147483648","12km"])assert.equal(e.p.lecturaOdometro(x),null,String(x));
});
test("guardar ficha con odómetro vacío no llega a subir documento o escribir",async()=>{
 const e=entorno();e.poner("veh_matricula","0000ZZZ");e.poner("veh_km","");
 await e.p.guardarVehiculo("veh-ficticio",null,null);assert.equal(e.avisos.length,1);assert.deepEqual(e.escrituras,[]);
});
test("guardar ficha con revisión inválida no escribe; revisión ausente es opcional",async()=>{
 const e=entorno();e.poner("veh_matricula","0000ZZZ");e.poner("veh_km","123");e.poner("veh_revision_km","texto");
 await e.p.guardarVehiculo("veh-ficticio",null,null);assert.equal(e.avisos.length,1);assert.deepEqual(e.escrituras,[]);
});
test("recogida con odómetro vacío se detiene antes de GPS o escritura",async()=>{
 const e=entorno();for(const id of ["veh_tomar_cancelar","veh_tomar_ok","veh_km_inicio_uso"])e.poner(id);
 await e.p.tomarVehiculo(e.v.id);await e.campos.get("veh_tomar_ok").onclick();
 assert.equal(e.avisos.length,1);assert.deepEqual(e.escrituras,[]);
});
test("devolución y transferencia con lectura inválida no inician operaciones",async()=>{
 const e=entorno();for(const id of ["veh_devolver_cancelar","veh_transferir_abrir","veh_transferir_panel","veh_transferir_cancelar","veh_devolver_ok","veh_transferir_ok","veh_km_salida"])e.poner(id);
 await e.p.devolverVehiculo(e.v.id);await e.campos.get("veh_devolver_ok").onclick();await e.campos.get("veh_transferir_ok").onclick();
 assert.equal(e.avisos.length,2);assert.deepEqual(e.escrituras,[]);
});
test("cierre manual con lectura inválida no pide motivo ni modifica uso",async()=>{
 const e=entorno();e.prompt("no válido");await e.p.cerrarUsoPendiente(e.v.id,"uso-ficticio");
 assert.equal(e.avisos.length,1);assert.deepEqual(e.escrituras,[]);
});
