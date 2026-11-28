import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const src=readFileSync(new URL("../../src/core/avisos_transporte.js",import.meta.url),"utf8");
const origen="https://prueba.example.invalid",uid="00000000-0000-4000-8000-000000000001",propietario="00000000-0000-4000-8000-000000000002";
const empresa="empresa-a";
function entorno(){
 const window={},estado={local:{id:uid,empresa_id:empresa},valid:true,auth:{access_token:"prueba.token.ficticio",user:{id:propietario,is_anonymous:false,app_metadata:{zentryx_usuario_id:uid,zentryx_empresa_id:empresa,zentryx_informes_habilitado:true}}},status:200,redirected:false,respuesta:null,despues:null},llamadas=[];
 runInNewContext(src,{window,URL,TextEncoder});
 const opts={origen,auth:{async getSession(){return {data:{session:estado.auth}};}},leerSesion:()=>estado.local,validarSesion:()=>estado.valid,fetcher:async(url,init)=>{
  llamadas.push({url,init});
  if(estado.despues)estado.despues();
  const datos=estado.respuesta??(url.endsWith("/configuracion")?{habilitado:true,usuario_id:uid,empresa_id:empresa,clave_publica:"clave-publica"}:{ok:true,usuario_id:uid,empresa_id:empresa});
  return {ok:estado.status===200,status:estado.status,url,redirected:estado.redirected,headers:new Headers({"content-type":"application/json"}),async json(){return datos;}};
 }};
 return {crear:window.ZX_crearTransporteAvisos,opts,api:window.ZX_crearTransporteAvisos(opts),estado,llamadas,window};
}
test("01 configuración y registro usan HTTPS y autorización sin datos de identidad en el cuerpo",async()=>{
 const e=entorno();await e.api.configuracion();await e.api.registrar({suscripcion:{endpoint:"ficticio"}});
 assert.equal(e.llamadas[0].url,origen+"/api/avisos/dispositivos/configuracion");
 assert.equal(e.llamadas[1].init.headers.Authorization,"Bearer prueba.token.ficticio");
 assert.equal(e.llamadas[1].init.redirect,"error");assert.equal(e.llamadas[1].init.mode,"same-origin");
 assert.deepEqual(JSON.parse(e.llamadas[1].init.body),{suscripcion:{endpoint:"ficticio"}});
});
test("02 sesión antigua sin cuenta segura no envía peticiones",async()=>{const e=entorno();e.estado.auth=null;await assert.rejects(e.api.configuracion(),/vincular una cuenta segura/);assert.equal(e.llamadas.length,0);});
test("03 cuenta de otra empresa o trabajador bloqueada",async()=>{const e=entorno();e.estado.auth.user.app_metadata.zentryx_empresa_id="otra";await assert.rejects(e.api.configuracion(),/vincular/);assert.equal(e.llamadas.length,0);});
test("04 sesión local caducada bloquea",async()=>{const e=entorno();e.estado.valid=false;await assert.rejects(e.api.configuracion(),/sesión válida/);assert.equal(e.llamadas.length,0);});
test("05 no se registra sin comprobar configuración",async()=>{const e=entorno();await assert.rejects(e.api.registrar({suscripcion:{}}),/Vuelve a comprobar/);assert.equal(e.llamadas.length,0);});
test("06 cambio de cuenta Auth bloquea las operaciones",async()=>{const e=entorno();await e.api.configuracion();e.estado.auth.user.id="00000000-0000-4000-8000-000000000003";await assert.rejects(e.api.registrar({suscripcion:{}}),/Vuelve a comprobar/);assert.equal(e.llamadas.length,1);});
test("07 API desactivada muestra estado y no confirma activación",async()=>{const e=entorno();e.estado.status=503;await assert.rejects(e.api.configuracion(),/todavía no está disponible/);});
test("08 respuesta redirigida o de otra cuenta se rechaza",async()=>{const e=entorno();e.estado.redirected=true;await assert.rejects(e.api.configuracion(),/no válida/);e.estado.redirected=false;e.estado.respuesta={habilitado:true,usuario_id:"otro",empresa_id:empresa,clave_publica:"clave"};await assert.rejects(e.api.configuracion(),/no válida/);});
test("09 cambio de sesión durante petición impide confirmar",async()=>{const e=entorno();e.estado.despues=()=>{e.estado.valid=false;};await assert.rejects(e.api.configuracion(),/sesión válida/);});
test("10 revocación exige confirmación",async()=>{const e=entorno();await e.api.configuracion();e.estado.respuesta={ok:false};await assert.rejects(e.api.revocar({endpoint:"ficticio"}),/no confirmada/);});
test("11 configuración por defecto no instala transporte",()=>{const e=entorno();assert.equal(e.window.ZX_AVISOS_DISPOSITIVOS_TRANSPORTE,undefined);assert.throws(()=>e.crear({...e.opts,origen:"http://prueba.example.invalid"}),/no segura/);});
test("12 límite de cuerpo antes de enviar",async()=>{const e=entorno();await e.api.configuracion();await assert.rejects(e.api.registrar({suscripcion:{dato:"x".repeat(4096)}}),/demasiado grande/);assert.equal(e.llamadas.length,1);});

const backend={url:"https://idtaamivqbiuxtjywuux.supabase.co",publishableKey:"sb_publishable_ficticia"};
test("13 Edge: destino fijo y credenciales solo para el proyecto correcto",async()=>{
 const e=entorno(),api=e.crear({...e.opts,backend});await api.configuracion();await api.registrar({suscripcion:{endpoint:"ficticio"}});
 assert.equal(e.llamadas[0].url,backend.url+"/functions/v1/zx-avisos-dispositivos/configuracion");
 assert.equal(e.llamadas[1].init.mode,"cors");
 assert.equal(e.llamadas[1].init.headers.apikey,backend.publishableKey);
 assert.equal(e.llamadas[1].init.credentials,"omit");
 assert.equal(e.llamadas[1].init.redirect,"error");
});
test("14 Edge: rechaza otro proyecto, ruta alterada o clave privada antes de transmitir",()=>{
 const e=entorno();for(const b of [{...backend,url:"https://otro.supabase.co"},{...backend,url:backend.url+"/"},{...backend,publishableKey:"sb_secret_ficticia"}])assert.throws(()=>e.crear({...e.opts,backend:b}),/no autorizado/);
 assert.equal(e.llamadas.length,0);
});
test("15 Edge: la falta de autorización no transmite token",async()=>{
 const e=entorno(),api=e.crear({...e.opts,backend});e.estado.auth.user.app_metadata.zentryx_informes_habilitado=false;
 await assert.rejects(api.configuracion(),/vincular una cuenta segura/);assert.equal(e.llamadas.length,0);
});
test("16 Edge: bloqueo del servidor no confirma configuración",async()=>{
 const e=entorno(),api=e.crear({...e.opts,backend});e.estado.status=503;
 await assert.rejects(api.configuracion(),/todavía no está disponible/);
 await assert.rejects(api.registrar({suscripcion:{}}),/Vuelve a comprobar/);
 assert.equal(e.llamadas.length,1);
});
