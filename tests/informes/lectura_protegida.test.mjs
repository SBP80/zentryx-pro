import test from "node:test";
import assert from "node:assert/strict";
import {crearLecturaProtegida,ZX_VERSION} from "../../src/core/lectura_protegida.mjs";
const fila={id:"ficticio",nombre:"Prueba"};
function entorno(){
 const a={verificada:true,usuario_id:"u1",empresa_id:"e1",session_id:"s1",revision_permisos:"r1",valida_hasta:300000,offline_permitido:true};
 const e={a,red:true,t:100000,r:{estado:"ok",data:[fila]},llamadas:0,almacenamientos:0};
 e.config={tabla:"clientes",consulta:{select:"id,nombre",limit:1},tablasPermitidas:{clientes:["id,nombre"]},obtenerAutorizacion:()=>({...a}),consultarRemoto:async()=>{e.llamadas++;return e.r;},hayConexion:()=>e.red,ahora:()=>e.t,ttlMs:1000,
 storage:{getItem(){e.almacenamientos++;throw Error("bloqueado");},setItem(){e.almacenamientos++;throw Error("bloqueado");},removeItem(){e.almacenamientos++;throw Error("bloqueado");}}};
 e.crear=()=>crearLecturaProtegida(e.config);e.c=e.crear();return e;
}
test("lectura protegida V1002: online y offline en el mismo documento sin tocar almacenamiento persistente",async()=>{
 const e=entorno();assert.equal(ZX_VERSION,"1002");assert.equal((await e.c.leer()).source,"backend");e.red=false;
 assert.deepEqual((await e.c.leer()).data,[fila]);assert.equal(e.almacenamientos,0);
});
test("reiniciar sin red nunca recupera una copia anterior aunque el almacenamiento esté bloqueado",async()=>{
 const e=entorno();await e.c.leer();e.r={estado:"ok",data:[]};await e.c.leer();e.red=false;
 const r=await e.crear().leer();assert.equal(r.estado,"sin_copia");assert.deepEqual(r.data,[]);assert.equal(e.almacenamientos,0);
});
test("denegación no permite recuperar la copia después de recrear el adaptador",async()=>{
 const e=entorno();await e.c.leer();e.r={estado:"denegado"};assert.equal((await e.c.leer()).estado,"denegado");e.red=false;
 assert.equal((await e.c.leer()).estado,"sin_autorizacion");assert.equal((await e.crear().leer()).estado,"sin_copia");
});
test("retirar permiso offline destruye la copia de memoria al observarse",async()=>{
 const e=entorno();await e.c.leer();e.red=false;e.a.offline_permitido=false;
 assert.equal((await e.c.leer()).estado,"sin_copia");e.a.offline_permitido=true;assert.equal((await e.c.leer()).estado,"sin_copia");
});
test("cambio de empresa, trabajador, sesión o revisión elimina copia aun al volver a la identidad anterior",async()=>{
 for(const cambio of [{empresa_id:"e2"},{usuario_id:"u2"},{session_id:"s2"},{revision_permisos:"r2"}]){
  const e=entorno();await e.c.leer();const anterior={...e.a};e.red=false;Object.assign(e.a,cambio);
  assert.equal((await e.c.leer()).estado,"sin_copia");Object.assign(e.a,anterior);assert.equal((await e.c.leer()).estado,"sin_copia");
 }
});
test("caducidad de autorización elimina copia aunque el proveedor vuelva a verificarla después",async()=>{
 const e=entorno();await e.c.leer();e.red=false;e.a.valida_hasta=e.t;assert.equal((await e.c.leer()).estado,"sin_autorizacion");
 e.a.valida_hasta=300000;assert.equal((await e.c.leer()).estado,"sin_copia");
});
test("una respuesta vacía remota sustituye la memoria anterior",async()=>{
 const e=entorno();await e.c.leer();e.r={estado:"ok",data:[]};assert.deepEqual((await e.c.leer()).data,[]);e.red=false;
 const r=await e.c.leer();assert.equal(r.source,"cache");assert.deepEqual(r.data,[]);
});
test("otra instancia no puede leer la copia de la primera incluso con la misma autorización",async()=>{
 const e=entorno();await e.c.leer();e.red=false;assert.equal((await e.crear().leer()).estado,"sin_copia");assert.equal((await e.c.leer()).source,"cache");
});

test("cerrar es irreversible aun si la autorización continúa siendo válida",async()=>{
 const e=entorno();await e.c.leer();e.c.cerrar();e.c.cerrar();
 assert.equal((await e.c.leer()).estado,"sin_autorizacion");assert.equal(e.llamadas,1);
 e.red=false;assert.equal((await e.crear().leer()).estado,"sin_copia");
});
test("cerrar durante una lectura impide entregar o recuperar su respuesta tardía",async()=>{
 const e=entorno();let resolver;e.config.consultarRemoto=()=>new Promise(r=>resolver=r);
 const c=e.crear(),p=c.leer();await Promise.resolve();c.cerrar();resolver({estado:"ok",data:[fila]});
 assert.equal((await p).estado,"sin_autorizacion");assert.equal((await c.leer()).estado,"sin_autorizacion");
 e.red=false;assert.equal((await e.crear().leer()).estado,"sin_copia");
});
test("cerrar antes de iniciar la petición no llega a llamar al transporte",async()=>{
 const e=entorno(),p=e.c.leer();e.c.cerrar();assert.equal((await p).estado,"sin_autorizacion");assert.equal(e.llamadas,0);
});
