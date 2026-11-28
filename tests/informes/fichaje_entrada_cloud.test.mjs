import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readdir,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {crearEntradaCloud} from "../../server/fichaje/entrada_cloud.mjs";
import {prepararFichajeCloud,ARCHIVOS_SERVIDOR,ARCHIVOS_PREVIEW} from "./preparar_fichaje_cloud.mjs";
const base="https://pruebas.invalid",ruta="/api/fichaje/continuacion";
const env={VERCEL_ENV:"preview",ZX_FICHAJE_CLOUD_ACTIVO:"1",ZX_FICHAJE_PRUEBAS_REF:"vgjojudvojnhmnmmlhnz",ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com"};
const req=(path,method="GET",headers={})=>new Request(base+path,{method,headers});
test("Cloud web no abre conexiones sin activación, en producción ni con otro destino",async()=>{
 let arranques=0;
 for(const cambio of [{ZX_FICHAJE_CLOUD_ACTIVO:undefined},{VERCEL_ENV:"production"},{ZX_FICHAJE_PRUEBAS_REF:"idtaamivqbiuxtjywuux"},{ZX_FICHAJE_DB_HOST:"aws-0-eu-north-1.pooler.supabase.com"}]){
  const h=crearEntradaCloud({env:{...env,...cambio},arrancar:async()=>{arranques++;throw Error("No debe usarse");}});
  const r=await h(req("/api/salud"));assert.equal(r.status,503);assert.equal((await r.json()).codigo,"ZX_CLOUD_DESACTIVADO");
  assert.equal((await h(req(ruta,"POST",{authorization:"Bearer a.b.c"}))).status,503);
 }
 assert.equal(arranques,0);
});
test("Cloud web rechaza rutas, método, origen y token antes de abrir conexiones",async()=>{
 let arranques=0;const h=crearEntradaCloud({env,arrancar:async()=>{arranques++;throw Error("No debe usarse");}});
 assert.equal((await h(req("/api/salud?a=1"))).status,404);
 assert.equal((await h(req("/api/salud","POST"))).status,405);
 assert.equal((await h(req(ruta))).status,405);
 assert.equal((await h(req(ruta,"POST",{origin:"https://ajeno.invalid",authorization:"Bearer a.b.c"}))).status,403);
 assert.equal((await h(req(ruta,"POST",{cookie:"solo-prueba=1"}))).status,401);
 assert.equal(arranques,0);
});
test("Cloud web ejecuta servicio protegido y libera pools aunque falle la petición",async()=>{
 let arranques=0,cierres=0,fallar=false;
 const h=crearEntradaCloud({env,arrancar:async()=>{arranques++;return {atender:async r=>{if(!r.headers.has("authorization"))return new Response(null,{status:401});if(fallar)throw Error("interno");return Response.json({ok:true});},cerrarPools:async()=>{cierres++;}};}});
 assert.equal((await h(req("/api/salud"))).status,200);
 assert.equal((await h(req(ruta,"POST",{authorization:"Bearer a.b.c"}))).status,200);
 fallar=true;const r=await h(req(ruta,"POST",{authorization:"Bearer a.b.c"}));assert.equal(r.status,503);assert.equal((await r.json()).codigo,"ZX_SERVICIO_NO_DISPONIBLE");
 assert.equal(arranques,3);assert.equal(cierres,3);
});
test("Paquete Cloud solo expone diagnóstico y API; no incluye backend_config ni app de producción",async()=>{
 const tmp=await mkdtemp(join(tmpdir(),"zx-cloud-")),dir=join(tmp,"paquete");
 try{
  await prepararFichajeCloud(dir);
  await assert.rejects(prepararFichajeCloud(dir),/ya existe/);
  const publicos=(await readdir(join(dir,"public"))).sort();
  assert.deepEqual(publicos,["diagnostico.css","diagnostico.mjs","index.html"]);
  const config=JSON.parse(await readFile(join(dir,"vercel.json"),"utf8"));
  assert.equal(config.outputDirectory,"public");
  assert.equal(JSON.parse(await readFile(join(dir,"package.json"),"utf8")).dependencies.pg,"8.16.3");
  assert.ok([...ARCHIVOS_SERVIDOR,...ARCHIVOS_PREVIEW].every(x=>!/(backend_config|app\.html|\.env)/.test(x)));
  // Importación real del paquete aislado: con la puerta cerrada no carga pg.
  const h=(await import(pathToFileURL(join(dir,"api/salud.mjs")).href)).default;
  assert.equal((await h.fetch(req("/api/salud"))).status,503);
 }finally{await rm(tmp,{recursive:true,force:true});}
});
