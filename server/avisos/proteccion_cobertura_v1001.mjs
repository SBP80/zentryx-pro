// ZX protección de avisos V1001. Función pura; no escribe ni envía.
// La cobertura debe proceder del servidor tras cotejar todas las fuentes autorizadas.
// Ausencia de cobertura no equivale a ausencia de fichajes.
export const ZX_VERSION="1001";
const tiposFichaje=new Set(["entrada","salida","inicio_comida","fin_comida"]);
const tiposInforme=new Set(["normales","extras"]);
const dia=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
function fechaMadrid(t){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));}
function reciente(v,t){const n=Date.parse(v);return Number.isFinite(n)&&n<=t&&t-n<=30000;}
function coberturaValida(c,e,t){
 return c?.verificada===true&&c.empresa_id===e.empresa_id&&c.usuario_id===e.usuario_id&&reciente(c.leida_en,t)&&c.fuentes_completas===true&&c.sincronizacion_completa===true&&c.pendientes===0&&c.conflictos===0;
}
function periodo(desde,hasta){
 if(!dia(desde)||!dia(hasta))return [];
 const a=Date.parse(desde+"T00:00:00Z"),b=Date.parse(hasta+"T00:00:00Z"),n=(b-a)/86400000+1;
 if(!Number.isInteger(n)||n<1||n>7)return [];
 return Array.from({length:n},(_,i)=>new Date(a+i*86400000).toISOString().slice(0,10));
}
export function filtrarAvisosVerificados({entrada,coberturaDia,coberturaInformes},evaluar){
 if(typeof evaluar!=="function")throw Error("Motor no disponible.");
 const t=Date.parse(entrada?.ahora);
 if(!Number.isFinite(t)||!entrada?.empresa_id||!entrada?.usuario_id)return [];
 const hoy=fechaMadrid(t);
 // Sin sincronización comprobada no se puede afirmar que falte un fichaje.
 // También evita recordar documentos mientras existen eventos locales pendientes.
 if(!coberturaValida(coberturaDia,entrada,t)||coberturaDia.fecha!==hoy)return [];
 const candidatos=evaluar(entrada);
 if(!Array.isArray(candidatos))throw Error("Respuesta de motor no válida.");
 return candidatos.filter(a=>{
  if(a?.empresa_id!==entrada.empresa_id||a.usuario_id!==entrada.usuario_id||a.fecha!==hoy)return false;
  if(tiposFichaje.has(a.tipo))return true;
  if(!tiposInforme.has(a.tipo))return false;
  const c=coberturaInformes?.[a.tipo],dias=periodo(a.desde,a.hasta);
  if(!coberturaValida(c,entrada,t)||c.desde!==a.desde||c.hasta!==a.hasta||c.hasta!==hoy||dias.length!==(a.tipo==="normales"?5:7)||c.documento_verificado!==true||c.envio_permitido!==true||!Array.isArray(c.dias)||c.dias.length!==dias.length)return false;
  // El calendario de cada día debe estar verificado, incluido el fin de semana.
  // Una fecha sin registros no es un día libre por defecto.
  return c.dias.every((d,i)=>d?.fecha===dias[i]&&d.calendario_verificado===true&&d.datos_verificados===true&&["cerrada","no_laborable","ausencia_autorizada"].includes(d.estado)&&(d.estado==="cerrada"?d.jornada_completa===true&&(a.tipo!=="normales"||d.firma_definitiva_vigente===true):d.sin_jornada_pendiente===true));
 });
}
