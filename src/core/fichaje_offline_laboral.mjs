// V1001 - Preparación de condiciones laborales para entrada local.
// Componente puro, sin nueva caché ni acceso a datos. No autoriza escrituras remotas.
// El proveedor debe obtener las fuentes completas y su vigencia mediante un servidor autorizado.
// Una marca local de verificación NO constituye prueba de autorización en servidor.
export const ZX_VERSION="1001";
const campos=["config_dia_semana","config_minutos_dia","config_horas_semana","config_hora_entrada","config_hora_salida","config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_jornada_max_horas","config_es_dia_laborable","config_vacaciones_anuales","config_asuntos_propios_horas","config_precio_extra","config_precio_extra_nocturna","config_precio_extra_festiva","config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"];
const fuentes=["horario","festivos","ausencias","jornadas","permisos"];
function error(codigo,mensaje){const e=new Error(mensaje);e.codigo=codigo;return e;}
function exigir(ok,msg){if(!ok)throw error("ZX_LABORAL_NO_VERIFICADO",msg);}
function objeto(x){return x&&typeof x==="object"&&!Array.isArray(x);}
function entero(x){return typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;}
function numero(x){return typeof x==="number"&&Number.isFinite(x)&&x>=0;}
function ms(x){return typeof x==="string"?Date.parse(x):NaN;}
function fechaHora(iso,zona){
 exigir(typeof zona==="string"&&zona.trim()!=="","Zona horaria no disponible");
 const t=ms(iso);exigir(Number.isFinite(t),"Hora de entrada no válida");
 let f;try{f=new Intl.DateTimeFormat("en-GB",{timeZone:zona,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});}catch(_){throw error("ZX_LABORAL_NO_VERIFICADO","Zona horaria incorrecta");}
 const p=Object.fromEntries(f.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
 return {fecha:p.year+"-"+p.month+"-"+p.day,minuto:Number(p.hour)*60+Number(p.minute)};
}
function minuto(h){
 if(typeof h!=="string"||!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(h))throw error("ZX_LABORAL_NO_VERIFICADO","Horario de permiso no válido");
 return Number(h.slice(0,2))*60+Number(h.slice(3,5));
}
function comparable(v){if(v===null||v===undefined||v==="")return null;if(typeof v==="boolean")return v;const n=Number(v);return Number.isFinite(n)&&String(v).trim()!==""?n:String(v).trim();}
function cambio(a,b){return !!(a.config_copiada_en||a.config_origen==="snapshot_jornada_v1")&&campos.some(k=>comparable(a[k])!==comparable(b[k]));}
function segundos(j,s,m){if(j[s]!==null&&j[s]!==undefined){exigir(entero(j[s]),"Total histórico no válido");return j[s];}exigir(entero(j[m])&&entero(j[m]*60),"Total histórico ausente");return j[m]*60;}
function snapshotValido(s){
 exigir(objeto(s)&&s.config_origen==="snapshot_jornada_v1"&&Number.isFinite(ms(s.config_copiada_en))&&campos.every(k=>Object.hasOwn(s,k)),"Configuración laboral incompleta");
 exigir(["lunes","martes","miercoles","jueves","viernes","sabado","domingo"].includes(s.config_dia_semana),"Día laboral no válido");
 for(const k of campos.filter(k=>!["config_dia_semana","config_hora_entrada","config_hora_salida","config_es_dia_laborable","config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"].includes(k)))exigir(numero(s[k]),"Magnitud laboral no válida: "+k);
 exigir(entero(s.config_minutos_dia)&&typeof s.config_es_dia_laborable==="boolean"&&s.config_es_dia_laborable===(s.config_minutos_dia>0),"Jornada base no válida");
 for(const k of ["config_hora_entrada","config_hora_salida"])if(s[k]!==null)minuto(s[k]);
 for(const k of ["config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"])exigir(typeof s[k]==="string","Configuración territorial no válida");
 return Object.fromEntries([...campos,"config_origen","config_copiada_en"].map(k=>[k,s[k]]));
}
export function prepararCondicionesEntrada({contexto:c,identidad:i,entrada,jornadasLocales=[],confirmarContinuacion=false}){
 exigir(objeto(c)&&objeto(i)&&typeof i.usuario_id==="string"&&i.usuario_id.trim()!==""&&typeof i.empresa_id==="string"&&i.empresa_id.trim()!==""&&c.usuario_id===i.usuario_id&&c.empresa_id===i.empresa_id,"Condiciones de otro trabajador o empresa");
 exigir(objeto(c.fuentes)&&fuentes.every(k=>c.fuentes[k]===true),"Consultas laborales incompletas");
 exigir(c.moduloActivo===true&&c.permisoFichaje===true,"Fichaje no autorizado");
 const t=ms(entrada),desde=ms(c.comprobado_en),hasta=ms(c.valido_hasta),local=fechaHora(entrada,c.zonaHoraria);
 exigir(Number.isFinite(desde)&&Number.isFinite(hasta)&&desde<=t&&t<hasta&&hasta>desde&&local.fecha===c.fecha,"Condiciones laborales caducadas o de otro día");
 exigir(fechaHora(c.comprobado_en,c.zonaHoraria).fecha===c.fecha&&fechaHora(new Date(hasta-1).toISOString(),c.zonaHoraria).fecha===c.fecha,"Vigencia fuera del día verificado");
 const s=snapshotValido(c.snapshot),l=c.laboral;
 const dia=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"][new Date(c.fecha+"T00:00:00Z").getUTCDay()];
 exigir(s.config_dia_semana===dia&&ms(s.config_copiada_en)<=t,"Configuración de otro día o posterior a la entrada");
 exigir(objeto(l)&&entero(l.objetivoSeg)&&entero(l.objetivoBaseSeg)&&entero(l.minutosJustificados)&&l.objetivoSeg<=l.objetivoBaseSeg&&typeof l.festivo==="boolean"&&typeof l.diaEspecial==="boolean"&&typeof l.bloquearFichaje==="boolean"&&Array.isArray(l.solicitudes)&&typeof l.observacion==="string"&&Object.hasOwn(l,"tipoFestivo")&&Object.hasOwn(l,"tipoAusencia")&&Object.hasOwn(l,"solicitudId"),"Resultado laboral incompleto");
 exigir((!l.festivo||l.diaEspecial)&&l.objetivoBaseSeg===(l.diaEspecial?0:s.config_minutos_dia*60),"Objetivo base contradictorio");
 const objetivoEsperado=l.tipoAusencia==="vacaciones"||l.tipoAusencia==="baja_medica"||(l.minutosJustificados>=1440&&l.tipoAusencia!=="asuntos_propios")?0:Math.max(0,l.objetivoBaseSeg-l.minutosJustificados*60);
 exigir(l.objetivoSeg===objetivoEsperado,"Objetivo efectivo contradictorio");
 if(l.bloquearFichaje||l.tipoAusencia==="baja_medica")throw error("ZX_ENTRADA_BLOQUEADA","Ausencia que impide iniciar jornada");
 for(const a of l.solicitudes){
  exigir(objeto(a),"Permiso laboral no válido");
  if(a.hora_inicio==null&&a.hora_fin==null)continue;
  const ini=minuto(a.hora_inicio),fin=minuto(a.hora_fin),m=local.minuto;
  if(ini<=fin?m>=ini&&m<=fin:m>=ini||m<=fin)throw error("ZX_ENTRADA_BLOQUEADA","Permiso horario activo");
 }
 exigir(c.sinJornadaRemotaAbierta===true&&Array.isArray(c.jornadasCerradas)&&Array.isArray(jornadasLocales),"Estado remoto no verificado");
 const vistas=new Set(),jornadas=[...c.jornadasCerradas,...jornadasLocales];
 for(const j of jornadas){
  exigir(objeto(j)&&j.usuario_id===i.usuario_id&&j.fecha===c.fecha&&j.estado==="cerrada"&&Number.isFinite(ms(j.entrada))&&Number.isFinite(ms(j.salida))&&ms(j.entrada)<=ms(j.salida)&&ms(j.salida)<=t,"Jornada anterior no verificada");
  const id=j.operacion_id||j.id;exigir(id!==undefined&&id!==null&&!vistas.has(String(id)),"Jornada anterior duplicada");vistas.add(String(id));
 }
 let objetivoSeg=l.objetivoSeg,observacion=l.observacion,continuacion=false,cambioConfiguracion=false;
 if(jornadas.length){
  if(confirmarContinuacion!==true)throw error("ZX_CONFIRMAR_CONTINUACION","Confirma el inicio de otra jornada del mismo día");
  const ultima=[...jornadas].sort((a,b)=>ms(b.entrada)-ms(a.entrada))[0];
  cambioConfiguracion=cambio(ultima,s);continuacion=!cambioConfiguracion;
  if(continuacion){
   const objetivo=segundos(ultima,"segundos_objetivo","minutos_objetivo"),trabajo=segundos(ultima,"segundos_trabajados","minutos_trabajados");
   objetivoSeg=Math.max(0,objetivo-Math.min(trabajo,objetivo));
   observacion=objetivoSeg===0?"Jornada adicional del mismo día, con el objetivo diario ya completado.":"Continuación de la jornada del mismo día. Objetivo pendiente conservado.";
  }else observacion=[observacion,"Nueva jornada iniciada tras un cambio de configuración laboral."].filter(Boolean).join(" ");
 }
 return {fecha:c.fecha,entrada,objetivoSeg,objetivoMin:continuacion?Math.ceil(objetivoSeg/60):Math.floor(objetivoSeg/60),continuacion,cambioConfiguracion,condiciones:{es_festivo:l.festivo,tipo_festivo:l.tipoFestivo,solicitud_id:l.solicitudId,tipo_ausencia:l.tipoAusencia,minutos_justificados:l.minutosJustificados,observacion_laboral:observacion,...s}};
}
