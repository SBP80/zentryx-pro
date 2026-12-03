// ZX Archivo semanal de Pruebas V1001. Solo lectura; sin envío.
(function(){
"use strict";
const ZX_VERSION="1001",url="https://vgjojudvojnhmnmmlhnz.supabase.co",empresa="allcalor-pruebas",prefijo="ZX-PRUEBA-ARCHIVO-";
const e=id=>document.getElementById(id);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let sesion=null,local=null,marca=0;
function estado(s){e("estado").textContent=s;}
function vigente(){return !!(sesion&&local&&Date.now()<sesion.vence);}
function limpiar(){
 marca++;sesion=null;local=null;
 try{localStorage.removeItem("zentryx_session");}catch(_){}
 delete window.ZX_ARCHIVO_INFORMES_TRANSPORTE;
 e("clave").value="";e("archivo").hidden=true;e("acceso").hidden=false;
}
const headers=(key,token)=>({apikey:key,Authorization:"Bearer "+token,Accept:"application/json"});
async function login(correo,clave){
 const m=++marca,key=window.ZX_ARCHIVO_PRUEBAS_CONFIG?.clavePublica;
 if(typeof key!=="string"||!key.startsWith("sb_publishable_"))throw Error("La conexión de Pruebas no está configurada.");
 const r=await fetch(url+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({email:correo,password:clave}),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
 if(!r.ok)throw Error("No se pudo acceder. Comprueba la cuenta de Pruebas.");
 const s=await r.json();
 if(m!==marca)return;
 if(!uuid.test(String(s.user?.id||""))||s.user.is_anonymous!==false||s.user.role!=="authenticated"||typeof s.access_token!=="string"||!Number.isFinite(s.expires_in)||s.expires_in<=0)throw Error("Cuenta no autorizada.");
 // La identidad laboral se recibe de las filas visibles bajo RLS, no de datos del formulario.
 const q="select=propietario,usuario_id,empresa_id,tipo,comprobante&estado=eq.enviado&comprobante=like."+encodeURIComponent(prefijo+"*")+"&limit=3";
 const rr=await fetch(url+"/rest/v1/informes_semanales_archivo?"+q,{method:"GET",headers:headers(key,s.access_token),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
 if(!rr.ok)throw Error("No se pudo consultar el archivo protegido.");
 const filas=await rr.json();
 if(m!==marca)return;
 if(!Array.isArray(filas)||filas.length!==2||!filas.every(f=>f.propietario===s.user.id&&f.empresa_id===empresa&&uuid.test(String(f.usuario_id||""))&&f.usuario_id===filas[0].usuario_id&&typeof f.comprobante==="string"&&f.comprobante.startsWith(prefijo))||new Set(filas.map(f=>f.tipo)).size!==2||!filas.some(f=>f.tipo==="normales")||!filas.some(f=>f.tipo==="extras"))throw Error("El archivo de esta cuenta no contiene los dos documentos de prueba.");
 sesion={access_token:s.access_token,user:s.user,vence:Date.now()+s.expires_in*1000};
 local={id:filas[0].usuario_id,empresa_id:empresa,created_at:String(Date.now())};
 // Solo se conserva la identidad no secreta del entorno aislado para reutilizar el lector V1001.
 // La contraseña y los tokens no se guardan en localStorage.
 localStorage.setItem("zentryx_session",JSON.stringify(local));
 const t=window.ZX_crearTransporteArchivoInformes({auth:{getSession:async()=>({data:{session:vigente()?sesion:null}})},leerSesion:()=>local,validarSesion:vigente,url,clavePublica:key,fetcher:fetch.bind(window),crearBlob:b=>new Blob([b],{type:"application/pdf"})});
 window.ZX_ARCHIVO_INFORMES_TRANSPORTE=Object.freeze({simulacion:true,async listar(f){const a=await t.listar(f);return a.filter(x=>x.comprobante.startsWith(prefijo)).map(x=>({...x,estado:"simulado"}));},obtener:f=>t.obtener(f)});
 e("acceso").hidden=true;e("archivo").hidden=false;estado("Acceso correcto. Puedes consultar los PDF de prueba.");
}
limpiar();
e("login").addEventListener("submit",async ev=>{
 ev.preventDefault();e("entrar").disabled=true;estado("Comprobando acceso seguro...");
 const correo=e("correo").value.trim(),clave=e("clave").value;e("clave").value="";
 try{await login(correo,clave);}catch(err){limpiar();estado(err?.message||"No se pudo acceder.");}finally{e("entrar").disabled=false;}
});
for(const tipo of ["normales","extras"])e(tipo).addEventListener("click",()=>{if(!vigente()){limpiar();estado("Vuelve a iniciar sesión.");return;}window.ZX_abrirArchivoInformes(tipo);});
e("salir").addEventListener("click",()=>{limpiar();estado("Sesión local cerrada.");});
window.addEventListener("pagehide",ev=>{if(!ev.persisted)limpiar();});
})();
