// ZX transporte de importación recuperado V1001. Entorno aislado.
 // No contiene credenciales. Escritura deshabilitada por defecto.
export const ZX_VERSION="1001";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const jwt=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const hash=/^[a-f0-9]{64}$/;
const empresa="allcalor-pruebas";
const ref="vgjojudvojnhmnmmlhnz";
const authBase="https://"+ref+".supabase.co";
const errores=new Set(["ZX_SESION_INVALIDA","ZX_ALCANCE_NO_AUTORIZADO","ZX_COPIA_INVALIDA","ZX_MULTIJORNADA_PENDIENTE","ZX_JORNADA_INVALIDA","ZX_TRAMO_NOCTURNO_PENDIENTE","ZX_CONDICIONES_NO_VERIFICADAS","ZX_HUELLA_NO_CONFIRMADA","ZX_CONFIG_INVALIDA","ZX_COINCIDENCIAS","ZX_CONFIRMACION_REQUERIDA","ZX_IMPORTACION_EN_CURSO","ZX_TRANSACCION_REQUERIDA"]);
function fallo(codigo,status=409){return Object.assign(new Error(codigo),{zx:codigo,status});}
const respuesta=(status,codigo,data={})=>({status,body:{version:ZX_VERSION,codigo,...data}});
function objeto(v,keys){return !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===keys.slice().sort().join(",");}
export function crearVerificador({fetcher,clavePublica,decodificar,ahora=()=>Math.floor(Date.now()/1000)}){
 if(typeof fetcher!=="function"||typeof decodificar!=="function"||typeof clavePublica!=="string"||!clavePublica)throw Error("Configuración Auth inválida");
 return async token=>{
  if(typeof token!=="string"||token.length>8192||!jwt.test(token))throw fallo("ZX_SESION_INVALIDA",401);
  let c;try{c=decodificar(token.split(".")[1]);}catch{throw fallo("ZX_SESION_INVALIDA",401);}
  if(!uuid.test(String(c?.sub||""))||!uuid.test(String(c?.session_id||""))||c.role!=="authenticated"||c.aud!=="authenticated"||c.iss!==authBase+"/auth/v1"||c.is_anonymous!==false||!Number.isInteger(c.exp)||c.exp<=ahora())throw fallo("ZX_SESION_INVALIDA",401);
  const r=await fetcher(authBase+"/auth/v1/user",{headers:{apikey:clavePublica,Authorization:"Bearer "+token},method:"GET",redirect:"error",cache:"no-store"});
  if(!r.ok)throw fallo("ZX_SESION_INVALIDA",r.status===401||r.status===403?401:503);
  const u=await r.json();
  if(u.id!==c.sub||u.role!=="authenticated"||u.is_anonymous!==false||!u.email_confirmed_at||c.exp<=ahora())throw fallo("ZX_SESION_INVALIDA",401);
  // Solo se trasladan claims verificados por Auth y necesarios para las políticas existentes.
  return {sub:c.sub,session_id:c.session_id,role:c.role,is_anonymous:false};
 };
}
export function crearImportador({verificar,conectar,habilitarConfirmacion=false}){
 if(typeof verificar!=="function"||typeof conectar!=="function")throw Error("Dependencias inválidas");
 return async ({token,body})=>{
  if(!body||!["revisar","confirmar"].includes(body.accion))return respuesta(400,"ZX_PETICION_INVALIDA");
  const confirma=body.accion==="confirmar";
  if(!objeto(body,confirma?["accion","copia","huella","revision"]:["accion","copia"])||!body.copia||typeof body.copia!=="object"||JSON.stringify(body.copia).length>65536||(confirma&&(!hash.test(String(body.huella||""))||!Number.isInteger(body.revision)||body.revision<1)))return respuesta(400,"ZX_PETICION_INVALIDA");
  if(confirma&&!habilitarConfirmacion)return respuesta(409,"ZX_CONFIRMACION_DESACTIVADA");
  let db,trans=false,commitIntentado=false;
  try{
   const claims=await verificar(token);
   if(!uuid.test(String(claims?.sub||""))||!uuid.test(String(claims.session_id||""))||claims.role!=="authenticated"||claims.is_anonymous!==false)throw fallo("ZX_SESION_INVALIDA",401);
   db=await conectar();
   await db.query("BEGIN ISOLATION LEVEL SERIALIZABLE"+(confirma?"":" READ ONLY"));trans=true;
   await db.query("SET LOCAL statement_timeout = '8s'");
   await db.query("SET LOCAL lock_timeout = '2s'");
   const rol=await db.query("SELECT current_user AS rol");
   if(rol.rows[0]?.rol!=="zx_fichaje_importacion_prueba")throw fallo("ZX_SERVIDOR_NO_VALIDO",503);
   await db.query("SELECT set_config('request.jwt.claims',$1,true)",[JSON.stringify(claims)]);
   const id=await db.query("SELECT u.id::text AS id FROM public.usuarios u JOIN public.config_empresa c ON c.empresa_id=u.empresa_id WHERE u.empresa_id=$1 AND u.activo AND lower(u.estado)='activo' AND lower(u.rol) IN ('desarrollador','developer','dev') AND c.modulos->'inicio'='true'::jsonb AND c.modulos->'fichaje'='true'::jsonb AND zx_fichaje_privado.identidad_importacion(u.id::text)",[empresa]);
   if(id.rows.length!==1||!uuid.test(id.rows[0].id))throw fallo("ZX_ALCANCE_NO_AUTORIZADO",403);
   const p=[id.rows[0].id,JSON.stringify(body.copia)];
   const sql=confirma?"SELECT zx_fichaje_privado.confirmar_recuperacion_v2($1::uuid,$2::jsonb,$3::text,$4::integer) AS resultado":"SELECT zx_fichaje_privado.plan_recuperacion_v2($1::uuid,$2::jsonb) AS resultado";
   if(confirma)p.push(body.huella,body.revision);
   const result=(await db.query(sql,p)).rows[0]?.resultado;
   if(!result||result.version!==2||!hash.test(String(result.huella||""))||!Number.isInteger(result.revision)||result.fecha!==body.copia.jornadas?.[0]?.fecha)throw fallo("ZX_RESPUESTA_INVALIDA",503);
   if(confirma){
    if(result.pendiente_commit!==true||result.huella!==body.huella||result.revision!==body.revision||result.fichajes!==2)throw fallo("ZX_RESPUESTA_INVALIDA",503);
    commitIntentado=true;await db.query("COMMIT");trans=false;
    const {pendiente_commit,...guardado}=result;
    return respuesta(200,"ZX_IMPORTACION_GUARDADA",{resultado:guardado,guardado:true});
   }
   if(result.escritura_permitida!==false)throw fallo("ZX_RESPUESTA_INVALIDA",503);
   await db.query("ROLLBACK");trans=false;
   return respuesta(200,"ZX_REVISION_CORRECTA",{resultado:result,guardado:false});
  }catch(e){
   if(trans&&db)try{await db.query("ROLLBACK");}catch{}
   if(commitIntentado)return respuesta(503,"ZX_CONFIRMACION_INCIERTA");
   if(e?.zx)return respuesta(e.status||409,e.zx);
   if(errores.has(e?.message))return respuesta(e.message==="ZX_SESION_INVALIDA"?401:e.message==="ZX_ALCANCE_NO_AUTORIZADO"?403:409,e.message);
   if(["23505","40001","55P03"].includes(e?.code))return respuesta(409,"ZX_COINCIDENCIAS");
   return respuesta(503,"ZX_SERVICIO_NO_DISPONIBLE");
  }finally{if(db)try{await db.end();}catch{}}
 };
}
