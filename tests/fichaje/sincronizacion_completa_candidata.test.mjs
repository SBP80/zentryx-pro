// Ciclo completo con PostgreSQL 17 y condiciones/Auth ficticios.
// El reloj de la función de pausas se fija solo al cargarla en CI.
import assert from "node:assert/strict";
import pg from "pg";
import {crearCoordinador} from "../../pruebas/fichaje-local/src/core/coordinador_movimientos_v1001.mjs";
import {estadoInicial,registrar} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
import {crearAperturaCandidata} from "../../server/fichaje/apertura_transaccional_candidato_v1001.mjs";
import {crearTransportePausas} from "../../server/fichaje/transporte_pausas_candidato_v1001.mjs";
import {crearCierreCandidato} from "../../server/fichaje/cierre_transaccional_candidato_v1001.mjs";
const {Client}=pg;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fecha="2026-12-04",t=h=>fecha+"T"+h+".000Z",ahora=t("18:00:00");
const claims={sub:id(71),session_id:id(91),role:"authenticated",aud:"authenticated",iss:"https://vgjojudvojnhmnmmlhnz.supabase.co/auth/v1",is_anonymous:false,exp:4102444800};
const snapshot={config_dia_semana:"viernes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00:00",config_hora_salida:"17:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:12,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:8,config_precio_extra:15,config_precio_extra_nocturna:20,config_precio_extra_festiva:20,config_pais:"Fixture",config_comunidad:"Fixture",config_provincia:"Fixture",config_localidad:"Fixture",config_convenio:"Fixture"};
async function conn(url=process.env.ZX_TEST_DATABASE_URL){const c=new Client({connectionString:url});await c.connect();return c;}
const urlFixture=new URL(process.env.ZX_TEST_DATABASE_URL);
assert.equal(urlFixture.hostname,"127.0.0.1");
assert.equal(urlFixture.pathname,"/zx_ciclo_test");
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

// Cotejo de la copia local contra filas realmente confirmadas en PostgreSQL.
// Solo el contexto laboral y Auth son simulados; no se usa Supabase remoto.
const cuenta={entorno:"pruebas",empresa_id:"allcalor-pruebas",propietario:claims.sub,usuario_id:id(81),generacion:"1"};
const movimientos=[["entrada","07:00:00"],["inicio_descanso","09:00:00"],["fin_descanso","09:15:00"],["inicio_comida","13:00:00"],["fin_comida","14:00:00"],["salida","17:00:00"]];
let local=estadoInicial();
for(const [i,[tipo,h]] of movimientos.entries())local=registrar(local,{tipo,fecha:t(h),id:id(i+2),jornadaId:id(1),festivo:false});
const vinculaciones=local.jornadas.flatMap(j=>j.eventos.map(e=>({operacion_id:e.id,jornada_id:j.id,propietario:cuenta.propietario,usuario_id:cuenta.usuario_id,empresa_id:cuenta.empresa_id,tipo:e.tipo,fecha:e.fecha})));
const originalLocal=JSON.stringify({local,vinculaciones});
let online=false,envios=[],lecturas=0,perderLectura=false,fallarSiguienteLectura=false,s={...cuenta};
async function leerServidor(){
 lecturas++;
 if(fallarSiguienteLectura){fallarSiguienteLectura=false;throw Error("Lectura perdida tras COMMIT");}
 const rows=(await admin.query("SELECT id,operacion_id,fecha::text,es_festivo FROM public.jornadas WHERE usuario_id=$1 AND empresa_id=$2 ORDER BY fecha,entrada,id",[cuenta.usuario_id,cuenta.empresa_id])).rows;
 const jornadas=[];
 for(const j of rows){
  const ev=(await admin.query("SELECT operacion_id,tipo,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS fecha FROM public.fichajes WHERE jornada_id=$1 AND usuario_id=$2 AND empresa_id=$3 ORDER BY created_at,id",[j.id,cuenta.usuario_id,cuenta.empresa_id])).rows;
  jornadas.push({id:j.operacion_id,fecha:j.fecha,festivo:j.es_festivo,eventos:ev.map(e=>({id:e.operacion_id,tipo:e.tipo,fecha:e.fecha}))});
 }
 return {...cuenta,version:1,leida_en:ahora,cobertura_completa:true,otras_jornadas_abiertas:false,escritura_permitida:false,borrado_local_permitido:false,sincronizacion_dispositivo_verificada:false,jornadas};
}
const crear=()=>crearCoordinador({sesion:()=>s,leerLocal:async()=>({local,vinculaciones}),leerServidor,online:()=>online,ahora:()=>ahora,habilitar:true,enviar:async(ruta,body,identidad)=>{
 assert.deepEqual(identidad,s);envios.push({ruta,id:body.operacion_id});
 const fn={apertura:abrir,pausas:pausar,cierre:cerrar}[ruta];assert.ok(fn);
 // Perder la respuesta de COMMIT y la lectura posterior en la primera pausa.
 perdido=ruta==="pausas"&&body.operacion_id===id(3)&&perderLectura;
 try{const r=await call(fn,body);if(perdido){assert.equal(r.body.codigo,"ZX_CONFIRMACION_INCIERTA");fallarSiguienteLectura=true;perderLectura=false;throw Error("Conexión perdida");}assert.equal(r.status,200,JSON.stringify(r.body));return r;}
 finally{perdido=false;}
}});
try{
 assert.deepEqual(await contar(),{j:0,f:0,e:0});
 let coord=crear();
 assert.equal((await coord.sincronizar()).codigo,"ZX_SIN_CONEXION");assert.equal(lecturas,0);assert.equal(envios.length,0);
 online=true;assert.equal((await coord.sincronizar()).codigo,"ZX_MOVIMIENTO_COTEJADO");assert.deepEqual(await contar(),{j:1,f:1,e:0});
 perderLectura=true;assert.equal((await coord.sincronizar()).codigo,"ZX_CONFIRMACION_PENDIENTE");assert.deepEqual(await contar(),{j:1,f:2,e:0});
 // Nueva instancia, como tras cerrar y abrir la aplicación: se vuelve a leer antes de enviar.
 coord=crear();assert.equal((await coord.sincronizar()).codigo,"ZX_MOVIMIENTO_COTEJADO");assert.equal(envios.at(-1).id,id(4));
 for(let i=0;i<3;i++)assert.equal((await coord.sincronizar()).codigo,"ZX_MOVIMIENTO_COTEJADO");
 assert.equal((await coord.sincronizar()).codigo,"ZX_HISTORIAL_COINCIDE");
 assert.deepEqual(await contar(),{j:1,f:6,e:1});
 assert.deepEqual(envios.map(x=>x.id),movimientos.map((_,i)=>id(i+2)));
 assert.deepEqual(envios.map(x=>x.ruta),["apertura","pausas","pausas","pausas","pausas","cierre"]);
 const j=(await admin.query("SELECT estado,segundos_trabajados,segundos_descanso,segundos_comida,segundos_extra FROM public.jornadas")).rows[0];
 assert.deepEqual(j,{estado:"cerrada",segundos_trabajados:31500,segundos_descanso:900,segundos_comida:3600,segundos_extra:2700});
 assert.deepEqual((await admin.query("SELECT minutos,importe::float8 FROM public.horas_extra_pro")).rows[0],{minutos:45,importe:11.25});
 assert.equal(JSON.stringify({local,vinculaciones}),originalLocal);
 s=null;assert.equal((await coord.sincronizar()).codigo,"ZX_SESION_INVALIDA");assert.equal(envios.length,6);
 console.log("OK ciclo desde coordinador a PostgreSQL: seis fichajes, respuesta perdida, nueva instancia, cero duplicados, horas extra y copia local intacta");
}finally{await admin.end();}
