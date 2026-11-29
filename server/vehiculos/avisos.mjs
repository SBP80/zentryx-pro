// Zentryx PRO - Coordinador de avisos de Vehículos V1002. Solo servidor, sin publicar.
// Requiere SQL_AVISOS_TRANSFERENCIAS_V1 y Web Push V4. No instala cron.
// Una única reserva por operación. Una respuesta incierta nunca provoca otro envío.
import {crearEmisorWebPush} from "../informes/webpush.mjs";
import {crearAlmacenDispositivos} from "../informes/dispositivos.mjs";
export const ZX_VERSION="1002";
const uuid=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const empresa=v=>typeof v==="string"&&v.length>0&&v.length<=200&&v.trim()===v;
const mismo=(a,b)=>a?.propietario===b?.propietario&&a?.usuario_id===b?.usuario_id&&a?.empresa_id===b?.empresa_id;
const pilotoValido=p=>uuid(p?.propietario)&&uuid(p?.usuario_id)&&empresa(p?.empresa_id)&&typeof p?.huella==="string"&&/^[a-f0-9]{64}$/.test(p.huella);
const Q_PROTECCION=`select count(*)::int as total,coalesce(bool_and(c.relrowsecurity and not (
 has_table_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 or has_any_column_privilege(r.rol,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
)),false) as cerradas from (values
 ('public','usuarios'),('public','config_empresa'),('public','vehiculos'),('public','usos_vehiculos'),
 ('public','transferencias_vehiculos'),('public','vehiculos_auditoria'),
 ('zx_avisos_privado','preferencias'),('zx_avisos_privado','registro'),('zx_avisos_privado','suscripciones')
) t(esquema,nombre)
 join pg_namespace n on n.nspname=t.esquema
 join pg_class c on c.relnamespace=n.oid and c.relname=t.nombre and c.relkind='r'
 cross join (values ('anon'),('authenticated')) r(rol)`;
const Q_CUENTA=`select a.id::text as propietario,u.id::text as usuario_id,u.empresa_id,
 to_char(t.confirmado_at at time zone 'Europe/Madrid','YYYY-MM-DD') as fecha
 from public.transferencias_vehiculos t
 join public.vehiculos_auditoria h on h.id=t.id and h.accion='transferir_vehiculo' and h.vehiculo_id=t.vehiculo_id
 and h.datos->>'empresa_id'=t.empresa_id and h.datos->>'operacion_id'=t.id::text
 and h.datos->>'usuario_nuevo_id'=t.usuario_nuevo_id and h.datos->>'uso_nuevo_id'=t.uso_nuevo_id::text
 and h.datos->>'uso_anterior_id'=t.uso_anterior_id::text and h.datos->>'usuario_anterior_id'=t.usuario_anterior_id
 join public.vehiculos v on v.id::text=t.vehiculo_id and v.empresa_id=t.empresa_id
 and v.uso_actual_id=t.uso_nuevo_id and v.usuario_actual_id=t.usuario_nuevo_id and v.activo and v.en_uso
 join public.usos_vehiculos x on x.id=t.uso_nuevo_id and x.vehiculo_id=t.vehiculo_id and x.empresa_id=t.empresa_id
 and x.usuario_id=t.usuario_nuevo_id and x.estado in ('en_uso','pendiente_devolucion') and x.fin_at is null
 join public.usuarios u on u.id::text=t.usuario_nuevo_id and u.empresa_id=t.empresa_id
 join public.config_empresa c on c.empresa_id=t.empresa_id
 join auth.users a on a.raw_app_meta_data->>'zentryx_usuario_id'=u.id::text and a.raw_app_meta_data->>'zentryx_empresa_id'=u.empresa_id
 join zx_avisos_privado.preferencias p on p.empresa_id=u.empresa_id and p.habilitado
 where t.id=$1::uuid and t.estado='confirmada' and t.confirmado_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
 and u.activo and lower(btrim(u.estado))='activo' and lower(btrim(u.rol))='administrador'
 and c.modulos->'vehiculos'='true'::jsonb
 and a.role='authenticated' and a.is_anonymous=false and a.deleted_at is null and a.email_confirmed_at is not null
 and (a.banned_until is null or a.banned_until<=clock_timestamp())
 and a.raw_app_meta_data->'zentryx_informes_habilitado'='true'::jsonb
 and a.raw_app_meta_data->'zentryx_avisos_piloto'='true'::jsonb
 and a.id=$2::uuid and u.id=$3::uuid and u.empresa_id=$4
 and exists(select 1 from zx_avisos_privado.suscripciones s where s.propietario=a.id and s.usuario_id=u.id and s.empresa_id=u.empresa_id
 and s.activa and s.vence_en>clock_timestamp() and encode(sha256(convert_to(s.endpoint,'UTF8')),'hex')=$5)
 limit 2`;
