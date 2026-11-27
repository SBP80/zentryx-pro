// Zentryx PRO - Servicio común de envío de informes V1.
// Solo servidor. Los adaptadores de identidad, validación y proveedor son obligatorios.
// No se incluyen credenciales, destinatarios reales ni acceso desde el navegador.
import {createHash} from "node:crypto";

const MAX_PDF=5*1024*1024;
const tipos=Object.freeze({normales:"correo",extras:"whatsapp"});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const digest=/^[a-f0-9]{64}$/;
function error(codigo,mensaje){return Object.assign(new Error(mensaje),{codigo});}
function exigir(v,codigo,mensaje){if(!v)throw error(codigo,mensaje);}
function texto(v,max){return typeof v==="string"&&v.trim()&&v.length<=max;}
function dia(v){
  exigir(typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v),"PERIODO","Fecha no válida.");
  const d=new Date(v+"T00:00:00Z");
  exigir(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v,"PERIODO","Fecha no válida.");
  return d;
}
function periodo(tipo,desde,hasta){
  exigir(Object.hasOwn(tipos,tipo),"TIPO","Tipo no válido.");
  const d=dia(desde),h=dia(hasta);
  exigir(d.getUTCDay()===(tipo==="normales"?1:5)&&(h-d)/86400000===(tipo==="normales"?4:6),"PERIODO","Periodo no válido.");
}
function hash(pdf){return createHash("sha256").update(pdf).digest("hex");}
function validarPDF(pdf){
  exigir(pdf instanceof Uint8Array&&pdf.byteLength>=8&&pdf.byteLength<=MAX_PDF,"PDF","Tamaño de PDF no válido.");
  const copia=Buffer.from(pdf);
  exigir(copia.subarray(0,5).toString("ascii")==="%PDF-"&&copia.subarray(-1024).includes(Buffer.from("%%EOF")),"PDF","PDF no válido.");
  return copia;
}
function mismo(r,p){return r&&r.propietario===p.propietario&&r.usuario_id===p.usuario_id&&r.empresa_id===p.empresa_id;}
function publico(r){return {id:r.id,tipo:r.tipo,desde:r.desde,hasta:r.hasta,destinatario:r.destinatario,sha256:r.sha256,estado:r.estado,enviado_en:r.enviado_en??null,comprobante:r.comprobante??null};}
function destinoValido(tipo,v){
  return texto(v,320)&&(tipo==="normales"?/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v):/^\+[1-9]\d{7,14}$/.test(v));
}
export function crearServicioEnvio({autenticar,resolverDestino,validarDocumento,archivo,proveedores}){
  exigir([autenticar,resolverDestino,validarDocumento].every(f=>typeof f==="function")&&
    ["preparar","obtener","reservar","finalizar"].every(k=>typeof archivo?.[k]==="function"),"CONFIG","Servicio no configurado.");
  async function principal(credencial){
    const p=await autenticar(credencial);
    exigir(p?.verificado===true&&typeof p.propietario==="string"&&uuid.test(p.propietario)&&texto(p.usuario_id,200)&&texto(p.empresa_id,200),"SESION","Identidad no verificada.");
    return {propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id};
  }
  async function destino(p,tipo){
    const v=await resolverDestino(p,tipo);
    exigir(destinoValido(tipo,v),"DESTINO","Destinatario no configurado.");
    exigir(typeof proveedores?.[tipos[tipo]]?.enviar==="function","PROVEEDOR","Servicio de envío no configurado.");
    return v;
  }
  async function preparar(credencial,{tipo,desde,hasta,pdf}){
    const p=await principal(credencial);
    periodo(tipo,desde,hasta);const bytes=validarPDF(pdf);
    const destinatario=await destino(p,tipo);
    const sha256=hash(bytes);
    // El adaptador debe contrastar el documento con los registros reales y los permisos.
    exigir(await validarDocumento(p,{tipo,desde,hasta,pdf:Buffer.from(bytes),sha256})===true,"DOCUMENTO","Documento pendiente de comprobar.");
    const r=await archivo.preparar({...p,tipo,desde,hasta,destinatario,pdf:bytes,sha256});
    exigir(mismo(r,p)&&r.tipo===tipo&&r.desde===desde&&r.hasta===hasta&&r.sha256===sha256&&r.destinatario===destinatario,"CONFLICTO","Ya existe un documento distinto para este periodo.");
    return publico(r);
  }
  async function confirmar(credencial,{id,sha256}){
    const p=await principal(credencial);
    exigir(typeof id==="string"&&uuid.test(id)&&typeof sha256==="string"&&digest.test(sha256),"DOCUMENTO","Identificador no válido.");
    const r=await archivo.obtener(p,id);
    exigir(mismo(r,p)&&r.sha256===sha256,"DOCUMENTO","Documento no disponible.");
    if(r.estado!=="preparado")return publico(r);
    periodo(r.tipo,r.desde,r.hasta);
    const destinatario=await destino(p,r.tipo);
    exigir(destinatario===r.destinatario,"DESTINO","El destinatario ha cambiado. Revisa antes de enviar.");
    const bytes=validarPDF(r.pdf);
    exigir(hash(bytes)===sha256,"PDF","El documento archivado no coincide.");
    exigir(await validarDocumento(p,{tipo:r.tipo,desde:r.desde,hasta:r.hasta,pdf:Buffer.from(bytes),sha256})===true,"DOCUMENTO","Los datos han cambiado. Revisa el documento.");
    // Solo una solicitud puede reservar un informe preparado.
    const reservado=await archivo.reservar(p,id,sha256);
    if(!reservado){
      const actual=await archivo.obtener(p,id);
      exigir(mismo(actual,p)&&actual.sha256===sha256,"DOCUMENTO","Documento no disponible.");
      if(actual.estado==="preparado")throw error("CONFLICTO","Existe otro envío para este periodo. No lo repitas.");
      return publico(actual);
    }
    try{
      const res=await proveedores[tipos[r.tipo]].enviar({idempotencia:id,destinatario,pdf:bytes,nombre:r.tipo+"_"+r.desde+"_"+r.hasta+".pdf"});
      if(res?.aceptado===true&&texto(res.comprobante,500)){
        const final=await archivo.finalizar(p,id,"enviado",res.comprobante);
        exigir(mismo(final,p)&&final.id===id&&final.sha256===sha256&&final.estado==="enviado"&&final.comprobante===res.comprobante&&final.enviado_en,"ARCHIVO","No se pudo confirmar el archivo.");
        return publico(final);
      }
      const estado=res?.rechazoDefinitivo===true&&res?.aceptado===false?"fallido":"incierto";
      const final=await archivo.finalizar(p,id,estado,null);
      exigir(mismo(final,p)&&final.estado===estado&&final.sha256===sha256,"ARCHIVO","Estado pendiente de comprobar.");
      return publico(final);
    }catch(_){
      // La llamada pudo haber salido. Nunca volver a llamar al proveedor a ciegas.
      try{
        const actual=await archivo.obtener(p,id);
        if(mismo(actual,p)&&actual.sha256===sha256&&actual.estado==="enviado")return publico(actual);
        const final=await archivo.finalizar(p,id,"incierto",null);
        if(mismo(final,p)&&final.sha256===sha256&&final.estado==="incierto")return publico(final);
      }catch(_){}
      throw error("INCIERTO","Envío pendiente de comprobar. No lo repitas.");
    }
  }
  return Object.freeze({preparar,confirmar});
}

