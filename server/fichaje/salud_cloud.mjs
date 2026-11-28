// V1001 - Comprobación mínima del arranque remoto; solo en entorno protegido de pruebas.
// No publica ningún dato ni acepta credenciales o parámetros del cliente.
export const ZX_VERSION="1001";
export function crearComprobacionCloud({arrancar}={}){
 if(typeof arrancar!=="function")throw Error("Comprobación sin configurar");
 return async function comprobar(req){
  const u=new URL(req.url);
  const responder=(status,datos)=>new Response(JSON.stringify(datos),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
  if(u.pathname!=="/api/salud"||u.search)return responder(404,{ok:false});
  if(req.method!=="GET")return responder(405,{ok:false});
  let s;
  try{
   s=await arrancar();
   // Verificar que la API tampoco responde a un navegador sin token.
   const r=await s.atender(new Request(u.origin+"/api/fichaje/continuacion",{method:"POST"}));
   if(r.status!==401)throw Error("Protección no comprobada");
   return responder(200,{ok:true,entorno:"pruebas",version:"1001"});
  }catch(_){return responder(503,{ok:false,entorno:"pruebas",codigo:"ZX_SERVIDOR_NO_DISPONIBLE"});}
  finally{if(s)try{await s.cerrarPools();}catch(_){}}
 };
}
