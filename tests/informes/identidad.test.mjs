import test from "node:test";
import assert from "node:assert/strict";
import {crearIdentidadInformes,crearLecturasIdentidad} from "../../server/informes/identidad.mjs";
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
