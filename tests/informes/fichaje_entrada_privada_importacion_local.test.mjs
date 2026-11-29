import test from "node:test";
import assert from "node:assert/strict";
import {crearEntradaPrivadaCloud,ZX_VERSION} from "../../server/fichaje/entrada_privada_cloud.mjs";
const origen="https://zx.test",perfil="/api/sesion/perfil",importacion="/api/fichaje/importacion-local";
const env={VERCEL_ENV:"preview",ZX_FICHAJE_PRUEBAS_REF:"vgjojudvojnhmnmmlhnz",ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com",ZX_SESION_CLOUD_ACTIVA:"1",ZX_FICHAJE_IMPORTACION_REVISION:"1"};
const req=(ruta=perfil,op={})=>new Request(origen+ruta,{method:op.method??(ruta===importacion?"POST":"GET"),headers:{authorization:"Bearer abc.def.ghi",origin:origen,...op.headers}});
function fixture(e=env,fallo=false){
 const eventos=[];
 const iniciar=nombre=>async()=>{eventos.push("abrir:"+nombre);return {async atender(r){eventos.push("atender:"+nombre);if(fallo)throw Error("dato privado");return new Response(JSON.stringify({ok:true,nombre}));},async cerrarPools(){eventos.push("cerrar:"+nombre)}};};
 return {eventos,atender:crearEntradaPrivadaCloud({env:e,arrancarPerfil:iniciar("perfil"),arrancarImportacion:iniciar("importacion")})};
}
test("V1001: servicios aislados y conexiones cerradas",async()=>{const f=fixture();assert.equal(ZX_VERSION,"1001");for(const [ruta,nombre] of [[perfil,"perfil"],[importacion,"importacion"]])assert.deepEqual(await (await f.atender(req(ruta))).json(),{ok:true,nombre});assert.deepEqual(f.eventos,["abrir:perfil","atender:perfil","cerrar:perfil","abrir:importacion","atender:importacion","cerrar:importacion"]);});
test("sin activacion, en produccion o proyecto ajeno no conecta",async()=>{for(const e of [{},{...env,VERCEL_ENV:"production"},{...env,ZX_FICHAJE_PRUEBAS_REF:"idtaamivqbiuxtjywuux"},{...env,ZX_FICHAJE_DB_HOST:"otro.test"}]){const f=fixture(e);for(const r of [perfil,importacion])assert.equal((await f.atender(req(r))).status,503);assert.deepEqual(f.eventos,[]);}});
test("activar un servicio no activa el otro",async()=>{for(const [key,r] of [["ZX_SESION_CLOUD_ACTIVA",perfil],["ZX_FICHAJE_IMPORTACION_REVISION",importacion]]){const f=fixture({...env,[key]:"0"});assert.equal((await f.atender(req(r))).status,503);assert.deepEqual(f.eventos,[]);}});
test("entrada rechaza peticiones invalidas antes de abrir conexiones",async()=>{const f=fixture();for(const [r,s] of [[req("/api/otra"),404],[req(perfil+"?x=1"),404],[req(perfil,{method:"POST"}),405],[req(perfil,{headers:{origin:"https://otro.test"}}),403],[req(perfil,{headers:{authorization:"no"}}),401]]){const a=await f.atender(r);assert.equal(a.status,s);assert.equal(a.headers.get("cache-control"),"no-store, private");}assert.deepEqual(f.eventos,[]);});
test("fallo del servicio no revela detalles y cierra conexiones",async()=>{const f=fixture(env,true);const r=await f.atender(req());assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,codigo:"ZX_SERVICIO_NO_DISPONIBLE"});assert.deepEqual(f.eventos,["abrir:perfil","atender:perfil","cerrar:perfil"]);});
