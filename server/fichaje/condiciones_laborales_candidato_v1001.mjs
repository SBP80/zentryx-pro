// Resolución pura de condiciones del piloto, a partir de filas leídas por servidor.
// No concede acceso, no escribe, no interpreta la ausencia de una tabla como ausencia laboral.
export const ZX_VERSION="1002";
const dias=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"];
const falla=()=>{throw Object.assign(Error("ZX_CONFIG_NO_VERIFICADA"),{codigo:"ZX_CONFIG_NO_VERIFICADA"});};
const obj=x=>x&&typeof x==="object"&&!Array.isArray(x);
const n=(x,max,entero=false)=>{if(x===null||x===undefined||typeof x==="boolean"||typeof x==="string"&&!x.trim()||typeof x!=="number"&&typeof x!=="string")falla();const v=Number(x);if(!Number.isFinite(v)||v<0||v>max||entero&&!Number.isInteger(v))falla();return v;};
const str=x=>{if(typeof x!=="string"||!x.trim()||x.length>200)falla();return x.trim();};
const hora=x=>{if(typeof x!=="string"||!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(x))falla();return x.length===5?x+":00":x;};
// Primera variante: usuario con los cinco bloques heredados, sin catálogo
// personalizado. No extrapolar a otros perfiles: quedan explícitamente bloqueados.
export function resolverCondicionesLaborales({empresa,horario,fecha}={}){
 if(!obj(empresa)||empresa.empresa_id!=="allcalor-pruebas"||!obj(empresa.laboral)||!obj(horario)||horario.activo!==true||!obj(horario.laboral_meta))falla();
 const base=empresa.laboral,m=horario.laboral_meta;
 if(m.inicializado!==true||!["jornada","convenio","vacaciones","asuntos","calendario"].every(k=>m["hereda_"+k]===true)||!Array.isArray(base.convenios)||base.convenios.length!==0||base.convenio_verificado!==true||base.fuente_festivos!=="oficial_verificada")falla();
 if(typeof fecha!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(fecha)||!Number.isFinite(Date.parse(fecha+"T12:00:00Z"))||new Date(fecha+"T12:00:00Z").toISOString().slice(0,10)!==fecha||Number(base.anio)!==Number(fecha.slice(0,4))||Number(horario.anio)!==Number(base.anio)||typeof base.convenio_vigencia_desde!=="string"||typeof base.convenio_vigencia_hasta!=="string"||fecha<base.convenio_vigencia_desde||fecha>base.convenio_vigencia_hasta)falla();
 const dia=dias[new Date(fecha+"T12:00:00Z").getUTCDay()];
 const semana=Object.fromEntries(dias.map(k=>[k,n(base[k],1440,true)]));
 const minutos=semana[dia],entrada=hora(horario.entrada??horario.hora_entrada),salida=hora(horario.salida??horario.hora_salida);
 if(entrada>=salida)falla();
 const tarifa=k=>n(horario[k]??base[k],100000);
 return {config_dia_semana:dia,config_minutos_dia:minutos,config_horas_semana:Number((Object.values(semana).reduce((a,b)=>a+b,0)/60).toFixed(2)),config_hora_entrada:entrada,config_hora_salida:salida,
 // Campos dependientes del control individual se dejan pendientes del adaptador,
 // no se declaran verificados ni se inventa una jornada máxima.
 config_descanso_max:n(horario.descanso_min??horario.minutos_descanso,1440,true),config_es_dia_laborable:minutos>0,
 config_vacaciones_anuales:n(base.vacaciones,366,true),config_asuntos_propios_horas:n(base.asuntos_horas,1440,true),
 config_precio_extra:tarifa("precio_extra"),config_precio_extra_nocturna:tarifa("precio_extra_nocturna"),config_precio_extra_festiva:tarifa("precio_extra_festiva"),
 config_pais:str(base.pais),config_comunidad:str(base.comunidad),config_provincia:str(base.provincia),config_localidad:str(base.localidad),config_convenio:str(base.convenio)};
}

// Completa el snapshot de apertura con la fila de control del mismo usuario.
// Sigue siendo una función pura: el adaptador deberá acreditar la lectura,
// unicidad, calendario, ausencias e identidad dentro de la transacción.
export function resolverSnapshotApertura({empresa,horario,control,fecha}={}){
 if(!obj(horario)||!obj(control)||typeof horario.usuario_id!=="string"||!horario.usuario_id.trim())falla();
 const ids=[control.user_id,control.usuario_id].filter(v=>v!==null&&v!==undefined);
 if(!ids.length||ids.some(v=>v!==horario.usuario_id))falla();
 if([horario,control].some(v=>v.empresa_id!=null&&v.empresa_id!==empresa?.empresa_id))falla();
 // Precedencia idéntica a crearSnapshotConfiguracion del módulo Fichaje.
 const h={...horario,entrada:control.entrada??control.hora_entrada??horario.entrada??horario.hora_entrada,
  salida:control.salida??control.hora_salida??horario.salida??horario.hora_salida,
  descanso_min:control.descanso_max??control.descanso_min??horario.descanso_min??horario.minutos_descanso};
 const parcial=resolverCondicionesLaborales({empresa,horario:h,fecha});
 const max=n(control.jornada_max_horas,24);
 if(max<=0)falla();
 return {...parcial,config_margen_entrada:n(control.margen_entrada,1440,true),
  config_margen_salida:n(control.margen_salida,1440,true),config_comida_max:n(control.comida_max,1440,true),
  config_jornada_max_horas:max};
}
