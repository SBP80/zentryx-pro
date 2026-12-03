// PostgreSQL 17 efímero; no usar credenciales ni datos de Zentryx real.
import assert from "node:assert/strict";
import pg from "pg";
const {Client}=pg;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const conn=async()=>{const c=new Client({connectionString:process.env.ZX_TEST_DATABASE_URL});await c.connect();return c;};
const admin=await conn(),a=await conn(),b=await conn();
try{
 const fecha=(await admin.query("SELECT to_char(entrada AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') AS fecha FROM public.jornadas WHERE id=1")).rows[0].fecha;
 const t=n=>new Date(Date.parse(fecha)+n).toISOString();
 const begin=async(c,s=91)=>{await c.query("BEGIN ISOLATION LEVEL SERIALIZABLE");await c.query("SET LOCAL ROLE zx_transporte_fixture");await c.query("SET LOCAL statement_timeout='5s'");await c.query("SELECT set_config('zx_fixture.sesion',$1,true)",[id(s)]);};
 const pausa=async(c,{s=91,j=1,op=3,prev=2,tipo="inicio_descanso",ms=1}={})=>(await c.query("SELECT zx_fichaje_privado.pausa_transporte_candidata_v1($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::timestamptz) AS r",[id(s),id(j),id(op),id(prev),tipo,t(ms)])).rows[0].r;
 const cuenta=async j=>(await admin.query("SELECT count(*)::int AS n FROM public.fichajes WHERE jornada_id=$1",[j])).rows[0].n;
 const reject=async(fn,codes)=>{await assert.rejects(fn,e=>codes.includes(e.code));};
 // La preparación de la pasarela ya ejecutó su suite y dejó una pausa en la jornada 1.
 assert.equal(await cuenta(1),2);assert.equal(await cuenta(2),1);
 await begin(a);
 const r=await pausa(a,{op:4,prev:3,tipo:"fin_descanso",ms:2});
 assert.equal(r.repetido,false);
 await begin(b);
 await reject(()=>pausa(b,{op:5,prev:3,tipo:"fin_descanso",ms:3}),["55P03"]);
 await b.query("ROLLBACK");
 assert.equal(await cuenta(1),2);
 console.log("OK 1 movimiento concurrente mismo usuario rechazado; sin filas no confirmadas");
 // Mientras A mantiene el bloqueo, otro usuario puede ejecutar su propia pausa.
 await begin(b,92);
 assert.equal((await pausa(b,{s:92,j:11,op:13,prev:12,ms:1})).repetido,false);
 await b.query("ROLLBACK");
 assert.equal(await cuenta(2),1);
 console.log("OK 2 usuario distinto puede actuar sin bloqueo global; rollback correcto");
 // El segundo cliente captura una vista antigua mientras A aún no confirma.
 await begin(b);
 await b.query("SELECT pg_current_snapshot()");
 await a.query("COMMIT");
 assert.equal(await cuenta(1),3);
 let rejected=false;
 try{
  await pausa(b,{op:5,prev:3,tipo:"fin_descanso",ms:3});
  await b.query("COMMIT");
 }catch(e){assert.ok(["40001","22023","23505"].includes(e.code),e.code);rejected=true;await b.query("ROLLBACK");}
 assert.equal(rejected,true,"una vista obsoleta no puede confirmar otro fin de descanso");
 assert.equal(await cuenta(1),3);
 console.log("OK 3 vista anterior al commit no crea movimiento contradictorio");
 await begin(b);
 assert.equal((await pausa(b,{op:4,prev:3,tipo:"fin_descanso",ms:2})).repetido,true);
 await b.query("COMMIT");assert.equal(await cuenta(1),3);
 console.log("OK 4 reintento exacto desde otra conexión no duplica");
 await begin(b);
 await reject(()=>pausa(b,{op:5,prev:3,tipo:"inicio_comida",ms:4}),["22023"]);
 await b.query("ROLLBACK");
 await begin(b);
 assert.equal((await pausa(b,{op:5,prev:4,tipo:"inicio_comida",ms:4})).repetido,false);
 await b.query("COMMIT");assert.equal(await cuenta(1),4);
 console.log("OK 5 conflicto de predecesor y recuperación con historial actualizado");
}finally{await Promise.allSettled([a.end(),b.end(),admin.end()]);}
