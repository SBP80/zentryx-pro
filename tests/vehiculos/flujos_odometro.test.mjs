// Ejecuta las funciones reales de los flujos con DOM y backend simulados.
// No importa el cliente Supabase ni realiza llamadas de red.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const leer=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const src=leer("src/modules/vehiculos.js");
const nombres=["leerOdometroVehiculo","guardarVehiculo","tomarVehiculo","devolverVehiculo","cerrarUsoPendiente"];
const funciones=nombres.map(n=>{
 const m=src.match(new RegExp("(?:async )?function "+n+"\\([^\\n]*\\)\\{[\\s\\S]*?\\n\\}"));
 assert.ok(m,"No se encuentra función "+n);return m[0];
}).join("\n");
function escenario({km="150",ocupado=false,admin=true,fallo=null}={}){
 const v={id:"veh-1",matricula:"TEST",km_actual:100,uso_actual_id:ocupado?"uso-1":null,usuario_actual_id:ocupado?"u1":null,usuario_actual_nombre:ocupado?"Prueba 1":null};
 const uso={id:"uso-1",estado:"en_uso",km_inicio:100};
 const valores={veh_matricula:"TEST",veh_km:km,veh_km_inicio_uso:km,veh_km_salida:km,veh_transferir_usuario:"u2",veh_transferir_motivo:"Entrega de prueba"};
 const registros=[],avisos=[],elementos=new Map();let seq=0,pin=0;
 const el=id=>{if(!elementos.has(id))elementos.set(id,{style:{},files:[],disabled:false});return elementos.get(id);};
 const guardar=(op,tabla,data,id)=>{registros.push({op,tabla,data:JSON.parse(JSON.stringify(data)),id});return (fallo===tabla||fallo===op+":"+tabla)?{error:Error("Fallo simulado")}:{data:[{id:"creado"}]};};
 const consulta={select(){return this},eq(){return this},in(){return this},order(){return this},limit(){return this},then(resolve){resolve({data:[]})}};
 const ctx=vm.createContext({
  TABLA:"vehiculos",document:{getElementById:el},navigator:{onLine:true,userAgent:"prueba-ficticia"},console,
  alert:m=>avisos.push(m),confirm:()=>true,prompt:()=>km,
  valor:k=>valores[k]??"",numero:n=>Number(n)||0,normalizar:s=>String(s).toLowerCase(),normalizarMatricula:s=>s,
  existeMatriculaDuplicada:async()=>false,subirDocumento:async()=>null,vehiculoPorId:()=>v,
  estadoVehiculo:()=>ocupado?"uso":"libre",esResponsableActual:()=>true,puedeGestionar:()=>true,esAdmin:()=>admin,
  responsableNombre:()=>v.usuario_actual_nombre,responsableId:()=>v.usuario_actual_id,nombreVehiculo:()=>v.matricula,
  cargarIncidenciasVehiculo:async()=>[],nivelMaximoIncidencias:()=>null,cargarUsuariosActivosVehiculo:async()=>[{id:"u2",nombre:"Prueba 2"}],
  cargarDetalleVehiculo:async()=>({usos:[uso]}),identidadActual:()=>({id:"u1",nombre:"Prueba 1",empresa_id:"empresa-ficticia"}),
  obtenerPosicion:async()=>({lat:null,lng:null}),ahoraISO:()=>"2026-12-05T12:00:00Z",uuid:()=>"nuevo-"+(++seq),
  modal:()=>{},limpiar:s=>String(s??""),cerrarModal:()=>{},recargarVehiculosActual:async()=>{},detenerSeguimientoGPS:()=>{},abrirFicha:async()=>{},
  pedirMotivoObligatorio:()=>"Cierre de prueba",validarPinAdministrador:async()=>{pin++;return true;},registrarAuditoriaVehiculo:async()=>{},insertarNotificacion:async()=>{},
  zx:()=>({update:async(t,d,k,id)=>guardar("update",t,d,id),insert:async(t,d)=>guardar("insert",t,d)}),
  zxUpdate:async(t,d,k,id)=>guardar("update",t,d,id),zxInsert:async(t,d)=>guardar("insert",t,d),
  sb:()=>({from:()=>consulta})
 });
 vm.runInContext(funciones,ctx);
 const operaciones={
  ficha:()=>ctx.guardarVehiculo("veh-1",null,null),
  recogida:async()=>{await ctx.tomarVehiculo("veh-1");await el("veh_tomar_ok").onclick();},
  devolucion:async()=>{await ctx.devolverVehiculo("veh-1");await el("veh_devolver_ok").onclick();},
  transferencia:async()=>{await ctx.devolverVehiculo("veh-1");await el("veh_transferir_ok").onclick();},
  cierre:()=>ctx.cerrarUsoPendiente("veh-1","uso-1")
 };
 return {operaciones,registros,avisos,el,pin:()=>pin};
}
const buscar=(x,t,op)=>x.registros.find(r=>r.tabla===t&&r.op===op)?.data;
for(const tipo of ["ficha","recogida","devolucion","transferencia","cierre"]){
 test(tipo+" rechaza datos inválidos antes de escribir",async()=>{
  for(const km of ["","-1","100.5","1e3","2147483648"]){
   const x=escenario({km,ocupado:tipo!=="recogida"});await x.operaciones[tipo]();
   assert.equal(x.registros.length,0);assert.ok(x.avisos.some(a=>a.includes("kilómetros enteros")));assert.equal(x.pin(),0);
  }
 });
}
for(const tipo of ["recogida","devolucion","transferencia","cierre"]){
 test(tipo+" rechaza lectura inferior a la permitida",async()=>{
  const x=escenario({km:"99",ocupado:tipo!=="recogida"});await x.operaciones[tipo]();assert.equal(x.registros.length,0);assert.ok(x.avisos.some(a=>a.includes("inferiores")));
 });
}
test("ficha guarda kilómetros enteros",async()=>{const x=escenario();await x.operaciones.ficha();assert.equal(buscar(x,"vehiculos","update")?.km_actual,150);assert.equal(x.avisos.length,0);});
test("recogida abre uso y asigna vehículo",async()=>{const x=escenario();await x.operaciones.recogida();const u=buscar(x,"usos_vehiculos","insert"),v=buscar(x,"vehiculos","update");assert.equal(u?.km_inicio,150);assert.equal(v?.uso_actual_id,u.id);assert.equal(v?.km_actual,150);assert.equal(v?.en_uso,true);assert.equal(x.avisos.length,0);});
test("devolución cierra uso y libera vehículo",async()=>{const x=escenario({ocupado:true});await x.operaciones.devolucion();const u=buscar(x,"usos_vehiculos","update"),v=buscar(x,"vehiculos","update");assert.equal(u?.estado,"devuelto");assert.equal(u?.km_fin,150);assert.equal(v?.estado_flota,"libre");assert.equal(v?.km_actual,150);assert.equal(v?.uso_actual_id,null);assert.equal(x.avisos.length,0);});
test("transferencia mantiene kilometraje y cambia responsable",async()=>{const x=escenario({ocupado:true});await x.operaciones.transferencia();const u=buscar(x,"usos_vehiculos","update"),nuevo=buscar(x,"usos_vehiculos","insert"),t=buscar(x,"transferencias_vehiculos","insert"),v=buscar(x,"vehiculos","update");assert.equal(u?.estado,"transferido");assert.equal(u?.km_fin,150);assert.equal(nuevo?.km_inicio,150);assert.equal(t?.km_transferencia,150);assert.equal(v?.usuario_actual_id,"u2");assert.equal(v?.uso_actual_id,nuevo.id);assert.equal(x.avisos.length,0);});
test("cierre administrativo exige permiso y PIN",async()=>{const x=escenario({ocupado:true,admin:false});await x.operaciones.cierre();assert.equal(x.registros.length,0);assert.equal(x.pin(),0);const y=escenario({ocupado:true});await y.operaciones.cierre();assert.equal(y.pin(),1);assert.equal(buscar(y,"usos_vehiculos","update")?.km_fin,150);assert.equal(buscar(y,"vehiculos","update")?.km_actual,150);});
test("fallo al cerrar uso detiene devolución y transferencia",async()=>{for(const tipo of ["devolucion","transferencia","cierre"]){const x=escenario({ocupado:true,fallo:"usos_vehiculos"});await x.operaciones[tipo]();assert.equal(x.registros.length,1);assert.ok(x.avisos.some(a=>a.includes("Fallo simulado")));}});
test("app, index y query de Vehículos coinciden",()=>{const a=leer("app.html"),i=leer("index.html");const v=a.match(/window\.ZX_VERSION="(\d+)"/)?.[1];assert.ok(v);assert.equal(i.match(/const ZX_VERSION="(\d+)"/)?.[1],v);assert.equal(i.match(/const ZX_APP_VERSION="(\d+)"/)?.[1],v);assert.equal(a.match(/src\/modules\/vehiculos\.js\?v=(\d+)/)?.[1],src.match(/const ZX_VERSION="(\d+)"/)?.[1]);});

// Regresión: cada escritura fallida debe detener las siguientes; no equivale a rollback.
for(const [fallo,intentos] of [["update:usos_vehiculos",1],["insert:usos_vehiculos",2],["insert:transferencias_vehiculos",3],["update:vehiculos",4]]){
 test("transferencia detiene escrituras tras fallo "+fallo,async()=>{
  const x=escenario({ocupado:true,fallo});await x.operaciones.transferencia();
  assert.equal(x.registros.length,intentos);
  assert.equal(x.registros.at(-1).op+":"+x.registros.at(-1).tabla,fallo);
  assert.ok(x.avisos.some(a=>a.includes("Fallo simulado")));
 });
}

test("cierre administrativo informa fallo al liberar vehículo tras cerrar uso",async()=>{
 const x=escenario({ocupado:true,fallo:"update:vehiculos"});
 await x.operaciones.cierre();
 assert.equal(x.pin(),1);
 assert.equal(x.registros.length,2);
 assert.equal(x.registros[0].data.estado,"devuelto");
 assert.equal(x.registros[1].tabla,"vehiculos");
 assert.ok(x.avisos.some(a=>a.includes("Fallo simulado")));
 assert.ok(!x.avisos.some(a=>a.includes("cerrado correctamente")));
});
