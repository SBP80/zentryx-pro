import test from "node:test";
import assert from "node:assert/strict";
import {crearAutorizacionVehiculos} from "../../server/vehiculos/autorizar.mjs";
const SQL_PROTECCION="\nselect count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (\n has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')\n or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')\n)),false) as cerradas\nfrom (values ('usuarios'),('config_empresa'),('vehiculos'),('usos_vehiculos'),('transferencias_vehiculos')) t(nombre)\njoin pg_namespace n on n.nspname='public'\njoin pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'\ncross join (values ('anon'),('authenticated')) r(rol)\n";
const SQL_USUARIO="\nselect u.id::text as id,u.empresa_id,u.rol,u.permisos,u.activo,u.estado,c.modulos\nfrom public.usuarios u join public.config_empresa c on c.empresa_id=u.empresa_id\nwhere u.id=$1::uuid and u.empresa_id=$2 limit 2\n";
const i={"verificado":true,"propietario":"10000000-0000-4000-8000-000000000001","usuario_id":"10000000-0000-4000-8000-000000000002","empresa_id":"empresa-ficticia"};
const trabajador={"id":"10000000-0000-4000-8000-000000000002","empresa_id":"empresa-ficticia"};
const base={"id":"10000000-0000-4000-8000-000000000002","empresa_id":"empresa-ficticia","rol":"operario","permisos":{"modulos":{"vehiculos":true}},"activo":true,"estado":"Activo","modulos":{"vehiculos":true}};
const check=(v,m)=>assert.ok(v,m);
function entorno(){
 const e={p:{total:10,cerradas:true},u:{...base},calls:[],fallo:false,filas:null};
 e.autorizar=crearAutorizacionVehiculos({async query(q,args){e.calls.push({q,args});if(e.fallo)throw Error("Fallo simulado");if(q===SQL_PROTECCION)return {rows:[e.p]};if(q===SQL_USUARIO)return {rows:e.filas??[e.u]};throw Error("Consulta inesperada");}});
 return e;
}

test("operario y mandos con permiso explícito",async()=>{
 for(const rol of ["operario","usuario","gerente","supervisor","encargado","administrativo","oficina"]){const e=entorno();e.u.rol=rol;assert.equal(await e.autorizar({identidad:i,trabajador}),true);assert.deepEqual(e.calls[1].args,[i.usuario_id,i.empresa_id]);}
});
test("administrador y desarrollador en módulo activo",async()=>{for(const rol of ["administrador","desarrollador","developer"]){const e=entorno();e.u.rol=rol;e.u.permisos={};assert.equal(await e.autorizar({identidad:i,trabajador}),true);}});
test("módulo desactivado para cualquier rol",async()=>{for(const modulos of [{vehiculos:false},{},{vehiculos:"true"},null]){const e=entorno();e.u.rol="administrador";e.u.modulos=modulos;assert.equal(await e.autorizar({identidad:i,trabajador}),false);}});
test("permiso explícito obligatorio",async()=>{for(const permisos of [{},{modulos:{vehiculos:false}},{modulos:{vehiculos:"true"}},null]){const e=entorno();e.u.permisos=permisos;assert.equal(await e.autorizar({identidad:i,trabajador}),false);}});
test("invitado o rol desconocido no autorizado",async()=>{for(const rol of ["invitado","desconocido",""]){const e=entorno();e.u.rol=rol;assert.equal(await e.autorizar({identidad:i,trabajador}),false);}});
test("identidad y trabajador no verificados no consultan base",async()=>{const e=entorno();for(const cambio of [{verificado:false},{propietario:null},{usuario_id:"x"},{empresa_id:""}])assert.equal(await e.autorizar({identidad:{...i,...cambio},trabajador}),false);assert.equal(await e.autorizar({identidad:i,trabajador:{...trabajador,empresa_id:"otra"}}),false);assert.equal(e.calls.length,0);});
test("trabajador inactivo",async()=>{for(const cambio of [{activo:false},{estado:"baja"},{activo:"true"},{estado:null}]){const e=entorno();Object.assign(e.u,cambio);assert.equal(await e.autorizar({identidad:i,trabajador}),false);}});
test("tablas inseguras o incompletas bloquean antes de consultar permisos",async()=>{for(const p of [{total:8,cerradas:true},{total:10,cerradas:false},{total:10,cerradas:"true"},{total:12,cerradas:true}]){const e=entorno();e.p=p;assert.equal(await e.autorizar({identidad:i,trabajador}),false);assert.equal(e.calls.length,1);}});
test("filas ambiguas, vacías o ajenas",async()=>{for(const filas of [[],[base,base],[{...base,empresa_id:"otra"}],[{...base,id:i.propietario}]]){const e=entorno();e.filas=filas;assert.equal(await e.autorizar({identidad:i,trabajador}),false);}});
test("fallo de base de datos",async()=>{const e=entorno();e.fallo=true;assert.equal(await e.autorizar({identidad:i,trabajador}),false);});
