// Auth auténtico de Supabase local y permisos de PostgreSQL, sin datos reales.
// La única URL permitida es loopback. Las claves provienen del estado local de CI.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import pg from "pg";
import {crearIdentidadFichaje,crearLecturasIdentidad} from "../../server/informes/identidad.mjs";
import {crearAutorizacionFichaje} from "../../server/fichaje/autorizar.mjs";
import {crearLecturaCierreFichaje} from "../../server/fichaje/lectura_cierre.mjs";
import {conHttpLocal} from "./fichaje_http_local.mjs";
import {crearApiContinuacionFichaje} from "../../server/fichaje/api_continuacion.mjs";
import {crearTransporteContinuacionHttp} from "../../src/core/fichaje_continuacion_http.mjs";
import {entorno} from "./fichaje_offline_fixture.mjs";
import {verificarAuditoriaPermisos} from "./auditoria_permisos.mjs";
import {crearControladorFichajeOffline} from "../../src/core/fichaje_offline_controlador.mjs";
import {crearCierreContinuacionFichaje} from "../../server/fichaje/cerrar_continuacion.mjs";
import {crearInsercionContinuacionFichaje} from "../../server/fichaje/insertar_continuacion.mjs";
const estado=JSON.parse(await readFile(process.env.ZX_LOCAL_STATUS,"utf8"));
const API=estado.API_URL||estado.api?.url,DB=estado.DB_URL||estado.db?.url;
const anon=estado.ANON_KEY||estado.PUBLISHABLE_KEY||estado.api?.anon_key||estado.api?.publishable_key;
const admin=estado.SERVICE_ROLE_KEY||estado.SECRET_KEY||estado.api?.service_role_key||estado.api?.secret_key;
assert.ok(typeof API==="string"&&typeof DB==="string"&&typeof anon==="string"&&typeof admin==="string","Estado local de CI incompleto");
const api=new URL(API),db=new URL(DB);
assert.equal(api.origin,"http://127.0.0.1:54321");assert.equal(db.hostname,"127.0.0.1");assert.equal(db.port,"54322");assert.equal(db.pathname,"/postgres");
const {Client}=pg,propietario=new Client({connectionString:DB}),lector=new Client({connectionString:DB});
const issuer="https://zx-fichaje-prueba.invalid/auth/v1";
const u1="00000000-0000-4000-8000-000000000001",u2="00000000-0000-4000-8000-000000000002",u3="00000000-0000-4000-8000-000000000003";
const empresa="empresa-ficticia",otra="otra-ficticia",password="Ficticio-CI-2026!NoReal";
const metadata=(u,e,habilitado=true)=>({zentryx_usuario_id:u,zentryx_empresa_id:e,zentryx_fichaje_offline_habilitado:habilitado});
async function pedir(path,{method="GET",key=anon,jwt=null,body}={}){
 const headers={apikey:key};
 if(jwt)headers.Authorization="Bearer "+jwt;
 else if(key.split(".").length===3)headers.Authorization="Bearer "+key;
 if(body!==undefined)headers["Content-Type"]="application/json";
 const r=await fetch(api.origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 let data=null;try{data=await r.json();}catch(_){}
 return {ok:r.ok,status:r.status,data};
}
function bien(r,etapa){const c=r.data?.error_code||r.data?.code||"";assert.ok(r.ok,etapa+" HTTP "+r.status+(/^[a-z0-9_]+$/i.test(String(c))?" ["+c+"]":""));return r.data;}
async function alta(email,m){
 return bien(await pedir("/auth/v1/admin/users",{method:"POST",key:admin,body:{email,password,email_confirm:true,app_metadata:m}}),"alta local");
}
async function entrar(email){
 const r=bien(await pedir("/auth/v1/token?grant_type=password",{method:"POST",body:{email,password}}),"sesión local");
 assert.ok(typeof r.access_token==="string","Auth no emitió token");
 return r.access_token;
}
const portador=t=>"Bearer "+t;
try{
 await propietario.connect();await lector.connect();
 assert.equal((await propietario.query("select current_database() as db")).rows[0].db,"postgres");
 await propietario.query(await readFile(new URL("./fichaje_auth_fixture.sql",import.meta.url),"utf8"));
 // Reutilizar el candidato existente únicamente en Supabase desechable de CI.
 await propietario.query(await readFile(new URL("../../sql/pendientes/SQL_FICHAJE_ID_OPERACION_V1.sql",import.meta.url),"utf8"));
 await propietario.query(await readFile(new URL("../../sql/pruebas/SQL_FICHAJE_SESION_PRIVADA_V1.sql",import.meta.url),"utf8"));
 await verificarAuditoriaPermisos(propietario);
 const altaPublica=await pedir("/auth/v1/signup",{method:"POST",body:{email:"alta-no-permitida@example.invalid",password}});assert.equal(altaPublica.ok,false,"Alta pública debe permanecer desactivada");
 await lector.query("set role zx_fichaje_prueba");
 assert.equal((await lector.query("select current_user as rol")).rows[0].rol,"zx_fichaje_prueba");
 const alcance=await propietario.query("select has_schema_privilege('zx_fichaje_prueba','auth','USAGE') as esquema_auth,has_column_privilege('zx_fichaje_prueba','auth.sessions','id','SELECT') as sesiones,has_function_privilege('zx_fichaje_prueba','zx_fichaje_privado.sesion_vigente(uuid,uuid)','EXECUTE') as funcion");
 assert.deepEqual(alcance.rows[0],{esquema_auth:false,sesiones:false,funcion:true});
 const expuesto=await propietario.query("select bool_or(has_schema_privilege(r,'zx_fichaje_privado','USAGE') or has_function_privilege(r,'zx_fichaje_privado.sesion_vigente(uuid,uuid)','EXECUTE')) as expuesto from (values ('anon'),('authenticated'),('service_role'),('zx_fichaje_escritura_prueba'),('zx_fichaje_cierre_prueba')) t(r)");
 assert.equal(expuesto.rows[0].expuesto,false);
 const lecturas=crearLecturasIdentidad(lector,{sesionesPrivadas:true}),autorizarFichaje=crearAutorizacionFichaje(lector);
 const auth={async getUser(jwt){const r=await pedir("/auth/v1/user",{jwt});return {data:{user:r.ok?r.data:null},error:r.ok?null:new Error("Auth rechazó token")};}};
 const autenticar=crearIdentidadFichaje({issuer,auth,...lecturas,autorizarFichaje});
 const a=await alta("fichaje-a@example.invalid",metadata(u1,empresa)),b=await alta("fichaje-b@example.invalid",metadata(u2,empresa));
 await alta("fichaje-c@example.invalid",metadata(u3,otra));await alta("fichaje-sin@example.invalid",{});
 const ta=await entrar("fichaje-a@example.invalid"),tb=await entrar("fichaje-b@example.invalid"),tc=await entrar("fichaje-c@example.invalid"),ts=await entrar("fichaje-sin@example.invalid");
 // Diagnóstico limitado a resultados booleanos; no imprimir tokens ni claves.
 const ca=JSON.parse(Buffer.from(ta.split(".")[1],"base64url").toString("utf8"));
 const ua=bien(await pedir("/auth/v1/user",{jwt:ta}),"lectura Auth local");
 assert.equal(ca.iss,issuer,"El emisor efectivo debe coincidir con la configuración de CI");
 assert.equal(ca.sub,a.id,"Identidad de token");
 assert.equal(ca.role,"authenticated");assert.equal(ca.is_anonymous,false);
 assert.equal(ua.id,a.id);assert.equal(ua.is_anonymous,false);assert.equal(ua.role,"authenticated");
 assert.deepEqual(ua.app_metadata?.zentryx_fichaje_offline_habilitado,true);
 assert.equal(ca.app_metadata?.zentryx_fichaje_offline_habilitado,true);
 assert.equal(await lecturas.sesionVigente({id:ca.session_id,propietario:a.id}),true,"El rol lector debe poder comprobar la sesión real");
 assert.equal(await lecturas.sesionVigente({id:ca.session_id,propietario:b.id}),false);
 assert.equal(await lecturas.sesionVigente({id:"00000000-0000-4000-8000-000000000098",propietario:a.id}),false);
 const sinIdentidad=await lector.query("select zx_fichaje_privado.sesion_vigente($1::uuid,$2::uuid) as vigente",[ca.session_id,a.id]);assert.equal(sinIdentidad.rows[0].vigente,false);
 await assert.rejects(lector.query("select id from auth.sessions"),{code:"42501"});
 console.log("OK: comprobación privada de sesión, sin SELECT de Auth ni acceso desde navegador, propietario equivocado rechazado.");
 const trabajadorA=await lecturas.leerTrabajador({usuario_id:u1,empresa_id:empresa});
 assert.deepEqual(trabajadorA,{id:u1,empresa_id:empresa,activo:true,estado:"Activo"});
 assert.equal(await autorizarFichaje({identidad:{verificado:true,propietario:a.id,usuario_id:u1,empresa_id:empresa},trabajador:trabajadorA}),true,"Las tablas protegidas y el permiso explícito deben autorizar");
 assert.deepEqual(await autenticar(portador(ta)),{verificado:true,propietario:a.id,usuario_id:u1,empresa_id:empresa});
 assert.equal(await autenticar(portador(tb)),null);assert.equal((await autenticar(portador(tc))).empresa_id,otra);
 assert.equal(await autenticar(portador(ts)),null);
 assert.equal(await autenticar(JSON.stringify({usuario_id:u1,empresa_id:empresa})),null);
 console.log("OK: Auth real, identidad vinculada, permiso explícito y separación por empresa.");
 // Primera lectura de datos reales de PostgreSQL con Auth auténtico y datos ficticios.
 const leerCierre=crearLecturaCierreFichaje({pool:lector,autenticar});
 await propietario.query("alter table public.jornadas alter column id restart with 9007199254740993");
 await propietario.query("alter table public.fichajes alter column id restart with 9007199254740993");
 const jornadas=(await propietario.query("insert into public.jornadas(usuario_id,estado,fecha,entrada,segundos_objetivo) values ($1,'abierta','2026-11-28','2026-11-28T07:00:00.123456Z',25200),($2,'abierta','2026-11-28','2026-11-28T07:00:00Z',25200) returning id::text as id",[u1,u3])).rows;
 const ja=jornadas[0].id,jc=jornadas[1].id;
 const movimientos=(await propietario.query("insert into public.fichajes(usuario_id,jornada_id,tipo,created_at,operacion_id) values ($1,$2::bigint,'entrada','2026-11-28T07:00:00.123456Z',null),($1,$2::bigint,'inicio_descanso','2026-11-28T09:00:00Z',$5::uuid),($3,$4::bigint,'entrada','2026-11-28T07:00:00Z',null) returning id::text as id",[u1,ja,u3,jc,"00000000-0000-4000-8000-000000000099"])).rows;
 await propietario.query("insert into public.horas_extra_pro(usuario_id,jornada_id) values($1,$2)",[u1,ja]);
 await propietario.query("insert into public.agenda_eventos(usuario_id,origen_id,origen) values($1,$2,'fichaje_extra'),($1,$2,'otro_origen')",[u1,ja]);
 const lectura=await leerCierre(portador(ta),ja);
 assert.equal(lectura.completo,true);assert.equal(lectura.usuario_id,u1);assert.equal(lectura.empresa_id,empresa);
 assert.equal(lectura.jornada.id,"9007199254740993");assert.equal(lectura.jornada.operacion_id,null);
 assert.equal(lectura.fichajes.length,2);assert.equal(lectura.fichajes[0].id,movimientos[0].id);
 assert.equal(lectura.fichajes[0].jornada_id,ja);assert.equal(lectura.fichajes[0].operacion_id,null);
 assert.ok(lectura.fichajes[0].created_at.includes(".123456"));
 assert.equal(lectura.fichajes[1].operacion_id,"00000000-0000-4000-8000-000000000099");
 assert.equal(lectura.horasExtra.length,1);assert.equal(lectura.agenda.length,1);assert.equal(lectura.agenda[0].origen,"fichaje_extra");
 assert.deepEqual(await leerCierre(portador(ta),ja),lectura);
 assert.equal((await leerCierre(portador(tc),jc)).jornada.id,jc);
 for(const [jwt,id] of [[ta,jc],[tb,ja],[tc,ja],[ts,ja]])await assert.rejects(leerCierre(portador(jwt),id),{codigo:"ZX_ACCESO_DENEGADO"});
 await assert.rejects(leerCierre(portador(ta),9007199254740993),{codigo:"ZX_ID_INVALIDO"});
 await assert.rejects(leerCierre(JSON.stringify({usuario_id:u1,empresa_id:empresa}),ja),{codigo:"ZX_ACCESO_DENEGADO"});
 const ajeno=(await propietario.query("insert into public.fichajes(usuario_id,jornada_id,tipo,created_at) values($1,$2::bigint,'salida',now()) returning id::text as id",[u3,ja])).rows[0].id;
 await assert.rejects(leerCierre(portador(ta),ja),{codigo:"ZX_HISTORIAL_CONFLICTO"});
 await propietario.query("delete from public.fichajes where id=$1::bigint",[ajeno]);
 const duplicada=(await propietario.query("insert into public.agenda_eventos(usuario_id,origen_id,origen) values($1,$2,'fichaje_extra') returning id",[u1,ja])).rows[0].id;
 await assert.rejects(leerCierre(portador(ta),ja),{codigo:"ZX_HISTORIAL_CONFLICTO"});
 await propietario.query("delete from public.agenda_eventos where id=$1::uuid",[duplicada]);
 await assert.rejects(lector.query("update public.jornadas set estado='cerrada' where id=$1::bigint",[ja]),{code:"42501"});
 assert.deepEqual(await leerCierre(portador(ta),ja),lectura);
 console.log("OK: lectura real de cierre, identidad y empresa comprobadas, bigint y microsegundos exactos, vínculos ajenos y duplicados rechazados, rol sin escritura.");
 // La escritura es una operación aislada y usa un rol distinto del lector.
 const poolEscritura={async connect(){
  const c=new Client({connectionString:DB});await c.connect();
  try{await c.query("set role zx_fichaje_escritura_prueba");return {query:(...args)=>c.query(...args),release:()=>c.end()};}catch(e){await c.end();throw e;}
 }};
 const insertar=crearInsercionContinuacionFichaje({pool:poolEscritura,autenticar});
 await propietario.query("update public.jornadas set usuario='ficticio',nombre='Prueba' where id=$1::bigint",[ja]);
 const original=await leerCierre(portador(ta),ja);
 const op=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
 const movimiento=(tipo,n,h)=>({operacion_id:op(n),jornada_id:ja,usuario_id:u1,tipo,created_at:"2026-11-28T"+h+"Z",usuario:"ficticio",nombre:"Prueba",lat:null,lng:null,direccion:null,dispositivo:"Prueba",vehiculo_id:null,vehiculo_matricula:null,km_vehiculo:null});
 const solicitud=(esperado,fichaje)=>({identidad:{usuario_id:u1,empresa_id:empresa},jornada_id:ja,esperado,fichaje});
 const p=solicitud(original,movimiento("fin_descanso",101,"09:15:00"));
 await assert.rejects(insertar(portador(tb),p),{codigo:"ZX_ACCESO_DENEGADO"});
 await assert.rejects(insertar(portador(tc),p),{codigo:"ZX_ACCESO_DENEGADO"});
 await assert.rejects(insertar(portador(ta),{...p,identidad:{usuario_id:u3,empresa_id:otra}}),{codigo:"ZX_ACCESO_DENEGADO"});
 await assert.rejects(insertar(portador(ta),solicitud(original,movimiento("entrada",102,"09:15:00"))),{codigo:"ZX_FICHAJE_INVALIDO"});
 await assert.rejects(insertar(portador(ta),solicitud(original,movimiento("inicio_comida",103,"09:15:00"))),{codigo:"ZX_TRANSICION_INVALIDA"});
 await assert.rejects(insertar(portador(ta),solicitud(original,movimiento("fin_descanso",104,"08:59:59.999999"))),{codigo:"ZX_CONFLICTO_REMOTO"});
 const alterada=JSON.parse(JSON.stringify(original));alterada.fichajes[1].created_at="2026-11-28T09:00:01Z";
 await assert.rejects(insertar(portador(ta),solicitud(alterada,p.fichaje)),{codigo:"ZX_CONFLICTO_REMOTO"});
 assert.deepEqual(await leerCierre(portador(ta),ja),original);
 // Simular retirada de autorización después de INSERT y antes de COMMIT.
 let autenticas=0;
 const revocada=crearInsercionContinuacionFichaje({pool:poolEscritura,autenticar:async c=>++autenticas===1?autenticar(c):null});
 await assert.rejects(revocada(portador(ta),p),{codigo:"ZX_ACCESO_DENEGADO"});
 assert.deepEqual(await leerCierre(portador(ta),ja),original);
 assert.deepEqual(await insertar(portador(ta),p),{ok:true});
 const despues=await leerCierre(portador(ta),ja);
 assert.equal(despues.fichajes.length,3);assert.equal(despues.fichajes[2].operacion_id,op(101));
 assert.equal(despues.fichajes[2].tipo,"fin_descanso");assert.deepEqual(despues.fichajes.slice(0,2),original.fichajes);
 await assert.rejects(insertar(portador(ta),p),{codigo:"ZX_CONFLICTO_REMOTO"});
 assert.deepEqual(await leerCierre(portador(ta),ja),despues);
 // Dos teléfonos intentan la misma transición con UUID diferentes e historial idéntico.
 const resultados=await Promise.allSettled([insertar(portador(ta),solicitud(despues,movimiento("inicio_comida",105,"13:00:00"))),insertar(portador(ta),solicitud(despues,movimiento("inicio_comida",106,"13:00:00")))]);
 assert.equal(resultados.filter(r=>r.status==="fulfilled").length,1);
 assert.equal(resultados.find(r=>r.status==="rejected").reason.codigo,"ZX_CONFLICTO_REMOTO");
 const final=await leerCierre(portador(ta),ja);assert.equal(final.fichajes.length,4);assert.equal(final.fichajes.filter(x=>x.tipo==="inicio_comida").length,1);
 const pruebaRol=await poolEscritura.connect();
 try{
  await assert.rejects(pruebaRol.query("delete from public.fichajes"),{code:"42501"});
  await assert.rejects(pruebaRol.query("update public.jornadas set estado='cerrada'"),{code:"42501"});
  await assert.rejects(pruebaRol.query("select id from auth.sessions"),{code:"42501"});
 }finally{await pruebaRol.release();}
 console.log("OK: continuación real autorizada, comparación completa, rollback al retirar permiso, UUID sin duplicar, dos teléfonos concurrentes y rol limitado a insertar.");


 // Cierre real: eliminar exclusivamente las filas ficticias de la prueba de lectura.
 await propietario.query("delete from public.horas_extra_pro where jornada_id=$1",[ja]);
 await propietario.query("delete from public.agenda_eventos where origen_id=$1",[ja]);
 await propietario.query("update public.jornadas set config_precio_extra=20,es_festivo=false where id=$1::bigint",[ja]);
 const poolCierre={async connect(){
  const c=new Client({connectionString:DB});await c.connect();
  try{await c.query("set role zx_fichaje_cierre_prueba");return {query:(...args)=>c.query(...args),release:()=>c.end()};}catch(e){await c.end();throw e;}
 }};
 const cerrar=crearCierreContinuacionFichaje({pool:poolCierre,autenticar,zonaHoraria:"Europe/Madrid"});
 const antesSalida=await leerCierre(portador(ta),ja);
 await assert.rejects(cerrar(portador(ta),{identidad:{usuario_id:u1,empresa_id:empresa},jornada_id:ja,esperado:antesSalida,resumen:{},horasExtra:{},agenda:null}),{codigo:"ZX_JORNADA_ABIERTA"});
 await insertar(portador(ta),solicitud(antesSalida,movimiento("fin_comida",107,"14:00:00")));
 await insertar(portador(ta),solicitud(await leerCierre(portador(ta),ja),movimiento("salida",108,"16:15:00")));
 const previa=await leerCierre(portador(ta),ja);
 assert.equal(previa.fichajes.length,6);
 // Valores independientes del cálculo compartido: el primer tramo pierde un segundo
 // por la entrada histórica .123456, de acuerdo con el redondeo por tramo.
 const resumen={salida:"2026-11-28T16:15:00Z",estado:"cerrada",segundos_trabajados:28799,segundos_descanso:900,segundos_comida:3600,segundos_objetivo:25200,segundos_extra:3599,segundos_faltantes:0,minutos_trabajados:479,minutos_descanso:15,minutos_comida:60,minutos_objetivo:420,minutos_extra:59,minutos_faltantes:0,horas_extra:59,vehiculo_id:null,vehiculo_matricula:null,km_entrada:null,km_salida:null};
 const horasExtra={accion:"crear",datos:{minutos:59,horas_decimal:0.9833,precio_hora:20,importe:19.67,tipo:"normal",observacion:"",usuario_id:u1,usuario:"ficticio",nombre:"Prueba",jornada_id:ja,fecha:"2026-11-28",estado:"pendiente"}};
 const agenda={tipo:"horas_extra",titulo:"Trabajo extraordinario - Prueba",descripcion:"Jornada cerrada con 59 minutos de horas extra.",fecha_inicio:"2026-11-28",fecha_fin:"2026-11-28",hora_inicio:"08:00:00",hora_fin:"17:15:00",origen:"fichaje_extra",origen_id:ja,usuario_id:u1,usuario:"ficticio",estado:"activo"};
 const peticion={identidad:{usuario_id:u1,empresa_id:empresa},jornada_id:ja,esperado:previa,resumen,horasExtra,agenda};
 await assert.rejects(cerrar(portador(tc),peticion),{codigo:"ZX_ACCESO_DENEGADO"});
 await assert.rejects(cerrar(portador(ta),{...peticion,resumen:{...resumen,segundos_extra:999}}),{codigo:"ZX_CONFLICTO_REMOTO"});
 await assert.rejects(cerrar(portador(ta),{...peticion,horasExtra:{...horasExtra,datos:{...horasExtra.datos,importe:999}}}),{codigo:"ZX_CONFLICTO_REMOTO"});
 await assert.rejects(cerrar(portador(ta),{...peticion,agenda:{...agenda,hora_fin:"20:00:00"}}),{codigo:"ZX_CONFLICTO_REMOTO"});
 assert.deepEqual(await leerCierre(portador(ta),ja),previa);
 // Forzar fallo en la última escritura y comprobar que las anteriores se revierten.
 await propietario.query("alter table public.agenda_eventos add constraint zx_fallo_cierre_prueba check(titulo is distinct from 'Trabajo extraordinario - Prueba')");
 await assert.rejects(cerrar(portador(ta),peticion),{code:"23514"});
 assert.deepEqual(await leerCierre(portador(ta),ja),previa);
 await propietario.query("alter table public.agenda_eventos drop constraint zx_fallo_cierre_prueba");
 let autorizacionesCierre=0;
 const cierreRevocado=crearCierreContinuacionFichaje({pool:poolCierre,autenticar:async c=>++autorizacionesCierre===1?autenticar(c):null,zonaHoraria:"Europe/Madrid"});
 await assert.rejects(cierreRevocado(portador(ta),peticion),{codigo:"ZX_ACCESO_DENEGADO"});
 assert.deepEqual(await leerCierre(portador(ta),ja),previa);
 assert.deepEqual(await cerrar(portador(ta),peticion),{ok:true});
 const cerrada=await leerCierre(portador(ta),ja);
 assert.equal(cerrada.jornada.estado,"cerrada");assert.equal(cerrada.jornada.segundos_trabajados,28799);
 assert.deepEqual(cerrada.fichajes,previa.fichajes);assert.equal(cerrada.horasExtra.length,1);assert.equal(cerrada.horasExtra[0].importe,19.67);assert.equal(cerrada.agenda.length,1);assert.equal(cerrada.agenda[0].hora_fin,"17:15:00");
 await assert.rejects(cerrar(portador(ta),peticion),{codigo:"ZX_CONFLICTO_REMOTO"});
 assert.deepEqual(await leerCierre(portador(ta),ja),cerrada);
 const rolCierre=await poolCierre.connect();
 try{
  await assert.rejects(rolCierre.query("update public.fichajes set tipo='salida'"),{code:"42501"});
  await assert.rejects(rolCierre.query("update public.jornadas set config_precio_extra=999"),{code:"42501"});
  await assert.rejects(rolCierre.query("update public.usuarios set activo=false"),{code:"42501"});
 }finally{await rolCierre.release();}
 console.log("OK: cierre real con cálculo propio, rollback de jornada y horas extra si falla Agenda, permiso retirado, reintento sin duplicados y rol limitado.");
 // Jornada pagada previa: no retirar ni modificar un registro pagado incluso sin extras nuevas.
 await propietario.query("update public.jornadas set segundos_objetivo=28800,config_precio_extra=20,es_festivo=false where id=$1::bigint",[jc]);
 await propietario.query("insert into public.fichajes(usuario_id,jornada_id,tipo,created_at) values($1,$2::bigint,'salida','2026-11-28T15:00:00Z')",[u3,jc]);
 await propietario.query("insert into public.horas_extra_pro(usuario_id,jornada_id,estado,importe) values($1,$2,'pagada',77)",[u3,jc]);
 const pagada=await leerCierre(portador(tc),jc);
 const resumenPagada={...resumen,salida:"2026-11-28T15:00:00Z",segundos_trabajados:28800,segundos_descanso:0,segundos_comida:0,segundos_objetivo:28800,segundos_extra:0,minutos_trabajados:480,minutos_descanso:0,minutos_comida:0,minutos_objetivo:480,minutos_extra:0,horas_extra:0};
 assert.deepEqual(await cerrar(portador(tc),{identidad:{usuario_id:u3,empresa_id:otra},jornada_id:jc,esperado:pagada,resumen:resumenPagada,horasExtra:{accion:"conservar"},agenda:null}),{ok:true});
 assert.deepEqual((await leerCierre(portador(tc),jc)).horasExtra,pagada.horasExtra);
 console.log("OK: el cierre conserva intacto el registro pagado.");
 // Recorrido de extremo a extremo con el controlador offline real, cola persistente
 // de pruebas y los tres servicios reales contra Auth y PostgreSQL desechables.
 const jid=(await propietario.query("insert into public.jornadas(usuario_id,estado,fecha,entrada,segundos_objetivo,usuario,nombre,config_precio_extra,es_festivo) values($1,'abierta','2026-11-27','2026-11-27T07:00:00Z',25200,'ficticio','Prueba',18,false) returning id::text as id",[u1])).rows[0].id;
 await propietario.query("insert into public.fichajes(usuario_id,jornada_id,tipo,created_at) values($1,$2::bigint,'entrada','2026-11-27T07:00:00Z'),($1,$2::bigint,'inicio_descanso','2026-11-27T09:00:00Z')",[u1,jid]);
 const baseReal={...await leerCierre(portador(ta),jid),comprobado_en:"2026-11-27T09:00:00Z",valido_hasta:"2026-11-27T22:00:00Z"};
 const red={online:false,perderMovimiento:true,perderCierre:true,insertados:0,cierres:0},almacen=new Map(),contador={n:200};
 let hora="2026-11-27T09:15:00Z";
 await conHttpLocal(crearApiContinuacionFichaje({leer:leerCierre,insertar,cerrar}),async fetchFn=>{
 const http=crearTransporteContinuacionHttp({obtenerToken:()=>ta,fetchFn});
 const ajenoHttp=crearTransporteContinuacionHttp({obtenerToken:()=>tc,fetchFn});
 await assert.rejects(ajenoHttp.leerContinuacion(jid),{codigo:"ZX_ACCESO_DENEGADO"});
 const lecturaReal=async(id,u)=>{
  assert.equal(red.online,true);assert.equal(u,u1);return http.leerContinuacion(id);
 };
 const transporteReal={
  leerContinuacion:lecturaReal,leerCierreContinuacion:lecturaReal,
  async insertarSiCoincide(p){
   assert.equal(red.online,true);await http.insertarSiCoincide(p);red.insertados++;
   if(red.perderMovimiento){red.perderMovimiento=false;red.online=false;throw Error("Respuesta de movimiento perdida");}
  },
  async aplicarCierreContinuacion(p){
   assert.equal(red.online,true);await http.aplicarCierreContinuacion(p);red.cierres++;
   if(red.perderCierre){red.perderCierre=false;red.online=false;throw Error("Respuesta de cierre perdida");}
  }
 };
 function abrirControlador(){
  const e=entorno(almacen,contador);
  e.estado.sesion={...e.estado.sesion,id:u1,empresa_id:empresa};
  const ctrl=crearControladorFichajeOffline({backend:e.b,leerSesion:()=>e.estado.sesion,validarSesion:()=>e.estado.valida,puedeFichar:()=>e.estado.permiso,leerContexto:()=>({base:baseReal}),ahora:()=>hora,generarId:()=>op(++contador.n),hayConexion:()=>red.online,transporte:transporteReal,zonaHoraria:"Europe/Madrid"});
  return {e,ctrl};
 }
 let dispositivo=abrirControlador();
 assert.deepEqual(dispositivo.ctrl.consultar().acciones,["fin_descanso"]);
 for(const [tipo,h] of [["fin_descanso","09:15:00"],["inicio_comida","13:00:00"],["fin_comida","14:00:00"],["salida","16:15:00"]]){
  hora="2026-11-27T"+h+"Z";
  assert.equal(dispositivo.ctrl.registrar({tipo,dispositivo:"Prueba E2E"}).guardado,true);
 }
 assert.equal(dispositivo.ctrl.consultar().pendientes,4);
 assert.equal((await leerCierre(portador(ta),jid)).fichajes.length,2);
 // Recrear el controlador con el mismo almacenamiento, como al reabrir la app.
 dispositivo=abrirControlador();assert.equal(dispositivo.ctrl.consultar().pendientes,4);
 red.online=true;
 await assert.rejects(dispositivo.ctrl.sincronizar(),/Respuesta de movimiento perdida/);
 assert.equal(dispositivo.ctrl.consultar().pendientes,4);
 assert.equal((await leerCierre(portador(ta),jid)).fichajes.length,3);
 dispositivo=abrirControlador();red.online=true;
 await assert.rejects(dispositivo.ctrl.sincronizar(),/Respuesta de cierre perdida/);
 assert.equal(dispositivo.ctrl.consultar().pendientes,4);
 const persistida=await leerCierre(portador(ta),jid);
 assert.equal(persistida.jornada.estado,"cerrada");assert.equal(persistida.fichajes.length,6);assert.equal(persistida.jornada.segundos_trabajados,28800);assert.equal(persistida.horasExtra.length,1);assert.equal(persistida.horasExtra[0].importe,18);assert.equal(persistida.agenda.length,1);assert.equal(red.insertados,4);assert.equal(red.cierres,1);
 dispositivo=abrirControlador();red.online=true;
 assert.deepEqual(await dispositivo.ctrl.sincronizar(),{ok:true,confirmados:4,jornada_id:jid,recuperado:true});
 assert.equal(dispositivo.ctrl.consultar().pendientes,0);
 assert.equal(red.insertados,4);assert.equal(red.cierres,1);
 assert.deepEqual(await leerCierre(portador(ta),jid),persistida);
 console.log("OK: recorrido completo por HTTP local, controlador offline y Auth/PG reales, reinicios, dos respuestas perdidas, cuatro pendientes confirmados, seis movimientos y una sola jornada/extra/agenda.");
 });
 // Alterar user_metadata no concede el permiso reservado al administrador.
 bien(await pedir("/auth/v1/user",{method:"PUT",jwt:ts,body:{data:metadata(u1,empresa)}}),"edición metadata local");
 assert.equal(await autenticar(portador(await entrar("fichaje-sin@example.invalid"))),null);
 // Las tablas protegidas no se pueden leer ni editar con las credenciales de navegador.
 for(const jwt of [null,ta,tb,tc]){
  for(const [path,method,body] of [["/rest/v1/usuarios?select=id","GET",undefined],["/rest/v1/usuarios?id=eq."+u1,"PATCH",{activo:true,rol:"Administrador"}],["/rest/v1/config_empresa?empresa_id=eq."+empresa,"PATCH",{modulos:{fichaje:true}}],["/rest/v1/jornadas","POST",{usuario_id:u1,estado:"abierta"}]]){
   const r=await pedir(path,{method,jwt,body});assert.ok(!r.ok,"Acceso directo de navegador inesperado: "+method+" HTTP "+r.status);
  }
 }
 console.log("OK: datos y permisos protegidos frente al acceso directo de navegador.");
 await propietario.query("update public.config_empresa set modulos='{\"fichaje\":false}' where empresa_id=$1",[empresa]);
 assert.equal(await autenticar(portador(ta)),null);assert.ok(await autenticar(portador(tc)));
 await propietario.query("update public.config_empresa set modulos='{\"fichaje\":true}' where empresa_id=$1",[empresa]);
 await propietario.query("update public.usuarios set activo=false where id=$1::uuid",[u1]);assert.equal(await autenticar(portador(ta)),null);
 await propietario.query("update public.usuarios set activo=true where id=$1::uuid",[u1]);
 await propietario.query("grant update (activo) on public.usuarios to anon");
 assert.equal(await autenticar(portador(ta)),null);await propietario.query("revoke update (activo) on public.usuarios from anon");
 assert.ok(await autenticar(portador(ta)));
 console.log("OK: módulo desactivado, trabajador inactivo y permiso de columna inseguro detienen autorización.");
 bien(await pedir("/auth/v1/admin/users/"+a.id,{method:"PUT",key:admin,body:{app_metadata:metadata(u1,empresa,false)}}),"retirar autorización local");
 assert.equal(await autenticar(portador(ta)),null);
 const claims=JSON.parse(Buffer.from(tc.split(".")[1],"base64url").toString("utf8"));
 assert.equal(claims.iss,issuer);bien(await pedir("/auth/v1/logout?scope=global",{method:"POST",jwt:tc}),"revocar sesión local");
 assert.equal(await lecturas.sesionVigente({id:claims.session_id,propietario:claims.sub}),false);
 assert.equal(await autenticar(portador(tc)),null);
 await assert.rejects(leerCierre(portador(tc),jc),{codigo:"ZX_ACCESO_DENEGADO"});
 console.log("OK: autorización administrativa retirada y sesión real revocada.");
 // El rol lector no puede editar datos ni disponer de claves de Auth.
 await assert.rejects(lector.query("update public.usuarios set activo=false"),{code:"42501"});
 await assert.rejects(lector.query("select encrypted_password from auth.users"),{code:"42501"});
 console.log("OK: rol de servidor limitado a lecturas imprescindibles.");
}finally{await lector.end();await propietario.end();}
