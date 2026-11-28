// V1001 - Resolver de documentos personales sobre las tablas existentes.
// Solo servidor; no asigna empresas ni cambia permisos. No desplegar antes de cerrar
// acceso directo a tablas y Storage, y verificar la identidad del servidor.
import {crearNormalizadorArchivos} from "../../src/core/referencia_archivo.mjs";
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const esUUID=v=>typeof v==="string"&&UUID.test(v);
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const TIPO="usuario_documento",BUCKET="zentryx-usuarios-docs";
export function crearResolverDocumentosUsuario({pool,origenStorage}={}){
 if(typeof pool?.query!=="function")throw Error("Lecturas de documentos sin configurar");
 const normalizador=crearNormalizadorArchivos({origen:origenStorage});
 return async function resolver({identidad:i,tipo,id}={}){
  if(tipo!==TIPO||!esUUID(id)||i?.verificado!==true||!esUUID(i.usuario_id)||!esUUID(i.propietario)||!texto(i.empresa_id))return null;
  // No confiar en permisos almacenados en tablas que el navegador todavía puede alterar.
  const p=await pool.query(`
   select count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (
    has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
   )),false) as cerradas
   from (values ('usuarios'),('usuarios_documentos'),('config_empresa')) t(nombre)
   join pg_namespace n on n.nspname='public'
   join pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
   cross join (values ('anon'),('authenticated')) r(rol)
  `);
  if(p.rows?.[0]?.total!==6||p.rows[0].cerradas!==true)return null;
  const r=await pool.query(`
   select d.id::text as id,d.usuario_id::text as titular_id,t.empresa_id,d.url,
    md5(jsonb_build_array(d.id,d.usuario_id,d.url,d.eliminado,d.updated_at,
      t.empresa_id,t.updated_at,a.rol,a.permisos,a.updated_at,c.modulos,c.updated_at)::text) as revision
   from public.usuarios_documentos d
   join public.usuarios t on t.id=d.usuario_id
   join public.usuarios a on a.id=$1::uuid and a.empresa_id=$2
   join public.config_empresa c on c.empresa_id=a.empresa_id
   where d.id=$3::uuid and coalesce(d.eliminado,false)=false
     and t.empresa_id=a.empresa_id and btrim(t.empresa_id)<>''
     and a.activo=true and lower(btrim(coalesce(a.estado,'')))='activo'
     and c.modulos->'usuarios'='true'::jsonb
     and (lower(btrim(coalesce(a.rol,'')))='administrador'
       or (t.id=a.id and lower(btrim(coalesce(a.rol,''))) not in ('','invitado')
         and a.permisos->'modulos'->'usuarios'='true'::jsonb))
   limit 2
  `,[i.usuario_id,i.empresa_id,id]);
  if(r.rows?.length!==1)return null;
  const d=r.rows[0];
  if(d.id!==id||d.empresa_id!==i.empresa_id||!esUUID(d.titular_id)||!texto(d.revision))return null;
  let ref;
  try{ref=normalizador.normalizar({url:d.url},{bucketEsperado:BUCKET});}catch(_){return null;}
  // El formato de subida de Usuarios actual comienza por el UUID del titular.
  // Los registros históricos que no coincidan se conservan para revisión.
  if(ref.path.split("/")[0]!==d.titular_id)return null;
  return {autorizado:true,id,tipo,empresa_id:d.empresa_id,revision:d.revision,registro:{path:ref.path,bucket:BUCKET}};
 };
}
