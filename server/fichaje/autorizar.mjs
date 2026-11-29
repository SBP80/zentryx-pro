// V1002 - Autorización de servidor de Fichaje. Candidato sin desplegar.
// Las tablas que determinan identidad, permisos y registros deben estar cerradas
// a acceso directo de los roles del navegador. Si falta esa protección, denegar.
// No concede privilegios, no crea cuentas y no modifica las tablas existentes.
export const ZX_VERSION="1002";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const texto=v=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=200;
const normalizar=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
export function crearAutorizacionFichaje(pool){
 if(typeof pool?.query!=="function")throw Error("Lecturas de autorización sin configurar.");
 return async function autorizarFichaje({identidad:i,trabajador}={}){
  if(i?.verificado!==true||!UUID.test(i.usuario_id||"")||!texto(i.empresa_id)||trabajador?.id!==i.usuario_id||trabajador?.empresa_id!==i.empresa_id)return false;
  const proteccion=await pool.query(`
   select count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (
    has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
   )),false) as cerradas
   from (values ('usuarios'),('config_empresa'),('jornadas'),('fichajes'),('horas_extra_pro'),('agenda_eventos')) t(nombre)
   join pg_namespace n on n.nspname='public'
   join pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
   cross join (values ('anon'),('authenticated')) r(rol)
  `);
  if(proteccion.rows?.[0]?.total!==12||proteccion.rows[0].cerradas!==true)return false;
  const r=await pool.query(`
   select u.rol,u.permisos,u.activo,u.estado,c.modulos
   from public.usuarios u join public.config_empresa c on c.empresa_id=u.empresa_id
   where u.id=$1::uuid and u.empresa_id=$2 limit 2
  `,[i.usuario_id,i.empresa_id]);
  if(r.rows?.length!==1)return false;
  const u=r.rows[0],rol=normalizar(u.rol);
  if(u.activo!==true||normalizar(u.estado)!=="activo"||u.modulos?.fichaje!==true)return false;
  // Para el acceso nuevo se exige habilitación expresa, incluso cuando la
  // interfaz antigua mostraba Fichaje por defecto a usuarios sin permisos.
  if(["administrador","desarrollador","developer"].includes(rol))return true;
  // Roles del editor de Usuarios y compatibilidad con el rol histórico Usuario.
  return ["usuario","gerente","supervisor","encargado","administrativo","comercial","tecnico","operario","oficina"].includes(rol)
    &&u.permisos?.modulos?.fichaje===true;
 };
}
