// V1001: identidad común real y autorización de Vehículos real.
// Auth y PostgreSQL simulados; no usa credenciales ni datos de producción.
import test from "node:test";
import assert from "node:assert/strict";
import {crearIdentidadVehiculos,crearIdentidadFichaje,crearIdentidadInformes} from "../../server/informes/identidad.mjs";
import {crearAutorizacionVehiculos} from "../../server/vehiculos/autorizar.mjs";
const issuer="https://prueba.supabase.co/auth/v1";
const propietario="10000000-0000-4000-8000-000000000001";
const usuario_id="10000000-0000-4000-8000-000000000002";
const sesion="10000000-0000-4000-8000-000000000003";
const empresa_id="empresa-ficticia";
const now=1795795200000;
const meta={zentryx_usuario_id:usuario_id,zentryx_empresa_id:empresa_id,zentryx_vehiculos_habilitado:true};
const claims={iss:issuer,sub:propietario,role:"authenticated",aud:"authenticated",session_id:sesion,is_anonymous:false,iat:now/1000-60,exp:now/1000+3600,app_metadata:meta};
const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const token=(p=claims)=>"Bearer "+b64({alg:"HS256"})+"."+b64(p)+".firma_ficticia";
const identidad={verificado:true,propietario,usuario_id,empresa_id};
function entorno(){
 const e={auth:{id:propietario,role:"authenticated",is_anonymous:false,app_metadata:{...meta}},error:null,vigente:true,trabajador:{id:usuario_id,empresa_id,activo:true,estado:"Activo"},proteccion:{total:10,cerradas:true},usuario:{id:usuario_id,empresa_id,rol:"operario",activo:true,estado:"Activo",permisos:{modulos:{vehiculos:true}},modulos:{vehiculos:true}},llamadas:[],fallo:""};
 const autorizarVehiculos=crearAutorizacionVehiculos({async query(q,p){
   if(q.includes("has_table_privilege")){e.llamadas.push("proteccion");if(e.fallo==="proteccion")throw Error("BD");return {rows:[e.proteccion]};}
   if(q.includes("from public.usuarios")){e.llamadas.push("permiso");assert.deepEqual(p,[usuario_id,empresa_id]);if(e.fallo==="permiso")throw Error("BD");return {rows:[e.usuario]};}
   throw Error("Consulta inesperada");
 }});
 const opciones={issuer,reloj:()=>now,auth:{async getUser(){e.llamadas.push("auth");if(e.fallo==="auth")throw Error("Auth");return {data:{user:e.auth},error:e.error};}},
   sesionVigente:async p=>{e.llamadas.push("sesion");assert.deepEqual(p,{id:sesion,propietario});if(e.fallo==="sesion")throw Error("BD");return e.vigente;},
   leerTrabajador:async p=>{e.llamadas.push("trabajador");assert.deepEqual(p,{usuario_id,empresa_id});if(e.fallo==="trabajador")throw Error("BD");return e.trabajador;},autorizarVehiculos};
 return {e,opciones,autenticar:crearIdentidadVehiculos(opciones)};
}
test("identidad válida de operario y comprobación actual del módulo",async()=>{
 const {e,autenticar}=entorno();const r=await autenticar(token());assert.deepEqual(r,identidad);assert.ok(Object.isFrozen(r));
 assert.deepEqual(e.llamadas,["auth","sesion","trabajador","proteccion","permiso"]);
});
test("sesión local, credencial ausente o mal formada",async()=>{
 const {e,autenticar}=entorno();for(const t of [null,undefined,"",JSON.stringify(identidad),"Bearer invalido",identidad])assert.equal(await autenticar(t),null);assert.equal(e.llamadas.length,0);
});
test("firma rechazada",async()=>{const {e,autenticar}=entorno();e.error=Error("token inválido");assert.equal(await autenticar(token()),null);assert.deepEqual(e.llamadas,["auth"]);});
test("caducidad, emisor, audiencia, sesión o usuario no coinciden",async()=>{
 for(const cambio of [{exp:now/1000},{iat:now/1000+1},{iss:"https://otro.supabase.co/auth/v1"},{aud:"otra"},{sub:usuario_id},{session_id:""},{role:"service_role"},{is_anonymous:true}]){
  const {e,autenticar}=entorno();assert.equal(await autenticar(token({...claims,...cambio})),null);assert.deepEqual(e.llamadas,["auth"]);
 }
});
test("permiso de Vehículos retirado o token anterior",async()=>{
 const {e,autenticar}=entorno();e.auth.app_metadata.zentryx_vehiculos_habilitado=false;assert.equal(await autenticar(token()),null);
 e.auth.app_metadata.zentryx_vehiculos_habilitado=true;assert.equal(await autenticar(token({...claims,app_metadata:{...meta,zentryx_vehiculos_habilitado:false}})),null);assert.deepEqual(e.llamadas,["auth","auth"]);
});
test("metadatos editables por el trabajador no conceden acceso",async()=>{const {e,autenticar}=entorno();e.auth.app_metadata={};e.auth.user_metadata=meta;assert.equal(await autenticar(token()),null);});
test("separación de permisos de Vehículos, Fichaje e Informes",async()=>{
 const {e,opciones,autenticar}=entorno();
 for(const permiso of ["zentryx_fichaje_offline_habilitado","zentryx_informes_habilitado"]){
  const m={zentryx_usuario_id:usuario_id,zentryx_empresa_id:empresa_id,[permiso]:true};e.auth.app_metadata=m;assert.equal(await autenticar(token({...claims,app_metadata:m})),null);
 }
 e.auth.app_metadata={...meta};
 assert.equal(await crearIdentidadFichaje({...opciones,autorizarFichaje:async()=>true})(token()),null);
 assert.equal(await crearIdentidadInformes(opciones)(token()),null);
});
test("sesión revocada o trabajador inactivo o de otra empresa",async()=>{
 for(const cambio of [{vigente:false},{trabajador:{id:usuario_id,empresa_id,activo:false,estado:"Baja"}},{trabajador:{id:usuario_id,empresa_id:"otra",activo:true,estado:"Activo"}}]){
  const {e,autenticar}=entorno();Object.assign(e,cambio);assert.equal(await autenticar(token()),null);assert.ok(!e.llamadas.includes("proteccion"));
 }
});
test("módulo desactivado o permiso retirado incluso después de verificar Auth",async()=>{
 for(const cambio of [{modulos:{vehiculos:false}},{permisos:{modulos:{vehiculos:false}}},{rol:"invitado"},{activo:false},{empresa_id:"otra"}]){
  const {e,autenticar}=entorno();Object.assign(e.usuario,cambio);assert.equal(await autenticar(token()),null);
 }
});
test("tablas inseguras o ausentes impiden acceso",async()=>{for(const p of [{total:4,cerradas:true},{total:10,cerradas:false}]){const {e,autenticar}=entorno();e.proteccion=p;assert.equal(await autenticar(token()),null);assert.ok(!e.llamadas.includes("permiso"));}});
test("fallos de Auth y de lecturas bloquean sin propagar detalles",async()=>{for(const fallo of ["auth","sesion","trabajador","proteccion","permiso"]){const {e,autenticar}=entorno();e.fallo=fallo;assert.equal(await autenticar(token()),null);}});
test("sin autorización específica no arranca; objeto de permiso no equivale a true",async()=>{
 const {opciones}=entorno();assert.throws(()=>crearIdentidadVehiculos({...opciones,autorizarVehiculos:null}),/sin configurar/);
 const auth=crearIdentidadVehiculos({...opciones,autorizarVehiculos:async()=>({ok:true})});assert.equal(await auth(token()),null);
});
