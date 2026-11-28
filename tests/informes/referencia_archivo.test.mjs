import test from "node:test";
import assert from "node:assert/strict";
import {crearNormalizadorArchivos,CONTENEDORES,ZX_VERSION} from "../../src/core/referencia_archivo.mjs";
const origen="https://proyecto-ficticio.supabase.co",bucketEsperado="zentryx-clientes",path="clientes/ficticio/archivo.pdf";
const n=crearNormalizadorArchivos({origen}),op={bucketEsperado};
const url=p=>origen+"/storage/v1/object/public/"+bucketEsperado+"/"+p;
const falla=fn=>assert.throws(fn,{codigo:"ZX_ARCHIVO_REFERENCIA"});
test("V1001 conserva referencias de ruta actuales",()=>{
 assert.equal(ZX_VERSION,"1001");assert.equal(CONTENEDORES.length,6);
 assert.deepEqual(n.normalizar({storage_path:path},op),{bucket:bucketEsperado,path});
 assert.deepEqual(n.normalizar({path,bucket:bucketEsperado},op),{bucket:bucketEsperado,path});
});
test("referencias históricas por URL se convierten sin volver a generar enlaces públicos",()=>{
 const r=n.normalizar({url:url(path)},op);
 assert.deepEqual(r,{bucket:bucketEsperado,path});assert.equal(Object.hasOwn(r,"url"),false);assert.equal(Object.isFrozen(r),true);
 assert.equal(n.normalizar({url:url("clientes/ficticio/Foto%20ni%C3%B1o.jpg")},op).path,"clientes/ficticio/Foto niño.jpg");
});
test("coincidencia exacta entre ruta, storage_path y URL",()=>{
 assert.deepEqual(n.normalizar({path,storage_path:path,url:url(path)},op),{bucket:bucketEsperado,path});
 for(const r of [{path,storage_path:"clientes/otro/archivo.pdf"},{path,url:url("clientes/otro/archivo.pdf")},{path,bucket:"zentryx-trabajos"}])falla(()=>n.normalizar(r,op));
});
test("no acepta servidores externos, subdominios falsos, enlaces firmados ni parámetros",()=>{
 for(const u of ["https://otro.supabase.co/storage/v1/object/public/"+bucketEsperado+"/"+path,origen+".otro.com/storage/v1/object/public/"+bucketEsperado+"/"+path,origen.replace("https:","http:")+"/storage/v1/object/public/"+bucketEsperado+"/"+path,url(path)+"?token=ficticio",url(path)+"#fragmento",url(path).replace("/public/","/sign/")])falla(()=>n.normalizar({url:u},op));
});
test("no acepta rutas ambiguas ni separadores codificados",()=>{
 for(const p of ["../archivo.pdf","clientes/../archivo.pdf","clientes/%2e%2e/archivo.pdf","clientes/ficticio%2Fotro/archivo.pdf","clientes/%252e%252e/archivo.pdf","clientes//archivo.pdf","clientes/%5Carchivo.pdf","clientes/%00archivo.pdf","clientes/%ZZ/archivo.pdf","clientes/./archivo.pdf"])falla(()=>n.normalizar({url:url(p)},op));
 for(const p of ["/"+path,path+"/","clientes/../archivo.pdf","clientes/%2e%2e/archivo.pdf","clientes/otro\\archivo.pdf","clientes/otro/archivo.pdf?token=ficticio"])falla(()=>n.normalizar({path:p},op));
});
test("contenedor esperado es obligatorio y no se deduce de la entrada",()=>{
 falla(()=>n.normalizar({path}));falla(()=>n.normalizar({path},{bucketEsperado:"otro"}));
 falla(()=>n.normalizar({url:url(path).replace(bucketEsperado,"zentryx-trabajos")},op));
});
test("configuración exige origen HTTPS exacto y sin credenciales",()=>{
 for(const o of ["http://localhost","https://usuario:clave@ficticio.test","https://ficticio.test/","https://ficticio.test/ruta"])falla(()=>crearNormalizadorArchivos({origen:o}));
});
test("referencia ausente o de tipo incorrecto no se autoriza",()=>{
 for(const r of [null,{},[],{path:3},{url:3},{path:"archivo.pdf"}])falla(()=>n.normalizar(r,op));
});
