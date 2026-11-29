// Zentryx PRO - Identidad de servidor V5: sesión de la aplicación principal.
// V4: verificación específica de Vehículos.
// V3: lectura privada de sesiones para Cloud.
// V2: verificación común para informes y fichaje.
// V1 conservada como comportamiento por defecto de informes. Candidato no desplegado.
// Exclusivamente servidor. No confía en la sesión local de Zentryx ni en user_metadata.
// El cliente Supabase debe estar configurado para el proyecto correcto, sin persistir
// ni refrescar sesiones. No recibe su URL o clave desde la solicitud.
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const esUUID=v=>typeof v==="string"&&UUID.test(v);
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
function tokenBearer(valor){
  if(typeof valor!=="string"||valor.length>16384)return null;
  const m=valor.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i);
  return m?.[1]||null;
}
function claims(token){
  try{
    const p=JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8"));
    return p&&typeof p==="object"&&!Array.isArray(p)?p:null;
  }catch(_){return null;}
}
function crearIdentidad({auth,issuer,sesionVigente,leerTrabajador,reloj=Date.now},permiso,autorizarFichaje=null){
  if(typeof auth?.getUser!=="function"||typeof sesionVigente!=="function"||typeof leerTrabajador!=="function"||typeof reloj!=="function")throw Error("Identidad de informes sin configurar.");
  const url=new URL(issuer);
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/auth/v1")throw Error("Emisor no válido.");
  return async function autenticar(credencial){
    const jwt=tokenBearer(credencial);
    if(!jwt)return null;
    // Se llama al servicio Auth antes de confiar en las afirmaciones del token.
    // Una decodificación local no verifica una firma.
    const r=await auth.getUser(jwt);
    const u=r?.data?.user;
    if(r?.error||!u||!esUUID(u.id)||u.is_anonymous!==false||u.role!=="authenticated")return null;
    const c=claims(jwt),ahora=Math.floor(reloj()/1000);
    if(!c||c.iss!==issuer||c.sub!==u.id||c.role!=="authenticated"||
      !(c.aud==="authenticated"||Array.isArray(c.aud)&&c.aud.includes("authenticated"))||
      c.is_anonymous!==false||!esUUID(c.session_id)||
      !Number.isInteger(c.exp)||c.exp<=ahora||!Number.isInteger(c.iat)||c.iat>ahora||
      (c.nbf!==undefined&&(!Number.isInteger(c.nbf)||c.nbf>ahora)))return null;
    // Usar los metadatos de administración ACTUALES, leídos desde Auth.
    // Nunca se autoriza por el nombre, PIN, correo o metadatos que edita el usuario.
    const m=u.app_metadata;
    const usuario_id=m?.zentryx_usuario_id,empresa_id=m?.zentryx_empresa_id;
    if(!esUUID(usuario_id)||!texto(empresa_id)||m?.[permiso]!==true)return null;
    if(c.app_metadata?.zentryx_usuario_id!==usuario_id||c.app_metadata?.zentryx_empresa_id!==empresa_id||
      c.app_metadata?.[permiso]!==true)return null;
    if(await sesionVigente({id:c.session_id,propietario:u.id})!==true)return null;
    const trabajador=await leerTrabajador({usuario_id,empresa_id});
    if(!trabajador||trabajador.id!==usuario_id||trabajador.empresa_id!==empresa_id||
      trabajador.activo!==true||String(trabajador.estado||"").toLowerCase()!=="activo")return null;
    const identidad=Object.freeze({verificado:true,propietario:u.id,usuario_id,empresa_id});
    if(autorizarFichaje){
      // La autorización específica se comprueba con información actual del servidor.
      // No se admite una decisión enviada desde el navegador.
      if(await autorizarFichaje({identidad,trabajador})!==true)return null;
    }
    return identidad;
  };
}
// Mantiene exactamente la interfaz y permiso V1 de informes.
export function crearIdentidadInformes(opciones){
  return crearIdentidad(opciones,"zentryx_informes_habilitado");
}
// La aplicación principal exige su propia autorización administrativa.
export function crearIdentidadAplicacion(opciones){
  if(typeof opciones?.autorizarAplicacion!=="function")throw Error("Autorización de aplicación sin configurar.");
  return crearIdentidad(opciones,"zentryx_app_habilitado",opciones.autorizarAplicacion);
}
// No activa permisos ni crea cuentas. La marca de fichaje debe ser concedida
// por administración de confianza, y no sustituye al permiso actual del módulo.
export function crearIdentidadFichaje(opciones){
  if(typeof opciones?.autorizarFichaje!=="function")throw Error("Autorización de fichaje sin configurar.");
  return crearIdentidad(opciones,"zentryx_fichaje_offline_habilitado",opciones.autorizarFichaje);
}
// V4: Identidad de Vehículos. No activa cuentas ni concede la marca de acceso.
// Conserva el verificador común de Auth y exige autorización específica actual.
export function crearIdentidadVehiculos(opciones){
  if(typeof opciones?.autorizarVehiculos!=="function")throw Error("Autorización de vehículos sin configurar.");
  const autenticar=crearIdentidad(opciones,"zentryx_vehiculos_habilitado",opciones.autorizarVehiculos);
  return async function verificarVehiculos(credencial){
    try{return await autenticar(credencial);}catch(_){return null;}
  };
}
// Conexión exclusivamente de servidor y con acceso de lectura limitado.
// El rol de archivo no recibe automáticamente acceso a auth.sessions.
export function crearLecturasIdentidad(pool,{sesionesPrivadas=false}={}){
  if(typeof pool?.query!=="function")throw Error("Lecturas de identidad sin configurar.");
  return Object.freeze({
    async sesionVigente({id,propietario}){
      if(!esUUID(id)||!esUUID(propietario))return false;
      // El propietario procede exclusivamente del resultado verificado de Auth.
      // El GUC se establece en esta sentencia y no persiste al terminar la transacción.
      // En Cloud no dar al lector acceso a las tablas internas de Auth.
      const consulta=sesionesPrivadas
       ?"with identidad as materialized (select set_config('request.jwt.claim.sub',$2::text,true) as propietario) select zx_fichaje_privado.sesion_vigente($1::uuid,$2::uuid) as vigente from identidad where identidad.propietario=$2::text"
       :"select exists(select 1 from auth.sessions where id=$1::uuid and user_id=$2::uuid and (not_after is null or not_after>clock_timestamp())) as vigente";
      const r=await pool.query(consulta,[id,propietario]);
      return r.rows?.[0]?.vigente===true;
    },
    async leerTrabajador({usuario_id,empresa_id}){
      if(!esUUID(usuario_id)||!texto(empresa_id))return null;
      const r=await pool.query("select id::text as id,empresa_id,activo,estado from public.usuarios where id=$1::uuid and empresa_id=$2 limit 1",[usuario_id,empresa_id]);
      return r.rows?.[0]??null;
    }
  });
}