// Adaptador PostgreSQL para el SQL_ARCHIVO_INFORMES_V1.
// pool: conexión del servidor con las concesiones previstas para service_role.
// Todas las consultas usan parámetros; la identidad procede del servidor.
const columnas="id,propietario,usuario_id,empresa_id,tipo,desde::text as desde,hasta::text as hasta,destinatario,sha256,estado,enviado_en,comprobante";
const tabla="public.informes_semanales_archivo";
const propio="propietario=$1 and usuario_id=$2 and empresa_id=$3";
const params=p=>[p.propietario,p.usuario_id,p.empresa_id];
export function crearArchivoPostgres(pool){
  exigir(typeof pool?.query==="function"&&typeof pool?.connect==="function","CONFIG","Archivo no configurado.");
  return Object.freeze({
    async preparar(r){
      const c=await pool.connect();
      try{
        await c.query("BEGIN");
        // Un solo envío por trabajador, empresa, tipo y semana, aunque cambie el PDF.
        // Las correcciones de documentos enviados necesitarán un flujo explícito posterior.
        const clave=JSON.stringify([r.empresa_id,r.usuario_id,r.tipo,r.desde,r.hasta]);
        await c.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[clave]);
        const anteriores=await c.query("select "+columnas+" from "+tabla+" where empresa_id=$1 and usuario_id=$2 and tipo=$3 and desde=$4::date and hasta=$5::date order by creado_en desc,id desc",[r.empresa_id,r.usuario_id,r.tipo,r.desde,r.hasta]);
        // Una versión preparada no es un envío. Se puede corregir antes de confirmar.
        // Después de reservar o enviar, no se crea otra versión en esta operación.
        const bloqueante=anteriores.rows.find(x=>["enviando","incierto","enviado","fallido"].includes(x.estado));
        let fila=bloqueante||anteriores.rows.find(x=>x.sha256===r.sha256);
        if(!fila){
          const res=await c.query("insert into "+tabla+" (propietario,usuario_id,empresa_id,tipo,desde,hasta,destinatario,pdf) values ($1,$2,$3,$4,$5::date,$6::date,$7,$8) returning "+columnas,[...params(r),r.tipo,r.desde,r.hasta,r.destinatario,r.pdf]);
          fila=res.rows[0];
        }
        await c.query("COMMIT");return fila;
      }catch(e){try{await c.query("ROLLBACK");}catch(_){}throw e;}finally{c.release();}
    },
    async obtener(p,id){
      return (await pool.query("select "+columnas+",pdf from "+tabla+" where "+propio+" and id=$4", [...params(p),id])).rows[0]??null;
    },
    async reservar(p,id,sha256){
      const c=await pool.connect();
      try{
        await c.query("BEGIN");
        const fila=(await c.query("select "+columnas+" from "+tabla+" where "+propio+" and id=$4 and sha256=$5",[...params(p),id,sha256])).rows[0];
        if(!fila){await c.query("COMMIT");return false;}
        const clave=JSON.stringify([fila.empresa_id,fila.usuario_id,fila.tipo,fila.desde,fila.hasta]);
        await c.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[clave]);
        const bloqueo=await c.query("select id from "+tabla+" where empresa_id=$1 and usuario_id=$2 and tipo=$3 and desde=$4::date and hasta=$5::date and estado in ('enviando','incierto','enviado','fallido') limit 1",[fila.empresa_id,fila.usuario_id,fila.tipo,fila.desde,fila.hasta]);
        if(bloqueo.rows.length){await c.query("COMMIT");return false;}
        const r=await c.query("update "+tabla+" set estado='enviando' where "+propio+" and id=$4 and sha256=$5 and estado='preparado' returning id",[...params(p),id,sha256]);
        await c.query("COMMIT");return r.rowCount===1;
      }catch(e){try{await c.query("ROLLBACK");}catch(_){}throw e;}finally{c.release();}
    },
    async finalizar(p,id,estado,comprobante){
      exigir(["enviado","fallido","incierto"].includes(estado),"ESTADO","Estado no válido.");
      return (await pool.query("update "+tabla+" set estado=$5, comprobante=$6 where "+propio+" and id=$4 and estado in ('enviando','incierto') returning "+columnas,[...params(p),id,estado,comprobante])).rows[0]??null;
    }
  });
}
