// Zentryx PRO - Motor de avisos V4. Solo calcula recordatorios; nunca ficha ni envía informes.
// Los datos de jornada, festivos, ausencias y archivo deben ser lecturas recientes del servidor.
const tipos=["entrada","inicio_comida","fin_comida","salida"];
const textos={entrada:"Recuerda fichar la entrada.",inicio_comida:"Recuerda fichar el inicio de comida.",fin_comida:"Recuerda fichar el fin de comida.",salida:"Recuerda fichar la salida.",normales:"Revisa y envía el parte de horas normales.",extras:"Revisa y envía el informe de horas extras."};
const zona="Europe/Madrid";
const iso=/^\d{4}-\d{2}-\d{2}$/;
function dia(v){if(typeof v!=="string"||!iso.test(v))return null;const d=new Date(v+"T12:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v?d:null;}
function desplazar(v,n){const d=dia(v);if(!d)return null;d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function minutos(v){if(typeof v!=="string"||!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v))return null;const [h,m]=v.split(":").map(Number);return h*60+m;}
function local(ahora){
  const d=new Date(ahora);if(!Number.isFinite(d.getTime()))throw Error("Fecha de evaluación no válida.");
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:zona,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d);
  const x=Object.fromEntries(parts.map(p=>[p.type,p.value]));
  const fecha=x.year+"-"+x.month+"-"+x.day;return {fecha,minuto:Number(x.hour)*60+Number(x.minute),dia:dia(fecha).getUTCDay()};
}
export function horarioAvisos({control,horario,preferencias}={}){
  // La entrada y salida se leen del mismo orden de precedencia que usa Fichaje.
  // La comida personal prevalece sobre la configuración general; nunca se mezclan extremos.
  const p=preferencias||{};
  const entrada=minutos(control?.entrada??control?.hora_entrada??horario?.entrada??horario?.hora_entrada);
  const salida=minutos(control?.salida??control?.hora_salida??horario?.salida??horario?.hora_salida);
  const personal=horario?.inicio_comida!=null||horario?.fin_comida!=null;
  const inicio=minutos(personal?horario.inicio_comida:p.inicio_comida),fin=minutos(personal?horario.fin_comida:p.fin_comida);
  const normal=minutos(p.informe_normales),extra=minutos(p.informe_extras);
  const margen=Number.isInteger(p.margen_min)&&p.margen_min>=0&&p.margen_min<=60?p.margen_min:0;
  // Jornada nocturna o configuración incompleta: no inventar recordatorios de fichaje.
  const valida=entrada!==null&&salida!==null&&entrada<salida;
  const comida=valida&&p.avisar_comida===true&&inicio!==null&&fin!==null&&entrada<inicio&&inicio<fin&&fin<salida;
  return {habilitado:p.habilitado===true,entrada:valida?entrada:null,salida:valida?salida:null,inicio_comida:comida?inicio:null,fin_comida:comida?fin:null,
    normales:p.avisar_normales===true?normal:null,extras:p.avisar_extras===true?extra:null,margen};
}
function analizarEventos(eventos,fecha){
  if(!Array.isArray(eventos))return null;
  let estado="fuera",ultimo=-Infinity;const hechos=new Set();
  const trans={fuera:{entrada:"dentro"},dentro:{inicio_comida:"comida",inicio_descanso:"descanso",salida:"fuera"},comida:{fin_comida:"dentro",salida:"fuera"},descanso:{fin_descanso:"dentro",salida:"fuera"}};
  for(const e of eventos){
    const t=Date.parse(e?.created_at);
    if(!Number.isFinite(t)||t<ultimo||local(t).fecha!==fecha||!Object.hasOwn(trans[estado],e.tipo))return null;
    ultimo=t;estado=trans[estado][e.tipo];hechos.add(e.tipo);
  }
  return {estado,hechos};
}
export function periodoAviso(tipo,fecha){
  const d=dia(fecha);if(!d)return null;
  if(tipo==="normales"&&d.getUTCDay()===5)return {desde:desplazar(fecha,-4),hasta:fecha};
  if(tipo==="extras"&&d.getUTCDay()===4)return {desde:desplazar(fecha,-6),hasta:fecha};
  return null;
}
export function evaluarAvisos({ahora,usuario_id,empresa_id,activo,preferencias,horario,control,contexto,eventos,informes,enviados=[]}){
  const h=horarioAvisos({control,horario,preferencias}),l=local(ahora);
  if(!h.habilitado||activo!==true||typeof usuario_id!=="string"||!usuario_id||typeof empresa_id!=="string"||!empresa_id||!contexto||contexto.verificado!==true||contexto.fecha!==l.fecha||!Array.isArray(enviados))return [];
  const avisos=[],ya=new Set(enviados),e=analizarEventos(eventos,l.fecha);
  if(!e)return [];
  const add=(tipo,periodo)=>{
    const clave=JSON.stringify([empresa_id,usuario_id,l.fecha,tipo]);
    if(!ya.has(clave))avisos.push({clave,empresa_id,usuario_id,fecha:l.fecha,tipo,titulo:tipos.includes(tipo)?"Fichaje":"Documentos semanales",mensaje:textos[tipo],...(periodo||{})});
  };
  const n=l.minuto,g=h.margen;
  // Ante ausencias parciales no se conoce qué tramo se ha autorizado: no avisar por defecto.
  const laborable=contexto.festivo===false&&contexto.ausencia===false&&contexto.bloquearFichaje===false&&Number.isFinite(contexto.objetivoMin)&&contexto.objetivoMin>0;
  if(laborable&&h.entrada!==null&&h.salida!==null){
    const ventanaEntrada=h.inicio_comida??h.salida;
    if(n>=h.entrada+g&&n<ventanaEntrada&&!e.hechos.has("entrada")&&e.estado==="fuera")add("entrada");
    if(h.inicio_comida!==null&&n>=h.inicio_comida+g&&n<h.fin_comida&&e.estado==="dentro"&&!e.hechos.has("inicio_comida"))add("inicio_comida");
    if(h.fin_comida!==null&&n>=h.fin_comida+g&&n<h.salida&&e.estado==="comida")add("fin_comida");
    if(n>=h.salida+g&&e.estado!=="fuera")add("salida");
  }
  // El informe tiene su propio calendario; si es festivo se puede enviar una semana
  // anterior con datos, pero no se avisa mientras haya jornadas abiertas.
  for(const tipo of ["normales","extras"]){
    const p=periodoAviso(tipo,l.fecha),r=informes?.[tipo];
    if(p&&h[tipo]!==null&&n>=h[tipo]&&e.estado==="fuera"&&r?.verificado===true&&r.desde===p.desde&&r.hasta===p.hasta&&r.pendiente===true&&r.sinJornadasAbiertas===true&&r.tieneDatos===true&&r.estado==="pendiente")add(tipo,p);
  }
  return avisos;
}
// El planificador real deberá reservar la clave de modo atómico en almacenamiento
// persistente antes de notificar. No se repite por fallo ambiguo de entrega.
export async function ejecutarAvisos(entrada,{reservar,notificar,registrar,evaluar=evaluarAvisos}){
  if(![reservar,notificar,registrar,evaluar].every(f=>typeof f==="function"))throw Error("Servicio de avisos sin configurar.");
  const resultado=[];
  for(const aviso of evaluar(entrada)){
    if(await reservar(aviso)!==true)continue;
    let estado="incierto";
    try{const r=await notificar(aviso);if(r?.aceptado===true)estado="aceptado";else if(r?.rechazoDefinitivo===true)estado="fallido";}catch(_){}
    await registrar(aviso.clave,estado);
    resultado.push({clave:aviso.clave,estado});
  }
  return resultado;
}

// Evaluación V2 de doble aviso. Conectada por el coordinador V2, no por el contrato V1.
// Conserva el contrato V1 del primer aviso y de documentos. El segundo tiene clave propia.
// Solo se permite el minuto programado: no acumular avisos atrasados al recuperar el servicio.
export function evaluarAvisosDoble(entrada){
  if(!entrada||!Array.isArray(entrada.eventos)||!Array.isArray(entrada.enviados??[]))return [];
  const ahora=new Date(entrada.ahora).getTime();
  if(!Number.isFinite(ahora)||entrada.eventos.some(e=>!Number.isFinite(Date.parse(e?.created_at))||Date.parse(e.created_at)>ahora))return [];
  const preferencias={...entrada.preferencias,margen_min:0};
  const h=horarioAvisos({...entrada,preferencias}),l=local(ahora),ya=new Set(entrada.enviados??[]);
  const resultado=[];
  for(const a of evaluarAvisos({...entrada,preferencias,enviados:[]})){
    if(!tipos.includes(a.tipo)){if(!ya.has(a.clave))resultado.push(a);continue;}
    const diferencia=l.minuto-h[a.tipo];
    if(diferencia!==0&&diferencia!==5)continue;
    const intento=diferencia===0?1:2;
    const clave=intento===1?a.clave:JSON.stringify([...JSON.parse(a.clave),2]);
    if(!ya.has(clave))resultado.push({...a,clave,intento});
  }
  return resultado;
}

// Identidad canónica compartida por almacén, autorización y emisor.
// Las claves históricas de cuatro elementos identifican exclusivamente el intento 1.
export function intentoAviso(a){
  if(!a||![...tipos,"normales","extras"].includes(a.tipo))return null;
  const n=a.intento===undefined?1:a.intento;
  if(n!==1&&(n!==2||!tipos.includes(a.tipo)))return null;
  const partes=[a.empresa_id,a.usuario_id,a.fecha,a.tipo];
  if(n===2)partes.push(2);
  return a.clave===JSON.stringify(partes)?n:null;
}
