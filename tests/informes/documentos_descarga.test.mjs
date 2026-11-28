import test from "node:test";
import assert from "node:assert/strict";
import {crearApiDocumentos,RUTA,ZX_VERSION} from "../../server/documentos/api_descarga.mjs";
const origen="https://ficticio.test",storage="https://ficticio.supabase.co",token="Bearer a.b.c",id="documento-ficticio";
function entorno(){
 const e={i:{verificado:true,propietario:"auth-a",usuario_id:"u-a",empresa_id:"e-a"},revision:"r1",rutas:[],auth:0,resoluciones:0,permitido:true,bytes:new Uint8Array([1,2,3]),privado:true};
 e.config={origenStorage:storage,tipos:{cliente:"zentryx-clientes"},maxBytes:32,
 autenticar:async()=>{e.auth++;return e.i;},
 resolver:async({identidad,tipo,id})=>{e.resoluciones++;return {autorizado:e.permitido,id,tipo,empresa_id:identidad.empresa_id,revision:e.revision,registro:{storage_path:"clientes/ficticio/archivo.pdf"}};},
 descargar:async({referencia,maxBytes})=>{e.rutas.push({referencia,maxBytes});return {privado:e.privado,bytes:e.bytes};}};
 e.crear=()=>crearApiDocumentos(e.config);e.atender=e.crear();return e;
}
const req=(body={tipo:"cliente",id},c={})=>new Request(origen+RUTA,{method:"POST",headers:{authorization:token,"content-type":"application/json",origin:origen,...c},body:JSON.stringify(body)});
test("descarga V1001 autorizada por registro no devuelve URL ni admite caché",async()=>{
 const e=entorno();assert.equal(ZX_VERSION,"1001");const r=await e.atender(req());
 assert.equal(r.status,200);assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[1,2,3]);assert.equal(e.auth,2);assert.equal(e.resoluciones,2);
 assert.deepEqual(e.rutas,[{referencia:{bucket:"zentryx-clientes",path:"clientes/ficticio/archivo.pdf"},maxBytes:32}]);
 assert.match(r.headers.get("cache-control"),/no-store/);assert.equal(r.headers.get("content-type"),"application/octet-stream");assert.match(r.headers.get("content-disposition"),/^attachment/);assert.equal(r.headers.get("location"),null);
});
test("sin autenticación o permiso no descarga ni revela existencia",async()=>{
 for(const cambio of [{i:null},{permitido:false}]){
  const e=entorno();Object.assign(e,cambio);const r=await e.atender(req());assert.equal(r.status,403);assert.deepEqual(await r.json(),{ok:false,codigo:"ZX_ACCESO_DENEGADO"});assert.equal(e.rutas.length,0);
 }
});
test("ruta, método, origen, credencial y formato se comprueban antes de Auth",async()=>{
 const e=entorno();for(const [r,status] of [[new Request(origen+"/otra"),404],[new Request(origen+RUTA),405],[req(undefined,{origin:"https://ajeno.test"}),403],[req(undefined,{authorization:""}),401],[req(undefined,{"content-type":"text/plain"}),415]])assert.equal((await e.atender(r)).status,status);
 assert.equal(e.auth,0);
});
test("no acepta una ruta, URL, contenedor ni empresa enviados por navegador",async()=>{
 const e=entorno();for(const extra of [{path:"clientes/otro/doc.pdf"},{url:"https://ajeno.test"},{bucket:"zentryx-clientes"},{empresa_id:"otra"},{tipo:"otro"},{id:"../otro"}])assert.equal((await e.atender(req({tipo:"cliente",id,...extra}))).status,400);
 assert.equal(e.auth,0);assert.equal(e.rutas.length,0);
});
test("solicitud demasiado grande se rechaza incluso sin content-length",async()=>{
 const e=entorno();const r=await e.atender(req({tipo:"cliente",id:"x".repeat(3000)}));assert.equal(r.status,413);assert.equal(e.auth,0);
});
test("un registro de otra empresa o identificador no permite acceder al archivo",async()=>{
 for(const cambio of [{empresa_id:"otra"},{id:"otro"},{tipo:"otro"},{revision:""}]){
  const e=entorno(),resolver=e.config.resolver;e.config.resolver=async x=>({...await resolver(x),...cambio});
  assert.equal((await e.crear()(req())).status,403);assert.equal(e.rutas.length,0);
 }
});
test("retirar permiso o cambiar sesión durante la descarga impide entregar los bytes",async()=>{
 for(const cambio of [e=>{e.permitido=false;},e=>{e.i=null;},e=>{e.i={...e.i,usuario_id:"u-b"};},e=>{e.revision="r2";}]){
  const e=entorno(),descargar=e.config.descargar;e.config.descargar=async x=>{const r=await descargar(x);cambio(e);return r;};
  const r=await e.crear()(req());assert.equal(r.status,403);assert.equal((await r.json()).codigo,"ZX_ACCESO_DENEGADO");
 }
});
test("no entrega archivos de un contenedor que no sea privado ni respuestas demasiado grandes",async()=>{
 const e=entorno();e.privado=false;assert.equal((await e.atender(req())).status,503);
 e.privado=true;e.bytes=new Uint8Array(33);assert.equal((await e.atender(req())).status,413);
});
test("un fallo interno no expone secretos, rutas ni información del proveedor",async()=>{
 const e=entorno();e.config.descargar=async()=>{throw Error("token-ficticio ruta privada");};const r=await e.crear()(req());
 assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,codigo:"ZX_ARCHIVO_NO_DISPONIBLE"});
});
