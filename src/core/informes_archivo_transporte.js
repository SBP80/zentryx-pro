// ZENTRYX PRO - TRANSPORTE DE LECTURA DEL ARCHIVO V1001
// No inicia sesión, no cambia el backend, no escribe ni envía documentos.
// El servidor decide la autorización mediante RLS e identidad vigente.
(function(){
"use strict";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tipoValido=t=>t==="normales"||t==="extras";
function fecha(v){
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
function crear({auth,leerSesion,validarSesion,url,clavePublica,fetcher,crearBlob}){
 if(typeof auth?.getSession!=="function"||![leerSesion,validarSesion,fetcher,crearBlob].every(f=>typeof f==="function"))throw Error("Archivo sin configurar.");
 // Solo un origen HTTPS, sin rutas ni credenciales. La configuración es del alojamiento.
 if(typeof url!=="string"||!/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(url)||typeof clavePublica!=="string"||!clavePublica.trim())throw Error("Servidor no válido.");
 const base=url+"/rest/v1/informes_semanales_archivo";
 function local(){
  const s=leerSesion();
  if(!validarSesion()||!uuid.test(String(s?.id||""))||typeof s.empresa_id!=="string"||!s.empresa_id.trim())throw Error("Necesitas una sesión válida.");
  return [s.id,s.empresa_id,String(s.created_at||"")];
 }
 async function contexto(){
  const marca=local(),r=await auth.getSession(),s=r?.data?.session;
  if(r?.error||!s||!uuid.test(String(s.user?.id||""))||s.user.is_anonymous!==false||s.user.role!=="authenticated"||typeof s.access_token!=="string"||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s.access_token))throw Error("Verifica tu cuenta para consultar el archivo.");
  if(JSON.stringify(local())!==JSON.stringify(marca))throw Error("La sesión ha cambiado.");
  return {marca,token:s.access_token,propietario:s.user.id};
 }
 async function peticion(c,params){
  const q=Object.entries(params).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");
  const res=await fetcher(base+"?"+q,{method:"GET",headers:{apikey:clavePublica,Authorization:"Bearer "+c.token,Accept:"application/json",Prefer:"count=exact"},cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
  const despues=await contexto();
  if(JSON.stringify(despues.marca)!==JSON.stringify(c.marca)||despues.token!==c.token||despues.propietario!==c.propietario)throw Error("La sesión ha cambiado.");
  if(!res?.ok)throw Error("No se pudo consultar el archivo.");
  const filas=await res.json();
  if(!Array.isArray(filas))throw Error("Respuesta de archivo no válida.");
  const final=await contexto();
  if(JSON.stringify(final.marca)!==JSON.stringify(c.marca)||final.token!==c.token||final.propietario!==c.propietario)throw Error("La sesión ha cambiado.");
  const rango=res.headers?.get?.("content-range"),total=typeof rango==="string"&&/^(?:\d+-\d+|\*)\/\d+$/.test(rango)?Number(rango.split("/")[1]):NaN;
  if(!Number.isSafeInteger(total)||total!==filas.length)throw Error("Listado incompleto. Acota las fechas y vuelve a consultar.");
  return filas;
 }
 function propia(r,c,tipo){
  return r?.estado==="enviado"&&r.tipo===tipo&&r.usuario_id===c.marca[0]&&r.empresa_id===c.marca[1]&&r.propietario===c.propietario&&uuid.test(String(r.id||""));
 }
 return Object.freeze({
  async listar({tipo,desde="",hasta=""}={}){
   if(!tipoValido(tipo)||(desde&&!fecha(desde))||(hasta&&!fecha(hasta))||(desde&&hasta&&desde>hasta))throw Error("Filtro no válido.");
   const c=await contexto(),p={select:"id,propietario,usuario_id,empresa_id,tipo,desde,hasta,enviado_en,comprobante,sha256,estado",tipo:"eq."+tipo,estado:"eq.enviado",order:"enviado_en.desc,id.desc",limit:"1000"};
   if(desde)p.hasta="gte."+desde;
   if(hasta)p.desde="lte."+hasta;
   const filas=await peticion(c,p);
   if(filas.length>1000||filas.some(r=>!propia(r,c,tipo)))throw Error("Respuesta de archivo no válida o demasiado extensa.");
   return filas.map(({id,usuario_id,tipo,desde,hasta,enviado_en,comprobante,sha256,estado})=>({id,usuario_id,tipo,desde,hasta,enviado_en,comprobante,sha256,estado}));
  },
  async obtener({id,tipo}={}){
   if(!uuid.test(String(id||""))||!tipoValido(tipo))throw Error("Informe no válido.");
   const c=await contexto(),filas=await peticion(c,{select:"id,propietario,usuario_id,empresa_id,tipo,estado,pdf",id:"eq."+id,tipo:"eq."+tipo,estado:"eq.enviado",limit:"2"});
   if(filas.length!==1||!propia(filas[0],c,tipo)||filas[0].id!==id)throw Error("Informe no disponible.");
   const v=filas[0].pdf;
   if(typeof v!=="string"||v.length<18||v.length>2+10*1024*1024||!/^\\x(?:[a-f0-9]{2})+$/i.test(v)||v.slice(2,12).toLowerCase()!=="255044462d")throw Error("PDF no válido.");
   const b=new Uint8Array((v.length-2)/2);
   for(let i=0;i<b.length;i++)b[i]=parseInt(v.slice(2+i*2,4+i*2),16);
   return crearBlob(b);
  }
 });
}
window.ZX_crearTransporteArchivoInformes=crear;
})();
