// Zentryx PRO - Registro de suscripciones Web Push V2. Exclusivamente servidor.
import {Buffer} from "node:buffer";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const esUUID=v=>typeof v==="string"&&uuid.test(v);
const id=v=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=200;
const error=m=>new Error(m);
function decodificar(v,longitud){
 if(typeof v!=="string"||!/^[A-Za-z0-9_-]+$/.test(v)||v.length!==Math.ceil(longitud*8/6))throw error("Clave Web Push no válida.");
 const b=Buffer.from(v,"base64url");
 if(b.length!==longitud||b.toString("base64url")!==v)throw error("Clave Web Push no válida.");
 return b;
}
function curva(v){
 const b=decodificar(v,65);
 if(b[0]!==4)throw error("Clave pública no válida.");
 // P-256, punto público sin comprimir. Verificar los límites y la ecuación
 // de la curva; evita depender de ECDH.convertKey en runtimes compatibles con Node.
 const p=0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
 const coef=0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
 const x=BigInt("0x"+b.subarray(1,33).toString("hex"));
 const y=BigInt("0x"+b.subarray(33,65).toString("hex"));
 const mod=z=>((z%p)+p)%p;
 if(x>=p||y>=p||mod(y*y)!==mod(x*x*x-3n*x+coef))throw error("Clave pública no válida.");
 return v;
}
export function validarEndpoint(v){
 if(typeof v!=="string"||v.length<20||v.length>2048||!/^[\x21-\x7e]+$/.test(v))throw error("Dirección de notificaciones no válida.");
 let u;try{u=new URL(v);}catch(_){throw error("Dirección de notificaciones no válida.");}
 const h=u.hostname;
 const permitido=/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.push\.apple\.com$/.test(h)||
   (h==="fcm.googleapis.com"&&/^\/fcm\/send\/[^/]+$/.test(u.pathname))||
   (h==="updates.push.services.mozilla.com"&&/^\/wpush\/v[12]\/[^/]+$/.test(u.pathname));
 if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||u.href!==v||!permitido||u.pathname==="/")throw error("Proveedor de notificaciones no permitido.");
 return v;
}
export function validarSuscripcion(s,ahora=Date.now()){
 if(!s||typeof s!=="object")throw error("Suscripción no válida.");
 const endpoint=validarEndpoint(s.endpoint),p256dh=curva(s.keys?.p256dh);
 decodificar(s.keys?.auth,16);
 if(s.expirationTime!=null&&(!Number.isSafeInteger(s.expirationTime)||s.expirationTime<=ahora))throw error("Suscripción caducada.");
 return {endpoint,p256dh,auth_secret:s.keys.auth,vence_en:new Date(Math.min(ahora+30*86400000,s.expirationTime??Infinity)).toISOString()};
}
export function crearServicioDispositivos({autenticar,almacen,clavePublica,habilitado=false,reloj=Date.now}){
 if(typeof autenticar!=="function"||!["guardar","revocar"].every(k=>typeof almacen?.[k]==="function"))throw error("Registro de dispositivos sin configurar.");
 curva(clavePublica);
 async function identidad(credencial){
  const p=await autenticar(credencial);
  if(p?.verificado!==true||!esUUID(p.propietario)||!esUUID(p.usuario_id)||!id(p.empresa_id))throw error("Identidad no verificada.");
  return {propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id};
 }
 return Object.freeze({
  async configuracion(credencial){
   const p=await identidad(credencial);return {habilitado:habilitado===true,usuario_id:p.usuario_id,empresa_id:p.empresa_id,clave_publica:clavePublica};
  },
  async registrar(credencial,{suscripcion}={}){
   const p=await identidad(credencial);
   if(habilitado!==true)throw error("Registro de avisos desactivado.");
   const s=validarSuscripcion(suscripcion,reloj());
   if(await almacen.guardar(p,s)!==true)throw error("No se pudo vincular este dispositivo. Revisa la cuenta anterior.");
   return {ok:true,usuario_id:p.usuario_id,empresa_id:p.empresa_id};
  },
  async revocar(credencial,{endpoint}={}){
   const p=await identidad(credencial);
   if(await almacen.revocar(p,validarEndpoint(endpoint))!==true)throw error("Dispositivo no disponible.");
   return {ok:true};
  }
 });
}
export function crearAlmacenDispositivos(pool){
 if(typeof pool?.query!=="function")throw error("Almacén de dispositivos sin configurar.");
 const tabla="zx_avisos_privado.suscripciones";
 return Object.freeze({
  async guardar(p,s){
   const r=await pool.query("insert into "+tabla+" (endpoint,propietario,usuario_id,empresa_id,p256dh,auth_secret,activa,vence_en) values($1,$2::uuid,$3::uuid,$4,$5,$6,true,$7::timestamptz) on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_secret=excluded.auth_secret,activa=true,actualizado_en=clock_timestamp(),vence_en=excluded.vence_en where "+tabla+".propietario=excluded.propietario and "+tabla+".usuario_id=excluded.usuario_id and "+tabla+".empresa_id=excluded.empresa_id returning 1 as ok",[s.endpoint,p.propietario,p.usuario_id,p.empresa_id,s.p256dh,s.auth_secret,s.vence_en]);
   return r.rowCount===1;
  },
  async revocar(p,endpoint){
   const r=await pool.query("update "+tabla+" set activa=false,actualizado_en=clock_timestamp() where endpoint=$1 and propietario=$2::uuid and usuario_id=$3::uuid and empresa_id=$4 returning 1 as ok",[endpoint,p.propietario,p.usuario_id,p.empresa_id]);
   return r.rowCount===1;
  },
  async listarActivas({empresa_id,usuario_id,propietario}){
   if(!id(empresa_id)||!esUUID(usuario_id)||!esUUID(propietario))throw error("Identidad no válida.");
   const r=await pool.query("select endpoint,p256dh,auth_secret from "+tabla+" where empresa_id=$1 and usuario_id=$2::uuid and propietario=$3::uuid and activa and vence_en>clock_timestamp() order by actualizado_en desc limit 10",[empresa_id,usuario_id,propietario]);
   return r.rows.map(s=>({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth_secret}}));
  }
 });
}
// Antes de enviar: comprobar identidad actual, consentimiento, vigencia de cuenta,
// reserva de aviso y endpoint permitido otra vez; prohibir redirecciones.
// Pendiente: baja de sesiones compartidas, renovación de suscripciones y prueba iPhone.
