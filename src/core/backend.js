// ===============================
// ZENTRYX PRO - BACKEND MANAGER
// V3133 - Proteger la escritura directa de cola y confirmaciones de grupos con identidad válida.
// V3132 - Vincular respuestas de lectura y escritura a la sesión original.
// V3131 - Enviar operaciones antiguas solo desde una sesión local válida de su propietario.
// V3130 - CONFIRMACION CONJUNTA DE CONTINUACION TRAS VERIFICAR CIERRE
// V3129 - PROTEGER CONTINUACIONES DE JORNADAS REMOTAS EN LA MISMA COLA
// V3128 - PROTEGER COLA COMPUESTA Y NO DESCARTAR OPERACIONES NO CONFIRMADAS
// V3127 - CONFIRMACION CONJUNTA DE UNA JORNADA LOCAL VERIFICADA
// V3126 - RESERVA LOCAL DE FICHAJES EN COLA EXISTENTE SIN ENVIO LEGACY
// V3125 - CONSERVAR ALTAS SIMULTÁNEAS Y CONFIRMAR RESULTADOS DE SINCRONIZACIÓN POR OPERACIÓN
// V3124 - CONFIRMACIÓN DE ESCRITURA LOCAL ANTES DE INFORMAR OPERACIÓN PENDIENTE
// V3123 - BACKEND MANAGER RESTAURADO + COLA DIAGNOSTICADA Y REINTENTOS
// ===============================
(function(){
"use strict";

const ZX_BACKEND_VERSION="3133";
const RUNTIME_KEY="__zentryx_backend_runtime";
const MAX_SYNCED_QUEUE_ITEMS=100;
const MAX_QUEUE_ATTEMPTS=8;
const STALE_QUEUE_DAYS=14;
const CACHE_PREFIX="zentryx_backend_cache_";
const QUEUE_KEY="zentryx_backend_queue";
const META_KEY="zentryx_backend_meta";

const previousRuntime=window[RUNTIME_KEY];
if(previousRuntime && typeof previousRuntime.destroy==="function"){
  try{previousRuntime.destroy();}catch(e){}
}

let syncPromise=null;
let onlineHandler=null;

function now(){
  return new Date().toISOString();
}

function text(v){
  return String(v ?? "");
}

function norm(v){
  return text(v)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .trim();
}

function uuid(){
  try{
    if(window.crypto && crypto.randomUUID) return crypto.randomUUID();
  }catch(e){}
  return "zx_"+Date.now()+"_"+Math.random().toString(16).slice(2);
}

function readJSON(key,fallback){
  try{
    const raw=localStorage.getItem(key);
    if(!raw) return fallback;
    return JSON.parse(raw);
  }catch(e){
    return fallback;
  }
}

function writeJSON(key,value){
  try{
    localStorage.setItem(key,JSON.stringify(value));
    return true;
  }catch(e){
    return false;
  }
}

function removeKey(key){
  try{
    localStorage.removeItem(key);
    return true;
  }catch(e){
    return false;
  }
}

function cacheKey(table){
  return CACHE_PREFIX+norm(table);
}

function isOnline(){
  return typeof navigator==="undefined" ? true : navigator.onLine!==false;
}

function getZentryx(){
  return window.ZENTRYX || window.ZX || null;
}

function getSupabase(){
  const zx=getZentryx();

  if(zx && typeof zx.sb==="function"){
    try{
      const c=zx.sb();
      if(c) return c;
    }catch(e){}
  }

  return window.sb || window.supabaseClient || null;
}

function timeoutMs(type){
  const zx=getZentryx();
  const t=(zx && zx.timeouts) || {};

  if(type==="write") return Number(t.escritura || 11000);
  if(type==="sync") return Number(t.sincronizacion || 12000);
  if(type==="test") return Number(t.test || 4500);

  return Number(t.lectura || 8500);
}

function withTimeout(promise,ms,label){
  const zx=getZentryx();

  if(zx && typeof zx.conTimeout==="function"){
    return zx.conTimeout(promise,ms,label);
  }

  let timer=null;

  const timeout=new Promise(function(_,reject){
    timer=setTimeout(function(){
      const e=new Error("Tiempo de espera agotado");
      e.name="ZentryxTimeout";
      e.codigo="ZX_TIMEOUT";
      e.label=label || "backend";
      reject(e);
    },ms);
  });

  return Promise.race([promise,timeout]).finally(function(){
    if(timer) clearTimeout(timer);
  });
}

function isNetworkError(e){
  const msg=text((e && (e.message || e.name)) || e);

  return !isOnline() ||
    (e && (e.name==="ZentryxOffline" || e.name==="ZentryxTimeout")) ||
    /offline|sin conexión|timeout|network|fetch|failed|abort/i.test(msg);
}

function session(){
  const zx=getZentryx();

  if(zx && typeof zx.usuarioActual==="function"){
    try{return zx.usuarioActual() || {};}catch(e){}
  }

  return readJSON("zentryx_session",{});
}

function cacheGet(table){
  const data=readJSON(cacheKey(table),[]);
  return Array.isArray(data) ? data : [];
}

function cacheSet(table,data){
  const list=Array.isArray(data) ? data : [];
  writeJSON(cacheKey(table),list);

  const meta=readJSON(META_KEY,{});
  meta[norm(table)]={updated_at:now(),items:list.length};
  writeJSON(META_KEY,meta);

  return list;
}

function cacheMerge(table,data,field){
  field=field || "id";
  const incoming=Array.isArray(data) ? data : [];
  const current=cacheGet(table);
  const index=new Map();

  current.forEach(function(item){
    if(item && item[field]!==undefined && item[field]!==null){
      index.set(String(item[field]),item);
    }
  });

  incoming.forEach(function(item){
    if(!item || item[field]===undefined || item[field]===null) return;
    const key=String(item[field]);
    index.set(key,Object.assign({},index.get(key) || {},item));
  });

  const merged=Array.from(index.values());
  cacheSet(table,merged);
  return merged;
}

function isFilteredGet(options){
  return Boolean(
    options && (
      (Array.isArray(options.eq) && options.eq.length) ||
      (Array.isArray(options.neq) && options.neq.length) ||
      (Array.isArray(options.gte) && options.gte.length) ||
      (Array.isArray(options.lte) && options.lte.length) ||
      (Array.isArray(options.order) && options.order.length) ||
      options.limit ||
      typeof options.query==="function"
    )
  );
}

function cacheUpsert(table,item,field){
  field=field || "id";

  if(!item || item[field]===undefined || item[field]===null || item[field]===""){
    return false;
  }

  const list=cacheGet(table);
  const idx=list.findIndex(function(x){
    return String(x && x[field])===String(item[field]);
  });

  if(idx>=0){
    list[idx]=Object.assign({},list[idx],item);
  }else{
    list.unshift(item);
  }

  cacheSet(table,list);
  return true;
}

function cacheDelete(table,value,field){
  field=field || "id";

  const list=cacheGet(table).filter(function(x){
    return String(x && x[field])!==String(value);
  });

  cacheSet(table,list);
  return true;
}

function queueGet(){
  const q=readJSON(QUEUE_KEY,[]);
  return Array.isArray(q) ? q : [];
}

function fichajeProtegido(item){return ["fichaje_local_v1","fichaje_continuacion_v1"].includes(item?.action);}

function compactQueue(list){
  const source=Array.isArray(list) ? list : [];
  // Solo limitar el historial confirmado antiguo; nunca quitar errores ni fichajes compuestos.
  const protegidos=source.filter(item=>item&&(item.status!=="synced"||fichajeProtegido(item)));
  const historial=source.filter(item=>item&&item.status==="synced"&&!fichajeProtegido(item)).slice(-MAX_SYNCED_QUEUE_ITEMS);
  return protegidos.concat(historial);
}

function queueSet(list){
  return writeJSON(QUEUE_KEY,compactQueue(list));
}

function queuePending(){
  return queueGet().filter(function(x){
    return x && x.status==="pending";
  });
}


function queueDiagnostics(){
  const list=queueGet();
  const nowMs=Date.now();
  const out={total:list.length,pending:0,synced:0,error:0,stale:0,oldest_pending:null,by_action:{insert:0,upsert:0,update:0,delete:0,other:0},by_table:{}};
  list.forEach(function(item){
    if(!item) return;
    const status=String(item.status||"pending");
    if(status==="pending") out.pending++; else if(status==="synced") out.synced++; else if(status==="error") out.error++;
    const action=String(item.action||"other").toLowerCase();
    if(Object.prototype.hasOwnProperty.call(out.by_action,action)) out.by_action[action]++; else out.by_action.other++;
    const table=String(item.table||"sin_tabla");
    out.by_table[table]=(out.by_table[table]||0)+1;
    if(status==="pending"){
      const created=Date.parse(item.created_at||"");
      if(Number.isFinite(created)){
        if(!out.oldest_pending || created<Date.parse(out.oldest_pending)) out.oldest_pending=item.created_at;
        if(nowMs-created>STALE_QUEUE_DAYS*86400000) out.stale++;
      }
    }
  });
  return out;
}

function queuePrune(){
  const list=queueReadStrict();
  const seen=new Set();
  const cleaned=[];
  let duplicates=0, removedSynced=0;
  list.forEach(function(item){
    if(!item) return;
    if(fichajeProtegido(item)){cleaned.push(item);return;}
    if(item.status==="synced"){
      const t=Date.parse(item.synced_at||item.created_at||"");
      if(Number.isFinite(t) && Date.now()-t>7*86400000){ removedSynced++; return; }
    }
    const key=[item.status||"pending",item.user_id||"",item.empresa_id||"",item.table||"",item.action||"",item.field||"id",String(item.value||""),JSON.stringify(item.data||null)].join("|");
    if((item.status||"pending")==="pending" && seen.has(key)){ duplicates++; return; }
    seen.add(key);
    cleaned.push(item);
  });
  queueWriteMaintenance(list,cleaned);
  return {duplicates:duplicates,removed_synced:removedSynced,total:cleaned.length};
}

function queueRetryErrors(){
  const original=queueReadStrict();
  const list=JSON.parse(JSON.stringify(original));
  let changed=0;
  list.forEach(function(item){
    if(item && item.status==="error" && !fichajeProtegido(item)){
      item.status="pending"; item.attempts=0; item.error=""; delete item.failed_at; changed++;
    }
  });
  queueWriteMaintenance(original,list);
  notify();
  return changed;
}

function queueStorageError(){
  const e=new Error("No se pudo guardar la operación pendiente en este dispositivo. No se ha confirmado el guardado.");
  e.name="ZentryxLocalStorageError";
  e.codigo="ZX_QUEUE_STORAGE";
  return e;
}

function queueReadStrict(){
  try{
    const raw=localStorage.getItem(QUEUE_KEY);
    if(raw===null) return [];
    const list=JSON.parse(raw);
    if(!Array.isArray(list)) throw queueStorageError();
    return list;
  }catch(e){throw queueStorageError();}
}

function queueWriteMaintenance(original,nueva){
  if(JSON.stringify(queueReadStrict())!==JSON.stringify(original))throw queueStorageError();
  if(JSON.stringify(original)===JSON.stringify(nueva))return;
  if(!writeJSON(QUEUE_KEY,nueva)||JSON.stringify(queueReadStrict())!==JSON.stringify(nueva))throw queueStorageError();
}

function queueAdd(op){
  return queueAddConIdentidad(op,identidadSync());
}

// Únicamente persistPending utiliza la identidad capturada antes de una espera.
// La API pública siempre exige la sesión vigente de la página.
function queueAddConIdentidad(op,i){
  if(!i)throw errorIdentidadPeticion();
  if(op&&((Object.hasOwn(op,"user_id")&&String(op.user_id)!==i.id)||
          (Object.hasOwn(op,"empresa_id")&&String(op.empresa_id)!==i.empresa)))throw errorIdentidadPeticion();
  const list=queueReadStrict();

  const item=Object.assign({
    id:uuid(),
    status:"pending",
    created_at:now(),
    attempts:0
  },op || {},{user_id:i.id,user:i.usuario,empresa_id:i.empresa});

  const exists=list.find(function(x){
    return x && x.status==="pending" &&
      String(x.user_id||"")===String(item.user_id||"") &&
      String(x.empresa_id||"")===String(item.empresa_id||"") &&
      String(x.table||"")===String(item.table||"") &&
      String(x.action||"")===String(item.action||"") &&
      String(x.field||"id")===String(item.field||"id") &&
      String(x.value||"")===String(item.value||"") &&
      JSON.stringify(x.data||null)===JSON.stringify(item.data||null);
  });

  if(exists){
    notify();
    return exists;
  }
  list.push(item);
  if(!queueSet(list)) throw queueStorageError();
  const expected=JSON.stringify(item);
  if(!queueReadStrict().some(x=>JSON.stringify(x)===expected)) throw queueStorageError();

  notify();

  return item;
}

// Se invoca únicamente después de verificar jornada, movimientos, extras y agenda.
function queueConfirmarFichajeGrupo({usuario_id,empresa_id,jornada_operacion_id,datos,recibos}){
  const u=identidadSync(),misma=x=>x&&x.action==="fichaje_local_v1"&&x.user_id===usuario_id&&x.empresa_id===empresa_id&&x.data?.evento?.jornada_operacion_id===jornada_operacion_id;
  if(!usuario_id||!empresa_id||!u||u.id!==usuario_id||u.empresa!==empresa_id) throw queueStorageError();
  if(!Array.isArray(datos)||!Array.isArray(recibos)||datos.length<2||datos.length!==recibos.length||datos[0]?.evento?.tipo!=="entrada"||datos.at(-1)?.evento?.tipo!=="salida")throw queueStorageError();
  return queueConfirmarGrupo(misma,datos,recibos);
}

function queueConfirmarContinuacionGrupo({usuario_id,empresa_id,jornada_id,datos,recibos}){
  const u=identidadSync(),misma=x=>x&&x.action==="fichaje_continuacion_v1"&&x.user_id===usuario_id&&x.empresa_id===empresa_id&&x.data?.evento?.jornada_id===jornada_id;
  if(!usuario_id||!empresa_id||!u||u.id!==usuario_id||u.empresa!==empresa_id||typeof jornada_id!=="string"||!(/^[1-9][0-9]*$/).test(jornada_id))throw queueStorageError();
  if(!Array.isArray(datos)||!Array.isArray(recibos)||datos.length<1||datos.length!==recibos.length||String(datos[0]?.base?.jornada?.id)!==jornada_id||datos.at(-1)?.evento?.tipo!=="salida"||datos.some((d,k)=>d?.evento?.tipo==="entrada"||(k>0&&d.base!==null)))throw queueStorageError();
  return queueConfirmarGrupo(misma,datos,recibos);
}

function queueConfirmarGrupo(misma,datos,recibos){
  const actual=queueReadStrict(),grupo=actual.filter(misma);
  if(grupo.length!==datos.length||grupo.some((x,k)=>x.status!=="pending"||x.id!==datos[k]?.evento?.operacion_id||JSON.stringify(x.data)!==JSON.stringify(datos[k])))throw queueStorageError();
  const ids=new Set(),remotos=new Set();
  for(let k=0;k<grupo.length;k++){
    const r=recibos[k];
    if(!r||r.operacion_id!==grupo[k].id||typeof r.id!=="string"||!(/^[1-9][0-9]*$/).test(r.id)||ids.has(r.operacion_id)||remotos.has(r.id))throw queueStorageError();
    ids.add(r.operacion_id);remotos.add(r.id);
  }
  const instante=now(),mapa=new Map(recibos.map(r=>[r.operacion_id,r.id]));
  const nueva=actual.map(x=>misma(x)?{...x,status:"synced",synced_at:instante,error:"",remote_id:mapa.get(x.id)}:x);
  // No compactar hasta confirmar el lote completo. Las demás operaciones se conservan.
  if(!writeJSON(QUEUE_KEY,nueva))throw queueStorageError();
  const guardada=queueReadStrict();
  if(JSON.stringify(guardada)!==JSON.stringify(nueva))throw queueStorageError();
  notify();
  return grupo.length;
}

function notify(){
  const zx=getZentryx();

  if(zx && typeof zx.actualizarEstadoConexion==="function"){
    try{zx.actualizarEstadoConexion();}catch(e){}
  }

  try{
    window.dispatchEvent(new CustomEvent("zentryx:backend",{
      detail:status()
    }));
  }catch(e){}
}

function applyCacheWrite(table,action,data,field,value){
  field=field || "id";

  if(action==="insert" || action==="upsert"){
    const arr=Array.isArray(data) ? data : [data];
    arr.forEach(function(item){
      if(item && item[field]!==undefined) cacheUpsert(table,item,field);
      else if(item && item.id!==undefined) cacheUpsert(table,item,"id");
    });
  }

  if(action==="update"){
    const cached=Object.assign({},data || {});
    cached[field]=value;
    cacheUpsert(table,cached,field);
  }

  if(action==="delete"){
    cacheDelete(table,value,field);
  }
}

function errorIdentidadPeticion(){
  const e=new Error("La sesión de la petición no está disponible o ha cambiado.");
  e.codigo="ZX_QUEUE_IDENTITY";
  return e;
}
function denegacionRemota(e){
  const estado=Number(e?.status??e?.statusCode);
  return [401,403].includes(estado)||["42501","PGRST301","PGRST302","PGRST303"].includes(String(e?.code??""));
}
function lecturaSinIdentidad(){
  return {data:[],error:errorIdentidadPeticion(),offline:!isOnline(),source:"none"};
}

async function get(table,options){
  options=options || {};
  const identidad=identidadSync();
  if(!identidad)return lecturaSinIdentidad();
  const client=getSupabase();

  if(!isOnline() || !client){
    return {
      data:cacheGet(table),
      error:null,
      offline:true,
      source:"cache"
    };
  }

  try{
    let query=client.from(table).select(options.select || "*");

    if(Array.isArray(options.eq)){
      options.eq.forEach(function(f){
        query=query.eq(f[0],f[1]);
      });
    }

    if(Array.isArray(options.neq)){
      options.neq.forEach(function(f){
        query=query.neq(f[0],f[1]);
      });
    }

    if(Array.isArray(options.gte)){
      options.gte.forEach(function(f){
        query=query.gte(f[0],f[1]);
      });
    }

    if(Array.isArray(options.lte)){
      options.lte.forEach(function(f){
        query=query.lte(f[0],f[1]);
      });
    }

    if(Array.isArray(options.order)){
      options.order.forEach(function(f){
        query=query.order(f[0],f[1] || {});
      });
    }

    if(options.limit){
      query=query.limit(Number(options.limit));
    }

    if(typeof options.query==="function"){
      query=options.query(query);
    }

    const r=await withTimeout(query,timeoutMs("read"),"backend_get_"+table);

    if(!mismaSesion(identidad))return lecturaSinIdentidad();
    if(r && r.error) throw Object.assign(new Error(r.error.message||"Error de lectura"),r.error,{status:r.status??r.error.status});

    const data=Array.isArray(r.data) ? r.data : (r.data ? [r.data] : []);

    // Una consulta filtrada no debe reemplazar toda la caché de la tabla.
    // Se fusiona por id para conservar datos disponibles sin conexión.
    if(isFilteredGet(options)){
      cacheMerge(table,data,options.cacheField || "id");
    }else{
      cacheSet(table,data);
    }

    return {
      data:data,
      error:null,
      offline:false,
      source:"backend"
    };

  }catch(e){
    if(!mismaSesion(identidad))return lecturaSinIdentidad();
    if(!denegacionRemota(e)&&isNetworkError(e)){
      return {
        data:cacheGet(table),
        error:null,
        offline:true,
        degraded:true,
        source:"cache",
        message:e.message || "Sin conexión"
      };
    }

    return {
      data:[],
      error:e,
      offline:false,
      source:"none"
    };
  }
}

async function insert(table,data,options){
  return write("insert",table,data,options || {});
}

async function upsert(table,data,options){
  return write("upsert",table,data,options || {});
}

async function update(table,data,options){
  options=options || {};
  return write("update",table,data,options);
}

async function remove(table,options){
  options=options || {};
  return write("delete",table,null,options);
}

// Primero la cola persistente. La caché visual nunca confirma una operación por sí sola.
function persistPending(table,action,data,field,value,reason,networkError,identidad){
  if(!identidad)return {data:null,error:errorIdentidadPeticion(),offline:!isOnline(),queued:false};
  try{
    queueAddConIdentidad({table,action,data,field,value,reason,...(networkError?{error:networkError.message||String(networkError)}:{})},identidad);
  }catch(error){
    return {data:null,error,offline:true,queued:false};
  }
  if(!mismaSesion(identidad))return {data:null,error:errorIdentidadPeticion(),offline:true,queued:true};
  applyCacheWrite(table,action,data,field,value);
  return {data,error:null,offline:true,queued:true,...(networkError?{degraded:true,message:"Guardado pendiente por conexión"}:{})};
}

async function write(action,table,data,options){
  options=options || {};
  const identidad=identidadSync();
  if(!identidad)return {data:null,error:errorIdentidadPeticion(),offline:!isOnline(),queued:false};

  const field=options.field || options.campo || "id";
  const value=options.value ?? options.valor ?? (data && data[field]) ?? "";
  const client=getSupabase();

  if(!isOnline() || !client){
    return persistPending(table,action,data,field,value,"offline",null,identidad);
  }

  try{
    let query=null;

    if(action==="insert"){
      query=client.from(table).insert(Array.isArray(data) ? data : [data]);
    }

    if(action==="upsert"){
      query=client.from(table).upsert(Array.isArray(data) ? data : [data]);
    }

    if(action==="update"){
      query=client.from(table).update(data).eq(field,value);
    }

    if(action==="delete"){
      query=client.from(table).delete().eq(field,value);
    }

    const r=await withTimeout(query,timeoutMs("write"),"backend_write_"+table+"_"+action);

    if(r && r.error) throw Object.assign(new Error(r.error.message||"Error de escritura"),r.error,{status:r.status??r.error.status});
    if(!mismaSesion(identidad))return {data:null,error:errorIdentidadPeticion(),offline:false,queued:false,resultado_remoto_no_mostrado:true};

    applyCacheWrite(table,action,data,field,value);

    return {
      data:(r && r.data) || data || null,
      error:null,
      offline:false,
      queued:false
    };

  }catch(e){
    if(!denegacionRemota(e)&&isNetworkError(e)){
      return persistPending(table,action,data,field,value,"network_error",e,identidad);
    }
    if(!mismaSesion(identidad))return {data:null,error:errorIdentidadPeticion(),offline:false,queued:false};

    return {
      data:null,
      error:e,
      offline:false,
      queued:false
    };
  }
}

// Esta protección local no sustituye a la autenticación y RLS del servidor.
// No inferir el dueño de una operación antigua por el trabajador que entra después.
function identidadSync(){
  try{
    if(typeof window.ZENTRYX_sessionValid!=="function"||window.ZENTRYX_sessionValid()!==true||
       typeof window.ZENTRYX_readSession!=="function")return null;
    const s=window.ZENTRYX_readSession();
    if(!s||!text(s.id).trim()||!text(s.empresa_id).trim()||!text(s.session_id).trim())return null;
    return {id:text(s.id),empresa:text(s.empresa_id),sesion:text(s.session_id),usuario:text(s.usuario||s.nombre||s.id)};
  }catch(e){return null;}
}
function mismoDueño(item,i){
  return !!i&&!!item&&text(item.user_id)===i.id&&text(item.empresa_id)===i.empresa;
}
function mismaSesion(i){
  const a=identidadSync();
  return !!a&&a.id===i.id&&a.empresa===i.empresa&&a.sesion===i.sesion;
}

async function syncInternal(){
  if(!isOnline()){
    notify();
    return {ok:false,offline:true,pending:queuePending().length};
  }

  const client=getSupabase();

  if(!client){
    return {ok:false,error:"Sin backend",pending:queuePending().length};
  }

  let list;
  try{list=queueReadStrict();}catch(e){return {ok:false,error:e,storage_error:true,synced:0};}
  let done=0;
  const pendientesIniciales=list.filter(x=>x&&x.status==="pending");
  if(!pendientesIniciales.length)return {ok:true,synced:0,pending:0};
  const identidad=identidadSync();
  if(!identidad)return {ok:false,session_required:true,synced:0,pending:pendientesIniciales.length};
  let bloqueados=0,cambioSesion=false;
  const ids=new Set();
  for(const x of list){
    if(!x||typeof x.id!=="string"||!x.id||ids.has(x.id))return {ok:false,error:queueStorageError(),storage_error:true,synced:0};
    ids.add(x.id);
  }

  for(const item of list){
    if(!item || item.status!=="pending") continue;
    // El motor antiguo no puede enviar ni marcar como error estos registros compuestos.
    if(fichajeProtegido(item)) continue;
    if(!mismoDueño(item,identidad)){bloqueados++;continue;}
    if(!mismaSesion(identidad)){cambioSesion=true;break;}
    try{
      const latest=queueReadStrict().filter(x=>x&&x.id===item.id);
      if(latest.length!==1)throw queueStorageError();
      if(latest[0].status!=="pending")continue;
      if(JSON.stringify(latest[0])!==JSON.stringify(item))throw queueStorageError();
    }catch(error){return {ok:false,error,storage_error:true,synced:done};}
    // Guardar solamente el resultado de esta operación, sobre la cola más reciente.
    // Una operación nueva añadida mientras se esperaba la respuesta no se sobrescribe.
    const saveItem=()=>{
      const latest=queueReadStrict();
      const pos=latest.findIndex(x=>x&&x.id===item.id);
      if(pos<0 || latest.filter(x=>x&&x.id===item.id).length!==1 ||
         latest[pos].status!=="pending" || !mismoDueño(latest[pos],identidad) ||
         ["table","action","field","value","data"].some(k=>JSON.stringify(latest[pos][k])!==JSON.stringify(item[k]))) throw queueStorageError();
      latest[pos]={...latest[pos],...item};
      if(!queueSet(latest)) throw queueStorageError();
      const saved=queueReadStrict().find(x=>x&&x.id===item.id);
      if(!saved||saved.status!==item.status||saved.attempts!==item.attempts||saved.error!==item.error)throw queueStorageError();
    };
    if((item.attempts || 0)>=MAX_QUEUE_ATTEMPTS){
      item.status="error";
      item.error=item.error || "Máximo de reintentos alcanzado";
      item.failed_at=now();
      try{saveItem();}catch(error){notify();return {ok:false,error,storage_error:true,synced:done};}
      continue;
    }

    try{
      item.attempts=(item.attempts || 0)+1;
      item.last_attempt_at=now();

      let q=null;
      const table=item.table;
      const field=item.field || "id";
      const value=item.value;

      if(item.action==="insert"){
        q=client.from(table).insert(Array.isArray(item.data) ? item.data : [item.data]);
      }else if(item.action==="upsert"){
        q=client.from(table).upsert(Array.isArray(item.data) ? item.data : [item.data]);
      }else if(item.action==="update"){
        q=client.from(table).update(item.data).eq(field,value);
      }else if(item.action==="delete"){
        q=client.from(table).delete().eq(field,value);
      }else{
        item.status="error";
        item.error="Acción no soportada";
        saveItem();
        continue;
      }

      const r=await withTimeout(q,timeoutMs("sync"),"backend_sync_"+table+"_"+item.action);

      if(r && r.error) throw r.error;

      item.status="synced";
      item.synced_at=now();
      item.error="";
      saveItem();
      done++;

    }catch(e){
      if(e&&e.codigo==="ZX_QUEUE_STORAGE"){
        notify();
        return {ok:false,error:e,storage_error:true,synced:done};
      }
      item.error=e.message || String(e);
      try{saveItem();}catch(error){notify();return {ok:false,error,storage_error:true,synced:done};}
      if(isNetworkError(e)){
        break;
      }
    }
  }
  notify();

  return {
    ok:queuePending().length===0,
    synced:done,
    pending:queuePending().length,
    ...(bloqueados?{blocked_identity:bloqueados}:{}),
    ...(cambioSesion?{session_changed:true}:{})
  };
}

function sync(){
  if(syncPromise) return syncPromise;

  syncPromise=syncInternal().finally(function(){
    syncPromise=null;
  });

  return syncPromise;
}

function clearCache(table){
  if(table){
    return removeKey(cacheKey(table));
  }

  Object.keys(localStorage).forEach(function(k){
    if(k.indexOf(CACHE_PREFIX)===0){
      removeKey(k);
    }
  });

  return true;
}

function status(){
  return {
    version:ZX_BACKEND_VERSION,
    online:isOnline(),
    pending:queuePending().length,
    queue_total:queueGet().length,
    meta:readJSON(META_KEY,{}),
    at:now()
  };
}

const Backend={
  version:ZX_BACKEND_VERSION,
  get:get,
  insert:insert,
  upsert:upsert,
  update:update,
  delete:remove,
  remove:remove,
  sync:sync,
  status:status,
  cache:{
    get:cacheGet,
    set:cacheSet,
    merge:cacheMerge,
    upsert:cacheUpsert,
    delete:cacheDelete,
    clear:clearCache
  },
  queue:{
    get:queueGet,
    getStrict:queueReadStrict,
    confirmarFichajeGrupo:queueConfirmarFichajeGrupo,
    confirmarContinuacionGrupo:queueConfirmarContinuacionGrupo,
    pending:queuePending,
    add:queueAdd,
    diagnostics:queueDiagnostics,
    prune:queuePrune,
    retryErrors:queueRetryErrors
  },
  utils:{
    online:isOnline,
    networkError:isNetworkError,
    uuid:uuid,
    now:now
  }
};

window.ZENTRYX_BACKEND=Backend;

window.ZENTRYX=window.ZENTRYX || {};
window.ZENTRYX.Backend=Backend;
window.ZENTRYX.backend=Backend;

onlineHandler=function(){
  setTimeout(function(){ queuePrune(); sync(); },800);
};

window.addEventListener("online",onlineHandler);
setTimeout(function(){ queuePrune(); if(isOnline()) sync(); },1200);

window[RUNTIME_KEY]={
  version:ZX_BACKEND_VERSION,
  destroy:function(){
    if(onlineHandler){
      try{window.removeEventListener("online",onlineHandler);}catch(e){}
    }
    onlineHandler=null;
  }
};

console.log("Zentryx BackendManager V"+ZX_BACKEND_VERSION+" cargado");

})();
