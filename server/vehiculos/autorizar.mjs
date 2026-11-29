// V1001 - Autorización de Vehículos. Candidato de servidor sin publicar.
// No concede privilegios ni cambia sesiones, datos o permisos existentes.
// Control de acceso al módulo; la transacción aún debe verificar al responsable,
// receptor, empresa y operación. No autoriza por nombre de usuario ni sesión local.
export const ZX_VERSION="1001";
const SQL_PROTECCION="\nselect count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (\n has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')\n or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')\n)),false) as cerradas\nfrom (values ('usuarios'),('config_empresa'),('vehiculos'),('usos_vehiculos'),('transferencias_vehiculos')) t(nombre)\njoin pg_namespace n on n.nspname='public'\njoin pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'\ncross join (values ('anon'),('authenticated')) r(rol)\n";
const SQL_USUARIO="\nselect u.id::text as id,u.empresa_id,u.rol,u.permisos,u.activo,u.estado,c.modulos\nfrom public.usuarios u join public.config_empresa c on c.empresa_id=u.empresa_id\nwhere u.id=$1::uuid and u.empresa_id=$2 limit 2\n";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const esUUID=v=>typeof v==="string"&&UUID.test(v);
const normalizar=v=>typeof v==="string"?v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase():"";
const gestores=new Set(["administrador","desarrollador","developer","gerente","supervisor","encargado","administrativo","oficina"]);
const ordinarios=new Set(["usuario","operario"]);
function permitido(u,i){
 if(!u||u.id!==i.usuario_id||u.empresa_id!==i.empresa_id||u.activo!==true||normalizar(u.estado)!=="activo"||u.modulos?.vehiculos!==true)return false;
 const rol=normalizar(u.rol);
 if(["administrador","desarrollador","developer"].includes(rol))return true;
 return (gestores.has(rol)||ordinarios.has(rol))&&u.permisos?.modulos?.vehiculos===true;
}
export function crearAutorizacionVehiculos(pool){
 if(typeof pool?.query!=="function")throw Error("Autorización de vehículos sin configurar");
 // Esta función se invoca exclusivamente desde el verificador de identidad de servidor.
 // No aceptar una identidad enviada directamente por el navegador.
 return async function autorizarVehiculos({identidad:i,trabajador}={}){
  if(i?.verificado!==true||!esUUID(i.propietario)||!esUUID(i.usuario_id)||!texto(i.empresa_id)||trabajador?.id!==i.usuario_id||trabajador?.empresa_id!==i.empresa_id)return false;
  try{
   const p=await pool.query(SQL_PROTECCION);
   if(p.rows?.length!==1||p.rows[0].total!==10||p.rows[0].cerradas!==true)return false;
   const r=await pool.query(SQL_USUARIO,[i.usuario_id,i.empresa_id]);
   return r.rows?.length===1&&permitido(r.rows[0],i);
  }catch(_){return false;}
 };
}
