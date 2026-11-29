// V1001 - Revisión autenticada de copias locales, limitada a un titular.
// No publica API, ni crea usuarios ni escribe fichajes. Desactivada por defecto.
// Las condiciones deben proceder de un proveedor privado de datos laborales históricos;
// una tarifa o una fecha enviada por el navegador no puede sustituirlo.
import {reunirCopiasLocales} from "../../src/core/fichaje_importacion_local.mjs";
import {instanteFichaje} from "../../src/core/fichaje_offline_estado.mjs";
import {crearLecturaImportacionLocal} from "./leer_importacion_local.mjs";
import {planImportacionLocal} from "./plan_importacion_local.mjs";
export const ZX_VERSION="1001";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const texto=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const objeto=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
const exacto=(x,ks)=>objeto(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fecha=x=>{if(typeof x!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(x))throw Error("Fecha no válida");return instanteFichaje(x+"T12:00:00.000Z").ms};
const denegar=()=>Object.assign(Error("Revisión no disponible"),{codigo:"ZX_ACCESO_DENEGADO"});
const error=c=>Object.assign(Error(c),{codigo:c});
const coincide=(a,b)=>a?.verificado===true&&a.usuario_id===b.usuario_id&&a.empresa_id===b.empresa_id&&a.propietario===b.propietario;
const ids=["propietario","usuario_id","empresa_id"];
export function crearRevisionImportacionLocal({habilitado=false,piloto,pool,autenticar,leerCondiciones,reloj=()=>new Date().toISOString()}={}){
 if(habilitado!==true)return async()=>{throw denegar()};
 if(!exacto(piloto,[...ids,"inicio"])||!UUID.test(piloto.propietario||"")||!UUID.test(piloto.usuario_id||"")||!texto(piloto.empresa_id)||
 typeof pool?.query!=="function"||typeof autenticar!=="function"||typeof leerCondiciones!=="function"||typeof reloj!=="function")throw Error("Revisión sin configurar");
 fecha(piloto.inicio);
 const p=Object.freeze({...piloto});
 return async function revisar(credencial,solicitud){
  const i=await autenticar(credencial);
  if(!coincide(i,p))throw denegar();
  if(!exacto(solicitud,["copias","desde","hasta"])||!Array.isArray(solicitud.copias)||!solicitud.copias.length||solicitud.copias.length>30||
   solicitud.copias.some(x=>typeof x!=="string")||solicitud.copias.reduce((n,x)=>n+x.length,0)>8*1024*1024)throw error("ZX_SOLICITUD_INVALIDA");
  const desde=fecha(solicitud.desde),hasta=fecha(solicitud.hasta),ahora=reloj();
  instanteFichaje(ahora);
  if(solicitud.desde<p.inicio||hasta<desde||hasta-desde>30*86400000)throw error("ZX_INTERVALO_INVALIDO");
  const original=Object.freeze({verificado:true,propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id});
  const copia=reunirCopiasLocales(solicitud.copias,{inicio:p.inicio,ahora});
  const seleccion=copia.jornadas.filter(j=>j.fecha>=solicitud.desde&&j.fecha<=solicitud.hasta);
  if(!seleccion.length)throw error("ZX_INTERVALO_SIN_FICHAJES");
  const fechas=[...new Set(seleccion.map(j=>j.fecha))];
  // El proveedor está en el servidor. No recibe el archivo, ni importes propuestos,
  // ni una identidad del navegador. Si no acredita las condiciones, revisar sin liquidar.
  const condiciones=await leerCondiciones({identidad:original,fechas:Object.freeze(fechas.slice()),ahora});
  if(!coincide(await autenticar(credencial),p))throw denegar();
  if(!exacto(condiciones,["usuario_id","empresa_id","dias"])||condiciones.usuario_id!==p.usuario_id||condiciones.empresa_id!==p.empresa_id||
   !Array.isArray(condiciones.dias)||condiciones.dias.length!==fechas.length||
   condiciones.dias.some(d=>!exacto(d,["fecha","verificado","condiciones"])||!fechas.includes(d.fecha)||typeof d.verificado!=="boolean")||
   new Set(condiciones.dias.map(d=>d.fecha)).size!==fechas.length)throw error("ZX_CONDICIONES_NO_VERIFICADAS");
  const mapa=new Map(condiciones.dias.map(d=>[d.fecha,d.verificado===true&&objeto(d.condiciones)?Object.freeze({...d.condiciones}):null]));
  const leerDia=crearLecturaImportacionLocal({pool,autenticar:async c=>{const a=await autenticar(c);return coincide(a,p)?original:null;},credencial});
  const resultado=await planImportacionLocal([JSON.stringify({...copia,jornadas:seleccion})],{identidad:original,inicio:p.inicio,ahora,condiciones:f=>mapa.get(f),leerDia});
  if(!coincide(await autenticar(credencial),p))throw denegar();
  return resultado;
 };
}
