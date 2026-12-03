import test from "node:test";
import assert from "node:assert/strict";
import {IDBFactory} from "fake-indexeddb";
import {crearAlmacen,crearCola} from "../../src/core/fichaje_cola_cotejo_pruebas.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const j=(n=1,fecha="2026-11-30")=>({id:id(n),fecha,festivo:false,eventos:[{id:id(n+1),tipo:"entrada",fecha:fecha+"T07:00:00.000Z"},{id:id(n+2),tipo:"salida",fecha:fecha+"T17:00:00.000Z"}]});
const a=id(99),b=id(98);
const sesion=(propietario=a,generacion="1")=>({propietario,generacion,entorno:"pruebas"});
const respuesta=x=>({version:1,id_local:x.id,fecha:x.fecha,estado:"coincide",borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false});
test("persistencia al volver a abrir y separación por cuenta",async()=>{
 const db=new IDBFactory(),s=crearAlmacen(db);
 assert.equal(await s.guardar(a,j()),"guardada");
 const otro=crearAlmacen(db);
 assert.deepEqual(await otro.listar(a),[j()]);
 assert.deepEqual(await otro.listar(b),[]);
 assert.equal(await otro.guardar(b,j()),"guardada");
 assert.equal((await s.listar(a)).length,1);
});
test("dos conexiones: misma copia solo se guarda una vez",async()=>{
 const db=new IDBFactory(),s=crearAlmacen(db),t=crearAlmacen(db);
 const r=await Promise.all([s.guardar(a,j()),t.guardar(a,j())]);
 assert.deepEqual(r.sort(),["existente","guardada"]);
 assert.deepEqual(await s.listar(a),[j()]);
});
test("dos conexiones: no sobrescribir una copia diferente",async()=>{
 const db=new IDBFactory(),s=crearAlmacen(db),t=crearAlmacen(db),original=j(),distinta=j();
 distinta.eventos[1].fecha=distinta.fecha+"T17:01:00.000Z";
 await s.guardar(a,original);
 await assert.rejects(t.guardar(a,distinta),{codigo:"ZX_COPIA_EN_CONFLICTO"});
 assert.deepEqual(await t.listar(a),[original]);
});
test("red ausente, vuelta de red y respuesta perdida conservan originales",async()=>{
 const db=new IDBFactory(),almacen=crearAlmacen(db);let red=false,fallo=false;
 const c=crearCola({almacen,sesion:()=>sesion(),online:()=>red,cotejar:async x=>{if(fallo)throw Error("red");return respuesta(x);}});
 await c.guardar(j());
 assert.equal((await c.sincronizar()).resultados[0].estado,"sin_conexion");
 red=true;fallo=true;
 assert.equal((await c.sincronizar()).resultados[0].estado,"pendiente_cotejo");
 fallo=false;
 const r=await c.sincronizar();
 assert.equal(r.resultados[0].estado,"coincide");
 assert.equal(r.sincronizacion_dispositivo_verificada,false);
 assert.equal(r.borrado_local_permitido,false);
 assert.deepEqual(await almacen.listar(a),[j()]);
});
test("cambio de sesión durante petición y bloqueo de segunda cuenta",async()=>{
 const almacen=crearAlmacen(new IDBFactory());let s=sesion(),liberar,empezada;
 const inicio=new Promise(r=>empezada=r);
 const c=crearCola({almacen,sesion:()=>s,cotejar:async x=>{empezada();await new Promise(r=>liberar=r);return respuesta(x);}});
 await c.guardar(j());const p=c.sincronizar();await inicio;
 assert.equal(c.sincronizar(),p);
 s=sesion(b,"2");await assert.rejects(c.sincronizar(),{codigo:"ZX_SESION_MODIFICADA"});
 liberar();await assert.rejects(p,{codigo:"ZX_SESION_MODIFICADA"});
 assert.deepEqual((await c.sincronizar()).resultados,[]);
 assert.deepEqual(await almacen.listar(a),[j()]);
});
test("rechazo de confirmación incorrecta o no autenticada",async()=>{
 const almacen=crearAlmacen(new IDBFactory());let s=sesion();
 const c=crearCola({almacen,sesion:()=>s,cotejar:async x=>({...respuesta(x),id_local:id(777)})});
 await c.guardar(j());assert.equal((await c.sincronizar()).resultados[0].estado,"pendiente_cotejo");
 s={...s,entorno:"produccion"};await assert.rejects(c.guardar(j()),{codigo:"ZX_SESION_INVALIDA"});
 assert.deepEqual(await almacen.listar(a),[j()]);
});
test("almacenamiento no disponible no confirma guardado",async()=>{
 assert.throws(()=>crearAlmacen(null),{codigo:"ZX_ALMACEN_NO_DISPONIBLE"});
 const c=crearCola({almacen:{guardar:async()=>{throw Error("quota");},listar:async()=>[]},sesion:()=>sesion(),cotejar:async()=>null});
 await assert.rejects(c.guardar(j()),/quota/);
});
