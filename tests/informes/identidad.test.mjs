import test from "node:test";
import assert from "node:assert/strict";
import {crearIdentidadInformes,crearLecturasIdentidad,crearIdentidadFichaje} from "../../server/informes/identidad.mjs";
const issuer="https://prueba.supabase.co/auth/v1";
const propietario="00000000-0000-4000-8000-000000000001";
const usuario_id="00000000-0000-4000-8000-000000000002";
const sesion="00000000-0000-4000-8000-000000000003";
const empresa_id="empresa-prueba";
const now=1795795200000;
const meta={zentryx_usuario_id:usuario_id,zentryx_empresa_id:empresa_id,zentryx_informes_habilitado:true};
const base={iss:issuer,sub:propietario,role:"authenticated",aud:"authenticated",session_id:sesion,is_anonymous:false,iat:now/1000-60,exp:now/1000+3600,app_metadata:meta};
const b64=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
const token=(p=base)=>"Bearer "+b64({alg:"HS256"})+"."+b64(p)+".firma_ficticia";
function entorno(){
  const state={usuario:{id:propietario,role:"authenticated",is_anonymous:false,app_metadata:{...meta}},error:null,vigente:true,trabajador:{id:usuario_id,empresa_id,activo:true,estado:"Activo"},llamadas:[]};
  const autenticar=crearIdentidadInformes({issuer,reloj:()=>now,auth:{async getUser(jwt){state.llamadas.push(["auth",jwt]);return {data:{user:state.usuario},error:state.error};}},sesionVigente:async p=>{state.llamadas.push(["sesion",p]);return state.vigente;},leerTrabajador:async p=>{state.llamadas.push(["trabajador",p]);return state.trabajador;}});
  return {state,autenticar};
}
test("01 identidad válida vinculada al trabajador",async()=>{
 const e=entorno();assert.deepEqual(await e.autenticar(token()),{verificado:true,propietario,usuario_id,empresa_id});
 assert.deepEqual(e.state.llamadas.map(x=>x[0]),["auth","sesion","trabajador"]);
});
test("02 sesión local no autoriza",async()=>{
 const e=entorno();assert.equal(await e.autenticar(JSON.stringify({id:usuario_id})),null);assert.equal(e.state.llamadas.length,0);
});
test("03 firma rechazada por Auth",async()=>{
 const e=entorno();e.state.error=Error("token no válido");assert.equal(await e.autenticar(token()),null);assert.equal(e.state.llamadas.length,1);
});
test("04 token caducado",async()=>{const e=entorno();assert.equal(await e.autenticar(token({...base,exp:now/1000})),null);});
test("05 emisor distinto",async()=>{const e=entorno();assert.equal(await e.autenticar(token({...base,iss:"https://otro.supabase.co/auth/v1"})),null);});
test("06 audiencia incorrecta",async()=>{const e=entorno();assert.equal(await e.autenticar(token({...base,aud:"otro"})),null);});
test("07 otra identidad",async()=>{const e=entorno();assert.equal(await e.autenticar(token({...base,sub:usuario_id})),null);});
test("08 sesión revocada",async()=>{const e=entorno();e.state.vigente=false;assert.equal(await e.autenticar(token()),null);assert.equal(e.state.llamadas.length,2);});
test("09 usuario anónimo",async()=>{const e=entorno();e.state.usuario.is_anonymous=true;assert.equal(await e.autenticar(token()),null);});
test("10 metadatos de usuario no conceden permisos",async()=>{const e=entorno();e.state.usuario.app_metadata={};e.state.usuario.user_metadata=meta;assert.equal(await e.autenticar(token()),null);});
test("11 permisos retirados después de emitir token",async()=>{const e=entorno();e.state.usuario.app_metadata.zentryx_informes_habilitado=false;assert.equal(await e.autenticar(token()),null);});
test("12 vinculación cambiada requiere nueva sesión",async()=>{const e=entorno();e.state.usuario.app_metadata.zentryx_empresa_id="otra";assert.equal(await e.autenticar(token()),null);});
test("13 trabajador inactivo",async()=>{const e=entorno();e.state.trabajador.activo=false;assert.equal(await e.autenticar(token()),null);});
test("14 estado de trabajador no activo",async()=>{const e=entorno();e.state.trabajador.estado="Baja";assert.equal(await e.autenticar(token()),null);});
test("15 trabajador de otra empresa",async()=>{const e=entorno();e.state.trabajador.empresa_id="otra";assert.equal(await e.autenticar(token()),null);});
test("16 token sin sesión válida o con rol privilegiado",async()=>{const e=entorno();assert.equal(await e.autenticar(token({...base,session_id:""})),null);assert.equal(await e.autenticar(token({...base,role:"service_role"})),null);});
test("17 lecturas parametrizadas y solo campos necesarios",async()=>{
 const calls=[];const a=crearLecturasIdentidad({async query(sql,p){calls.push([sql,p]);return {rows:sql.includes("auth.sessions")?[{vigente:true}]:[{id:usuario_id,empresa_id,activo:true,estado:"Activo"}]};}});
 assert.equal(await a.sesionVigente({id:sesion,propietario}),true);assert.equal((await a.leerTrabajador({usuario_id,empresa_id})).id,usuario_id);
 assert.deepEqual(calls[0][1],[sesion,propietario]);assert.deepEqual(calls[1][1],[usuario_id,empresa_id]);
 assert.ok(calls[0][0].includes("not_after"));assert.ok(!calls[1][0].includes("select *"));assert.ok(!calls[1][0].includes("pin"));
 assert.equal(await a.sesionVigente({id:"incorrecto",propietario}),false);assert.equal(calls.length,2);
});
test("18 falta configuración bloquea servicio",()=>{
 assert.throws(()=>crearIdentidadInformes({issuer}),/sin configurar/);
});

