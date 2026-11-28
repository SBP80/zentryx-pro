// Prueba única de Web Push V4: destino exacto autorizado por huella y commit GitHub OIDC.
// Sin endpoint, destinatario, texto ni claves aportados por el cliente.
import postgres from "npm:postgres@3.4.7";
import webpush from "npm:web-push@3.6.7";
import {createRemoteJWKSet,jwtVerify} from "npm:jose@6.1.3";
import {validarPar} from "./claves_vapid.mjs";
import {validarSuscripcion} from "./dispositivos.mjs";
const issuer="https://token.actions.githubusercontent.com";
const audiencia="zentryx-pro-prueba-push-v1";
const ref="refs/heads/pruebas-registro-semanal-v3155";
const workflow="SBP80/zentryx-pro/.github/workflows/prueba-push-real.yml@"+ref;
const jwks=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks"),{timeoutDuration:7000});
const nombre="zx_avisos_prueba_envio_v4";
const dbUrl=Deno.env.get("SUPABASE_DB_URL");
const db=dbUrl?postgres(dbUrl,{prepare:false,max:1,connect_timeout:5,idle_timeout:10,connection:{statement_timeout:5000}}):null;
function salida(status:number,body:object){return new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});}
async function autorizar(req:Request){
 const h=req.headers.get("authorization")||"";
 if(h.length>16384||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(h))return null;
 try{
  const {payload:p}=await jwtVerify(h.slice(7),jwks,{issuer,audience:audiencia,algorithms:["RS256"],requiredClaims:["exp","iat","nbf","sub","jti"],maxTokenAge:"5m"});
  if(p.repository_id!=="1217387628"||p.repository_owner_id!=="193827571"||p.repository!=="SBP80/zentryx-pro"||p.ref!==ref||p.workflow_ref!==workflow||p.event_name!=="push"||p.run_attempt!=="1"||p.runner_environment!=="github-hosted"||typeof p.sha!=="string"||!/^[a-f0-9]{40}$/.test(p.sha))return null;
  return p.sha;
 }catch(_){return null;}
}
const seleccionar="select s.endpoint,s.p256dh,s.auth_secret,s.propietario::text as propietario,s.usuario_id::text as usuario_id,s.empresa_id,a.email from zx_avisos_privado.suscripciones s join auth.users a on a.id=s.propietario join public.usuarios u on u.id=s.usuario_id and u.empresa_id=s.empresa_id where s.activa and s.vence_en>now() and s.endpoint like 'https://%.push.apple.com/%' and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb and a.raw_app_meta_data->>'zentryx_usuario_id'=s.usuario_id::text and a.raw_app_meta_data->>'zentryx_empresa_id'=s.empresa_id and a.deleted_at is null and a.email_confirmed_at is not null and (a.banned_until is null or a.banned_until<=now()) and u.activo and lower(u.estado)='activo' and lower(u.rol)='administrador' and not exists(select 1 from zx_avisos_privado.preferencias where habilitado) and encode(sha256(convert_to(s.endpoint,'UTF8')),'hex')=$1 limit 2";
function preparar(s:any,par:any,correo:string){
 const subs={endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth_secret}};
 validarSuscripcion(subs);
 if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(correo))throw Error("contacto");
 const r=webpush.generateRequestDetails(subs,JSON.stringify({tipo:"prueba",id:"zx-prueba-habitual-v4"}),{TTL:300,urgency:"high",contentEncoding:"aes128gcm",vapidDetails:{subject:"mailto:"+correo,publicKey:par.publica,privateKey:par.privada}});
 const headers=new Headers(r.headers as Record<string,string>);
 if(r.endpoint!==subs.endpoint||r.method!=="POST"||!(r.body instanceof Uint8Array)||!r.body.length||r.body.length>4096||headers.get("content-encoding")!=="aes128gcm"||!headers.get("authorization"))throw Error("solicitud");
 return {endpoint:subs.endpoint,headers,body:r.body};
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST"||req.headers.has("origin")||new URL(req.url).search)return salida(405,{ok:false});
 const sha=await autorizar(req);if(!sha)return salida(401,{ok:false});
 if(!db)return salida(503,{ok:false});
 let reservado=false,etapa="leer";
 try{
  // Preparar el mensaje cifrado antes de consumir la orden. No hay envío en esta fase.
  const ordenes=await db.unsafe("select decrypted_secret from vault.decrypted_secrets where name=$1 and description='autorizada' and created_at>now()-interval '30 minutes'",[nombre]);
  if(ordenes.length!==1)return salida(409,{ok:false,estado:"orden_no_autorizada_o_consumida"});
  const autorizacion=String(ordenes[0].decrypted_secret||"");
  const [commit,huella,...resto]=autorizacion.split(":");
  if(commit!==sha||resto.length||!/^[a-f0-9]{64}$/.test(huella||""))return salida(409,{ok:false,estado:"orden_no_autorizada_o_consumida"});
  const candidatos=await db.unsafe(seleccionar,[huella]);
  if(candidatos.length!==1)return salida(409,{ok:false,estado:"dispositivo_no_unico"});
  const parRows=await db.unsafe("select decrypted_secret from vault.decrypted_secrets where name=$1",["zx_avisos_vapid_v1"]);
  if(parRows.length!==1)return salida(503,{ok:false,estado:"claves_no_disponibles"});
  const par=validarPar(JSON.parse(parRows[0].decrypted_secret));
  const s=candidatos[0];
  etapa="cifrado";
  const envio=preparar(s,par,s.email);
  etapa="reserva";
  const reserva=await db.begin(async tx=>{
   await tx.unsafe("select pg_advisory_xact_lock(817301,2)");
   const orden=await tx.unsafe("select id,description from vault.decrypted_secrets where name=$1 and decrypted_secret=$2 and created_at>now()-interval '30 minutes'",[nombre,autorizacion]);
   if(orden.length!==1||orden[0].description!=="autorizada")return null;
   const vigentes=await tx.unsafe(seleccionar,[huella]);
   if(vigentes.length!==1||vigentes[0].endpoint!==s.endpoint||vigentes[0].propietario!==s.propietario||vigentes[0].p256dh!==s.p256dh||vigentes[0].auth_secret!==s.auth_secret)return null;
   await tx.unsafe("select vault.update_secret($1::uuid,null,null,'consumida')",[orden[0].id]);
   return orden[0].id;
  });
  if(!reserva)return salida(409,{ok:false,estado:"orden_no_autorizada_o_consumida"});
  reservado=true;etapa="envio";
  let http=0,motivo="sin_respuesta";
  try{
   const r=await fetch(envio.endpoint,{method:"POST",headers:envio.headers,body:envio.body,redirect:"error",signal:AbortSignal.timeout(15000)});
   http=r.status;
   // Registrar solamente códigos documentados, nunca el cuerpo completo ni sus datos.
   motivo="sin_detalle";
   if(http===201||http===202){motivo="aceptada";await r.body?.cancel();}
   else {
    const permitidos=new Set(["BadTtl","BadUrgency","BadWebPushRequest","BadWebPushTopic","VapidPkHashMismatch","IdleTimeout","BadAuthorizationHeader","BadJwtToken","BadVapidPublicKey","BadPath","MethodNotAllowed","PayloadTooLarge","TooManyRequests","InternalServerError","ServiceUnavailable","Shutdown"]);
    try{
     const lector=r.body?.getReader();
     if(lector){
      const partes=[];let total=0;
      try{
       for(;;){const x=await lector.read();if(x.done)break;total+=x.value.length;if(total>4096){await lector.cancel();throw Error("limite");}partes.push(x.value);}
       const b=new Uint8Array(total);let n=0;for(const x of partes){b.set(x,n);n+=x.length;}
       const j=JSON.parse(new TextDecoder().decode(b));if(permitidos.has(j?.reason))motivo=j.reason;
      }finally{lector.releaseLock();}
     }
    }catch(_){}
   }
  }catch(_){}
  const estado=[201,202].includes(http)?"aceptada":http?"rechazada":"incierta";
  etapa="resultado";
  await db.unsafe("select vault.update_secret($1::uuid,null,null,$2)",[reserva,estado+":"+http+":"+motivo]);
  return salida(estado==="aceptada"?200:502,{ok:estado==="aceptada",estado,http,motivo});
 }catch(_){console.warn("ZX prueba push: "+etapa);return salida(503,{ok:false,estado:reservado?"incierta":"sin_envio",etapa});}
});
