import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/core/informes_identidad.js",import.meta.url),"utf8");
const uid="00000000-0000-4000-8000-000000000001",prop="00000000-0000-4000-8000-000000000002";
const user={id:prop,is_anonymous:false,role:"authenticated",app_metadata:{zentryx_usuario_id:uid,zentryx_empresa_id:"empresa-a",zentryx_informes_habilitado:true}};
function entorno(){
 const calls=[],estado={local:{id:uid,empresa_id:"empresa-a",created_at:1},valida:true,session:null,user:structuredClone(user),fallo:false,alVerificar:null};
 const window={sb:{marca:"cliente habitual"}};
 runInNewContext(src,{window,URL});
 const options={url:"https://prueba.example.invalid",clavePublica:"clave-publica-ficticia",leerSesion:()=>estado.local,validarSesion:()=>estado.valida,crearCliente:(url,key,opts)=>{
  calls.push(["crear",opts]);return {auth:{
   async getSession(){return {data:{session:estado.session}};},
   async signInWithOtp(o){calls.push(["solicitar",o]);return {error:estado.fallo?{}:null};},
   async verifyOtp(o){calls.push(["verificar",o]);if(estado.alVerificar)estado.alVerificar();estado.session={user:estado.user,access_token:"prueba.token.ficticio"};return {data:{session:estado.session},error:estado.fallo?{}:null};},
   async signOut(o){calls.push(["salir",o]);estado.session=null;return {};},
   stopAutoRefresh(){calls.push(["stop"]);},dispose(){calls.push(["dispose"]);}
  }};
 }};
 return {api:window.ZX_crearSesionSeguraInformes(options),calls,estado,window,options};
}
test("01 creación independiente sin guardar sesión ni tocar cliente habitual",async()=>{
 const e=entorno();await e.api.getSession();const o=e.calls[0][1].auth;assert.equal(o.storageKey,"zx-informes-auth-v1");assert.equal(o.persistSession,false);assert.equal(o.autoRefreshToken,false);assert.equal(o.detectSessionInUrl,false);assert.equal(e.window.sb.marca,"cliente habitual");
});
test("02 no inicializa sesión si falta acceso habitual",async()=>{const e=entorno();e.estado.valida=false;assert.equal((await e.api.getSession()).data.session,null);assert.equal(e.calls.length,0);});
test("03 solicita código sin crear usuarios nuevos",async()=>{const e=entorno();await e.api.solicitarCodigo("prueba@example.invalid");assert.equal(e.calls.at(-1)[1].options.shouldCreateUser,false);});
test("04 correo inválido no solicita código",async()=>{const e=entorno();await assert.rejects(e.api.solicitarCodigo("incorrecto"),/Correo/);assert.equal(e.calls.length,0);});
test("05 código confirmado con trabajador y empresa correctos",async()=>{const e=entorno();assert.equal((await e.api.verificarCodigo("prueba@example.invalid","123456")).ok,true);assert.equal((await e.api.getSession()).data.session.user.id,prop);});
test("06 cuenta de otro trabajador se rechaza y cierra",async()=>{const e=entorno();e.estado.user.app_metadata.zentryx_usuario_id=prop;await assert.rejects(e.api.verificarCodigo("prueba@example.invalid","123456"),/autorizada/);assert.ok(e.calls.some(x=>x[0]==="salir"));assert.equal((await e.api.getSession()).data.session,null);});
test("07 permiso retirado no permite usar la sesión",async()=>{const e=entorno();await e.api.verificarCodigo("prueba@example.invalid","123456");e.estado.user.app_metadata.zentryx_informes_habilitado=false;assert.equal((await e.api.getSession()).data.session,null);});
test("08 cambio de acceso durante verificación impide confirmar",async()=>{const e=entorno();e.estado.alVerificar=()=>{e.estado.local={...e.estado.local,created_at:2};};await assert.rejects(e.api.verificarCodigo("prueba@example.invalid","123456"),/autorizada/);});
test("09 cambio de sesión local descarta cliente anterior",async()=>{const e=entorno();await e.api.getSession();e.estado.local={...e.estado.local,created_at:2};await e.api.getSession();assert.equal(e.calls.filter(x=>x[0]==="crear").length,2);assert.ok(e.calls.some(x=>x[0]==="dispose"));});
test("10 cierre limpia sesión de informes sin cerrar cliente habitual",async()=>{const e=entorno();await e.api.verificarCodigo("prueba@example.invalid","123456");await e.api.cerrar();assert.equal((await e.api.getSession()).data.session,null);assert.equal(e.window.sb.marca,"cliente habitual");});
test("11 fallo OTP no confirma acceso",async()=>{const e=entorno();e.estado.fallo=true;await assert.rejects(e.api.solicitarCodigo("prueba@example.invalid"),/No se pudo/);await assert.rejects(e.api.verificarCodigo("prueba@example.invalid","123456"),/autorizada/);});
test("12 sin configuración explícita no activa la sesión",()=>{const e=entorno();assert.equal(e.window.ZX_SESION_SEGURA_INFORMES,undefined);assert.equal(e.calls.length,0);});
