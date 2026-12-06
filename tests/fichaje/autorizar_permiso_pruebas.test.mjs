import test from "node:test";
import assert from "node:assert/strict";
import {crearAutorizadorPermisoPruebas} from "../../server/fichaje/autorizar_permiso_pruebas_v1001.mjs";
const now=1800000000000,id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),base="https://vgjojudvojnhmnmmlhnz.supabase.co";
const claims={sub:id(1),session_id:id(2),role:"authenticated",aud:"authenticated",iss:base+"/auth/v1",is_anonymous:false,exp:now/1000+3600};
const cuenta={version:1,entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:id(1),usuario_id:id(3),leida_en:new Date(now).toISOString(),cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas:[]};
function fixture({c=claims,h=cuenta,auth=200,rpc=200,user={id:id(1),role:"authenticated",is_anonymous:false,email_confirmed_at:"fixture"},redirected=false}={}){
 const llamadas=[];
 const fn=crearAutorizadorPermisoPruebas({clavePublica:"sb_publishable_fixture",decodificar:()=>c,reloj:()=>now,fetcher:async(url,op)=>{
  llamadas.push({url,op});assert.equal(op.headers.Authorization,"Bearer a.b.c");assert.equal(op.redirect,"error");
  if(url===base+"/auth/v1/user")return {ok:auth===200,status:auth,json:async()=>user};
  assert.equal(url,base+"/rest/v1/rpc/zx_historial_movimientos_pruebas_v1");assert.equal(op.body,"{}");assert.equal(op.method,"POST");
  return {ok:rpc===200,status:rpc,redirected,json:async()=>h};
 }});
 return {fn,llamadas};
}
const deniega={codigo:"ZX_EMISION_DENEGADA"};
test("cuenta verificada por Auth y RPC existente sin escritura",async()=>{const f=fixture();assert.deepEqual(await f.fn("a.b.c"),{entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:id(1),usuario_id:id(3),sesion_id:id(2),sesion_vigente:true,fichaje_autorizado:true});assert.equal(f.llamadas.length,2);});
test("sin sesión válida no consulta historial",async()=>{for(const opts of [{auth:401},{c:{...claims,exp:now/1000}},{c:{...claims,iss:"https://otro.invalid/auth/v1"}},{user:{id:id(99),role:"authenticated",is_anonymous:false,email_confirmed_at:"fixture"}}]){const f=fixture(opts);await assert.rejects(f.fn("a.b.c"),deniega);assert.ok(f.llamadas.length<=1);}});
test("sesión revocada, permiso retirado y respuestas inválidas bloquean emisión",async()=>{for(const opts of [{rpc:403},{redirected:true},{h:{...cuenta,propietario:id(99)}},{h:{...cuenta,empresa_id:"otra"}},{h:{...cuenta,entorno:"produccion"}},{h:{...cuenta,cobertura_completa:false}},{h:{...cuenta,escritura_permitida:true}},{h:{...cuenta,leida_en:new Date(now-31000).toISOString()}},{h:{...cuenta,jornadas:[{}]}}])await assert.rejects(fixture(opts).fn("a.b.c"),deniega);});
test("cada autorización consulta de nuevo el servidor",async()=>{const f=fixture();await f.fn("a.b.c");await f.fn("a.b.c");assert.equal(f.llamadas.length,4);});
