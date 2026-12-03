// ZX conexión de cola de cotejo a la pantalla de Pruebas V1001.
// Conservación local explícita; cotejo automático de solo lectura.
import {crearAlmacen,crearCola} from "./fichaje_cola_cotejo_pruebas.mjs?v=1001";
export function crearControlador({indexedDB,sesion,rpc,online,separar,mostrar}){
 const almacen=crearAlmacen(indexedDB);
 const cola=crearCola({almacen,sesion,online,cotejar:(j,g)=>{
  if(sesion()?.generacion!==g)throw Error("Sesión modificada.");
  return rpc("zx_cotejo_jornada_pruebas_v1",{p_jornada:j});
 }});
 let tarea=null;
 const actual=s=>{const a=sesion();return !!s&&a?.propietario===s.propietario&&a.generacion===s.generacion&&a.entorno==="pruebas";};
 function ejecutar(archivo){
  const s=sesion();
  if(!s||s.entorno!=="pruebas")return Promise.resolve(null);
  if(tarea){
   if(tarea.s.generacion!==s.generacion||tarea.s.propietario!==s.propietario)return Promise.resolve(null);
   if(archivo)return Promise.reject(Error("Hay una comprobación en curso."));
   return tarea.p;
  }
  const p=(async()=>{
   try{
    if(archivo){
     if(!Number.isFinite(archivo.size)||archivo.size<1||archivo.size>262144)throw Error("Selecciona una copia JSON de hasta 256 KB.");
     const dias=separar(JSON.parse(await archivo.text()));
     if(!actual(s))return null;
     for(const c of dias){
      if(!actual(s))return null;
      await cola.guardar(c.jornadas[0]);
     }
    }
    if(!actual(s))return null;
    const r=await cola.sincronizar();
    if(actual(s))mostrar(r);
    return r;
   }catch(e){
    if(actual(s))mostrar(null,"No se ha podido completar el cotejo. Conserva el JSON original.");
    return null;
   }
  })().finally(()=>{if(tarea?.p===p)tarea=null;});
  tarea={s,p};return p;
 }
 return Object.freeze({ejecutar});
}
