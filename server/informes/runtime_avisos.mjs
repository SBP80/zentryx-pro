// Zentryx PRO - Conexión del programador de avisos V3. Piloto limitado a un destino.
// Solo servidor: usa las tablas ya previstas, sin crear otras ni escribir fichajes.
import {createHash} from "node:crypto";
import {crearProgramadorAvisos} from "./programador_avisos.mjs";
import {crearAlmacenAvisos} from "./avisos_archivo.mjs";
import {crearAlmacenDispositivos,validarEndpoint} from "./dispositivos.mjs";
import {crearFuentesLaboralesAvisos} from "./fuentes_laborales.mjs";
import {crearEmisorWebPush} from "./webpush.mjs";
import {evaluarAvisosDoble,intentoAviso} from "./avisos.mjs";

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validoId=v=>typeof v==="string"&&uuid.test(v);
const empresa=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const tipos=new Set(["entrada","inicio_comida","fin_comida","salida","normales","extras"]);
const valido=p=>p&&p.verificado===true&&validoId(p.propietario)&&validoId(p.usuario_id)&&empresa(p.empresa_id);
const mismo=(a,b)=>a?.propietario===b?.propietario&&a?.usuario_id===b?.usuario_id&&a?.empresa_id===b?.empresa_id;
const fechaValida=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
function avisoValido(a){
 return a&&validoId(a.usuario_id)&&empresa(a.empresa_id)&&fechaValida(a.fecha)&&tipos.has(a.tipo)&&intentoAviso(a)!==null;
}
// Autorización procedente de Auth, no de campos editables por el trabajador.
const cuentas=[
 "select a.id::text as propietario,u.id::text as usuario_id,u.empresa_id",
 "from auth.users a join public.usuarios u",
 "on u.id::text=a.raw_app_meta_data->>'zentryx_usuario_id'",
 "and u.empresa_id=a.raw_app_meta_data->>'zentryx_empresa_id'",
 "where a.role='authenticated' and a.is_anonymous=false and a.deleted_at is null",
 "and (a.banned_until is null or a.banned_until<=clock_timestamp())",
 "and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb",
 "and u.activo=true and lower(u.estado)='activo'"
].join(" ");
const suscripcionActiva="exists(select 1 from zx_avisos_privado.suscripciones s where s.propietario::text=c.propietario and s.usuario_id::text=c.usuario_id and s.empresa_id=c.empresa_id and s.activa and s.vence_en>clock_timestamp())";
const empresaActiva="exists(select 1 from zx_avisos_privado.preferencias p where p.empresa_id=c.empresa_id and p.habilitado)";
function principal(r){const p={verificado:true,propietario:r?.propietario,usuario_id:r?.usuario_id,empresa_id:r?.empresa_id};return valido(p)?Object.freeze(p):null;}
// Configuración del piloto exclusivamente del servidor, nunca del navegador.
function configurarPiloto(p){
 if(p==null)return null;
 if(!validoId(p.propietario)||!validoId(p.usuario_id)||!empresa(p.empresa_id)||typeof p.huella!=="string"||!/^[a-f0-9]{64}$/.test(p.huella))throw Error("Destino piloto no válido.");
 return Object.freeze({propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id,huella:p.huella});
}
const huellaEndpoint=endpoint=>createHash("sha256").update(endpoint,"utf8").digest("hex");
export function crearAutorizacionesAvisos(pool,{piloto=null}={}){
 const destino=configurarPiloto(piloto);
 const coincide=p=>!destino||mismo(p,destino);
 const consultaCuentas=cuentas+(destino?" and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb and a.email_confirmed_at is not null and lower(u.rol)='administrador'":"");
 const suscripcionPiloto=destino?" and exists(select 1 from zx_avisos_privado.suscripciones sp where sp.propietario::text=c.propietario and sp.usuario_id::text=c.usuario_id and sp.empresa_id=c.empresa_id and sp.activa and sp.vence_en>clock_timestamp() and encode(sha256(convert_to(sp.endpoint,'UTF8')),'hex')=$4)":"";

 if(typeof pool?.query!=="function")throw Error("Autorización de avisos sin configurar.");
 async function cuentaActual(usuario_id,empresa_id){
  if(!validoId(usuario_id)||!empresa(empresa_id)||(destino&&(usuario_id!==destino.usuario_id||empresa_id!==destino.empresa_id)))return null;
  const r=await pool.query("select * from ("+consultaCuentas+") c where c.usuario_id=$1 and c.empresa_id=$2 limit 2",[usuario_id,empresa_id]);
  const p=r.rows?.length===1?principal(r.rows[0]):null;
  return p&&coincide(p)?p:null;
 }
 async function autorizarTrabajador(p){
  if(!valido(p)||!coincide(p))return null;
  const actual=await cuentaActual(p.usuario_id,p.empresa_id);
  if(!actual||!mismo(p,actual))return null;
  const r=await pool.query("select exists(select 1 from (select $1::text as propietario,$2::text as usuario_id,$3::text as empresa_id) c where "+suscripcionActiva+" and "+empresaActiva+suscripcionPiloto+") as permitido",destino?[p.propietario,p.usuario_id,p.empresa_id,destino.huella]:[p.propietario,p.usuario_id,p.empresa_id]);
  return r.rows?.[0]?.permitido===true?actual:null;
 }
 async function autorizarAviso(a){
  if(!avisoValido(a))return null;
  const p=await cuentaActual(a.usuario_id,a.empresa_id);
  if(!p||!await autorizarTrabajador(p))return null;
  const r=await pool.query("select exists(select 1 from zx_avisos_privado.registro where empresa_id=$1 and usuario_id=$2 and fecha=$3::date and tipo=$4 and intento=$5::integer and estado='reservado') as reservado",[a.empresa_id,a.usuario_id,a.fecha,a.tipo,intentoAviso(a)]);
  return r.rows?.[0]?.reservado===true?p:null;
 }
 return Object.freeze({
  async listarTrabajadores({limite}){
   if(!Number.isInteger(limite)||limite<1||limite>501)throw Error("Límite de trabajadores no válido.");
   const r=await pool.query("select c.* from ("+consultaCuentas+") c where "+suscripcionActiva+" and "+empresaActiva+(destino?" and c.propietario=$2 and c.usuario_id=$3 and c.empresa_id=$4":"")+" order by c.empresa_id,c.usuario_id,c.propietario limit $1",destino?[limite,destino.propietario,destino.usuario_id,destino.empresa_id]:[limite]);
   if(!Array.isArray(r.rows))throw Error("Lectura incompleta de trabajadores.");
   return r.rows.map(principal).filter(p=>p&&coincide(p));
  },
  autorizarTrabajador,autorizarAviso,
  async autorizarDispositivo(p,a,s){
   if(!valido(p)||!coincide(p)||!avisoValido(a)||p.usuario_id!==a.usuario_id||p.empresa_id!==a.empresa_id)return false;
   try{const endpoint=validarEndpoint(s?.endpoint);if(destino&&huellaEndpoint(endpoint)!==destino.huella)return false;}catch(_){return false;}
   if(typeof s.keys?.p256dh!=="string"||typeof s.keys?.auth!=="string")return false;
   const actual=await autorizarAviso(a);
   if(!actual||!mismo(actual,p))return false;
   const r=await pool.query("select exists(select 1 from zx_avisos_privado.suscripciones where endpoint=$1 and propietario=$2::uuid and usuario_id=$3::uuid and empresa_id=$4 and p256dh=$5 and auth_secret=$6 and activa and vence_en>clock_timestamp()) as vigente",[s.endpoint,p.propietario,p.usuario_id,p.empresa_id,s.keys.p256dh,s.keys.auth]);
   return r.rows?.[0]?.vigente===true;
  }
 });
}
export function crearRuntimeAvisos({pool,webpush,clavePublica,clavePrivada,contacto,habilitado=false,piloto=null,reloj=Date.now,fetcher,maxTrabajadores=100,maxDuracionMs=45000}){
 const destino=configurarPiloto(piloto);
 if(habilitado===true&&!destino)throw Error("Destino piloto obligatorio.");
 const auth=crearAutorizacionesAvisos(pool,{piloto:destino}),almacen=crearAlmacenAvisos(pool),baseDispositivos=crearAlmacenDispositivos(pool),fuentes=crearFuentesLaboralesAvisos(pool,{reloj});
 const dispositivos=destino?{...baseDispositivos,async listarActivas(p){if(!mismo(p,destino))return [];return (await baseDispositivos.listarActivas(p)).filter(s=>huellaEndpoint(s.endpoint)===destino.huella);}}:baseDispositivos;
 const emisor=crearEmisorWebPush({webpush,clavePublica,clavePrivada,contacto,habilitado:habilitado===true,fetcher,dispositivos,autorizarAviso:auth.autorizarAviso,
  async autorizarDispositivo(p,a,s){
   if(!await auth.autorizarDispositivo(p,a,s))return false;
   const preferencias=await almacen.preferencias(p.empresa_id);
   if(preferencias?.habilitado!==true)return false;
   const datos=await fuentes.leerContexto(p,{ahora:new Date(reloj()).toISOString()});
   if(!datos||!mismo(datos,p)||datos.verificado!==true||datos.activo!==true)return false;
   const t=reloj(),leido=Date.parse(datos.leido_en);
   if(!Number.isFinite(leido)||leido>t||t-leido>30000)return false;
   if(datos.eventos.some(e=>!Number.isFinite(Date.parse(e.created_at))||Date.parse(e.created_at)>t))return false;
   const siguePendiente=evaluarAvisosDoble({...datos,ahora:new Date(t).toISOString(),preferencias,enviados:[]}).some(x=>x.clave===a.clave);
   return siguePendiente&&await auth.autorizarDispositivo(p,a,s);
  }
 });
 const programador=crearProgramadorAvisos({listarTrabajadores:auth.listarTrabajadores,autorizarTrabajador:auth.autorizarTrabajador,leerContexto:fuentes.leerContexto,almacen,emisor,habilitado:habilitado===true,reloj,maxTrabajadores,maxDuracionMs});
 return Object.freeze({ejecutar:programador.ejecutar});
}
