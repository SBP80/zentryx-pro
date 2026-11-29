// V1001 - Arranque independiente para importación local, solo Preview de Pruebas.
// No activa roles, no publica rutas ni contiene credenciales. Escritura opcional.
// Lectura y escritura disponen de conexiones separadas.
import {REF_PRUEBAS,crearAuthPruebas} from "./arranque_cloud.mjs";
import {crearIdentidadFichaje,crearLecturasIdentidad} from "../informes/identidad.mjs";
import {crearAutorizacionFichaje} from "./autorizar.mjs";
import {crearApiImportacionLocal} from "./api_importacion_local.mjs";
import {crearProveedorCondicionesImportacion} from "./condiciones_importacion.mjs";
import {crearRevisionImportacionLocal} from "./revisar_importacion_local.mjs";
import {crearServiciosImportacionLocal} from "./servicios_importacion_local.mjs";
import {Q_PROTECCION} from "./importar_local.mjs";
export const ZX_VERSION="1001";
const HOST="aws-1-eu-north-1.pooler.supabase.com",LECTOR="zx_fichaje_prueba",ESCRITOR="zx_fichaje_importacion_prueba";
export const Q_ROL_IMPORTACION="select current_user::text as rol,current_database() as base,\n rolcanlogin as login,not(rolsuper or rolcreaterole or rolcreatedb or rolbypassrls or rolreplication) as limitado,\n not has_schema_privilege(current_user,'public','CREATE') and not has_schema_privilege(current_user,'zx_fichaje_privado','CREATE') as sin_ddl,\n has_table_privilege(current_user,'zx_fichaje_privado.condiciones_importacion','SELECT')\n and not has_table_privilege(current_user,'zx_fichaje_privado.condiciones_importacion','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')\n and not has_any_column_privilege(current_user,'zx_fichaje_privado.condiciones_importacion','INSERT,UPDATE,REFERENCES')\n and (select relrowsecurity from pg_class where oid='zx_fichaje_privado.condiciones_importacion'::regclass)\n and not exists(select 1 from (values('anon'),('authenticated'),('service_role')) b(rol)\n where has_schema_privilege(b.rol,'zx_fichaje_privado','USAGE') or has_table_privilege(b.rol,'zx_fichaje_privado.condiciones_importacion','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(b.rol,'zx_fichaje_privado.condiciones_importacion','SELECT,INSERT,UPDATE,REFERENCES')) as historico_protegido,\n not exists(select 1 from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r'\n and (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES'))) as sin_escritura_publica\n from pg_roles where rolname=current_user";
const error=()=>Error("Configuración de importación de pruebas no válida");
export function configurarImportacionCloud(env={}){
 const revision=env.ZX_FICHAJE_IMPORTACION_REVISION,escritura=env.ZX_FICHAJE_IMPORTACION_ESCRITURA;
 if(![undefined,"0","1"].includes(revision)||![undefined,"0","1"].includes(escritura))throw error();
 if(revision!=="1"){if(escritura==="1")throw error();return null;}
 if(env.VERCEL_ENV!=="preview"||env.ZX_FICHAJE_PRUEBAS_REF!==REF_PRUEBAS||env.ZX_FICHAJE_DB_HOST!==HOST)throw error();
 const publica=env.ZX_FICHAJE_AUTH_PUBLICA;
 const password=p=>typeof p==="string"&&p.length>=32&&p.length<=256&&!/\s/.test(p);
 const lectura=env.ZX_FICHAJE_DB_LECTURA,escribir=escritura==="1",importacion=env.ZX_FICHAJE_DB_IMPORTACION;
 if(typeof publica!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publica)||!password(lectura)||escribir&&(!password(importacion)||importacion===lectura))throw error();
 const piloto={propietario:env.ZX_FICHAJE_PILOTO_AUTH_ID,usuario_id:env.ZX_FICHAJE_PILOTO_USUARIO_ID,empresa_id:env.ZX_FICHAJE_PILOTO_EMPRESA_ID,inicio:env.ZX_FICHAJE_PILOTO_INICIO};
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 if(!uuid.test(piloto.propietario||"")||!uuid.test(piloto.usuario_id||"")||typeof piloto.empresa_id!=="string"||!piloto.empresa_id.length||piloto.empresa_id.length>200||piloto.empresa_id.trim()!==piloto.empresa_id||piloto.empresa_id.includes("\0")||typeof piloto.inicio!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(piloto.inicio)||!Number.isFinite(Date.parse(piloto.inicio+"T12:00:00Z"))||new Date(piloto.inicio+"T12:00:00Z").toISOString().slice(0,10)!==piloto.inicio)throw error();
 const ca=env.ZX_FICHAJE_DB_CA;
 if(ca!==undefined&&(typeof ca!=="string"||!ca.includes("-----BEGIN CERTIFICATE-----")))throw error();
 const base={host:HOST,port:5432,database:"postgres",ssl:{rejectUnauthorized:true,...(ca?{ca}:{})},max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:8000,query_timeout:25000};
 const opciones=(rol,password)=>({...base,user:rol+"."+REF_PRUEBAS,password,application_name:"zx-importacion-pruebas-"+rol});
 return {escribir,piloto:Object.freeze(piloto),authUrl:"https://"+REF_PRUEBAS+".supabase.co",publica,pools:{lectura:opciones(LECTOR,lectura),...(escribir?{importacion:opciones(ESCRITOR,importacion)}:{})}};
}
export async function crearServidorImportacionCloud({env={},crearPool,fetchFn=globalThis.fetch,reloj=()=>new Date().toISOString()}={}){
 const cfg=configurarImportacionCloud(env);
 if(!cfg)return Object.freeze({atender:crearApiImportacionLocal(),cerrarPools:async()=>[]});
 if(typeof crearPool!=="function"||typeof reloj!=="function")throw error();
 const pools={};
 const cerrarPools=()=>Promise.allSettled(Object.values(pools).map(async p=>{if(typeof p?.end==="function")await p.end();}));
 try{
  for(const [k,opciones] of Object.entries(cfg.pools)){
   const pool=crearPool(opciones);pools[k]=pool;
   if(typeof pool?.query!=="function"||typeof pool?.connect!=="function"||typeof pool?.end!=="function")throw error();
   const rol=k==="lectura"?LECTOR:ESCRITOR,r=await pool.query(Q_ROL_IMPORTACION),x=r.rows?.[0];
   if(r.rows?.length!==1||x.rol!==rol||x.base!=="postgres"||x.login!==true||x.limitado!==true||x.sin_ddl!==true||x.historico_protegido!==true||(k==="lectura"&&x.sin_escritura_publica!==true))throw error();
   if(k==="importacion"){
    const g=await pool.query(Q_PROTECCION),v=g.rows?.[0];
    if(g.rows?.length!==1||v.rol!==rol||v.cerradas!==true||v.limitado!==true||v.operaciones_unicas!==true)throw error();
   }
  }
  const auth=crearAuthPruebas({authUrl:cfg.authUrl,publica:cfg.publica,fetchFn});
  const autenticar=crearIdentidadFichaje({issuer:cfg.authUrl+"/auth/v1",auth,...crearLecturasIdentidad(pools.lectura,{sesionesPrivadas:true}),autorizarFichaje:crearAutorizacionFichaje(pools.lectura)});
  let servicios;
  if(cfg.escribir)servicios=crearServiciosImportacionLocal({habilitado:true,refProyecto:REF_PRUEBAS,entorno:"pruebas",piloto:cfg.piloto,poolLectura:pools.lectura,poolImportacion:pools.importacion,autenticar,reloj});
  else{
   const condiciones=crearProveedorCondicionesImportacion({pool:pools.lectura,piloto:cfg.piloto,rolLectura:LECTOR,rolEscritura:ESCRITOR});
   servicios={revisar:crearRevisionImportacionLocal({habilitado:true,piloto:cfg.piloto,pool:pools.lectura,autenticar,leerCondiciones:condiciones.leerCondiciones,reloj})};
  }
  const atender=crearApiImportacionLocal({revisionActiva:true,importacionActiva:cfg.escribir,...servicios});
  return Object.freeze({atender,cerrarPools});
 }catch(_){await cerrarPools();throw error();}
}
