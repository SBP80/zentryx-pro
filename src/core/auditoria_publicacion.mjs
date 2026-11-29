// V1001: evaluación de seguridad y paridad de esquema. No modifica la base.
// Los permisos de catálogo no prueban acceso HTTP ni autorizan a revocar a ciegas.
// Un resultado favorable tampoco sustituye pruebas de RLS, Auth, Storage ni Safari.
export const ZX_VERSION="1001";
const bool=x=>typeof x==="boolean";
const entero=x=>Number.isSafeInteger(x)&&x>=0;
const nombre=x=>typeof x==="string"&&x.length>0;
const exigir=(x)=>{if(!x)throw Error("Auditoría inválida o incompleta");};
function validar(x){
 exigir(x?.version===1&&Array.isArray(x.relaciones)&&x.relaciones.length>0&&Array.isArray(x.columnas)&&Array.isArray(x.funciones));
 const vistos=new Set(),map=new Map(),cs=new Set(),fs=new Set();
 for(const r of x.relaciones){
  exigir(nombre(r.objeto)&&["r","p","v","m","f"].includes(r.tipo)&&["anon","authenticated"].includes(r.rol)&&["rls","rls_forzado","lectura","insercion","edicion","borrado","vista_invocador"].every(k=>bool(r[k]))&&entero(r.politicas_directas)&&entero(r.politicas_abiertas)&&r.politicas_abiertas<=r.politicas_directas);
  const k=JSON.stringify([r.objeto,r.rol]);exigir(!vistos.has(k));vistos.add(k);
  if(map.has(r.objeto))exigir(map.get(r.objeto)===r.tipo);else map.set(r.objeto,r.tipo);
 }
 exigir(vistos.size===2*map.size);
 for(const c of x.columnas){
  const k=JSON.stringify([c.objeto,c.columna]);exigir(map.has(c.objeto)&&nombre(c.columna)&&nombre(c.tipo)&&bool(c.no_nulo)&&["","a","d"].includes(c.identidad)&&["","s","v"].includes(c.generada)&&!cs.has(k));cs.add(k);
 }
 for(const o of map.keys())exigir(x.columnas.some(c=>c.objeto===o));
 for(const f of x.funciones){const k=JSON.stringify([f.objeto,f.argumentos]);exigir(nombre(f.objeto)&&typeof f.argumentos==="string"&&bool(f.security_definer)&&bool(f.anon)&&bool(f.authenticated)&&!fs.has(k));fs.add(k);}
 return map;
}
const clave=c=>JSON.stringify([c.objeto,c.columna]);
const firma=c=>JSON.stringify([c.tipo,c.no_nulo,c.identidad,c.generada]);
export function evaluarPublicacion(produccion,pruebas){
 const p=validar(produccion),t=validar(pruebas);
 const ausentes=[...p.keys()].filter(k=>!t.has(k)).sort();
 const tipoDistinto=[...p.keys()].filter(k=>t.has(k)&&t.get(k)!==p.get(k)).sort();
 const columnas=new Map(pruebas.columnas.map(c=>[clave(c),c]));
 const columnasAusentes=[],columnasDistintas=[];
 for(const c of produccion.columnas){if(!t.has(c.objeto))continue;const d=columnas.get(clave(c));if(!d)columnasAusentes.push({objeto:c.objeto,columna:c.columna});else if(firma(c)!==firma(d))columnasDistintas.push({objeto:c.objeto,columna:c.columna});}
 const disponibles=new Set(pruebas.funciones.map(f=>JSON.stringify([f.objeto,f.argumentos])));
 const funcionesAusentes=produccion.funciones.filter(f=>!disponibles.has(JSON.stringify([f.objeto,f.argumentos]))).map(f=>({objeto:f.objeto,argumentos:f.argumentos}));
 const riesgo=x=>({
  privilegiosAnon:x.relaciones.filter(r=>r.rol==="anon"&&(r.lectura||r.insercion||r.edicion||r.borrado)).length,
  tablasSinRls:x.relaciones.filter(r=>r.rol==="anon"&&["r","p"].includes(r.tipo)&&!r.rls&&(r.lectura||r.insercion||r.edicion||r.borrado)).length,
  politicasAbiertas:x.relaciones.filter(r=>r.rol==="anon"&&r.politicas_abiertas>0&&(r.lectura||r.insercion||r.edicion||r.borrado)).length,
  vistasSinInvocador:x.relaciones.filter(r=>r.rol==="anon"&&r.tipo==="v"&&r.lectura&&!r.vista_invocador).length,
  definerAnon:x.funciones.filter(f=>f.security_definer&&f.anon).length
 });
 const rp=riesgo(produccion),rt=riesgo(pruebas);
 const bloqueos=[];
 if(ausentes.length||tipoDistinto.length||columnasAusentes.length||columnasDistintas.length||funcionesAusentes.length)bloqueos.push("ZX_ESQUEMA_PRUEBAS_NO_EQUIVALENTE");
 if(rp.privilegiosAnon||rp.definerAnon)bloqueos.push("ZX_ACCESO_ANONIMO_PENDIENTE_REVISION");
 if(rt.privilegiosAnon||rt.definerAnon)bloqueos.push("ZX_ACCESO_ANONIMO_PRUEBAS_PENDIENTE_REVISION");
 return {soloDiagnostico:true,aptaPublicacionAutomatica:false,bloqueos,objetosProduccion:p.size,objetosPruebas:t.size,ausentes,tipoDistinto,columnasAusentes,columnasDistintas,funcionesAusentes,riesgos:{produccion:rp,pruebas:rt}};
}
