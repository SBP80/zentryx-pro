// Plan de apertura de laboratorio V1001. Solo servidor, sin escrituras.
// Los datos de condiciones e historial deben proceder de lecturas autorizadas,
// bajo la misma transacción; no se aceptan como datos enviados por el cliente.
import {fechaLocal} from "../../pruebas/fichaje-local/original-v1001/motor.mjs";
export const ZX_VERSION="1001";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const campos=Object.freeze(["config_dia_semana","config_minutos_dia","config_horas_semana","config_hora_entrada","config_hora_salida","config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_jornada_max_horas","config_es_dia_laborable","config_vacaciones_anuales","config_asuntos_propios_horas","config_precio_extra","config_precio_extra_nocturna","config_precio_extra_festiva","config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"]);
const id=x=>typeof x==="string"&&uuid.test(x);
const instante=x=>typeof x==="string"&&iso.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const num=(x,max,entero=false)=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=max&&(!entero||Number.isInteger(x));
const texto=x=>typeof x==="string"&&x.trim().length>0&&x.length<=200;
const hora=x=>typeof x==="string"&&/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(x);
const fallo=c=>Object.assign(Error(c),{codigo:c});
const mismasClaves=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===k.slice().sort().join(",");
export function snapshot(s,fecha,{historicoSinPausas=false}={}){
 // Compatibilidad exclusiva con copias cerradas de entrada/salida verificadas.
 // La apertura actual conserva todos sus requisitos.
 const historico=historicoSinPausas===true;
 const horariosValidos=x=>(historico&&x.config_hora_entrada===null||hora(x.config_hora_entrada))&&(historico&&x.config_hora_salida===null||hora(x.config_hora_salida))&&(x.config_hora_entrada===null||x.config_hora_salida===null||x.config_hora_entrada<x.config_hora_salida);
 if(!mismasClaves(s,campos)||s.config_dia_semana!==["domingo","lunes","martes","miercoles","jueves","viernes","sabado"][new Date(fecha+"T12:00:00Z").getUTCDay()]||
 !num(s.config_minutos_dia,1440,true)||!num(s.config_horas_semana,168)||typeof s.config_es_dia_laborable!=="boolean"||
 s.config_es_dia_laborable!==(s.config_minutos_dia>0)||!horariosValidos(s)||
 !["config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_asuntos_propios_horas"].every(k=>num(s[k],1440,true))||
 !num(s.config_jornada_max_horas,24)||(!historico&&s.config_jornada_max_horas<=0)||!num(s.config_vacaciones_anuales,366,true)||
 !["config_precio_extra","config_precio_extra_festiva"].every(k=>num(s[k],100000))||!(historico&&s.config_precio_extra_nocturna===null||num(s.config_precio_extra_nocturna,100000))||
 !["config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"].every(k=>texto(s[k])))throw fallo("ZX_CONFIG_INVALIDA");
 return {...s};
}
export function planificarApertura({peticion:r,identidad:p,condiciones:c,historial:h,ahora}){
 if(!mismasClaves(r,["jornada_id","operacion_id","fecha","confirmar_continuacion"])||!id(r.jornada_id)||!id(r.operacion_id)||r.jornada_id===r.operacion_id||!instante(r.fecha)||typeof r.confirmar_continuacion!=="boolean")throw fallo("ZX_PETICION_INVALIDA");
 if(p?.entorno!=="pruebas"||p.empresa_id!=="allcalor-pruebas"||!id(p.usuario_id)||!id(p.propietario)||!id(p.sesion_id)||p.sesion_vigente!==true||p.fichaje_autorizado!==true)throw fallo("ZX_SESION_INVALIDA");
 if(!instante(ahora)||Date.parse(r.fecha)>Date.parse(ahora)||fechaLocal(r.fecha)!==fechaLocal(ahora))throw fallo("ZX_FECHA_NO_ADMITIDA");
 const fecha=fechaLocal(r.fecha);
 // Ventana del piloto, no interpretación normativa del trabajo nocturno.
 const partes=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(r.fecha));
 if(partes<"06:00"||partes>="22:00")throw fallo("ZX_TRAMO_NOCTURNO_PENDIENTE");
 if(c?.usuario_id!==p.usuario_id||c.empresa_id!==p.empresa_id||c.fecha!==fecha||c.verificado!==true||c.calendario_verificado!==true||c.ausencias_verificadas!==true||c.sin_ausencias!==true||c.horario_verificado!==true||c.bloquear_fichaje!==false||typeof c.festivo!=="boolean"||!instante(c.leida_en)||Date.parse(c.leida_en)>Date.parse(ahora)||Date.parse(ahora)-Date.parse(c.leida_en)>30000)throw fallo("ZX_CONDICIONES_NO_VERIFICADAS");
 const s=snapshot(c.snapshot,fecha);
 if(!num(c.objetivo_seg,86400,true)||c.objetivo_seg!==(c.festivo?0:s.config_minutos_dia*60)||(!c.festivo&&!s.config_es_dia_laborable))throw fallo("ZX_OBJETIVO_CONTRADICTORIO");
 if(c.festivo?(!texto(c.tipo_festivo)):c.tipo_festivo!==null)throw fallo("ZX_CALENDARIO_INVALIDO");
 if(h?.usuario_id!==p.usuario_id||h.empresa_id!==p.empresa_id||h.fecha!==fecha||h.verificado!==true||h.cobertura_completa!==true||h.jornadas_abiertas!==0||h.conflicto_operacion!==false||!Array.isArray(h.cerradas)||!instante(h.leida_en)||Date.parse(h.leida_en)>Date.parse(ahora)||Date.parse(ahora)-Date.parse(h.leida_en)>30000)throw fallo("ZX_HISTORIAL_NO_VERIFICADO");
 if(h.cerradas.length>0&&r.confirmar_continuacion!==true)throw fallo("ZX_CONTINUACION_REQUIERE_CONFIRMACION");
 let objetivo=c.objetivo_seg,continuacion=false,cambio=false,previo=null;
 for(const j of h.cerradas){
  if(j.usuario_id!==p.usuario_id||j.empresa_id!==p.empresa_id||j.fecha!==fecha||j.estado!=="cerrada"||j.config_origen!=="snapshot_jornada_v1"||!id(j.operacion_id)||!instante(j.entrada)||!instante(j.salida)||Date.parse(j.salida)<=Date.parse(j.entrada)||Date.parse(j.salida)>Date.parse(r.fecha)||previo&&Date.parse(j.entrada)<Date.parse(previo.salida)||!num(j.segundos_objetivo,86400,true)||!num(j.segundos_trabajados,86400,true)||j.tipo_ausencia!=null||j.minutos_justificados!==0||j.es_festivo!==c.festivo)throw fallo("ZX_HISTORIAL_CONTRADICTORIO");
  const anterior=snapshot(Object.fromEntries(campos.map(k=>[k,j[k]])),fecha);
  previo=j;cambio=campos.some(k=>anterior[k]!==s[k]);
 }
 if(previo&&!cambio){
  continuacion=true;objetivo=Math.max(0,previo.segundos_objetivo-Math.min(previo.segundos_trabajados,previo.segundos_objetivo));
 }
 // Bloquear el cero ordinario ambiguo hasta corregir el recálculo principal.
 if(!c.festivo&&objetivo===0)throw fallo("ZX_OBJETIVO_CERO_REQUIERE_REVISION");
 const mins=continuacion?Math.ceil(objetivo/60):Math.floor(objetivo/60);
 const jornada={...s,config_origen:"snapshot_jornada_v1",config_copiada_en:ahora,usuario_id:p.usuario_id,empresa_id:p.empresa_id,operacion_id:r.jornada_id,estado:"abierta",fecha,entrada:r.fecha,salida:null,created_at:ahora,es_festivo:c.festivo,tipo_festivo:c.tipo_festivo,tipo_ausencia:null,solicitud_id:null,minutos_justificados:0,segundos_objetivo:objetivo,segundos_faltantes:objetivo,minutos_objetivo:mins,minutos_faltantes:mins,segundos_trabajados:0,segundos_descanso:0,segundos_comida:0,segundos_extra:0,minutos_trabajados:0,minutos_descanso:0,minutos_comida:0,minutos_extra:0,horas_extra:0};
 return {version:ZX_VERSION,jornada,fichaje:{usuario_id:p.usuario_id,empresa_id:p.empresa_id,jornada_operacion_id:r.jornada_id,operacion_id:r.operacion_id,tipo:"entrada",created_at:r.fecha,fecha:r.fecha},continuacion,cambio_configuracion:!!previo&&cambio,escritura_permitida:false};
}
