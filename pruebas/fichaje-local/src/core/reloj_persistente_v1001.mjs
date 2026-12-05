// Candidato de pruebas. No es una fuente de tiempo confiable ni autorización remota.
// El adaptador debe conservar un máximo monotónico mediante una operación atómica.
const fallo=()=>Object.assign(Error("ZX_RELOJ_LOCAL_INVALIDO"),{codigo:"ZX_RELOJ_LOCAL_INVALIDO"});
const valido=t=>Number.isSafeInteger(t)&&t>=0;
export function crearRelojPersistente({avanzarMaximo,reloj=()=>Date.now()}){
 if(typeof avanzarMaximo!=="function"||typeof reloj!=="function")throw fallo();
 let bloqueado=false,ultimo=-1,cola=Promise.resolve();
 function comprobar(){
  const tarea=cola.then(async()=>{
   try{
    if(bloqueado)throw fallo();
    const t=reloj();
    if(!valido(t)||t<ultimo)throw fallo();
    // Debe rechazar registro ausente, corrupto o superior a t; nunca inicializar offline.
    const confirmado=await avanzarMaximo(t);
    if(confirmado!==t||bloqueado)throw fallo();
    ultimo=t;
    return t;
   }catch{bloqueado=true;throw fallo();}
  });
  cola=tarea.catch(()=>{});
  return tarea;
 }
 return Object.freeze({comprobar});
}