// Solo operaciones confirmadas aún sin reserva, que conservan la asignación.
const Q_PENDIENTES=`select t.id::text as operacion_id
 from public.transferencias_vehiculos t
 join public.vehiculos_auditoria h on h.id=t.id and h.accion='transferir_vehiculo' and h.vehiculo_id=t.vehiculo_id
 and h.datos->>'empresa_id'=t.empresa_id and h.datos->>'operacion_id'=t.id::text
 and h.datos->>'usuario_nuevo_id'=t.usuario_nuevo_id and h.datos->>'uso_nuevo_id'=t.uso_nuevo_id::text
 and h.datos->>'uso_anterior_id'=t.uso_anterior_id::text and h.datos->>'usuario_anterior_id'=t.usuario_anterior_id
 join public.vehiculos v on v.id::text=t.vehiculo_id and v.empresa_id=t.empresa_id
 and v.uso_actual_id=t.uso_nuevo_id and v.usuario_actual_id=t.usuario_nuevo_id and v.activo and v.en_uso
 join public.usos_vehiculos x on x.id=t.uso_nuevo_id and x.vehiculo_id=t.vehiculo_id and x.empresa_id=t.empresa_id
 and x.usuario_id=t.usuario_nuevo_id and x.estado in ('en_uso','pendiente_devolucion') and x.fin_at is null
 where t.empresa_id=$1 and t.usuario_nuevo_id=$2 and t.estado='confirmada'
 and t.confirmado_at between clock_timestamp()-interval '24 hours' and clock_timestamp()
 and not exists(select 1 from zx_avisos_privado.registro r where r.tipo='vehiculo_transferido:'||t.id::text)
 order by t.confirmado_at,t.id limit $3::integer`;
const Q_RESERVAR="select zx_avisos_privado.reservar_transferencia($1::uuid) as reservado";
const Q_RESERVA="select exists(select 1 from zx_avisos_privado.registro where empresa_id=$1 and usuario_id=$2 and fecha=$3::date and tipo=$4 and intento=1 and estado='reservado') as vigente";
const Q_DISPOSITIVO=`select exists(select 1 from zx_avisos_privado.suscripciones where propietario=$1::uuid and usuario_id=$2::uuid and empresa_id=$3
 and endpoint=$4 and p256dh=$5 and auth_secret=$6 and activa and vence_en>clock_timestamp()
 and encode(sha256(convert_to(endpoint,'UTF8')),'hex')=$7) as vigente`;
