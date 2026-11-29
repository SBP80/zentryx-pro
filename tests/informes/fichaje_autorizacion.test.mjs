// Fichaje V1002: roles reales del editor de Usuarios, con consultas simuladas.
import test from "node:test";
import assert from "node:assert/strict";
import {crearAutorizacionFichaje} from "../../server/fichaje/autorizar.mjs";
const id="00000000-0000-4000-8000-000000000001";
const identidad={verificado:true,usuario_id:id,empresa_id:"empresa-ficticia"};
const trabajador={id,empresa_id:identidad.empresa_id};
const roles=["Usuario","Gerente","Supervisor","Encargado","Administrativo","Comercial","Técnico","Operario","Oficina"];
function entorno(cambio={},proteccion={total:12,cerradas:true}){
 const consultas=[];
 const autorizar=crearAutorizacionFichaje({async query(q,args){
  consultas.push([q,args]);
  return {rows:[q.includes("has_table_privilege")?proteccion:{rol:"Operario",activo:true,estado:"Activo",modulos:{fichaje:true},permisos:{modulos:{fichaje:true}},...cambio}]};
 }});
 return {consultas,autorizar};
}
for(const rol of roles)test("rol "+rol+" exige permiso explícito",async()=>{
 assert.equal(await entorno({rol}).autorizar({identidad,trabajador}),true);
 for(const permisos of [{},{modulos:{fichaje:false}},{modulos:{fichaje:"true"}}])
  assert.equal(await entorno({rol,permisos}).autorizar({identidad,trabajador}),false);
});
test("administrador y desarrollador conservan acceso sin permiso individual",async()=>{
 for(const rol of ["Administrador","Desarrollador","Developer"])
  assert.equal(await entorno({rol,permisos:{}}).autorizar({identidad,trabajador}),true);
});
test("invitado y rol desconocido no obtienen acceso por permiso explícito",async()=>{
 for(const rol of ["Invitado","desconocido","",null])
  assert.equal(await entorno({rol}).autorizar({identidad,trabajador}),false);
});
test("módulo desactivado o trabajador inactivo deniega todos los roles",async()=>{
 for(const rol of [...roles,"Administrador","Desarrollador"])
 for(const cambio of [{modulos:{fichaje:false}},{activo:false},{estado:"Inactivo"}])
  assert.equal(await entorno({rol,...cambio}).autorizar({identidad,trabajador}),false);
});
test("protección de tablas incompleta o abierta bloquea antes de leer permisos",async()=>{
 for(const p of [{total:10,cerradas:true},{total:12,cerradas:false}]){
 const e=entorno({},p);
 assert.equal(await e.autorizar({identidad,trabajador}),false);assert.equal(e.consultas.length,1);}
});
test("identidad o empresa incompatibles no consultan base de datos",async()=>{
 const e=entorno();assert.equal(await e.autorizar({identidad:{...identidad,verificado:false},trabajador}),false);
 assert.equal(await e.autorizar({identidad,trabajador:{...trabajador,empresa_id:"otra"}}),false);
 assert.equal(e.consultas.length,0);
});
