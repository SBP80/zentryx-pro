// V1001. Solo consulta el diagnóstico del mismo dominio; no guarda datos ni tokens.
const $=id=>document.getElementById(id);
function mostrar(estado,titulo,detalle){document.documentElement.dataset.estado=estado;$("estado").textContent=titulo;$("detalle").textContent=detalle;}
$("comprobar").addEventListener("click",async()=>{
 const b=$("comprobar");b.disabled=true;mostrar("","Comprobando…","Consultando el servidor de pruebas.");
 try{
  const r=await fetch("/api/salud",{method:"GET",credentials:"same-origin",mode:"same-origin",cache:"no-store",redirect:"error"});
  const j=await r.json();
  if(r.ok&&j.ok===true&&j.entorno==="pruebas")mostrar("correcto","Servidor comprobado","Los tres roles de pruebas responden. Esta pantalla no registra movimientos.");
  else if(r.status===503&&j.codigo==="ZX_CLOUD_DESACTIVADO")mostrar("detenido","Servidor desactivado","El acceso a la base de datos continúa cerrado. No se ha registrado ningún fichaje.");
  else mostrar("detenido","Conexión no verificada","No se ha podido confirmar la disponibilidad del servidor.");
 }catch(_){mostrar("detenido","Sin respuesta verificable","Comprueba la conexión o el acceso a la página de pruebas.");}
 finally{b.disabled=false;}
});
