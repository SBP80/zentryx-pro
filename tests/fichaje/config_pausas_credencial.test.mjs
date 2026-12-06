import test from "node:test";
import assert from "node:assert/strict";
import {configuracion as v1} from "../../api/fichaje/diagnostico-conexion-pausas-v1001.mjs";
import {configuracion as v2} from "../../api/fichaje/diagnostico-pausas-v1002.mjs";
const host="aws-1-eu-north-1.pooler.supabase.com",ref="vgjojudvojnhmnmmlhnz",user="zx_fichaje_transporte_prueba."+ref;
const base={VERCEL_ENV:"preview",ZX_FICHAJE_PRUEBAS_REF:ref,ZX_FICHAJE_DB_HOST:host,ZX_FICHAJE_DB_CA:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----"};
for(const [nombre,config] of [["V1001",v1],["V1002",v2]]){
 const cfg=x=>config({...base,ZX_FICHAJE_DB_TRANSPORTE_PAUSAS:x});
 test(nombre+" admite credencial existente sin exigir hexadecimal",()=>{const r=cfg("fixture-password!");assert.equal(r.password,"fixture-password!");assert.equal(r.user,user);assert.equal(r.ssl.rejectUnauthorized,true);});
 test(nombre+" admite URI del mismo rol y proyecto",()=>{const r=cfg("postgresql://"+user+":fixture%21@"+host+":5432/postgres?sslmode=require");assert.equal(r.password,"fixture!");assert.equal(r.port,5432);assert.equal(r.ssl.rejectUnauthorized,true);});
 for(const v of ["","postgresql://otro:fixture@"+host+"/postgres","postgresql://"+user+":fixture@otro.example/postgres","postgresql://"+user+":fixture@"+host+":6543/postgres","postgresql://"+user+":fixture@"+host+"/otro","fixture\npassword"])test(nombre+" rechaza configuración fuera de alcance "+JSON.stringify(v),()=>assert.throws(()=>cfg(v)));
 test(nombre+" rechaza producción",()=>assert.throws(()=>config({...base,VERCEL_ENV:"production",ZX_FICHAJE_DB_TRANSPORTE_PAUSAS:"fixture"})));
}
