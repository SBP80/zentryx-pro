import test from "node:test";
import assert from "node:assert/strict";
import {configurarImportacionCloud,crearServidorImportacionCloud,Q_ROL_IMPORTACION,ZX_VERSION} from "../../server/fichaje/arranque_importacion_cloud.mjs";
import {Q_PROTECCION} from "../../server/fichaje/importar_local.mjs";
import {RUTA} from "../../server/fichaje/api_importacion_local.mjs";
const REF="vgjojudvojnhmnmmlhnz",LECTOR="zx_fichaje_prueba",ESCRITOR="zx_fichaje_importacion_prueba";
const env={VERCEL_ENV:"preview",ZX_FICHAJE_PRUEBAS_REF:REF,ZX_FICHAJE_DB_HOST:"aws-1-eu-north-1.pooler.supabase.com",ZX_FICHAJE_IMPORTACION_REVISION:"1",ZX_FICHAJE_AUTH_PUBLICA:"sb_publishable_fixture",ZX_FICHAJE_DB_LECTURA:"a".repeat(40),ZX_FICHAJE_DB_IMPORTACION:"b".repeat(40),ZX_FICHAJE_PILOTO_AUTH_ID:"10000000-0000-4000-8000-000000000001",ZX_FICHAJE_PILOTO_USUARIO_ID:"10000000-0000-4000-8000-000000000002",ZX_FICHAJE_PILOTO_EMPRESA_ID:"zx-fixture",ZX_FICHAJE_PILOTO_INICIO:"2026-11-30"};
const escribir={...env,ZX_FICHAJE_IMPORTACION_ESCRITURA:"1"};
const req=()=>new Request("https://zx.test"+RUTA,{method:"POST",headers:{authorization:"Bearer abc.def.ghi","content-type":"application/json"},body:JSON.stringify({accion:"importar",datos:{copias:["{}"],fecha:"2026-11-30",esperado:{fecha:"2026-11-30",accion:"preparar",motivos:[],jornadas:[{}]}}})});
function fixture(cambio={},proteccion={}){
 const abiertos=[],cerrados=[];
 const crearPool=o=>{const rol=o.user.split(".")[0];abiertos.push(rol);assert.equal(o.ssl.rejectUnauthorized,true);return {
  async query(q){if(q===Q_PROTECCION)return {rows:[{rol,cerradas:true,limitado:true,operaciones_unicas:true,...proteccion}]};assert.equal(q,Q_ROL_IMPORTACION);return {rows:[{rol,base:"postgres",login:true,limitado:true,sin_ddl:true,historico_protegido:true,sin_escritura_publica:rol===LECTOR,...cambio}]}},
  async connect(){throw Error("No debe escribir en estas pruebas");},async end(){cerrados.push(rol);}
 }};
 return {abiertos,cerrados,crearPool,fetchFn:async()=>{throw Error("Red desactivada")}};
}
test("V1001: cerrado por defecto",async()=>{const f=fixture(),s=await crearServidorImportacionCloud({env:{},...f});assert.equal(ZX_VERSION,"1001");assert.equal(configurarImportacionCloud({}),null);assert.equal((await s.atender(req())).status,503);assert.deepEqual(f.abiertos,[]);});
test("solo revision: una conexion sin escritura",async()=>{const f=fixture(),s=await crearServidorImportacionCloud({env,...f});assert.deepEqual(f.abiertos,[LECTOR]);assert.equal((await s.atender(req())).status,503);await s.cerrarPools();assert.deepEqual(f.cerrados,[LECTOR]);});
test("escritura: dos conexiones privadas distintas",async()=>{const f=fixture(),s=await crearServidorImportacionCloud({env:escribir,...f});assert.deepEqual(f.abiertos,[LECTOR,ESCRITOR]);await s.cerrarPools();assert.deepEqual(f.cerrados,[LECTOR,ESCRITOR]);});
for(const [nombre,c] of Object.entries({produccion:{VERCEL_ENV:"production"},proyecto:{ZX_FICHAJE_PRUEBAS_REF:"idtaamivqbiuxtjywuux"},host:{ZX_FICHAJE_DB_HOST:"otro.test"},password:{ZX_FICHAJE_DB_LECTURA:"corta"},fecha:{ZX_FICHAJE_PILOTO_INICIO:"2026-02-30"},identidad:{ZX_FICHAJE_PILOTO_AUTH_ID:"incorrecta"},escritura_sin_revision:{ZX_FICHAJE_IMPORTACION_REVISION:"0",ZX_FICHAJE_IMPORTACION_ESCRITURA:"1"},password_repetida:{ZX_FICHAJE_IMPORTACION_ESCRITURA:"1",ZX_FICHAJE_DB_IMPORTACION:env.ZX_FICHAJE_DB_LECTURA},activacion_invalida:{ZX_FICHAJE_IMPORTACION_REVISION:"yes"}})){
 test("rechaza configuracion "+nombre,async()=>{const f=fixture();assert.throws(()=>configurarImportacionCloud({...env,...c}));await assert.rejects(crearServidorImportacionCloud({env:{...env,...c},...f}));assert.deepEqual(f.abiertos,[]);});
}
for(const [nombre,c] of Object.entries({login:{login:false},historico:{historico_protegido:false},escritura:{sin_escritura_publica:false},rol:{rol:"postgres"},ddl:{sin_ddl:false}})){
 test("cierra conexiones ante rol inseguro: "+nombre,async()=>{const f=fixture(c);await assert.rejects(crearServidorImportacionCloud({env,...f}));assert.deepEqual(f.abiertos,[LECTOR]);assert.deepEqual(f.cerrados,[LECTOR]);});
}
test("escritor sin unicidad: rechaza y cierra las dos conexiones",async()=>{const f=fixture({}, {operaciones_unicas:false});await assert.rejects(crearServidorImportacionCloud({env:escribir,...f}));assert.deepEqual(f.abiertos,[LECTOR,ESCRITOR]);assert.deepEqual(f.cerrados,[LECTOR,ESCRITOR]);});
