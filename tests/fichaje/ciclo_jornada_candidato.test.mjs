// Ciclo completo con PostgreSQL 17 y condiciones/Auth ficticios.
// El reloj de la función de pausas se fija solo al cargarla en CI.
import assert from "node:assert/strict";
import pg from "pg";
import {crearAperturaCandidata} from "../../server/fichaje/apertura_transaccional_candidato_v1001.mjs";
import {crearTransportePausas} from "../../server/fichaje/transporte_pausas_candidato_v1001.mjs";
import {crearCierreCandidato} from "../../server/fichaje/cierre_transaccional_candidato_v1001.mjs";
const {Client}=pg;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fecha="2026-12-04",t=h=>fecha+"T"+h+".000Z",ahora=t("18:00:00");
const claims={sub:id(71),session_id:id(91),role:"authenticated",aud:"authenticated",iss:"https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1",is_anonymous:false,exp:4102444800};
const snapshot={config_dia_semana:"viernes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00:00",config_hora_salida:"17:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:12,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:8,config_precio_extra:15,config_precio_extra_nocturna:20,config_precio_extra_festiva:20,config_pais:"Fixture",config_comunidad:"Fixture",config_provincia:"Fixture",config_localidad:"Fixture",config_convenio:"Fixture"};
async function conn(url=process.env.ZX_TEST_DATABASE_URL){const c=new Client({connectionString:url});await c.connect();return c;}
const admin=await conn();
let perdido=false;
const conectar=rol=>async()=>{
 const c=await conn();await c.query("SET ROLE "+rol);
 return {end:()=>c.end(),async query(q,args){return c.query(q.includes("AS valido,")?q.replaceAll("clock_timestamp()","timestamptz '2026-12-04T18:00:00Z'"):q,args);}};
};
const verificar=async token=>token==="a.b.c"?claims:null;
const leerContexto=async(db,{identidad:p})=>{
 const r=await db.query("SELECT count(*)::int AS n FROM public.jornadas WHERE usuario_id=$1 AND empresa_id=$2 AND estado='abierta'",[p.usuario_id,p.empresa_id]);
 const own={usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha,leida_en:ahora};
 return {ahora,condiciones:{...own,verificado:true,calendario_verificado:true,ausencias_verificadas:true,sin_ausencias:true,horario_verificado:true,bloquear_fichaje:false,festivo:false,tipo_festivo:null,objetivo_seg:28800,snapshot},historial:{...own,verificado:true,cobertura_completa:true,jornadas_abiertas:r.rows[0].n,conflicto_operacion:false,cerradas:[]}};
};
const abrir=crearAperturaCandidata({verificar,conectar:conectar("zx_fichaje_apertura_prueba"),leerContexto,habilitar:true});
const cerrar=crearCierreCandidato({verificar,conectar:conectar("zx_fichaje_cierre_transaccional_prueba"),habilitar:true});
const pausar=crearTransportePausas({habilitar:true,clavePublica:"fixture",decodificar:()=>claims,fetcher:async()=>({ok:true,json:async()=>({id:claims.sub,role:"authenticated",is_anonymous:false,email_confirmed_at:"fixture"})}),conectar:async()=>{
 const url=new URL(process.env.ZX_TEST_DATABASE_URL);url.username="zx_fichaje_transporte_prueba";url.password="local_fixture_only";
 const c=await conn(url.href);
 return {end:()=>c.end(),async query(q,args){const r=await c.query(q,args);if(perdido&&q==="COMMIT")throw Error("Respuesta perdida");return r;}};
}});
const call=(fn,body)=>fn({token:"a.b.c",body});
const pausa=(n,prev,tipo,h)=>({jornada_id:id(1),operacion_id:id(n),previo_id:id(prev),tipo,fecha:t(h)});
const contar=async()=>(await admin.query("SELECT (SELECT count(*)::int FROM public.jornadas) AS j,(SELECT count(*)::int FROM public.fichajes) AS f,(SELECT count(*)::int FROM public.horas_extra_pro) AS e")).rows[0];
try{
 assert.deepEqual(await contar(),{j:0,f:0,e:0});
 const a=await call(abrir,{jornada_id:id(1),operacion_id:id(2),fecha:t("07:00:00"),confirmar_continuacion:false});
 assert.equal(a.body.codigo,"ZX_APERTURA_GUARDADA");assert.deepEqual(await contar(),{j:1,f:1,e:0});
 console.log("OK 1 entrada y snapshot desde el motor de apertura");
 const p1=pausa(3,2,"inicio_descanso","09:00:00");
 perdido=true;const u=await call(pausar,p1);perdido=false;
 assert.equal(u.body.codigo,"ZX_CONFIRMACION_INCIERTA");assert.deepEqual(await contar(),{j:1,f:2,e:0});
 const p2=await call(pausar,p1);assert.equal(p2.body.guardado,true);assert.equal(p2.body.repetido,true);assert.deepEqual(await contar(),{j:1,f:2,e:0});
 console.log("OK 2 pausa guardada con respuesta perdida y reintento sin duplicado");
 const incorrecta=await call(pausar,pausa(4,2,"fin_descanso","09:15:00"));assert.equal(incorrecta.body.codigo,"ZX_CONFLICTO_OPERACION");
 const c1=await call(cerrar,{jornada_id:id(1),operacion_id:id(7),previo_id:id(3),fecha:t("17:00:00")});
 assert.notEqual(c1.status,200);assert.deepEqual(await contar(),{j:1,f:2,e:0});
 console.log("OK 3 predecesor incorrecto y cierre durante descanso rechazados");
 for(const p of [pausa(4,3,"fin_descanso","09:15:00"),pausa(5,4,"inicio_comida","13:00:00"),pausa(6,5,"fin_comida","14:00:00")])assert.equal((await call(pausar,p)).body.codigo,"ZX_PAUSA_GUARDADA");
 assert.deepEqual(await contar(),{j:1,f:5,e:0});console.log("OK 4 fin descanso y comida mediante conexión exclusiva");
 const salida={jornada_id:id(1),operacion_id:id(7),previo_id:id(6),fecha:t("17:00:00")};
 const r=await call(cerrar,salida);assert.equal(r.body.codigo,"ZX_CIERRE_GUARDADO");assert.equal(r.body.extra.minutos,45);assert.equal(r.body.extra.importe,11.25);
 const final=(await admin.query("SELECT estado,segundos_trabajados,segundos_descanso,segundos_comida,segundos_objetivo,segundos_extra,segundos_faltantes FROM public.jornadas")).rows[0];
 assert.deepEqual(final,{estado:"cerrada",segundos_trabajados:31500,segundos_descanso:900,segundos_comida:3600,segundos_objetivo:28800,segundos_extra:2700,segundos_faltantes:0});
 assert.deepEqual(await contar(),{j:1,f:6,e:1});
 const extra=(await admin.query("SELECT minutos,importe::float8,estado FROM public.horas_extra_pro")).rows[0];
 assert.deepEqual(extra,{minutos:45,importe:11.25,estado:"pendiente_trabajador"});
 console.log("OK 5 salida, 8h45 trabajadas, 15min descanso, 60min comida, 45min extra");
 assert.equal((await call(cerrar,salida)).body.codigo,"ZX_CIERRE_REQUIERE_COTEJO");
 assert.equal((await call(pausar,p1)).body.repetido,true);
 assert.equal((await call(pausar,pausa(8,7,"inicio_descanso","17:01:00"))).body.codigo,"ZX_JORNADA_NO_ADMITIDA");
 assert.deepEqual(await contar(),{j:1,f:6,e:1});console.log("OK 6 jornada cerrada conservada sin duplicados ni nuevas pausas");
}finally{await admin.end();}
