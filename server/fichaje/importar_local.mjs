// V1003 - Permitir lectura limitada a empresa_id y modulos en config_empresa.
// V1002 - Guardar todas las jornadas del día en una única transacción.
// V1001 - Candidato de importación atómica de UN día de ZX Fichaje local.
// Exclusivamente servidor. No ruta HTTP, no permisos, no instalación.
// Desactivado por defecto. Requiere un rol privado de inserción (sin UPDATE/DELETE),
// autenticación desde una conexión distinta y condiciones históricas verificadas
// dentro de la misma transacción. No acepta una identidad o tarifa del navegador.
import {planImportacionLocal} from "./plan_importacion_local.mjs";
import {prepararEscrituraDiaLocal} from "./preparar_escritura_local.mjs";
import {crearLecturaImportacionLocal} from "./leer_importacion_local.mjs";
import {instanteFichaje} from "../../src/core/fichaje_offline_estado.mjs";
export const ZX_VERSION="1003";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const objeto=v=>v&&typeof v==="object"&&!Array.isArray(v);
const exacto=(o,ks)=>objeto(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const identidadValida=i=>i?.verificado===true&&UUID.test(i.usuario_id||"")&&UUID.test(i.propietario||"")&&texto(i.empresa_id);
const igualIdentidad=(a,b)=>identidadValida(a)&&["usuario_id","empresa_id","propietario"].every(k=>a[k]===b[k]);
const id=v=>typeof v==="string"&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const error=c=>Object.assign(Error(c),{codigo:c});
const exigir=(v,c="ZX_CONFLICTO_REMOTO")=>{if(!v)throw error(c)};
const canon=x=>Array.isArray(x)?x.map(canon):objeto(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;
const igual=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
const fechas=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const tablas=["jornadas","fichajes","horas_extra_pro","agenda_eventos"];
export const Q_PROTECCION=`
with t as (
 select c.oid,c.relname,c.relrowsecurity from pg_catalog.pg_class c
 join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind='r'
 and c.relname in ('usuarios','config_empresa','jornadas','fichajes','horas_extra_pro','agenda_eventos')
), r as (
 select oid,rolname,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls from pg_catalog.pg_roles where rolname=current_user
)
select current_user::text as rol,
 (select count(*)=6 and coalesce(bool_and(relrowsecurity and
 not exists(select 1 from (values ('anon'),('authenticated')) b(rol)
 where has_table_privilege(b.rol,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 or has_any_column_privilege(b.rol,t.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
 and case when relname='config_empresa' then
 has_column_privilege(current_user,t.oid,'empresa_id','SELECT')
 and has_column_privilege(current_user,t.oid,'modulos','SELECT')
 else has_table_privilege(current_user,t.oid,'SELECT') end
 and not has_table_privilege(current_user,t.oid,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 and not has_any_column_privilege(current_user,t.oid,'UPDATE,REFERENCES')
 and case when relname in ('jornadas','fichajes','horas_extra_pro','agenda_eventos')
 then has_table_privilege(current_user,t.oid,'INSERT')
 else not has_any_column_privilege(current_user,t.oid,'INSERT') end
 and exists(select 1 from pg_catalog.pg_policy p,r where p.polrelid=t.oid and p.polpermissive
 and p.polcmd='r' and r.oid=any(p.polroles) and pg_get_expr(p.polqual,p.polrelid)='true')
 and not exists(select 1 from pg_catalog.pg_policy p where p.polrelid=t.oid and not p.polpermissive)
 ),false) from t) as cerradas,
 (select count(*)=1 and coalesce(bool_and(not(rolsuper or rolcreaterole or rolcreatedb or rolbypassrls)),false) from r) as limitado,
 (select count(distinct t.relname)=2 from t join pg_catalog.pg_attribute a on a.attrelid=t.oid and a.attname='operacion_id' and a.atttypid='uuid'::regtype
 join pg_catalog.pg_index i on i.indrelid=t.oid and i.indisunique and i.indisvalid and i.indisready and i.indimmediate
 and i.indpred is null and i.indexprs is null and i.indnkeyatts=1 and i.indkey[0]=a.attnum
 where t.relname in ('jornadas','fichajes')) as operaciones_unicas
`;
export const Q_TRABAJADOR=`select u.id::text as id,u.empresa_id,u.usuario,u.nombre
 from public.usuarios u join public.config_empresa c on c.empresa_id=u.empresa_id
 where u.id=$1::uuid and u.empresa_id=$2 and u.activo is true
 and lower(trim(u.estado))='activo' and c.modulos->'fichaje'='true'::jsonb limit 2`;
// Nombres de columnas provienen solo de la proyección fija del servidor.
function campos(tabla,datos){
 exigir(tablas.includes(tabla)&&objeto(datos)&&Object.keys(datos).length>0);
 const ks=Object.keys(datos);exigir(ks.every(k=>/^[a-z][a-z0-9_]*$/.test(k)&&k!=="id"));return ks;
}
export function consultaInsercion(tabla,datos){
 const ks=campos(tabla,datos);
 return {sql:"insert into public."+tabla+"("+ks.join(",")+") values("+ks.map((_,n)=>"$"+(n+1)).join(",")+") returning id::text as id",args:ks.map(k=>datos[k])};
}
async function insertar(c,tabla,datos){
 const q=consultaInsercion(tabla,datos),r=await c.query(q.sql,q.args);
 exigir(r.rowCount===1&&r.rows?.length===1&&(tabla==="jornadas"||tabla==="fichajes"?id(r.rows[0].id):UUID.test(r.rows[0].id||"")),"ZX_INSERCION_NO_CONFIRMADA");
 return r.rows[0].id;
}
// Comparar con el tipo real de cada columna (date, timestamptz, numeric...).
// El conjunto de claves es explícito; no se comparan datos de otras filas.
export function consultaComprobacion(tabla,datos){
 campos(tabla,datos);
 return "select exists(select 1 from public."+tabla+" x cross join lateral jsonb_populate_record(null::public."+tabla+",$2::jsonb) p where x.id=$1::"+(tabla==="jornadas"||tabla==="fichajes"?"bigint":"uuid")+" and not exists(select 1 from jsonb_object_keys($2::jsonb) k where to_jsonb(x)->k is distinct from to_jsonb(p)->k)) as coincide";
}
async function comprobar(c,tabla,identificador,datos){
 const r=await c.query(consultaComprobacion(tabla,datos),[identificador,JSON.stringify(datos)]);
 exigir(r.rows?.length===1&&r.rows[0].coincide===true,"ZX_INSERCION_NO_CONFIRMADA");
}
async function verificarVinculos(c,jid,filas,ids,{repetida=false}={}){
 const j={...filas.jornada};
 if(repetida){delete j.created_at;delete j.config_copiada_en;}
 await comprobar(c,"jornadas",jid,j);
 for(const [n,f] of filas.fichajes.entries())await comprobar(c,"fichajes",ids.fichajes[n],{...f,jornada_id:jid});
 const r=await c.query("select id::text as id from public.horas_extra_pro where jornada_id=$1 order by id",[jid]);
 exigir(Array.isArray(r.rows)&&r.rows.length===(filas.extra?1:0),"ZX_INSERCION_NO_CONFIRMADA");
 if(filas.extra){
  const h={...filas.extra,jornada_id:jid};if(repetida)delete h.estado;
  await comprobar(c,"horas_extra_pro",r.rows[0].id,h);
 }
 const a=await c.query("select id::text as id from public.agenda_eventos where origen='fichaje_extra' and origen_id=$1 order by id",[jid]);
 exigir(Array.isArray(a.rows)&&a.rows.length===(filas.agenda?1:0),"ZX_INSERCION_NO_CONFIRMADA");
 if(filas.agenda)await comprobar(c,"agenda_eventos",a.rows[0].id,{...filas.agenda,origen_id:jid});
}
export function crearImportacionLocal({habilitado=false,piloto,rolPrivado,pool,autenticar,leerHistorico,reloj=()=>new Date().toISOString()}={}){
 if(habilitado!==true)return async()=>{throw error("ZX_ACCESO_DENEGADO")};
 if(!exacto(piloto,["propietario","usuario_id","empresa_id","inicio"])||!UUID.test(piloto.propietario||"")||!UUID.test(piloto.usuario_id||"")||!texto(piloto.empresa_id)||!fechas(piloto.inicio)||
 !/^zx_fichaje_importacion_[a-z0-9_]{1,40}$/.test(rolPrivado||"")||typeof pool?.connect!=="function"||typeof autenticar!=="function"||typeof leerHistorico!=="function"||typeof reloj!=="function")throw Error("Importación sin configurar");
 instanteFichaje(piloto.inicio+"T12:00:00.000Z");
 const p=Object.freeze({...piloto});
 return async function importar(credencial,solicitud){
  const i=await autenticar(credencial);exigir(igualIdentidad(i,p),"ZX_ACCESO_DENEGADO");
  exigir(exacto(solicitud,["copias","fecha","esperado"])&&fechas(solicitud.fecha)&&solicitud.fecha>=p.inicio&&Array.isArray(solicitud.copias)&&solicitud.copias.length>0&&solicitud.copias.length<=30&&solicitud.copias.every(x=>typeof x==="string")&&solicitud.copias.reduce((n,x)=>n+x.length,0)<=8*1024*1024&&objeto(solicitud.esperado),"ZX_SOLICITUD_INVALIDA");
  instanteFichaje(solicitud.fecha+"T12:00:00.000Z");
  const original=Object.freeze({verificado:true,usuario_id:p.usuario_id,empresa_id:p.empresa_id,propietario:p.propietario});
  // Guardar una copia de la confirmación antes de cualquier operación asíncrona.
  const fecha=solicitud.fecha,copias=solicitud.copias.slice(),esperado=JSON.parse(JSON.stringify(solicitud.esperado));
  exigir(esperado.fecha===fecha&&esperado.accion==="preparar"&&esperado.motivos?.length===0&&Array.isArray(esperado.jornadas)&&esperado.jornadas.length>0&&esperado.jornadas.length<=32,"ZX_CONFIRMACION_INVALIDA");
  const c=await pool.connect();let transaccion=false,confirmando=false;
  try{
   await c.query("BEGIN ISOLATION LEVEL SERIALIZABLE");transaccion=true;
   await c.query("SET LOCAL lock_timeout='5s'");
   await c.query("SET LOCAL statement_timeout='15s'");
   // Bloqueo por trabajador, no por día. La apertura futura deberá compartirlo.
   await c.query("select pg_advisory_xact_lock(hashtextextended('zentryx:fichaje:usuario:'||$1::text,0))",[p.usuario_id]);
   const proteccion=await c.query(Q_PROTECCION),g=proteccion.rows?.[0];
   exigir(proteccion.rows?.length===1&&g.rol===rolPrivado&&g.cerradas===true&&g.limitado===true&&g.operaciones_unicas===true,"ZX_ACCESO_DENEGADO");
   const u=await c.query(Q_TRABAJADOR,[p.usuario_id,p.empresa_id]);
   exigir(u.rows?.length===1,"ZX_ACCESO_DENEGADO");
   const trabajador=u.rows[0],ahora=reloj();instanteFichaje(ahora);
   // Contrato interno: proveedor histórico usa esta misma conexión y no escribe.
   const h=await leerHistorico({conexion:c,identidad:original,fecha,ahora});
   exigir(h?.verificado===true&&h.fecha===fecha&&h.usuario_id===p.usuario_id&&h.empresa_id===p.empresa_id&&h.sinAusencias===true,"ZX_HISTORICO_NO_VERIFICADO");
   const condiciones=f=>f===fecha?{festivo:h.festivo,objetivoSeg:h.festivo?0:h.snapshot?.config_minutos_dia*60,precioCentimos:Math.round((h.festivo?h.snapshot?.config_precio_extra_festiva:h.snapshot?.config_precio_extra)*100)}:null;
   const leerDia=crearLecturaImportacionLocal({pool:c,autenticar:async()=>original,credencial});
   const plan=await planImportacionLocal(copias,{identidad:original,inicio:p.inicio,ahora,condiciones,leerDia});
   const d=plan.dias.find(x=>x.fecha===fecha);
   exigir(d&&["preparar","ya_registrada"].includes(d.accion)&&igual({...d,accion:"preparar"},esperado),"ZX_CONFIRMACION_CAMBIADA");
   const grupos=prepararEscrituraDiaLocal({dia:{...d,accion:"preparar"},identidad:original,trabajador,historico:h,ahora});
   const ops=grupos.flatMap(filas=>[filas.jornada.operacion_id,...filas.fichajes.map(f=>f.operacion_id)]);
   const recibos=[];
   const repetida=d.accion==="ya_registrada";
   const remota=repetida?await leerDia({identidad:original,fecha,operaciones:ops}):null;
   if(repetida)exigir(remota.completo===true&&!remota.colisionExterna&&remota.jornadas.length===grupos.length,"ZX_INSERCION_NO_CONFIRMADA");
   for(const filas of grupos){
    let jid,idsF;
    if(repetida){
     const coincidencias=remota.jornadas.filter(j=>j.operacion_id===filas.jornada.operacion_id);
     exigir(coincidencias.length===1,"ZX_INSERCION_NO_CONFIRMADA");
     jid=coincidencias[0].id;
     idsF=filas.fichajes.map(f=>remota.fichajes.find(x=>x.operacion_id===f.operacion_id&&x.jornada_id===jid)?.id);
     exigir(id(jid)&&idsF.every(id),"ZX_INSERCION_NO_CONFIRMADA");
    }else{
     jid=await insertar(c,"jornadas",filas.jornada);
     idsF=[];for(const f of filas.fichajes)idsF.push(await insertar(c,"fichajes",{...f,jornada_id:jid}));
     if(filas.extra)await insertar(c,"horas_extra_pro",{...filas.extra,jornada_id:jid});
     if(filas.agenda)await insertar(c,"agenda_eventos",{...filas.agenda,origen_id:jid});
    }
    await verificarVinculos(c,jid,filas,{fichajes:idsF},{repetida});
    recibos.push(Object.freeze({jornada_id:jid,operacion_id:filas.jornada.operacion_id}));
   }
   const despues=await planImportacionLocal(copias,{identidad:original,inicio:p.inicio,ahora,condiciones,leerDia});
   exigir(despues.dias.find(x=>x.fecha===fecha)?.accion==="ya_registrada","ZX_INSERCION_NO_CONFIRMADA");
   exigir(igualIdentidad(await autenticar(credencial),p),"ZX_ACCESO_DENEGADO");
   confirmando=true;await c.query("COMMIT");transaccion=false;confirmando=false;
   return Object.freeze({ok:true,fecha,...(recibos.length===1?{jornada_id:recibos[0].jornada_id}:{}),jornadas:Object.freeze(recibos),estado:repetida?"ya_registrada":"importada"});
  }catch(e){
   if(transaccion)try{await c.query("ROLLBACK");}catch(_){}
   if(["40001","23505","40P01","55P03"].includes(e?.code))throw error("ZX_CONFLICTO_REMOTO");
   if(confirmando)throw error("ZX_RESULTADO_INCIERTO");
   throw e;
  }finally{await c.release();}
 };
}
