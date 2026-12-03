// ZX revisión de copias acumulativas V1002. Revisión y confirmación limitada; conserva la copia original.
(function(){
"use strict";
const dia=/^\d{4}-\d{2}-\d{2}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const keys=(o,n)=>!!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===n.slice().sort().join(",");
function separar(c){
 if(!keys(c,["exportado_en","version","zona","origen","jornadas"])||c.version!==1||c.zona!=="Europe/Madrid"||c.origen!=="zx_fichaje_local_provisional"||typeof c.exportado_en!=="string"||!iso.test(c.exportado_en)||!Array.isArray(c.jornadas)||c.jornadas.length<1||c.jornadas.length>31)throw Error("La copia no tiene el formato esperado.");
 const fechas=new Set(),ids=new Set();
 for(const j of c.jornadas){
  if(!keys(j,["id","fecha","festivo","eventos"])||typeof j.fecha!=="string"||!dia.test(j.fecha)||!uuid.test(String(j.id||""))||typeof j.festivo!=="boolean"||!Array.isArray(j.eventos)||j.eventos.length<1||j.eventos.length>100||fechas.has(j.fecha)||ids.has(j.id.toLowerCase()))throw Error("La copia contiene una jornada repetida o no válida.");
  fechas.add(j.fecha);ids.add(j.id.toLowerCase());
  for(const e of j.eventos){
   if(!keys(e,["id","tipo","fecha"])||!uuid.test(String(e.id||""))||typeof e.tipo!=="string"||typeof e.fecha!=="string"||!iso.test(e.fecha)||ids.has(e.id.toLowerCase()))throw Error("La copia contiene un fichaje repetido o no válido.");
   ids.add(e.id.toLowerCase());
  }
 }
 return c.jornadas.slice().sort((a,b)=>a.fecha.localeCompare(b.fecha)).map(j=>({exportado_en:c.exportado_en,version:c.version,zona:c.zona,origen:c.origen,jornadas:[j]}));
}
const mensajes=Object.freeze({ZX_COINCIDENCIAS:"Ya existe un registro o hay una coincidencia. No se ha importado.",ZX_JORNADA_INVALIDA:"Jornada actual, abierta o no admitida. No se ha importado.",ZX_CONDICIONES_NO_VERIFICADAS:"Condiciones laborales pendientes de verificar.",ZX_HUELLA_NO_CONFIRMADA:"La copia no coincide con la huella verificada.",ZX_TRAMO_NOCTURNO_PENDIENTE:"Horario nocturno pendiente de revisión.",ZX_CONFIG_INVALIDA:"Configuración laboral pendiente.",ZX_SESION_INVALIDA:"Sesión no válida.",ZX_ALCANCE_NO_AUTORIZADO:"Cuenta no autorizada."});
function interpretar(r,fecha){
 if(r?.version!=="1001"||typeof r.codigo!=="string")throw Error("Respuesta de revisión no válida.");
 if(r.codigo!=="ZX_REVISION_CORRECTA")return {fecha,correcto:false,texto:mensajes[r.codigo]||"No se pudo completar la revisión."};
 const a=r.resultado;
 if(r.guardado!==false||a?.version!==2||a.fecha!==fecha||a.escritura_permitida!==false||!/^[a-f0-9]{64}$/.test(String(a.huella||""))||!Number.isInteger(a.revision)||!Number.isInteger(a.segundos_trabajados)||a.segundos_trabajados<0||!Number.isInteger(a.minutos_extra)||a.minutos_extra<0||typeof a.importe!=="number"||!Number.isFinite(a.importe)||a.importe<0)throw Error("El servidor no ha confirmado la revisión.");
 const s=a.segundos_trabajados,tiempo=[Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(n=>String(n).padStart(2,"0")).join(":");
 return {fecha,correcto:true,texto:"Revisión correcta · "+tiempo+" trabajadas · "+Math.floor(a.minutos_extra/60)+" h "+String(a.minutos_extra%60).padStart(2,"0")+" min extra · "+a.importe.toLocaleString("es-ES",{style:"currency",currency:"EUR"})+" · Sin guardar."};
}
const piloto=new Set(["2026-12-01","2026-12-02"]);
function preparar(r,copia){
 const fecha=copia?.jornadas?.[0]?.fecha;
 if(!piloto.has(fecha)||copia.jornadas.length!==1||!interpretar(r,fecha).correcto)return null;
 const a=r.resultado;
 if(a.revision<1)return null;
 return {accion:"confirmar",copia:JSON.parse(JSON.stringify(copia)),huella:a.huella,revision:a.revision,esperado:{fecha,segundos_trabajados:a.segundos_trabajados,minutos_extra:a.minutos_extra,importe:a.importe}};
}
function confirmar(r,p){
 const a=r?.resultado;
 if(r?.version!=="1001"||r.codigo!=="ZX_IMPORTACION_GUARDADA"||r.guardado!==true||a?.version!==2||a.pendiente_commit!==undefined||a.fecha!==p.esperado.fecha||a.huella!==p.huella||a.revision!==p.revision||a.segundos_trabajados!==p.esperado.segundos_trabajados||a.minutos_extra!==p.esperado.minutos_extra||a.importe!==p.esperado.importe||a.fichajes!==2||!Number.isSafeInteger(a.jornada_id)||a.jornada_id<1||a.extra_registros!==(a.minutos_extra>0?1:0))throw Error("Guardado no confirmado. Revisa las jornadas antes de repetir.");
 return true;
}
window.ZX_REVISION_COPIAS=Object.freeze({separar,interpretar,preparar,confirmar});
})();
