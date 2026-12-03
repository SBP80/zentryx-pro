// ZX Horas extra semanal de Pruebas V1001.
// Reutiliza el cálculo existente de horas_extra.js; solo borrador.
(function(){
"use strict";
const formatoFecha=v=>v.split("-").reverse().join("/");
function zxHxFechaLocal(d){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);}
function zxHxSemana(base,desplazamiento=0){
  const d=new Date(base+"T12:00:00");
  if(!Number.isFinite(d.getTime()))throw Error("Fecha no válida.");
  d.setDate(d.getDate()-((d.getDay()+2)%7)+desplazamiento*7);
  return Array.from({length:7},(_,i)=>{const f=new Date(d);f.setDate(f.getDate()+i);return zxHxFechaLocal(f);});
}
function zxHxHora(ms,fecha){
  const d=new Date(ms),h=new Intl.DateTimeFormat("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).format(d);
  return zxHxFechaLocal(d)===fecha?h:formatoFecha(zxHxFechaLocal(d))+" "+h;
}
function zxHxNumero(v){
  return v===null||v===undefined||v===""||!Number.isFinite(Number(v))||Number(v)<0?null:Number(v);
}
function zxHxTramos(j,eventos){
  if(j.estado!=="cerrada")return null;
  let objetivo=zxHxNumero(j.segundos_objetivo);
  if(objetivo===null){const m=zxHxNumero(j.minutos_objetivo);objetivo=m===null?null:m*60;}
  if(j.es_festivo||j.tipo_festivo)objetivo=0;
  if(objetivo===null)return null;
  let restante=objetivo,estado="fuera",inicio=null,ultimo=null,entradas=0,salidas=0;
  const tramos=[],lista=eventos.slice().sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
  function cerrarTrabajo(t){
    if(inicio===null)return false;
    const seg=Math.floor((t-inicio)/1000);
    if(seg<0)return false;
    const ordinario=Math.min(restante,seg);restante-=ordinario;
    if(seg>ordinario)tramos.push({inicio:inicio+ordinario*1000,fin:t,segundos:seg-ordinario});
    inicio=null;return true;
  }
  for(const f of lista){
    const t=new Date(f.created_at).getTime();
    if(!Number.isFinite(t)||ultimo!==null&&t<ultimo)return null;
    ultimo=t;
    switch(f.tipo){
      case "entrada":if(estado!=="fuera"||entradas++)return null;estado="trabajo";inicio=t;break;
      case "inicio_comida":case "inicio_descanso":
        if(estado!=="trabajo"||!cerrarTrabajo(t))return null;
        estado=f.tipo==="inicio_comida"?"comida":"descanso";break;
      case "fin_comida":case "fin_descanso":
        if(estado!==(f.tipo==="fin_comida"?"comida":"descanso"))return null;
        estado="trabajo";inicio=t;break;
      case "salida":
        if(estado==="fuera"||salidas++)return null;
        if(estado==="trabajo"&&!cerrarTrabajo(t))return null;
        estado="fuera";break;
      default:return null;
    }
  }
  if(entradas!==1||salidas!==1||estado!=="fuera"||lista[lista.length-1]?.tipo!=="salida")return null;
  return tramos;
}
function zxHxModelo(dias,jornadas,registros,eventos,nombre,hoy=zxHxFechaLocal(new Date())){
  let totalMin=0,totalCent=0;const avisos=[];
  const filas=dias.map(fecha=>{
    let minutos=0,cent=0,pendiente=false;const tramos=[],problemas=[];
    const js=jornadas.filter(j=>String(j.fecha).slice(0,10)===fecha);
    const rs=registros.filter(r=>String(r.fecha).slice(0,10)===fecha);
    function avisar(msg){problemas.push(msg);pendiente=true;}
    for(const j of js){
      const extras=rs.filter(r=>String(r.jornada_id)===String(j.id));
      if(j.estado!=="cerrada"){avisar("Jornada abierta o pendiente");continue;}
      const t=zxHxTramos(j,eventos.filter(e=>String(e.jornada_id)===String(j.id)));
      const seg=t?t.reduce((n,x)=>n+x.segundos,0):null;
      const guardado=zxHxNumero(j.segundos_extra),minGuardado=zxHxNumero(j.minutos_extra);
      const esperado=guardado!==null?Math.floor(guardado/60):minGuardado;
      if(extras.length>1){avisar("Registros duplicados");continue;}
      if(!extras.length){
        if(esperado===null||esperado>0||seg===null||Math.floor(seg/60)>0)avisar("Revisar jornada sin registro de horas");
        continue;
      }
      const reg=extras[0],min=zxHxNumero(reg.minutos),importe=zxHxNumero(reg.importe);
      if(min===null||importe===null||!Number.isInteger(min)){avisar("Importe o duración sin confirmar");continue;}
      minutos+=min;cent+=Math.round(importe*100);
      if(seg===null||Math.floor(seg/60)!==min||esperado!==null&&esperado!==min||guardado!==null&&guardado!==seg){
        avisar("Horario pendiente de conciliar");continue;
      }
      if(min>0)tramos.push(...t);
    }
    for(const reg of rs){
      if(!js.some(j=>String(j.id)===String(reg.jornada_id)))avisar("Registro sin jornada asociada");
    }
    tramos.sort((a,b)=>a.inicio-b.inicio);
    if(problemas.length)avisos.push(formatoFecha(fecha)+": "+[...new Set(problemas)].join("; "));
    totalMin+=minutos;totalCent+=cent;
    return {fecha,minutos,cent,tramos:tramos.map(t=>({inicio:zxHxHora(t.inicio,fecha),fin:zxHxHora(t.fin,fecha)})),estado:pendiente?"Revisar":fecha>hoy?"Día futuro":minutos>0?"Registrado":"Sin horas",pendiente};
  });
  return {desde:dias[0],hasta:dias[6],nombre:String(nombre||""),filas,totalMin,totalCent,avisos};
}

function fecha(v){return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;}
function crear(m){
 if(m?.version!==2||m.definitivo!==false||m.envio_permitido!==false||m.conflicto_empresa!==false||![m.desde,m.hasta,m.hoy].every(fecha)||new Date(m.desde+"T00:00:00Z").getUTCDay()!==5||![m.jornadas,m.registros,m.eventos].every(Array.isArray))throw Error("Informe de prueba no válido.");
 const dias=Array.from({length:7},(_,i)=>new Date(Date.parse(m.desde+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
 if(m.hasta!==dias[6]||m.desde>m.hoy)throw Error("Periodo incorrecto.");
 if([...m.jornadas,...m.registros].some(r=>!dias.includes(r.fecha))||m.eventos.some(e=>!m.jornadas.some(j=>String(j.id)===String(e.jornada_id))))throw Error("Registro no pertenece al periodo.");
 const out=zxHxModelo(dias,m.jornadas,m.registros,m.eventos,"Pruebas",m.hoy);
 // Sin jornada no es sin horas confirmado. No inventa ausencias ni horarios.
 for(const f of out.filas){
  if(f.fecha>m.hoy)continue;
  if(!m.jornadas.some(j=>j.fecha===f.fecha)&&!f.pendiente){f.estado="Sin registros";f.pendiente=true;out.avisos.push(formatoFecha(f.fecha)+": Sin registros; calendario pendiente de verificar.");}
 }
 return {...out,version:1,definitivo:false,envio_permitido:false};
}
window.ZX_EXTRAS_SEMANAL_PRUEBAS=Object.freeze({crear});
})();
