// PostgreSQL efímero real. Identidad y reloj ficticios, ningún dato personal.
import assert from "node:assert/strict";
import pg from "pg";
import {crearCierreCandidato} from "../../server/fichaje/cierre_transaccional_candidato_v1001.mjs";
const {Client}=pg;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const conn=async()=>{const c=new Client({connectionString:process.env.ZX_TEST_DATABASE_URL});await c.connect();return c;};
const admin=await conn();
try{
 // Fecha fija para reproducibilidad incluso en los primeros minutos del día.
 await admin.query("UPDATE public.jornadas SET fecha=date '2026-12-01',entrada=timestamptz '2026-12-01T07:00:00Z'");
 await admin.query("UPDATE public.fichajes SET created_at=timestamptz '2026-12-01T07:00:00Z'+CASE tipo WHEN 'entrada' THEN interval '0' WHEN 'inicio_descanso' THEN interval '30 seconds' ELSE interval '45 seconds' END,fecha=timestamptz '2026-12-01T07:00:00Z'+CASE tipo WHEN 'entrada' THEN interval '0' WHEN 'inicio_descanso' THEN interval '30 seconds' ELSE interval '45 seconds' END");
 const body1={jornada_id:id(1),operacion_id:id(5),previo_id:id(4),fecha:"2026-12-01T07:03:00.000Z"};
 const body2={jornada_id:id(11),operacion_id:id(15),previo_id:id(14),fecha:body1.fecha};
 let fallo=null,conexiones=0,rol="zx_fichaje_cierre_transaccional_prueba";
 const conectar=async()=>{
  conexiones++;
  const c=await conn();
  await c.query(rol==="zx_fichaje_cierre_transaccional_prueba"?"SET ROLE zx_fichaje_cierre_transaccional_prueba":"SET ROLE authenticated");
  return {end:()=>c.end(),async query(sql,args){
   // Solo se sustituye el reloj en esta prueba, no el predicado de fecha.
   const q=sql.includes("AS valido,")?sql.replaceAll("clock_timestamp()","timestamptz '2026-12-01T22:00:00Z'"):sql;
   const r=await c.query(q,args);
   if(fallo==="extra"&&sql.startsWith("INSERT INTO public.horas_extra_pro"))throw Error("Fallo después de insertar extra");
   if(fallo==="commit"&&sql==="COMMIT")throw Error("Respuesta de commit perdida");
   return r;
  }};
 };
 const verificar=async token=>{if(token==="invalid")return null;return {sub:id(token==="b"?72:71),session_id:id(token==="b"?92:91),role:"authenticated",is_anonymous:false};};
 const cierre=crearCierreCandidato({verificar,conectar,habilitar:true});
 const call=(body=body1,token="a")=>cierre({token,body});
 const estado=async n=>(await admin.query("SELECT j.estado,j.segundos_trabajados,j.segundos_descanso,j.segundos_extra,j.salida IS NOT NULL AS salida,(SELECT count(*)::int FROM public.fichajes f WHERE f.jornada_id=j.id) AS fichajes,(SELECT count(*)::int FROM public.horas_extra_pro e WHERE e.jornada_id_num=j.id) AS extras,(SELECT importe::float8 FROM public.horas_extra_pro e WHERE e.jornada_id_num=j.id) AS importe FROM public.jornadas j WHERE id=$1",[n])).rows[0];
 const inicial=await estado(1);
 assert.equal(inicial.fichajes,3);assert.equal(inicial.extras,0);
 assert.equal((await crearCierreCandidato({verificar,conectar})({token:"a",body:body1})).body.codigo,"ZX_CIERRE_DESACTIVADO");
 assert.equal(conexiones,0);
 assert.equal((await call({...body1,importe:999})).status,400);
 assert.equal(conexiones,0);
 assert.equal((await call(body1,"invalid")).status,401);
 assert.equal(conexiones,0);
 console.log("OK 1 desactivado por defecto y entrada sin totales del cliente");
 rol="authenticated";assert.equal((await call()).body.codigo,"ZX_SERVIDOR_NO_VALIDO");rol="zx_fichaje_cierre_transaccional_prueba";
 assert.equal((await call(body1,"b")).body.codigo,"ZX_JORNADA_NO_DISPONIBLE");
 assert.equal((await call({...body1,previo_id:id(2)})).body.codigo,"ZX_HISTORIAL_INVALIDO");
 assert.equal((await call({...body1,fecha:"2026-12-02T07:03:00.000Z"})).body.codigo,"ZX_JORNADA_NO_ADMITIDA");
 assert.deepEqual(await estado(1),inicial);
 console.log("OK 2 rol, cuenta, movimiento anterior y fecha protegidos");
 fallo="extra";assert.equal((await call()).status,503);fallo=null;
 assert.deepEqual(await estado(1),inicial);
 console.log("OK 3 fallo después de la tercera escritura: rollback de las tres");
 const r=await call();assert.equal(r.body.codigo,"ZX_CIERRE_GUARDADO");assert.equal(r.body.guardado,true);
 assert.deepEqual(await estado(1),{estado:"cerrada",segundos_trabajados:165,segundos_descanso:15,segundos_extra:105,salida:true,fichajes:4,extras:1,importe:0.25});
 assert.equal(r.body.extra.minutos,1);
 console.log("OK 4 commit de salida, totales y extra exacta");
 assert.equal((await call()).body.codigo,"ZX_CIERRE_REQUIERE_COTEJO");
 assert.equal((await estado(1)).fichajes,4);assert.equal((await estado(1)).extras,1);
 console.log("OK 5 reintento no duplica");
 fallo="commit";const u=await call(body2,"b");fallo=null;
 assert.equal(u.body.codigo,"ZX_CONFIRMACION_INCIERTA");assert.equal(u.body.guardado,undefined);
 assert.equal((await estado(2)).estado,"cerrada");assert.equal((await estado(2)).fichajes,4);assert.equal((await estado(2)).extras,1);
 assert.equal((await call(body2,"b")).body.codigo,"ZX_CIERRE_REQUIERE_COTEJO");
 console.log("OK 6 commit con respuesta perdida: no afirma guardado ni duplica");
}finally{await admin.end();}
