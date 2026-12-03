import test from "node:test";
import assert from "node:assert/strict";
import {crearDiagnostico,configuracion} from "../../api/fichaje/diagnostico-conexion-pausas-v1001.mjs";
const env={VERCEL_ENV:"preview",ZX_FICHAJE_PRUEBAS_REF:"vgjojudvojnhmnmmlhnz",ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com",ZX_FICHAJE_DB_CA:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",ZX_FICHAJE_DB_TRANSPORTE_PAUSAS:"a".repeat(64)};
function fixture({over={},method="GET",correcto=true,fallo=false}={}){
 const log=[];let status,body;
 class Client{constructor(c){assert.equal(c.user,"zx_fichaje_transporte_prueba.vgjojudvojnhmnmmlhnz");assert.equal(c.ssl.rejectUnauthorized,true);log.push("connect-config");}async connect(){log.push("connect");}async query(q){log.push(q);if(q.startsWith("SELECT")){if(fallo)throw Error("detalle privado");return {rows:[{correcto}]};}return {rows:[]};}async end(){log.push("end");}}
 const res={setHeader(){},status(s){status=s;return this;},json(b){body=b;return b;}};
 return {log,run:async()=>{await crearDiagnostico({env:{...env,...over},Client})({method},res);return {status,body};}};
}
test("TLS verificado y usuario exclusivo",()=>{const c=configuracion(env);assert.equal(c.port,5432);assert.equal(c.ssl.servername,c.host);assert.equal(c.ssl.rejectUnauthorized,true);});
test("solo lectura y rollback",async()=>{const f=fixture();assert.deepEqual(await f.run(),{status:200,body:{version:"1001",conexion:true,escritura_habilitada:false}});assert.ok(f.log.includes("BEGIN READ ONLY"));assert.equal(f.log.at(-2),"ROLLBACK");assert.equal(f.log.at(-1),"end");});
for(const over of [{VERCEL_ENV:"production"},{ZX_FICHAJE_PRUEBAS_REF:"otro"},{ZX_FICHAJE_DB_HOST:"otro"},{ZX_FICHAJE_DB_CA:""},{ZX_FICHAJE_DB_TRANSPORTE_PAUSAS:""}])test("configuracion rechazada "+Object.keys(over)[0],async()=>{const f=fixture({over});assert.equal((await f.run()).status,503);assert.equal(f.log.length,0);});
test("post rechazado",async()=>{const f=fixture({method:"POST"});assert.equal((await f.run()).status,405);assert.equal(f.log.length,0);});
test("privilegios incorrectos",async()=>{const f=fixture({correcto:false});assert.equal((await f.run()).status,503);assert.equal(f.log.at(-2),"ROLLBACK");});
test("fallo SQL sin detalles",async()=>{const f=fixture({fallo:true});const r=await f.run();assert.deepEqual(r.body,{version:"1001",conexion:false,escritura_habilitada:false});assert.equal(f.log.at(-2),"ROLLBACK");});
