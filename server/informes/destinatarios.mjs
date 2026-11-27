// Zentryx PRO - Destinatarios protegidos de informes V1.
// Solo servidor. La configuración nunca procede de localStorage ni de config_empresa
// mientras la configuración antigua pueda modificarse desde el cliente.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const email=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const telefono=/^\+[1-9]\d{7,14}$/;
const validoId=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const esUUID=v=>typeof v==="string"&&uuid.test(v);
const tipoValido=t=>t==="normales"||t==="extras";
function canal(tipo,d){
  if(!d||d.habilitado!==true||typeof d.destinatario!=="string")return null;
  if(tipo==="normales")return d.destinatario.length<=254&&email.test(d.destinatario)?d.destinatario:null;
  if(tipo==="extras")return d.consentimiento===true&&telefono.test(d.destinatario)?d.destinatario:null;
  return null;
}
// Contrato: lista de empresas, un destino por canal. No se admiten duplicados.
// Las opciones pueden quedar vacías hasta que el administrador configure cada canal.
export function leerDestinatariosJSON(raw){
  if(typeof raw!=="string"||raw.length>65536)return null;
  let lista;try{lista=JSON.parse(raw);}catch(_){return null;}
  if(!Array.isArray(lista)||lista.length>200)return null;
  const mapa=new Map();
  for(const e of lista){
    if(!e||!validoId(e.empresa_id)||mapa.has(e.empresa_id))return null;
    const canales={normales:null,extras:null};
    for(const t of ["normales","extras"]){
      const d=e[t];
      if(d==null||d.habilitado===false)continue;
      const v=canal(t,d);
      if(!v)return null;
      canales[t]=v;
    }
    mapa.set(e.empresa_id,Object.freeze(canales));
  }
  return mapa;
}
export function crearDestinatariosInformes({leerConfiguracion,leerReserva}){
  if(typeof leerConfiguracion!=="function"||typeof leerReserva!=="function")throw Error("Destinatarios de informes sin configurar.");
  async function destino(empresa,tipo){
    if(!validoId(empresa)||!tipoValido(tipo))return null;
    const mapa=leerDestinatariosJSON(await leerConfiguracion());
    return mapa?.get(empresa)?.[tipo]||null;
  }
  async function resolverDestino(principal,tipo){
    if(!esUUID(principal?.propietario)||!esUUID(principal?.usuario_id))return null;
    return destino(principal.empresa_id,tipo);
  }
  async function autorizar({tipo,destinatario,idempotencia}={}){
    if(!tipoValido(tipo)||!esUUID(idempotencia)||typeof destinatario!=="string")return false;
    const r=await leerReserva(idempotencia);
    if(!r||r.id!==idempotencia||r.estado!=="enviando"||r.tipo!==tipo||
      !esUUID(r.propietario)||!esUUID(r.usuario_id)||r.destinatario!==destinatario)return false;
    // Se vuelve a leer la configuración antes de cada llamada de proveedor.
    // Una retirada del consentimiento o cambio de destino bloquea el envío.
    return (await destino(r.empresa_id,tipo))===destinatario;
  }
  return Object.freeze({resolverDestino,autorizar});
}
export function crearLecturaReservaDestinatarios(pool){
  if(typeof pool?.query!=="function")throw Error("Archivo de informes sin configurar.");
  return async id=>{
    if(!esUUID(id))return null;
    const r=await pool.query("select id::text as id,propietario::text as propietario,usuario_id,empresa_id,tipo,destinatario,estado from public.informes_semanales_archivo where id=$1::uuid and estado='enviando' limit 1",[id]);
    return r.rows?.[0]??null;
  };
}
