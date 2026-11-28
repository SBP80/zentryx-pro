// Zentryx PRO - Fuentes laborales de avisos V3.
// Lecturas del servidor, sin caché ni escrituras. No activa módulos retirados.
import {periodoAviso} from "./avisos.mjs";
// Validación separada del formato UUID para evitar aceptar identificadores arbitrarios.
const esUUID=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const dias=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"];
const objeto=v=>v&&typeof v==="object"&&!Array.isArray(v)?v:{};
const normal=v=>String(v??"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim();
const hora=v=>typeof v==="string"&&/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(v)?v.slice(0,5):null;
function fechaMadrid(ahora){
 const d=new Date(ahora);
 if(!Number.isFinite(d.getTime()))throw Error("Fecha no válida.");
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day;
}
function identidad(p){
 if(p?.verificado!==true||!esUUID(p.propietario)||!esUUID(p.usuario_id)||typeof p.empresa_id!=="string"||!p.empresa_id.trim())throw Error("Identidad no verificada.");
}
export function resolverHorarioAvisos(base,h,fecha){
 const b=objeto(base),x=objeto(h),m=objeto(x.laboral_meta),pro=m.inicializado===true||Number(m.version||0)>=1;
 const dia=dias[new Date(fecha+"T12:00:00Z").getUTCDay()];
 if(!dia)throw Error("Fecha de horario no válida.");
 const v=pro?(m.hereda_jornada===true?b[dia]:(objeto(m.jornada_propia)[dia]??x[dia]??b[dia])):(x[dia]??b[dia]);
 const objetivoMin=v!==null&&v!==undefined&&v!==""?Number(v):null;
 if(!Number.isInteger(objetivoMin)||objetivoMin<0||objetivoMin>1440)throw Error("Jornada sin configurar.");
 const geo={};
 for(const k of ["pais","comunidad","provincia","localidad"]){
  const personal=pro?(m.hereda_calendario===true?null:(objeto(m.calendario_propio)[k]??x[k])):x[k];
  geo[k]=String(personal??b[k]??"");
 }
 // Usar exclusivamente horas guardadas, sin convertir la duración en una hora de inicio.
 // Una hora personal no válida no se confunde con un valor ausente.
 const comida=v=>v===null||v===undefined?null:(hora(v)??"");
 return {objetivoMin,geo,horario:{entrada:hora(x.entrada)||hora(x.hora_entrada)||hora(x.hora_inicio),salida:hora(x.salida)||hora(x.hora_salida)||hora(x.hora_fin),inicio_comida:comida(x.inicio_comida),fin_comida:comida(x.fin_comida)}};
}
export function aplicaFestivoAvisos(f,g){
 const amb=normal(f.ambito||f.tipo||(f.origen==="empresa"?"empresa":"nacional")),pais=normal(f.pais);
 if(pais&&pais!==normal(g.pais))return false;
 if(amb==="nacional")return true;
 const campo={autonomico:"comunidad",provincial:"provincia",local:"localidad"}[amb];
 if(campo)return !!normal(f[campo])&&normal(f[campo])===normal(g[campo]);
 if(amb==="empresa")return ["comunidad","provincia","localidad"].every(k=>!normal(f[k])||normal(f[k])===normal(g[k]));
 return false;
}
export function crearFuentesLaboralesAvisos(pool,{reloj=Date.now}={}){
 if(typeof pool?.connect!=="function")throw Error("Fuentes laborales sin configurar.");
 return Object.freeze({async leerContexto(p,{ahora}){
  identidad(p);
  const fecha=fechaMadrid(ahora),inicio=reloj(),uid=p.usuario_id,eid=p.empresa_id;
  const cliente=await pool.connect();
  try{
   await cliente.query("begin isolation level repeatable read read only");
   const q=async(sql,params)=>{const r=await cliente.query(sql,params);if(!Array.isArray(r.rows))throw Error("Lectura incompleta.");return r.rows;};
   const u=await q("select id::text as id,empresa_id,activo,estado from public.usuarios where id=$1::uuid and empresa_id=$2",[uid,eid]);
   if(u.length!==1||u[0].activo!==true||normal(u[0].estado)!=="activo"){await cliente.query("rollback");return null;}
   const b=await q("select laboral from public.config_empresa where empresa_id=$1",[eid]);
   if(b.length!==1||!b[0].laboral)throw Error("Configuración laboral no disponible.");
   const h=await q("select entrada,salida,hora_entrada::text,hora_salida::text,hora_inicio,hora_fin,inicio_comida::text,fin_comida::text,lunes,martes,miercoles,jueves,viernes,sabado,domingo,pais,comunidad,provincia,localidad,laboral_meta from public.horarios_usuario where usuario_id=$1 and activo=true order by actualizado_en desc nulls last,id limit 2",[uid]);
   if(h.length>1)throw Error("Hay varios horarios activos.");
   const r=resolverHorarioAvisos(b[0].laboral,h[0],fecha);
   const fest=await q("select pais,comunidad,provincia,localidad,ambito,tipo,origen from public.festivos where fecha=$1::date and (empresa_id=$2 or empresa_id is null or empresa_id='')",[fecha,eid]);
   const aus=await q("select 1 from public.solicitudes_laborales where usuario_id=$1 and estado='aprobada' and fecha_inicio<=$2::date and fecha_fin>=$2::date limit 1",[uid,fecha]);
   const anteriores=await q("select 1 from public.jornadas where usuario_id=$1 and estado='abierta' and fecha<$2::date limit 1",[uid,fecha]);
   if(anteriores.length)throw Error("Jornada anterior abierta.");
   const eventos=await q("select f.tipo,f.created_at from public.fichajes f left join public.jornadas j on j.id=f.jornada_id and j.usuario_id=f.usuario_id where f.usuario_id=$1 and (j.fecha=$2::date or (f.created_at at time zone 'Europe/Madrid')::date=$2::date) order by f.created_at,f.id limit 1001",[uid,fecha]);
   if(eventos.length>1000)throw Error("Demasiados fichajes para una lectura completa.");
   const informes={};
   for(const tipo of ["normales","extras"]){
    const per=periodoAviso(tipo,fecha);if(!per)continue;
    // El archivo semanal es una fase separada, aún no instalada en producción.
    // Si falta, no emitir avisos de documentos ni bloquear los avisos de fichaje.
    const disponible=await q("select to_regclass('public.informes_semanales_archivo') is not null as disponible",[]);
    if(disponible.length!==1||typeof disponible[0].disponible!=="boolean")throw Error("No se pudo verificar el archivo semanal.");
    if(!disponible[0].disponible)continue;
    const j=await q("select count(*)::int as total,count(*) filter(where estado is distinct from 'cerrada' or entrada is null or salida is null)::int as abiertas from public.jornadas where usuario_id=$1 and fecha between $2::date and $3::date",[uid,per.desde,per.hasta]);
    const ar=await q("select estado from public.informes_semanales_archivo where empresa_id=$1 and usuario_id=$2 and propietario=$3::uuid and tipo=$4 and desde=$5::date and hasta=$6::date",[eid,uid,p.propietario,tipo,per.desde,per.hasta]);
    const bloqueado=ar.some(x=>x.estado!=="preparado");
    informes[tipo]={...per,verificado:true,pendiente:!bloqueado,sinJornadasAbiertas:j[0]?.abiertas===0,tieneDatos:j[0]?.total>0,estado:bloqueado?"bloqueado":"pendiente"};
   }
   await cliente.query("commit");
   if(reloj()-inicio>30000||fechaMadrid(reloj())!==fecha)return null;
   return {...p,activo:true,leido_en:new Date(reloj()).toISOString(),horario:r.horario,control:null,contexto:{fecha,verificado:true,festivo:fest.some(f=>aplicaFestivoAvisos(f,r.geo)),ausencia:aus.length>0,bloquearFichaje:aus.length>0,objetivoMin:r.objetivoMin},eventos:eventos.map(e=>({tipo:e.tipo,created_at:new Date(e.created_at).toISOString()})),informes};
  }catch(e){try{await cliente.query("rollback");}catch(_){}throw e;}finally{cliente.release();}
 }});
}
