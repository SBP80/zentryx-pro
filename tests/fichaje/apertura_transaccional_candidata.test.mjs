// PostgreSQL efímero real; adaptador de condiciones y Auth ficticios.
import assert from "node:assert/strict";
import pg from "pg";
import {crearAperturaCandidata} from "../../server/fichaje/apertura_transaccional_candidato_v1001.mjs";
const {Client}=pg;
const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fecha="2026-12-04",ahora=fecha+"T07:00:01.000Z";
const body={jornada_id:id(1),operacion_id:id(2),fecha:fecha+"T07:00:00.000Z",confirmar_continuacion:false};
const snapshot={config_dia_semana:"viernes",config_minutos_dia:480,config_horas_semana:40,config_hora_entrada:"08:00:00",config_hora_salida:"17:00:00",config_margen_entrada:0,config_margen_salida:0,config_descanso_max:15,config_comida_max:60,config_jornada_max_horas:12,config_es_dia_laborable:true,config_vacaciones_anuales:22,config_asuntos_propios_horas:8,config_precio_extra:15,config_precio_extra_nocturna:20,config_precio_extra_festiva:20,config_pais:"Fixture",config_comunidad:"Fixture",config_provincia:"Fixture",config_localidad:"Fixture",config_convenio:"Fixture"};
const conn=async()=>{const c=new Client({connectionString:process.env.ZX_TEST_DATABASE_URL});await c.connect();return c;};
const admin=await conn();let modo="",rol="zx_fichaje_apertura_prueba",conexiones=0;
try{
 const conectar=async()=>{conexiones++;const c=await conn();await c.query(rol==="zx_fichaje_apertura_prueba"?"SET ROLE zx_fichaje_apertura_prueba":"SET ROLE authenticated");return {end:()=>c.end(),async query(q,args){const r=await c.query(q,args);if(modo==="fallo"&&q.startsWith("INSERT INTO public.fichajes"))throw Error("Fallo tras entrada");if(modo==="commit"&&q==="COMMIT")throw Error("Confirmacion perdida");return r;}};};
 const verificar=async t=>t==="invalid"?null:{sub:id(t==="b"?72:71),session_id:id(t==="b"?92:91),role:"authenticated",is_anonymous:false};
 const leerContexto=async(db,{identidad:p})=>{const r=await db.query("SELECT count(*)::int AS n FROM public.jornadas WHERE usuario_id=$1 AND empresa_id=$2 AND estado='abierta'",[p.usuario_id,p.empresa_id]);const own={usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha,leida_en:ahora};return {ahora,condiciones:{...own,verificado:true,calendario_verificado:true,ausencias_verificadas:modo!=="ausencia",sin_ausencias:true,horario_verificado:true,bloquear_fichaje:false,festivo:false,tipo_festivo:null,objetivo_seg:28800,snapshot},historial:{...own,verificado:true,cobertura_completa:true,jornadas_abiertas:r.rows[0].n,conflicto_operacion:false,cerradas:[]}};};
 const opts={verificar,conectar,leerContexto},fn=crearAperturaCandidata({...opts,habilitar:true});
 const call=(b=body,token="a")=>fn({body:b,token});
 const count=async()=>{const r=await admin.query("SELECT (SELECT count(*)::int FROM public.jornadas) AS j,(SELECT count(*)::int FROM public.fichajes) AS f");return r.rows[0];};
 assert.equal((await crearAperturaCandidata(opts)({body,token:"a"})).body.codigo,"ZX_APERTURA_DESACTIVADA");
 assert.equal((await call({...body,segundos_objetivo:0})).status,400);
 assert.equal((await call(body,"invalid")).status,401);assert.equal(conexiones,0);
 console.log("OK 1 desactivado, peticion estricta y sesion");
 rol="authenticated";assert.equal((await call()).body.codigo,"ZX_SERVIDOR_NO_VALIDO");rol="zx_fichaje_apertura_prueba";
 modo="ausencia";assert.equal((await call()).body.codigo,"ZX_CONDICIONES_NO_VERIFICADAS");modo="";
 assert.deepEqual(await count(),{j:0,f:0});console.log("OK 2 rol y condiciones laborales");
 modo="fallo";assert.equal((await call()).status,503);modo="";assert.deepEqual(await count(),{j:0,f:0});
 console.log("OK 3 rollback de jornada y entrada");
 const r=await call();assert.equal(r.body.codigo,"ZX_APERTURA_GUARDADA");assert.equal(r.body.objetivo_seg,28800);assert.deepEqual(await count(),{j:1,f:1});
 const d=(await admin.query("SELECT j.estado,j.segundos_objetivo,j.config_precio_extra::float8,j.operacion_id,f.operacion_id AS op,f.tipo,j.entrada=f.created_at AS hora FROM public.jornadas j JOIN public.fichajes f ON f.jornada_id=j.id")).rows[0];
 assert.deepEqual(d,{estado:"abierta",segundos_objetivo:28800,config_precio_extra:15,operacion_id:id(1),op:id(2),tipo:"entrada",hora:true});
 console.log("OK 4 commit atomico y condiciones guardadas");
 assert.equal((await call()).body.codigo,"ZX_HISTORIAL_NO_VERIFICADO");assert.deepEqual(await count(),{j:1,f:1});
 assert.equal((await call(body,"b")).body.codigo,"ZX_APERTURA_REQUIERE_COTEJO");
 console.log("OK 5 reintento y UUID de otra cuenta no duplican");
 modo="commit";const b={...body,jornada_id:id(11),operacion_id:id(12)};
 const u=await call(b,"b");modo="";assert.equal(u.body.codigo,"ZX_CONFIRMACION_INCIERTA");assert.equal(u.body.guardado,undefined);assert.deepEqual(await count(),{j:2,f:2});
 assert.equal((await call(b,"b")).body.codigo,"ZX_HISTORIAL_NO_VERIFICADO");assert.deepEqual(await count(),{j:2,f:2});
 console.log("OK 6 perdida de respuesta no duplica ni confirma sin evidencia");
}finally{await admin.end();}
