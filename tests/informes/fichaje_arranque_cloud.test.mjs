import test from "node:test";
import assert from "node:assert/strict";
import {configurarFichajePruebas,crearAuthPruebas,crearServidorFichajePruebas,REF_PRUEBAS} from "../../server/fichaje/arranque_cloud.mjs";
const env={ZX_FICHAJE_PRUEBAS_REF:REF_PRUEBAS,ZX_FICHAJE_DB_HOST:"aws-99-eu-north-1.pooler.supabase.com",ZX_FICHAJE_AUTH_PUBLICA:"sb_publishable_ficticia",ZX_FICHAJE_DB_LECTURA:"a".repeat(48),ZX_FICHAJE_DB_ESCRITURA:"b".repeat(48),ZX_FICHAJE_DB_CIERRE:"c".repeat(48)};
test("Cloud: tres roles de pruebas y TLS con certificado verificado",()=>{
 const c=configurarFichajePruebas(env);
 assert.equal(c.authUrl,"https://"+REF_PRUEBAS+".supabase.co");
 assert.deepEqual(Object.values(c.pools).map(p=>p.user),["zx_fichaje_prueba","zx_fichaje_escritura_prueba","zx_fichaje_cierre_prueba"].map(x=>x+"."+REF_PRUEBAS));
 assert.ok(Object.values(c.pools).every(p=>p.ssl.rejectUnauthorized===true&&p.port===5432&&p.max===2));
 assert.equal(new Set(Object.values(c.pools).map(p=>p.password)).size,3);
});
test("Cloud: no admite producción, URL arbitraria, clave secreta ni contraseñas iguales",()=>{
 for(const cambio of [{ZX_FICHAJE_PRUEBAS_REF:"idtaamivqbiuxtjywuux"},{ZX_FICHAJE_DB_HOST:"otro.invalid"},{ZX_FICHAJE_AUTH_PUBLICA:"sb_secret_falsa"},{ZX_FICHAJE_DB_CIERRE:env.ZX_FICHAJE_DB_LECTURA},{ZX_FICHAJE_DB_CA:"sin certificado"}])assert.throws(()=>configurarFichajePruebas({...env,...cambio}),/no válida/);
});
test("Cloud: Auth solicita usuario real solo al proyecto de pruebas y prohíbe redirecciones",async()=>{
 const llamadas=[];
 const auth=crearAuthPruebas({authUrl:"https://"+REF_PRUEBAS+".supabase.co",publica:env.ZX_FICHAJE_AUTH_PUBLICA,fetchFn:async(url,o)=>{llamadas.push([url,o]);return new Response(JSON.stringify({id:"ficticio"}));}});
 assert.ok((await auth.getUser("malformado")).error);assert.equal(llamadas.length,0);
 assert.equal((await auth.getUser("a.b.c")).data.user.id,"ficticio");
 assert.equal(llamadas[0][0],"https://"+REF_PRUEBAS+".supabase.co/auth/v1/user");assert.equal(llamadas[0][1].redirect,"error");
});
test("Cloud: arranque comprueba roles efectivos y cierra conexiones si no son las esperadas",async()=>{
 let cierres=0,creados=0;
 const crearPool=o=>({async query(){return {rows:[{rol:++creados===2?"postgres":o.user.split(".")[0],base:"postgres",rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolbypassrls:false}]};},async connect(){throw Error("No debe usarse");},async end(){cierres++;}});
 await assert.rejects(crearServidorFichajePruebas({env,crearPool}),/no válida/);assert.equal(cierres,2);
});
test("Cloud: arranque correcto no abre acceso sin token",async()=>{
 const roles=[],crearPool=o=>({async query(){roles.push(o.user);return {rows:[{rol:o.user.split(".")[0],base:"postgres",rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolbypassrls:false}]};},async connect(){throw Error("No debe usarse");},async end(){}});
 const s=await crearServidorFichajePruebas({env,crearPool,fetchFn:async()=>{throw Error("No debe usarse");}});
 const r=await s.atender(new Request("https://pruebas.invalid/api/fichaje/continuacion",{method:"POST"}));
 assert.equal(r.status,401);assert.equal(roles.length,3);await s.cerrarPools();
});