const metaF={zentryx_usuario_id:usuario_id,zentryx_empresa_id:empresa_id,zentryx_fichaje_offline_habilitado:true};
function entornoF(){
 const e={usuario:{id:propietario,role:"authenticated",is_anonymous:false,app_metadata:{...metaF}},vigente:true,activo:true,permiso:true,modulo:true,consultas:0};
 const autenticar=crearIdentidadFichaje({issuer,reloj:()=>now,auth:{async getUser(){return {data:{user:e.usuario},error:null};}},sesionVigente:async()=>e.vigente,leerTrabajador:async()=>({id:usuario_id,empresa_id,activo:e.activo,estado:"Activo"}),autorizarFichaje:async({identidad,trabajador})=>{e.consultas++;assert.equal(identidad.usuario_id,trabajador.id);return e.permiso&&e.modulo;}});
 return {e,autenticar};
}
const tokenF=(m=metaF)=>token({...base,app_metadata:m});
test("19 identidad de fichaje requiere permiso específico y comprobación actual",async()=>{
 const {e,autenticar}=entornoF();
 assert.deepEqual(await autenticar(tokenF()),{verificado:true,propietario,usuario_id,empresa_id});
 assert.equal(e.consultas,1);
});
test("20 permiso de informes no concede permiso de fichaje",async()=>{
 const {e,autenticar}=entornoF();e.usuario.app_metadata={...meta};
 assert.equal(await autenticar(token()),null);assert.equal(e.consultas,0);
});
test("21 permiso de fichaje no concede permiso de informes",async()=>{
 const e=entorno();e.state.usuario.app_metadata={...metaF};
 assert.equal(await e.autenticar(tokenF()),null);
});
test("22 marca de fichaje revocada o token sin renovar se rechaza",async()=>{
 const {e,autenticar}=entornoF();e.usuario.app_metadata.zentryx_fichaje_offline_habilitado=false;
 assert.equal(await autenticar(tokenF()),null);
 e.usuario.app_metadata.zentryx_fichaje_offline_habilitado=true;
 assert.equal(await autenticar(token()),null);assert.equal(e.consultas,0);
});
test("23 módulo desactivado o permiso retirado bloquea escrituras",async()=>{
 const {e,autenticar}=entornoF();e.modulo=false;assert.equal(await autenticar(tokenF()),null);
 e.modulo=true;e.permiso=false;assert.equal(await autenticar(tokenF()),null);
});
test("24 trabajador inactivo o sesión revocada no alcanza autorización",async()=>{
 const {e,autenticar}=entornoF();e.activo=false;assert.equal(await autenticar(tokenF()),null);
 e.activo=true;e.vigente=false;assert.equal(await autenticar(tokenF()),null);assert.equal(e.consultas,0);
});
test("25 metadatos editables por el trabajador no habilitan fichaje",async()=>{
 const {e,autenticar}=entornoF();e.usuario.app_metadata={};e.usuario.user_metadata={...metaF};
 assert.equal(await autenticar(tokenF()),null);
});
test("26 sin comprobador de permiso de fichaje el servicio no se inicia",()=>{
 assert.throws(()=>crearIdentidadFichaje({issuer}),/Autorización de fichaje/);
});
test("27 un resultado no booleano no equivale a autorización",async()=>{
 const autenticar=crearIdentidadFichaje({issuer,reloj:()=>now,auth:{async getUser(){return {data:{user:{id:propietario,role:"authenticated",is_anonymous:false,app_metadata:metaF}},error:null};}},sesionVigente:async()=>true,leerTrabajador:async()=>({id:usuario_id,empresa_id,activo:true,estado:"Activo"}),autorizarFichaje:async()=>({ok:true})});
 assert.equal(await autenticar(tokenF()),null);
});

test("lector Cloud usa exclusivamente comprobación privada con identidad parametrizada",async()=>{
 const consultas=[];const a=crearLecturasIdentidad({async query(sql,p){consultas.push([sql,p]);return {rows:[{vigente:true}]};}},{sesionesPrivadas:true});
 assert.equal(await a.sesionVigente({id:sesion,propietario}),true);
 assert.equal(consultas.length,1);assert.ok(consultas[0][0].includes("zx_fichaje_privado.sesion_vigente"));assert.ok(consultas[0][0].includes("set_config"));assert.ok(!consultas[0][0].includes("from auth.sessions"));assert.deepEqual(consultas[0][1],[sesion,propietario]);
});
