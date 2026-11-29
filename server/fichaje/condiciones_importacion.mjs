// V1001 - Proveedor privado de condiciones históricas de importación.
// Solo servidor. No escribe, no activa rutas ni acepta condiciones del navegador.
// La última revisión prevalece incluso si fue anulada. Sin evidencia, no importa.
// El futuro escritor de evidencias debe compartir el bloqueo por trabajador del importador.
export const ZX_VERSION="1001";
export const Q_CONDICIONES="select distinct on (h.fecha) h.fecha::text as fecha,h.revision,h.verificado,\n h.sin_ausencias,h.festivo,h.tipo_festivo,h.snapshot,\n h.verificado_en <= $4::timestamptz as tiempo_valido,\n current_user::text as rol\n from zx_fichaje_privado.condiciones_importacion h\n join public.usuarios u on u.id=h.usuario_id and u.empresa_id=h.empresa_id\n join public.config_empresa c on c.empresa_id=h.empresa_id\n where h.usuario_id=$1::uuid and h.empresa_id=$2 and h.fecha=any($3::date[])\n and u.activo is true and lower(trim(u.estado))='activo'\n and c.modulos->'fichaje'='true'::jsonb\n and current_user=$5::name\n order by h.fecha,h.revision desc";
export function crearProveedorCondicionesImportacion({pool,piloto,rolLectura,rolEscritura}={}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 const texto=(v,max=200)=>typeof v==="string"&&v.length>0&&v.length<=max&&v.trim()===v&&!v.includes("\0");
 const objeto=o=>o&&typeof o==="object"&&!Array.isArray(o);
 const exacto=(o,ks)=>objeto(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
 const diaValido=f=>typeof f==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(f)&&Number.isFinite(Date.parse(f+"T12:00:00Z"))&&new Date(f+"T12:00:00Z").toISOString().slice(0,10)===f;
 const instante=t=>typeof t==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(t)&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t;
 const fallo=()=>Object.assign(Error("Condiciones históricas no verificadas"),{codigo:"ZX_HISTORICO_NO_VERIFICADO"});
 const ids=["propietario","usuario_id","empresa_id"],roles=/^zx_fichaje_[a-z0-9_]{1,48}$/;
 if(typeof pool?.query!=="function"||!exacto(piloto,[...ids,"inicio"])||!uuid.test(piloto.propietario||"")||!uuid.test(piloto.usuario_id||"")||!texto(piloto.empresa_id)||!diaValido(piloto.inicio)||!roles.test(rolLectura||"")||!/^zx_fichaje_importacion_[a-z0-9_]{1,40}$/.test(rolEscritura||"")||rolLectura===rolEscritura)throw fallo();
 const p=Object.freeze({...piloto});
 const dias=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"];
 const enteros=["config_minutos_dia","config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_vacaciones_anuales","config_asuntos_propios_horas"];
 const numeros=["config_horas_semana","config_jornada_max_horas"];
 const precios=["config_precio_extra","config_precio_extra_nocturna","config_precio_extra_festiva"];
 const cadenas=["config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"];
 const campos=["config_dia_semana",...enteros,...numeros,...precios,...cadenas,"config_hora_entrada","config_hora_salida","config_es_dia_laborable"];
 const hora=v=>v===null||typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v);
 const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"});
 function validarSolicitud(i,fechas,ahora){
  if(i?.verificado!==true||ids.some(k=>i[k]!==p[k])||!instante(ahora)||!Array.isArray(fechas)||fechas.length<1||fechas.length>31||new Set(fechas).size!==fechas.length)throw fallo();
  const z=Object.fromEntries(fmt.formatToParts(new Date(ahora)).map(x=>[x.type,x.value])),hoy=z.year+"-"+z.month+"-"+z.day;
  if(fechas.some(f=>!diaValido(f)||f<p.inicio||f>hoy))throw fallo();
 }
 function validarFila(r,rol){
  if(!objeto(r)||r.rol!==rol||r.verificado!==true||r.sin_ausencias!==true||r.tiempo_valido!==true||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.festivo!=="boolean"||!diaValido(r.fecha)||!(r.festivo?texto(r.tipo_festivo):r.tipo_festivo===null))return null;
  const s=r.snapshot;
  if(!exacto(s,campos)||!enteros.every(k=>Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<=2147483647)||!numeros.every(k=>typeof s[k]==="number"&&Number.isFinite(s[k])&&s[k]>=0)||!precios.every(k=>typeof s[k]==="number"&&Number.isFinite(s[k])&&s[k]>=0&&s[k]<=10000&&Math.abs(s[k]*100-Math.round(s[k]*100))<1e-8)||!cadenas.every(k=>texto(s[k],300))||!hora(s.config_hora_entrada)||!hora(s.config_hora_salida))return null;
  if(s.config_minutos_dia>1440||s.config_horas_semana>168||s.config_jornada_max_horas>24||s.config_es_dia_laborable!==(s.config_minutos_dia>0)||s.config_dia_semana!==dias[new Date(r.fecha+"T12:00:00Z").getUTCDay()]||(!r.festivo&&s.config_minutos_dia===0)||(r.festivo?s.config_precio_extra_festiva:s.config_precio_extra)<=0)return null;
  const snapshot=Object.freeze({...s});
  return Object.freeze({verificado:true,usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha:r.fecha,sinAusencias:true,festivo:r.festivo,tipoFestivo:r.tipo_festivo,snapshot});
 }
 async function leer(conexion,rol,identidad,fechas,ahora){
  validarSolicitud(identidad,fechas,ahora);
  if(typeof conexion?.query!=="function")throw fallo();
  const fs=fechas.slice(),r=await conexion.query(Q_CONDICIONES,[p.usuario_id,p.empresa_id,fs,ahora,rol]);
  if(!Array.isArray(r?.rows)||r.rows.length>fs.length||r.rows.some(x=>!fs.includes(x?.fecha)||x.rol!==rol)||new Set(r.rows.map(x=>x.fecha)).size!==r.rows.length)throw fallo();
  return new Map(r.rows.map(x=>[x.fecha,validarFila(x,rol)]));
 }
 return Object.freeze({
  async leerHistorico({conexion,identidad,fecha,ahora}={}){
   const m=await leer(conexion,rolEscritura,identidad,[fecha],ahora);
   return m.get(fecha)||Object.freeze({verificado:false,usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha});
  },
  async leerCondiciones({identidad,fechas,ahora}={}){
   validarSolicitud(identidad,fechas,ahora);
   const fs=fechas.slice(),m=await leer(pool,rolLectura,identidad,fs,ahora);
   return Object.freeze({usuario_id:p.usuario_id,empresa_id:p.empresa_id,dias:Object.freeze(fs.map(fecha=>{
    const h=m.get(fecha),s=h?.snapshot;
    return Object.freeze({fecha,verificado:!!h,condiciones:h?Object.freeze({festivo:h.festivo,objetivoSeg:h.festivo?0:s.config_minutos_dia*60,precioCentimos:Math.round((h.festivo?s.config_precio_extra_festiva:s.config_precio_extra)*100)}):null});
   }))});
  }
 });
}
