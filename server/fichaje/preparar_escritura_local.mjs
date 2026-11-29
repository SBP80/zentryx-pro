// V1002 - Proyección de varias jornadas de un día conservando el objetivo restante.
// V1001 - Proyección de una jornada local cerrada hacia los campos reales de Zentryx.
// No escribe ni autoriza. Invocar solo desde el futuro servidor de importación.
// Sin ausencias y con configuración histórica común. Requiere Fichaje V3170.
// Nunca inventar GPS,
// vehículo, descansos, permisos, configuración o fecha de validación.
import {instanteFichaje} from "../../src/core/fichaje_offline_estado.mjs";
import {resumenJornadaLocal,planHorasExtraLocal} from "../../src/core/fichaje_offline_resumen.mjs";
import {fechasAgenda,agendaReal} from "../../src/core/fichaje_offline_cierre.mjs";
export const ZX_VERSION="1002";
const dias=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"];
const magnitudes=["config_minutos_dia","config_horas_semana","config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_jornada_max_horas","config_vacaciones_anuales","config_asuntos_propios_horas","config_precio_extra","config_precio_extra_nocturna","config_precio_extra_festiva"];
const cadenas=["config_pais","config_comunidad","config_provincia","config_localidad","config_convenio"];
const campos=["config_dia_semana",...magnitudes,...cadenas,"config_hora_entrada","config_hora_salida","config_es_dia_laborable"];
const objeto=v=>v&&typeof v==="object"&&!Array.isArray(v);
const exacto=(o,ks)=>objeto(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const texto=(v,max=200)=>typeof v==="string"&&v.length<=max&&!v.includes("\u0000");
const valido=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const entero=v=>Number.isSafeInteger(v)&&v>=0;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const fallo=c=>{throw Object.assign(Error(c),{codigo:c})};
const exigir=(v,c)=>{if(!v)fallo(c)};
const hora=v=>v===null||typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v);
function congelar(x){if(objeto(x)||Array.isArray(x)){for(const v of Object.values(x))congelar(v);Object.freeze(x);}return x;}
function prepararTramo({dia,identidad,trabajador,historico,ahora,objetivoRestante,continuacion=false,varias=false}={}){
 exigir(identidad?.verificado===true&&uuid.test(identidad.usuario_id||"")&&texto(identidad.empresa_id)&&identidad.empresa_id.length>0&&
 trabajador?.id===identidad.usuario_id&&trabajador.empresa_id===identidad.empresa_id&&texto(trabajador.usuario)&&trabajador.usuario.length>0&&texto(trabajador.nombre),"ZX_ACCESO_DENEGADO");
 exigir(dia?.accion==="preparar"&&Array.isArray(dia.motivos)&&!dia.motivos.length&&Array.isArray(dia.jornadas)&&dia.jornadas.length===1,"ZX_IMPORTACION_REVISION");
 const x=dia.jornadas[0],s=historico?.snapshot;
 exigir(historico?.verificado===true&&historico.usuario_id===identidad.usuario_id&&historico.empresa_id===identidad.empresa_id&&historico.fecha===dia.fecha&&historico.sinAusencias===true&&historico.festivo===dia.festivo&&
 exacto(s,campos)&&magnitudes.every(k=>valido(s[k]))&&cadenas.every(k=>texto(s[k],300))&&hora(s.config_hora_entrada)&&hora(s.config_hora_salida)&&
 entero(s.config_minutos_dia)&&s.config_minutos_dia<=1440&&s.config_es_dia_laborable===(s.config_minutos_dia>0),"ZX_HISTORICO_NO_VERIFICADO");
 exigir(/^\d{4}-\d{2}-\d{2}$/.test(dia.fecha)&&s.config_dia_semana===dias[new Date(dia.fecha+"T12:00:00Z").getUTCDay()],"ZX_HISTORICO_NO_VERIFICADO");
 exigir([ "config_margen_entrada","config_margen_salida","config_descanso_max","config_comida_max","config_vacaciones_anuales","config_asuntos_propios_horas"].every(k=>entero(s[k])&&s[k]<=2147483647),"ZX_HISTORICO_NO_VERIFICADO");
 exigir(historico.festivo?texto(historico.tipoFestivo)&&historico.tipoFestivo.length>0:historico.tipoFestivo===null,"ZX_HISTORICO_NO_VERIFICADO");
 const objetivoBase=historico.festivo?0:s.config_minutos_dia*60;
 const objetivo=objetivoRestante===undefined?objetivoBase:objetivoRestante;
 exigir(entero(objetivo)&&objetivo<=objetivoBase,"ZX_CALCULO_CONFLICTO");
 const precio=historico.festivo?s.config_precio_extra_festiva:s.config_precio_extra;
 exigir(precio>0&&Math.abs(precio*100-Math.round(precio*100))<1e-8&&Math.round(precio*100)===x.precioCentimos&&objetivo===x.objetivoSeg&&
 (historico.festivo||objetivoBase>0),"ZX_HISTORICO_NO_VERIFICADO");
 exigir(instanteFichaje(x.salida).micro<=instanteFichaje(ahora).micro,"ZX_FECHA_INVALIDA");
 const base={operacion_id:x.operacion_id,usuario_id:identidad.usuario_id,usuario:trabajador.usuario,nombre:trabajador.nombre,fecha:dia.fecha,entrada:x.entrada,
 segundos_objetivo:objetivo,es_festivo:historico.festivo,tipo_festivo:historico.tipoFestivo,solicitud_id:null,tipo_ausencia:null,minutos_justificados:0,
 observacion_laboral:"Importado de ZX Fichaje local; horas registradas en el dispositivo y configuración histórica revisada."+(continuacion?(objetivo===0?" Jornada adicional del mismo día, con el objetivo diario ya completado.":" Continuación de la jornada del mismo día. Objetivo pendiente conservado."):""),
 ...s,config_copiada_en:ahora,config_origen:"snapshot_jornada_v1",vehiculo_id:null,vehiculo_matricula:null,km_entrada:null,km_salida:null};
 const ev=x.fichajes.map(f=>({operacion_id:f.operacion_id,jornada_operacion_id:f.jornada_operacion_id,usuario_id:base.usuario_id,tipo:f.tipo,created_at:f.created_at}));
 const grupo={jornada:base,eventos:ev};
 const res=resumenJornadaLocal(grupo),plan=planHorasExtraLocal(grupo);
 exigir(res.salida===x.salida&&res.segundos_trabajados===x.trabajoSeg&&res.segundos_descanso===x.descansoSeg&&res.segundos_comida===x.comidaSeg&&res.segundos_extra===x.extraSeg&&res.minutos_extra===x.minutosExtra&&res.minutos_extra===dia.minutosExtra&&x.importeCentimos===dia.importeCentimos&&
 (plan.accion==="crear"?Math.round(plan.datos.importe*100)===dia.importeCentimos:plan.accion==="ninguna"&&dia.importeCentimos===0),"ZX_CALCULO_CONFLICTO");
 // Para varias jornadas, el orden histórico se obtiene del registro de entrada local.
 // config_copiada_en conserva el momento real de revisión de la configuración.
 const jornada={...base,...res,created_at:varias?x.entrada:ahora};
 const fichajes=ev.map(f=>({operacion_id:f.operacion_id,usuario_id:base.usuario_id,usuario:base.usuario,nombre:base.nombre,tipo:f.tipo,created_at:f.created_at,fecha:f.created_at,lat:null,lng:null,direccion:null,dispositivo:"ZX Fichaje local V1001",vehiculo_id:null,vehiculo_matricula:null,km_vehiculo:null}));
 const extra=plan.accion==="crear"?{...plan.datos,usuario_id:base.usuario_id,usuario:base.usuario,nombre:base.nombre,fecha:base.fecha,estado:"pendiente"}:null;
 const agenda=extra?agendaReal(grupo,res,{jornada_id:"POR_ASIGNAR"},fechasAgenda(grupo,res,"Europe/Madrid")):null;
 if(agenda)delete agenda.origen_id;
 return congelar({jornada,fichajes,extra,agenda});
}

