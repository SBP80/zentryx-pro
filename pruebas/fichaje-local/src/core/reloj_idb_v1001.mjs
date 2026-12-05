// Candidato aislado. Requiere registro previamente autorizado; no crea bases ni marcas.
const fallo=()=>Object.assign(Error("ZX_RELOJ_IDB_INVALIDO"),{codigo:"ZX_RELOJ_IDB_INVALIDO"});
export function crearAvanceRelojIDB({db,almacen,clave}){
 if(!db||typeof db.transaction!=="function"||typeof almacen!=="string"||!almacen||typeof clave!=="string"||!clave)throw fallo();
 return t=>new Promise((resolve,reject)=>{
  if(!Number.isSafeInteger(t)||t<0){reject(fallo());return;}
  let tx,escrito=false;
  try{
   tx=db.transaction(almacen,"readwrite");
   tx.onabort=()=>reject(fallo());
   tx.onerror=()=>reject(fallo());
   tx.oncomplete=()=>escrito?resolve(t):reject(fallo());
   const store=tx.objectStore(almacen);
   const req=store.get(clave);
   req.onsuccess=()=>{
    try{
     const anterior=req.result;
     if(!Number.isSafeInteger(anterior)||anterior<0||t<anterior)throw fallo();
     const escritura=store.put(t,clave);
     escritura.onsuccess=()=>{escrito=true;};
    }catch{try{tx.abort();}catch{}reject(fallo());}
   };
  }catch{try{tx?.abort();}catch{}reject(fallo());}
 });
}
