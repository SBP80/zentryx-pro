// Transporte privado de pausas V1001. Candidato sin endpoint desplegado.
// Usa una credencial exclusiva de servidor, nunca la de lectura/importación.
import {crearVerificador} from "./transporte_recuperacion_v1001.mjs";
export const ZX_VERSION="1001";
const rol="zx_fichaje_transporte_prueba";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uuidSesion=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const tipos=new Set(["inicio_descanso","fin_descanso","inicio_comida","fin_comida"]);
const rechazos=new Set(["ZX_MOVIMIENTO_INVALIDO","ZX_JORNADA_NO_DISPONIBLE","ZX_JORNADA_NO_VERIFICADA","ZX_HISTORIAL_INVALIDO","ZX_JORNADA_NO_ADMITIDA","ZX_CONFLICTO_OPERACION","ZX_TRANSICION_INVALIDA"]);
const respuesta=(status,codigo,data={})=>({status,body:{version:ZX_VERSION,codigo,...data}});
const valida=v=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")==="fecha,jornada_id,operacion_id,previo_id,tipo"&&[v.jornada_id,v.operacion_id,v.previo_id].every(x=>typeof x==="string"&&uuid.test(x))&&new Set([v.jornada_id,v.operacion_id,v.previo_id]).size===3&&tipos.has(v.tipo)&&typeof v.fecha==="string"&&iso.test(v.fecha)&&Number.isFinite(Date.parse(v.fecha))&&new Date(v.fecha).toISOString()===v.fecha;
export function crearTransportePausas({fetcher,clavePublica,decodificar,conectar,habilitar=false}){
 if(typeof conectar!=="function")throw Error("Configuracion invalida");
 const verificar=crearVerificador({fetcher,clavePublica,decodificar});
 return async({token,body}={})=>{
  if(habilitar!==true)return respuesta(409,"ZX_PAUSAS_DESACTIVADAS");
  if(!valida(body))return respuesta(400,"ZX_PETICION_INVALIDA");
  // Copia inmutable antes de cualquier await.
  const p={...body};let db,trans=false,commitIntentado=false;
  try{
   const c=await verificar(token);
   if(!uuidSesion.test(c.sub)||!uuidSesion.test(c.session_id)||c.role!=="authenticated"||c.is_anonymous!==false)return respuesta(401,"ZX_SESION_INVALIDA");
   db=await conectar();
   await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE");trans=true;
   await db.query("SET LOCAL statement_timeout = '8s'");
   await db.query("SET LOCAL lock_timeout = '2s'");
   const q=await db.query("SELECT current_user AS rol, session_user AS login");
   if(q.rows.length!==1||q.rows[0].rol!==rol||q.rows[0].login!==rol){await db.query("ROLLBACK");trans=false;return respuesta(503,"ZX_SERVIDOR_NO_VALIDO");}
   await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify(c)]);
   const res=await db.query("SELECT zx_fichaje_privado.pausa_transporte_candidata_v1($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::timestamptz) AS resultado",[c.session_id,p.jornada_id,p.operacion_id,p.previo_id,p.tipo,p.fecha]);
   const r=res.rows[0]?.resultado;
   if(res.rows.length!==1||r?.version!==1||r.jornada_id!==p.jornada_id||r.operacion_id!==p.operacion_id||typeof r.repetido!=="boolean"||r.pendiente_commit!==true){await db.query("ROLLBACK");trans=false;return respuesta(503,"ZX_RESPUESTA_INVALIDA");}
   commitIntentado=true;await db.query("COMMIT");trans=false;
   return respuesta(200,"ZX_PAUSA_GUARDADA",{guardado:true,jornada_id:p.jornada_id,operacion_id:p.operacion_id,repetido:r.repetido});
  }catch(e){
   if(trans&&db)try{await db.query("ROLLBACK");}catch{}
   if(commitIntentado)return respuesta(503,"ZX_CONFIRMACION_INCIERTA");
   if(e?.zx==="ZX_SESION_INVALIDA")return respuesta(e.status===503?503:401,"ZX_SESION_INVALIDA");
   if(e?.code==="42501")return respuesta(403,"ZX_ALCANCE_NO_AUTORIZADO");
   if(rechazos.has(e?.message)&&e.code==="22023")return respuesta(409,e.message);
   if(["23505","40001","55P03","40P01"].includes(e?.code))return respuesta(409,"ZX_MOVIMIENTO_REQUIERE_COTEJO");
   return respuesta(503,"ZX_SERVICIO_NO_DISPONIBLE");
  }finally{if(db)try{await db.end();}catch{}}
 };
}
