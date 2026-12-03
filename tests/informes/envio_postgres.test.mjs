// PostgreSQL desechable y proveedores ficticios. Nunca usa cuentas reales.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {crearServicioEnvio,crearArchivoPostgres} from "../../server/informes/envio.mjs";
const {Pool}=createRequire(import.meta.url)("pg");
const conn=process.env.ZX_TEST_DATABASE_URL;
if(conn!=="postgresql://postgres:local_test_only@127.0.0.1:5432/zx_archivo_test")throw Error("Solo PostgreSQL local desechable");
const pool=new Pool({connectionString:conn,max:6,options:"-c role=service_role"});
const A={verificado:true,propietario:"00000000-0000-4000-8000-000000000001",usuario_id:"00000000-0000-4000-8000-000000000011",empresa_id:"empresa-ficticia"};
const B={...A,propietario:"00000000-0000-4000-8000-000000000002",usuario_id:"00000000-0000-4000-8000-000000000012"};
const C={...A,empresa_id:"otra-ficticia"};
const pdf=Buffer.from("%PDF-1.4\nDocumento ficticio\n%%EOF\n"),otro=Buffer.from("%PDF-1.4\nDocumento corregido\n%%EOF\n");
const normal={tipo:"normales",desde:"2026-11-23",hasta:"2026-11-27",pdf},extra={tipo:"extras",desde:"2026-11-20",hasta:"2026-11-26",pdf};
const llamadas=[];let respuesta="aceptado",valido=true;
const proveedor=canal=>({async enviar(r){
 llamadas.push({canal,...r,pdf:Buffer.from(r.pdf)});
 if(respuesta==="red")throw Error("Fallo de red ficticio");
 if(respuesta==="rechazo")return {aceptado:false,rechazoDefinitivo:true};
 return {aceptado:true,comprobante:"SIMULADO-"+r.idempotencia};
}});
const archivo=crearArchivoPostgres(pool);
const servicio=crearServicioEnvio({autenticar:async c=>({a:A,b:B,c:C}[c]??null),resolverDestino:async(p,t)=>t==="normales"?"demo@example.invalid":"+10000000000",validarDocumento:async()=>valido,archivo,proveedores:{correo:proveedor("correo"),whatsapp:proveedor("whatsapp")}});
test("archivo real, confirmacion, aislamiento y reservas concurrentes",async t=>{
 try{
  const {rows}=await pool.query("select current_database() as db,current_user as rol");
  assert.deepEqual(rows[0],{db:"zx_archivo_test",rol:"service_role"});
  const p=await servicio.preparar("a",normal),q=await servicio.preparar("a",{...normal,pdf:otro});
  await t.test("preparar guarda ambos borradores sin contactar proveedor",async()=>{
   assert.notEqual(p.id,q.id);assert.equal(p.estado,"preparado");assert.equal(llamadas.length,0);
   const r=await archivo.obtener(A,p.id);assert.deepEqual(r.pdf,pdf);assert.equal(r.sha256,createHash("sha256").update(pdf).digest("hex"));
  });
  await t.test("otro usuario, empresa o sesion no confirma",async()=>{
   await assert.rejects(servicio.confirmar("b",p),e=>e.codigo==="DOCUMENTO");
   await assert.rejects(servicio.confirmar("c",p),e=>e.codigo==="DOCUMENTO");
   await assert.rejects(servicio.confirmar("invalida",p),e=>e.codigo==="SESION");
   assert.equal(llamadas.length,0);
  });
  await t.test("documento modificado obliga a revisar",async()=>{
   valido=false;try{await assert.rejects(servicio.confirmar("a",p),e=>e.codigo==="DOCUMENTO");assert.equal(llamadas.length,0);}finally{valido=true;}
  });
  await t.test("confirmaciones simultaneas, un unico envio",async()=>{
   await Promise.allSettled([servicio.confirmar("a",p),servicio.confirmar("a",q),servicio.confirmar("a",p)]);
   assert.equal(llamadas.length,1);assert.equal(llamadas[0].canal,"correo");
   const id=llamadas[0].idempotencia,r=await archivo.obtener(A,id);
   assert.equal(r.estado,"enviado");assert.equal(r.comprobante,"SIMULADO-"+id);assert.deepEqual(r.pdf,llamadas[0].pdf);
   await servicio.confirmar("a",{id,sha256:r.sha256});assert.equal(llamadas.length,1);
   const n=await pool.query("select count(*)::int as n from public.informes_semanales_archivo where empresa_id=$1 and usuario_id=$2 and tipo='normales' and estado<>'preparado'",[A.empresa_id,A.usuario_id]);assert.equal(n.rows[0].n,1);
  });
  await t.test("WhatsApp independiente, conserva PDF",async()=>{
   const p=await servicio.preparar("a",extra),r=await servicio.confirmar("a",p);assert.equal(r.estado,"enviado");assert.equal(llamadas.at(-1).canal,"whatsapp");assert.deepEqual((await archivo.obtener(A,p.id)).pdf,pdf);
  });
  await t.test("fallo ambiguo no produce otro envio",async()=>{
   respuesta="red";const p=await servicio.preparar("b",normal),n=llamadas.length;
   assert.equal((await servicio.confirmar("b",p)).estado,"incierto");assert.equal((await servicio.confirmar("b",p)).estado,"incierto");assert.equal(llamadas.length,n+1);
  });
  await t.test("rechazo definitivo no se reintenta",async()=>{
   respuesta="rechazo";const p=await servicio.preparar("b",extra),n=llamadas.length;
   assert.equal((await servicio.confirmar("b",p)).estado,"fallido");assert.equal((await servicio.confirmar("b",p)).estado,"fallido");assert.equal(llamadas.length,n+1);
  });
 }finally{await pool.end();}
});
