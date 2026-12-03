import test from "node:test";
import assert from "node:assert/strict";
import {crearTransportePausas} from "../../server/fichaje/transporte_pausas_candidato_v1001.mjs";
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const body={jornada_id:id(1),operacion_id:id(2),previo_id:id(3),tipo:"inicio_descanso",fecha:"2026-12-04T08:00:00.000Z"};
const claims={sub:id(90),session_id:id(91),role:"authenticated",aud:"authenticated",iss:"https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1",is_anonymous:false,exp:4102444800};
const rol="zx_fichaje_transporte_prueba";
function fixture(op={}){
 const log=[];let calls=0,ended=0;
 const crear=crearTransportePausas({habilitar:true,clavePublica:"fixture",decodificar:()=>({...claims,...op.claims}),fetcher:async(url,req)=>{calls++;assert.equal(url,"https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1/user");assert.equal(req.headers.Authorization,"Bearer a.b.c");return {ok:!op.authFallo,status:op.authFallo||200,json:async()=>({id:claims.sub,role:"authenticated",is_anonymous:false,email_confirmed_at:"fixture"})};},conectar:async()=>({async query(q,args){log.push({q,args});if(q.startsWith("SELECT current_user"))return {rows:[{rol:op.rol||rol,login:op.login||rol}]};if(q.includes("pausa_transporte_candidata_v1")){if(op.error)throw Object.assign(Error(op.error),{code:op.code});return {rows:[{resultado:{version:1,jornada_id:body.jornada_id,operacion_id:op.ajeno?id(50):body.operacion_id,repetido:!!op.repetido,pendiente_commit:true}}]};}if(q==="COMMIT"&&op.commitFallo)throw Error("red");return {rows:[]};},async end(){ended++;}}),...op.config});
 return {call:(b=body,token="a.b.c")=>crear({body:b,token}),log,calls:()=>calls,ended:()=>ended};
}
test("desactivado por defecto",async()=>{const f=fixture({config:{habilitar:false}});assert.equal((await f.call()).body.codigo,"ZX_PAUSAS_DESACTIVADAS");assert.equal(f.calls(),0);assert.equal(f.log.length,0);});
test("operación correcta: servidor valida token, claims y parámetros, commit antes de éxito",async()=>{const f=fixture();const r=await f.call();assert.equal(r.body.guardado,true);assert.equal(r.body.repetido,false);assert.equal(f.log[0].q,"BEGIN ISOLATION LEVEL SERIALIZABLE");assert.equal(f.log.at(-1).q,"COMMIT");const args=f.log.find(x=>x.q.includes("pausa_transporte_candidata_v1")).args;assert.deepEqual(args,[claims.session_id,body.jornada_id,body.operacion_id,body.previo_id,body.tipo,body.fecha]);assert.equal(f.ended(),1);});
for(const tipo of ["fin_descanso","inicio_comida","fin_comida"])test(tipo,async()=>assert.equal((await fixture().call({...body,tipo})).status,200));
test("reintento confirmado",async()=>assert.equal((await fixture({repetido:true}).call()).body.repetido,true));
for(const [nombre,b] of [["salida",{...body,tipo:"salida"}],["identidad enviada",{...body,usuario_id:id(10)}],["id repetido",{...body,previo_id:body.operacion_id}],["fecha inválida",{...body,fecha:"2026-02-30T08:00:00.000Z"}]])test(nombre,async()=>{const f=fixture();assert.equal((await f.call(b)).status,400);assert.equal(f.calls(),0);});
test("token rechazado por Auth",async()=>{const f=fixture({authFallo:401});assert.equal((await f.call()).status,401);assert.equal(f.log.length,0);});
test("token de otro proyecto",async()=>{const f=fixture({claims:{iss:"https://otro.supabase.co/auth/v1"}});assert.equal((await f.call()).status,401);assert.equal(f.calls(),0);});
for(const op of [{rol:"postgres"},{login:"zx_fichaje_prueba"}])test("credencial no exclusiva "+JSON.stringify(op),async()=>{const f=fixture(op);assert.equal((await f.call()).body.codigo,"ZX_SERVIDOR_NO_VALIDO");assert.equal(f.log.at(-1).q,"ROLLBACK");assert.ok(!f.log.some(x=>x.q.includes("pausa_transporte_candidata_v1")));});
test("respuesta alterada",async()=>{const f=fixture({ajeno:true});assert.equal((await f.call()).body.codigo,"ZX_RESPUESTA_INVALIDA");assert.equal(f.log.at(-1).q,"ROLLBACK");});
test("sesión sin autorización SQL",async()=>{const f=fixture({error:"Sesion o permiso no valido",code:"42501"});assert.equal((await f.call()).status,403);assert.equal(f.log.at(-1).q,"ROLLBACK");});
test("movimiento anterior incorrecto",async()=>{const f=fixture({error:"ZX_CONFLICTO_OPERACION",code:"22023"});assert.equal((await f.call()).body.codigo,"ZX_CONFLICTO_OPERACION");assert.equal(f.log.at(-1).q,"ROLLBACK");});
test("concurrencia exige cotejo",async()=>{const f=fixture({error:"lock",code:"55P03"});assert.equal((await f.call()).body.codigo,"ZX_MOVIMIENTO_REQUIERE_COTEJO");assert.equal(f.log.at(-1).q,"ROLLBACK");});
test("commit incierto no se afirma guardado",async()=>{const f=fixture({commitFallo:true});const r=await f.call();assert.equal(r.body.codigo,"ZX_CONFIRMACION_INCIERTA");assert.equal(r.body.guardado,undefined);assert.equal(f.ended(),1);});