// Mantiene la interfaz V1001 para una sola jornada y las pruebas ya validadas.
export function prepararEscrituraLocal(args){
 const {dia,identidad,trabajador,historico,ahora}=args||{};
 return prepararTramo({dia,identidad,trabajador,historico,ahora});
}
// El día completo es la operación indivisible. No se reparten importes inventados
// para compensar diferencias de redondeo entre la PWA y el ERP.
export function prepararEscrituraDiaLocal({dia,identidad,trabajador,historico,ahora}={}){
 exigir(dia?.accion==="preparar"&&Array.isArray(dia.motivos)&&!dia.motivos.length&&Array.isArray(dia.jornadas)&&dia.jornadas.length>0&&dia.jornadas.length<=32,"ZX_IMPORTACION_REVISION");
 if(dia.jornadas.length===1)return congelar([prepararEscrituraLocal({dia,identidad,trabajador,historico,ahora})]);
 const objetivoBase=historico?.festivo===true?0:historico?.snapshot?.config_minutos_dia*60;
 exigir(entero(objetivoBase),"ZX_HISTORICO_NO_VERIFICADO");
 let restante=objetivoBase,anterior=null,trabajo=0,minutos=0,importe=0;
 const ids=new Set(),filas=[];
 for(const x of dia.jornadas){
  exigir(objeto(x)&&uuid.test(x.operacion_id||"")&&!ids.has(x.operacion_id)&&Array.isArray(x.fichajes)&&x.fichajes.length>=2&&entero(x.trabajoSeg)&&entero(x.minutosExtra)&&entero(x.importeCentimos),"ZX_CALCULO_CONFLICTO");
  ids.add(x.operacion_id);
  const a=instanteFichaje(x.entrada).micro,b=instanteFichaje(x.salida).micro;
  exigir(a<b&&(anterior===null||a>=anterior),"ZX_CRONOLOGIA_INVALIDA");
  anterior=b;
  for(const f of x.fichajes){
   exigir(uuid.test(f?.operacion_id||"")&&!ids.has(f.operacion_id)&&f.jornada_operacion_id===x.operacion_id,"ZX_CALCULO_CONFLICTO");
   ids.add(f.operacion_id);
  }
  const fila=prepararTramo({dia:{...dia,trabajoSeg:x.trabajoSeg,minutosExtra:x.minutosExtra,importeCentimos:x.importeCentimos,jornadas:[x]},identidad,trabajador,historico,ahora,objetivoRestante:restante,continuacion:filas.length>0,varias:true});
  restante=Math.max(0,restante-fila.jornada.segundos_trabajados);
  trabajo+=fila.jornada.segundos_trabajados;minutos+=fila.jornada.minutos_extra;importe+=fila.extra?Math.round(fila.extra.importe*100):0;
  filas.push(fila);
 }
 exigir(trabajo===dia.trabajoSeg&&minutos===dia.minutosExtra&&importe===dia.importeCentimos&&minutos===Math.floor(Math.max(0,trabajo-objetivoBase)/60),"ZX_CALCULO_CONFLICTO");
 return congelar(filas);
}
