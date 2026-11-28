// V1001. Paquete mínimo de pruebas: no copiar app.html, backend_config ni datos de producción.
import {mkdir,copyFile,readFile,access} from "node:fs/promises";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
export const ARCHIVOS_SERVIDOR=Object.freeze([
  "server/fichaje/api_continuacion.mjs",
  "server/fichaje/arranque_cloud.mjs",
  "server/fichaje/autorizar.mjs",
  "server/fichaje/cerrar_continuacion.mjs",
  "server/fichaje/insertar_continuacion.mjs",
  "server/fichaje/lectura_cierre.mjs",
  "server/fichaje/salud_cloud.mjs",
  "server/fichaje/entrada_cloud.mjs",
  "server/fichaje/vercel_cloud.mjs",
  "server/informes/identidad.mjs",
  "src/core/fichaje_offline_cierre.mjs",
  "src/core/fichaje_offline_cola.mjs",
  "src/core/fichaje_offline_continuacion.mjs",
  "src/core/fichaje_offline_envio.mjs",
  "src/core/fichaje_offline_estado.mjs",
  "src/core/fichaje_offline_resumen.mjs",
  "src/core/fichaje_sync_identidad.mjs"
]);
export const ARCHIVOS_PREVIEW=Object.freeze([
  "api/salud.mjs",
  "api/fichaje/continuacion.mjs",
  "package.json",
  "vercel.json",
  "public/index.html",
  "public/diagnostico.css",
  "public/diagnostico.mjs"
]);
const repo=fileURLToPath(new URL("../../",import.meta.url));
export async function prepararFichajeCloud(destino){
 if(!destino)throw Error("Falta directorio nuevo");
 const dir=resolve(destino);
 try{await access(dir);throw Error("El directorio ya existe; no sobrescribir");}catch(e){if(e.code!=="ENOENT")throw e;}
 await mkdir(dir,{recursive:true});
 async function copiar(origen,ruta){await mkdir(dirname(join(dir,ruta)),{recursive:true});await copyFile(join(repo,origen),join(dir,ruta));}
 for(const ruta of ARCHIVOS_SERVIDOR)await copiar(ruta,ruta);
 for(const ruta of ARCHIVOS_PREVIEW)await copiar("tests/preview/fichaje-cloud/"+ruta,ruta);
 try{await access(join(repo,"tests/preview/fichaje-cloud/package-lock.json"));await copiar("tests/preview/fichaje-cloud/package-lock.json","package-lock.json");}catch(e){if(e.code!=="ENOENT")throw e;}
 for(const ruta of ARCHIVOS_SERVIDOR){
  const texto=await readFile(join(dir,ruta),"utf8");
  for(const m of texto.matchAll(/(?:import|export)\s+(?:[^\n;]*?\s+from\s+)?["'](\.[^"']+)["']/g))await access(resolve(dirname(join(dir,ruta)),m[1]));
 }
 return dir;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await prepararFichajeCloud(process.argv[2]);
