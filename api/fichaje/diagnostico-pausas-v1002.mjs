// Diagnóstico de conexión de pausas V1002. Solo Preview, exclusivamente lectura.
// No devuelve credenciales, identidad personal, SQL ni detalles del servidor.
export const ZX_VERSION="1002";
const REF="vgjojudvojnhmnmmlhnz",HOST="aws-1-eu-north-1.pooler.supabase.com",ROL="zx_fichaje_transporte_prueba";
export function configuracion(env){
 const ca=env.ZX_FICHAJE_DB_CA,raw=env.ZX_FICHAJE_DB_TRANSPORTE_PAUSAS;
 if(env.VERCEL_ENV!=="preview"||env.ZX_FICHAJE_PRUEBAS_REF!==REF||env.ZX_FICHAJE_DB_HOST!==HOST||typeof ca!=="string"||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca)||typeof raw!=="string"||!raw||raw.length>4096||/[\u0000-\u001f\u007f]/.test(raw))throw Error("ZX_CONFIG_INVALIDA");
 // Admitir una contraseña existente o una URI exclusivamente de este rol y proyecto.
 let password=raw;
 if(/^postgres(?:ql)?:\/\//i.test(raw)){
  const u=new URL(raw);
  if(u.hostname!==HOST||decodeURIComponent(u.username)!==ROL+"."+REF||u.pathname!=="/postgres"||!["5432",""].includes(u.port)||u.hash)throw Error("ZX_CONFIG_INVALIDA");
  password=decodeURIComponent(u.password);
 }
 if(!password||password.length>4096||/[\u0000-\u001f\u007f]/.test(password))throw Error("ZX_CONFIG_INVALIDA");
 return {host:HOST,port:5432,database:"postgres",user:ROL+"."+REF,password,ssl:{ca,rejectUnauthorized:true,servername:HOST},connectionTimeoutMillis:5000,query_timeout:10000};
}
export function crearDiagnostico({env,Client}){
 return async(req,res)=>{
  res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");
  const send=(status,conexion,etapa="completa",codigo="ZX_CONEXION_VERIFICADA")=>res.status(status).json({version:ZX_VERSION,conexion,etapa,codigo,escritura_habilitada:false});
  if(req.method!=="GET"){res.setHeader("Allow","GET");return send(405,false);}
  let db,trans=false,etapa="configuracion";
  try{
   const cfg=configuracion(env);etapa="conexion";db=new Client(cfg);await db.connect();etapa="transaccion";
   await db.query("BEGIN READ ONLY");trans=true;
   await db.query("SET LOCAL statement_timeout = '5s'");
   etapa="permisos";const q=await db.query("SELECT current_user=$1 AND session_user=$1 AND current_setting('transaction_read_only')='on' AND has_schema_privilege(current_user,'zx_fichaje_privado','USAGE') AND has_function_privilege(current_user,'zx_fichaje_privado.pausa_transporte_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') AND NOT has_function_privilege(current_user,'zx_fichaje_privado.registrar_pausa_candidata_v1(uuid,uuid,uuid,uuid,text,timestamptz)','EXECUTE') AND NOT has_any_column_privilege(current_user,'public.fichajes','SELECT,INSERT,UPDATE,REFERENCES') AND NOT has_table_privilege(current_user,'public.fichajes','DELETE') AND NOT has_any_column_privilege(current_user,'public.jornadas','SELECT,INSERT,UPDATE,REFERENCES') AND NOT has_table_privilege(current_user,'public.jornadas','DELETE') AND NOT has_any_column_privilege(current_user,'public.horas_extra_pro','SELECT,INSERT,UPDATE,REFERENCES') AND NOT has_table_privilege(current_user,'public.horas_extra_pro','DELETE') AND NOT pg_has_role(current_user,'zx_fichaje_escritura_prueba','MEMBER') AS correcto",[ROL]);
   await db.query("ROLLBACK");trans=false;
   const ok=q.rows.length===1&&q.rows[0].correcto===true;
   return send(ok?200:503,ok,ok?"completa":"permisos",ok?"ZX_CONEXION_VERIFICADA":"ZX_PRIVILEGIOS_INVALIDOS");
  }catch(e){if(trans&&db)try{await db.query("ROLLBACK");}catch{}const c=String(e?.code||""),m=String(e?.message||"");const motivo=etapa==="configuracion"?"ZX_CONFIG_INVALIDA":c==="28P01"||c==="28000"||/password authentication failed|invalid password|authentication failed|not permitted to log in/i.test(m)?"ZX_AUTENTICACION_DB":/tenant or user not found/i.test(m)?"ZX_USUARIO_POOLER":c==="42501"?"ZX_PERMISO_DENEGADO":/^(ERR_TLS|CERT_|UNABLE_TO_VERIFY|SELF_SIGNED|DEPTH_ZERO)/.test(c)?"ZX_TLS_INVALIDO":/^(ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN)$/.test(c)||/timeout/i.test(m)?"ZX_CONEXION_RED":c==="53300"?"ZX_LIMITE_CONEXIONES":"ZX_ERROR_DB";return send(503,false,etapa,motivo);}
  finally{if(db)try{await db.end();}catch{}}
 };
}
export default async function handler(req,res){
 try{const {Client}=await import("pg");return await crearDiagnostico({env:process.env,Client})(req,res);}
 catch{res.setHeader("Cache-Control","no-store");return res.status(503).json({version:ZX_VERSION,conexion:false,escritura_habilitada:false});}
}
