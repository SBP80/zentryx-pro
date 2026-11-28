// Zentryx PRO - Coordinador de avisos V2.
// Una ejecución por llamada desde un programador de confianza. No instala cron.
// Nunca ficha, envía informes ni usa datos de la sesión local del navegador.
import {evaluarAvisosDoble,ejecutarAvisos} from "./avisos.mjs";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function valido(p){
 return p?.verificado===true&&typeof p.propietario==="string"&&uuid.test(p.propietario)&&typeof p.usuario_id==="string"&&uuid.test(p.usuario_id)&&typeof p.empresa_id==="string"&&p.empresa_id.length>0&&p.empresa_id.length<=200&&p.empresa_id.trim()===p.empresa_id;
}
const mismo=(a,b)=>a?.propietario===b.propietario&&a?.usuario_id===b.usuario_id&&a?.empresa_id===b.empresa_id;
const clave=p=>JSON.stringify([p.empresa_id,p.usuario_id]);
export function crearProgramadorAvisos({listarTrabajadores,leerContexto,autorizarTrabajador,almacen,emisor,reloj=Date.now,habilitado=false,maxTrabajadores=100,maxDuracionMs=45000}){
 if(![listarTrabajadores,leerContexto,autorizarTrabajador,reloj].every(f=>typeof f==="function")||
   !["preferencias","reservar","registrar"].every(k=>typeof almacen?.[k]==="function")||typeof emisor?.notificar!=="function")throw Error("Programador de avisos sin configurar.");
 if(!Number.isInteger(maxTrabajadores)||maxTrabajadores<1||maxTrabajadores>500||!Number.isInteger(maxDuracionMs)||maxDuracionMs<1000||maxDuracionMs>120000)throw Error("Límites del programador no válidos.");
 let enCurso=false;
 // Los adaptadores deben leer del servidor, sin caché ni datos del navegador.
 // leido_en refleja el final de una lectura completa de las fuentes.
 async function entrada(p){
   const actual=await autorizarTrabajador(p);
   if(!valido(actual)||!mismo(actual,p))return null;
   const preferencias=await almacen.preferencias(p.empresa_id);
   if(preferencias?.habilitado!==true)return null;
   const datos=await leerContexto(p,{ahora:new Date(reloj()).toISOString()});
   const ahora=reloj(),leido=Date.parse(datos?.leido_en);
   if(datos?.verificado!==true||!mismo(datos,p)||datos.activo!==true||
     !Number.isFinite(leido)||leido>ahora||ahora-leido>30000||
     !Array.isArray(datos.eventos)||datos.contexto?.verificado!==true)return null;
   if(datos.eventos.some(e=>!Number.isFinite(Date.parse(e?.created_at))||Date.parse(e.created_at)>ahora))return null;
   return {ahora:new Date(ahora).toISOString(),empresa_id:p.empresa_id,usuario_id:p.usuario_id,activo:true,preferencias,horario:datos.horario,control:datos.control,contexto:datos.contexto,eventos:datos.eventos,informes:datos.informes,enviados:[]};
 }
 return Object.freeze({async ejecutar(){
   const resumen={estado:"completado",trabajadores:0,omitidos:0,aceptados:0,fallidos:0,inciertos:0,errores:0};
   if(habilitado!==true)return {...resumen,estado:"desactivado"};
   if(enCurso)return {...resumen,estado:"en_curso"};
   enCurso=true;
   const inicio=reloj();
   try{
     const lista=await listarTrabajadores({limite:maxTrabajadores+1});
     // No truncar silenciosamente una lista que impediría avisar a parte de la plantilla.
     if(!Array.isArray(lista)||lista.length>maxTrabajadores)return {...resumen,estado:"limite_trabajadores",errores:1};
     const cuentas=new Map(),conflictos=new Set();
     for(const p of lista){
       if(!valido(p)){resumen.omitidos++;continue;}
       const k=clave(p);
       if(cuentas.has(k)&&!mismo(cuentas.get(k),p))conflictos.add(k);
       else cuentas.set(k,p);
     }
     for(const [k,p] of cuentas){
       if(reloj()-inicio>=maxDuracionMs){resumen.estado="limite_tiempo";break;}
       if(conflictos.has(k)){resumen.omitidos++;continue;}
       try{
         const datos=await entrada(p);
         if(!datos){resumen.omitidos++;continue;}
         resumen.trabajadores++;
         await ejecutarAvisos(datos,{
           evaluar:evaluarAvisosDoble,
           async reservar(a){
             if(reloj()-inicio>=maxDuracionMs)return false;
             // Releer las fuentes antes de consumir la reserva definitiva.
             const fresco=await entrada(p);
             if(!fresco||!evaluarAvisosDoble(fresco).some(x=>x.clave===a.clave))return false;
             if(reloj()-inicio>=maxDuracionMs)return false;
             return almacen.reservar(a);
           },
           async notificar(a){
             // Si un fichaje se registra entre reserva y envío, no enviar el aviso.
             const fresco=await entrada(p);
             if(!fresco||!evaluarAvisosDoble(fresco).some(x=>x.clave===a.clave))return {aceptado:false,rechazoDefinitivo:true};
             return emisor.notificar(a);
           },
           async registrar(k,e){
             await almacen.registrar(k,e);
             if(e==="aceptado")resumen.aceptados++;
             else if(e==="fallido")resumen.fallidos++;
             else resumen.inciertos++;
           }
         });
       }catch(_){resumen.errores++;}
     }
     return resumen;
   }catch(_){return {...resumen,estado:"error",errores:resumen.errores+1};}
   finally{enCurso=false;}
 }});
}
// La reserva SQL protege también frente a ejecuciones de procesos distintos.
// El tiempo máximo limita el inicio de trabajo nuevo, no cancela solicitudes en curso.
// Pendiente: adaptadores de fuentes laborales reales y disparador cron autenticado.
// Antes de habilitar, comprobar que el emisor y sus comprobaciones de permisos están conectados.
