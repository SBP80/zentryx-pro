// V1001 - Perfil de sesión privada para Zentryx PRO. Candidato sin publicar.
// No cambia el login antiguo ni otorga permisos. No devuelve hashes, PIN, correo,
// datos laborales, documentos, sesiones ajenas ni metadatos de autenticación.
import {crearIdentidadAplicacion} from "../informes/identidad.mjs";
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const objeto=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
const rol=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
const MODULOS=Object.freeze(["inicio","fichaje","vehiculos","agenda","trabajos","clientes","usuarios","horas_extra","proyectos","configuracion","manual","desarrollador"]);
const ROLES=Object.freeze(["administrador","desarrollador","developer","dev","usuario","gerente","supervisor","encargado","administrativo","comercial","tecnico","operario","oficina"]);
export const Q_PRIVACIDAD=`
select count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (
 has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
)),false) as cerradas
from (values ('usuarios'),('config_empresa')) t(nombre)
join pg_catalog.pg_namespace n on n.nspname='public'
join pg_catalog.pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
cross join (values ('anon'),('authenticated')) r(rol)
`;
export const Q_PERFIL=`select u.id::text as id,u.empresa_id,u.usuario,u.nombre,u.rol,u.permisos,u.activo,u.estado,c.modulos
 from public.usuarios u join public.config_empresa c on c.empresa_id=u.empresa_id
 where u.id=$1::uuid and u.empresa_id=$2 limit 2`;
function perfil(i,u){
 if(i?.verificado!==true||!UUID.test(i.usuario_id||"")||!texto(i.empresa_id)||u?.id!==i.usuario_id||u.empresa_id!==i.empresa_id||
 u.activo!==true||rol(u.estado)!=="activo"||!texto(u.usuario)||!texto(u.nombre)||!objeto(u.modulos)||!ROLES.includes(rol(u.rol)))return null;
 const r=rol(u.rol),admin=r==="administrador",dev=["desarrollador","developer","dev"].includes(r);
 const permisos=objeto(u.permisos?.modulos)?u.permisos.modulos:{};
 const modulos={};
 for(const m of MODULOS){
  // Inicio solo requiere una sesión válida. Los demás exigen activo=true.
  // Almacén no forma parte del conjunto activo acordado. No se toca su código.
  modulos[m]=m==="inicio"?true:u.modulos[m]!==true?false:m==="configuracion"?admin:m==="desarrollador"?dev:admin||permisos[m]===true;
 }
 return Object.freeze({id:u.id,empresa_id:u.empresa_id,usuario:u.usuario,nombre:u.nombre,rol:r,modulos:Object.freeze(modulos)});
}
export function crearPerfilSesion({habilitado=false,pool,auth,issuer,sesionVigente,leerTrabajador,reloj}={}){
 if(habilitado!==true)return async()=>null;
 if(typeof pool?.query!=="function")throw Error("Perfil sin configurar.");
 const privado=async()=>{
  const r=await pool.query(Q_PRIVACIDAD);
  return r.rows?.length===1&&r.rows[0].total===4&&r.rows[0].cerradas===true;
 };
 const cargar=async i=>{
  const r=await pool.query(Q_PERFIL,[i.usuario_id,i.empresa_id]);
  return r.rows?.length===1?perfil(i,r.rows[0]):null;
 };
 const autenticar=crearIdentidadAplicacion({auth,issuer,sesionVigente,leerTrabajador,reloj,
  autorizarAplicacion:async({identidad})=>await privado()&&(await cargar(identidad))!==null});
 return async function leerPerfil(credencial){
  try{
   const i=await autenticar(credencial);if(!i)return null;
   const p=await cargar(i);if(!p)return null;
   const a=await autenticar(credencial);if(!a||["propietario","usuario_id","empresa_id"].some(k=>a[k]!==i[k]))return null;
   const q=await cargar(a);return q&&JSON.stringify(p)===JSON.stringify(q)?q:null;
  }catch(_){return null;}
 };
}