const Q_RESULTADO="select zx_avisos_privado.registrar($1,$2,$3::date,$4,1,$5) as registrado";
const fechaValida=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const salida=estado=>Object.freeze({estado});
export function crearCoordinadorAvisosVehiculos({pool,piloto,habilitado=false,permitirEnvio,opcionesEmisor={},fabricaEmisor=crearEmisorWebPush,reloj=Date.now,maxOperaciones=10,maxDuracionMs=30000}={}){
 if(typeof pool?.query!=="function")throw Error("Avisos de vehículos sin configurar");
 if(habilitado!==true)return Object.freeze({async ejecutar(){return salida("desactivado");},async ejecutarPendientes(){return salida("desactivado");}});
 if(!pilotoValido(piloto)||typeof permitirEnvio!=="function"||typeof fabricaEmisor!=="function")throw Error("Piloto de vehículos sin configurar");
 if(typeof reloj!=="function"||!Number.isInteger(maxOperaciones)||maxOperaciones<1||maxOperaciones>20||
 !Number.isInteger(maxDuracionMs)||maxDuracionMs<1000||maxDuracionMs>60000)throw Error("Límites de avisos no válidos");
 let enCurso=false;
 const destino=Object.freeze({propietario:piloto.propietario,usuario_id:piloto.usuario_id,empresa_id:piloto.empresa_id,huella:piloto.huella});
 const baseDispositivos=crearAlmacenDispositivos(pool);
 const consultar=async(q,args)=>{const r=await pool.query(q,args);return r.rows?.length===1?r.rows[0]:null;};
 async function cuenta(op){
  if(await permitirEnvio()!==true)return null;
  const seguridad=await consultar(Q_PROTECCION,[]);
  if(seguridad?.total!==18||seguridad.cerradas!==true)return null;
  const p=await consultar(Q_CUENTA,[op,destino.propietario,destino.usuario_id,destino.empresa_id,destino.huella]);
  return mismo(p,destino)&&fechaValida(p.fecha)?Object.freeze({verificado:true,propietario:p.propietario,usuario_id:p.usuario_id,empresa_id:p.empresa_id,fecha:p.fecha}):null;
 }
 async function ejecutar(op){
  if(!uuid(op))return salida("invalido");
  let a,params;
  try{
   const p=await cuenta(op);
   if(!p)return salida("omitido");
   a=Object.freeze({tipo:"vehiculo_transferido",empresa_id:p.empresa_id,usuario_id:p.usuario_id,fecha:p.fecha,intento:1,operacion_id:op,clave:JSON.stringify([p.empresa_id,p.usuario_id,"vehiculo_transferido",op])});
   params=[a.empresa_id,a.usuario_id,a.fecha,"vehiculo_transferido:"+op];
   // Si la respuesta de la reserva es ambigua, no se envía.
   const r=await consultar(Q_RESERVAR,[op]);
   if(r?.reservado!==true)return salida("sin_reserva");
  }catch(_){return salida("sin_confirmar");}
  async function autorizar(aviso){
   if(aviso!==a)return null;
   const actual=await cuenta(op);
   if(!actual||actual.fecha!==a.fecha)return null;
   return (await consultar(Q_RESERVA,params))?.vigente===true?actual:null;
  }
  let estado="incierto";
  try{
   // Los verificadores se limitan al aviso de esta ejecución y al piloto autorizado.
   const fetcher=opcionesEmisor.fetcher??globalThis.fetch;
   const emisor=fabricaEmisor({...opcionesEmisor,habilitado:true,habilitarVehiculos:true,
    dispositivos:baseDispositivos,
    autorizarAviso:async()=>null,autorizarDispositivo:async()=>false,
    autorizarTransferencia:autorizar,
    async autorizarDispositivoTransferencia(p,aviso,s){
     if(!mismo(p,destino)||!await autorizar(aviso)||typeof s?.endpoint!=="string"||
      typeof s.keys?.p256dh!=="string"||typeof s.keys?.auth!=="string")return false;
     return (await consultar(Q_DISPOSITIVO,[destino.propietario,destino.usuario_id,destino.empresa_id,s.endpoint,s.keys.p256dh,s.keys.auth,destino.huella]))?.vigente===true;
    },
    async fetcher(endpoint,init){
     if(!await autorizar(a))throw Error("Envío no autorizado");
     return fetcher(endpoint,init);
    }
   });
   const r=await emisor.notificar(a);
   if(r?.aceptado===true)estado="aceptado";
   else if(r?.rechazoDefinitivo===true)estado="fallido";
  }catch(_){}
  try{
   // Una reserva consumida nunca se borra ni se vuelve a crear.
   if((await consultar(Q_RESULTADO,[...params,estado]))?.registrado!==true)return salida("sin_confirmar");
   return salida(estado);
  }catch(_){return salida("sin_confirmar");}
 }
 // Recuperación por un programador privado. No se llama desde el navegador ni
 // durante la transacción: un fallo de avisos no modifica una entrega confirmada.
 async function ejecutarPendientes(){
  if(enCurso)return salida("en_curso");
  enCurso=true;
  const resumen={estado:"completado",procesadas:0,aceptados:0,fallidos:0,inciertos:0,omitidos:0,errores:0};
  try{
   const inicio=reloj();
   if(!Number.isFinite(inicio))return {...resumen,estado:"error",errores:1};
   if(await permitirEnvio()!==true)return {...resumen,estado:"desactivado"};
   const seguridad=await consultar(Q_PROTECCION,[]);
   if(seguridad?.total!==18||seguridad.cerradas!==true)return {...resumen,estado:"bloqueado"};
   const r=await pool.query(Q_PENDIENTES,[destino.empresa_id,destino.usuario_id,maxOperaciones]);
   if(!Array.isArray(r.rows)||r.rows.length>maxOperaciones||
    r.rows.some(v=>!uuid(v?.operacion_id))||new Set(r.rows.map(v=>v.operacion_id)).size!==r.rows.length)
    return {...resumen,estado:"error",errores:1};
   for(const v of r.rows){
    const transcurrido=reloj()-inicio;
    if(!Number.isFinite(transcurrido)||transcurrido<0||transcurrido>=maxDuracionMs){resumen.estado="limite_tiempo";break;}
    if(await permitirEnvio()!==true){resumen.estado="desactivado";break;}
    const resultado=await ejecutar(v.operacion_id);
    resumen.procesadas++;
    if(resultado.estado==="aceptado")resumen.aceptados++;
    else if(resultado.estado==="fallido")resumen.fallidos++;
    else if(resultado.estado==="incierto")resumen.inciertos++;
    else if(["omitido","sin_reserva"].includes(resultado.estado))resumen.omitidos++;
    else resumen.errores++;
   }
   return resumen;
  }catch(_){return {...resumen,estado:"error",errores:resumen.errores+1};}
  finally{enCurso=false;}
 }
 return Object.freeze({ejecutar,ejecutarPendientes});
}
