// ===============================
// ZENTRYX PRO - HORAS EXTRA
// V3091 - Sincronización de horas extra: protege estado y propietario frente a cambios simultáneos.
// V3090 - Copia local de Horas extra vinculada a empresa, usuario y modo de acceso.
// V3089 - INTERFAZ PC/TABLET: ACTIVA EL ESTILO DESKTOP EN LA PANTALLA PRINCIPAL, RESUMEN COMPACTO Y REGISTROS EN DOS COLUMNAS. IPHONE NO CAMBIA.
// V3088 - INTERFAZ PC/TABLET: CONTENIDO CENTRADO, CABECERA DIFERENCIADA Y REGISTROS EN DOS COLUMNAS EN ESCRITORIO. IPHONE NO CAMBIA.
// V3087 - UN SOLO FLUJO PARA VER, COMPARTIR E IMPRIMIR PDF
// ===============================
(function(){
"use strict";

let ZX_HX_CACHE=[];
let ZX_HX_SCOPE=null;
const ZX_HX_CACHE_KEY="zentryx_cache_horas_extra_pro_v2:";

function identidadHoras(){
  try{
    if(typeof window.ZENTRYX_sessionValid!=="function"||window.ZENTRYX_sessionValid()!==true||
       typeof window.ZENTRYX_readSession!=="function"||
       typeof window.ZENTRYX?.puede!=="function"||window.ZENTRYX.puede("ver","horas_extra")!==true)return null;
    const s=window.ZENTRYX_readSession();
    if(!s||![s.id,s.empresa_id,s.session_id].every(v=>v!=null&&String(v).trim()))return null;
    const admin=String(s.rol||"").toLowerCase()==="administrador"||String(s.usuario||"").toLowerCase()==="admin";
    return {id:String(s.id),empresa:String(s.empresa_id),sesion:String(s.session_id),admin};
  }catch(e){return null}
}

function mismaSesionHoras(i){
  const a=identidadHoras();
  return !!a&&!!i&&a.id===i.id&&a.empresa===i.empresa&&a.sesion===i.sesion&&a.admin===i.admin;
}

function claveHoras(i){
  return ZX_HX_CACHE_KEY+JSON.stringify([i.empresa,i.id,i.admin?"administrador":"propias"]);
}

function filtrarHoras(datos,i){
  return Array.isArray(datos)?datos.filter(h=>h&&typeof h==="object"&&!Array.isArray(h)&&
    (i.admin||String(h.usuario_id??"")===i.id)):[];
}

function limpiarMemoriaHoras(){
  ZX_HX_CACHE=[];ZX_HX_SCOPE=null;
  const vista=document.getElementById("zx_hx_preview");
  if(vista){vista.remove();document.body.style.overflow="";}
}

function leerCacheHoras(i=identidadHoras()){
  if(!mismaSesionHoras(i))return [];
  try{
    const raw=localStorage.getItem(claveHoras(i));
    const data=raw?JSON.parse(raw):null;
    if(data?.empresa!==i.empresa||data?.id!==i.id||data?.admin!==i.admin)return [];
    return filtrarHoras(data.datos,i);
  }catch(e){return []}
}

function guardarCacheHoras(datos,i=identidadHoras()){
  if(!mismaSesionHoras(i))return false;
  try{
    localStorage.setItem(claveHoras(i),JSON.stringify({empresa:i.empresa,id:i.id,admin:i.admin,datos:filtrarHoras(datos,i)}));
    return true;
  }catch(e){return false}
}

function cacheActualHoras(){
  const i=identidadHoras();
  if(!i){limpiarMemoriaHoras();return [];}
  if(!mismaSesionHoras(ZX_HX_SCOPE)){
    limpiarMemoriaHoras();ZX_HX_SCOPE=i;ZX_HX_CACHE=leerCacheHoras(i);
  }
  return filtrarHoras(ZX_HX_CACHE,i);
}

function esOffline(){
  return typeof navigator!=="undefined" && navigator.onLine===false;
}

function esErrorRed(e){
  const msg=String((e && (e.message || e.name)) || e || "");
  return esOffline() ||
    (e && (e.name==="ZentryxOffline" || e.name==="ZentryxTimeout")) ||
    /offline|sin conexión|timeout|network|fetch|failed/i.test(msg);
}

function datosOfflineHoras(i=identidadHoras()){
  if(!mismaSesionHoras(i))return [];
  if(!mismaSesionHoras(ZX_HX_SCOPE))limpiarMemoriaHoras();
  ZX_HX_SCOPE=i;ZX_HX_CACHE=leerCacheHoras(i);
  return ZX_HX_CACHE;
}

function app(){return document.getElementById("app")}
function sb(){return window.sb || window.supabaseClient}

function sesion(){
  try{return JSON.parse(localStorage.getItem("zentryx_session")||"{}")}
  catch(e){return {}}
}

function esAdmin(){
  const s=sesion();
  return String(s.rol||"").toLowerCase()==="administrador" ||
         String(s.usuario||"").toLowerCase()==="admin";
}

function limpiar(v){
  return String(v ?? "")
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}

function formatoMin(min){
  min=Math.max(0,Math.round(Number(min||0)));
  const h=Math.floor(min/60);
  const m=min%60;
  return String(h).padStart(2,"0")+":"+String(m).padStart(2,"0");
}

function formatoDuracion(min){
  min=Math.max(0,Math.round(Number(min||0)));
  const h=Math.floor(min/60);
  const m=min%60;
  return h+" h "+String(m).padStart(2,"0")+" min";
}

function formatoDinero(v){
  const n=Number(v||0);
  return n.toLocaleString("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";
}

function formatoPrecio(v){
  const n=Number(v||0);
  return n.toLocaleString("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2})+" €/h";
}

function textoTipo(tipo){
  const t=String(tipo||"normal").toLowerCase();
  const m={normal:"Normal",nocturna:"Nocturna",festivo:"Festivo",festiva:"Festivo"};
  return m[t] || (t ? t.charAt(0).toUpperCase()+t.slice(1) : "Normal");
}

function registroPorId(id){
  return cacheActualHoras().find(h=>String(h.id)===String(id)) || null;
}

function esPropietario(h){
  const s=sesion();
  return !!h && String(h.usuario_id||"")===String(s.id||"");
}

function fechaHora(){
  return new Date().toLocaleString("es-ES");
}

function formatoFecha(v){
  const raw=String(v ?? "").trim();
  if(!raw) return "";

  let formato="DD/MM/AAAA";
  try{
    const cfg=JSON.parse(localStorage.getItem("zentryx_config") || "{}");
    formato=String(cfg?.app?.formato_fecha || formato);
  }catch(e){}

  const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m){
    if(formato==="AAAA-MM-DD") return m[1]+"-"+m[2]+"-"+m[3];
    return m[3]+"/"+m[2]+"/"+m[1];
  }

  const d=new Date(raw);
  if(!Number.isNaN(d.getTime())){
    if(formato==="AAAA-MM-DD"){
      const y=d.getFullYear();
      const mo=String(d.getMonth()+1).padStart(2,"0");
      const da=String(d.getDate()).padStart(2,"0");
      return y+"-"+mo+"-"+da;
    }
    return d.toLocaleDateString("es-ES",{day:"2-digit",month:"2-digit",year:"numeric"});
  }

  return raw;
}

function valorNumericoDefinido(v){
  return v!==null && v!==undefined && v!=="" && Number.isFinite(Number(v));
}

function precioSnapshotJornada(j,tipo){
  if(!j) return null;
  if(tipo==="festivo" && valorNumericoDefinido(j.config_precio_extra_festiva)) return Math.max(0,Number(j.config_precio_extra_festiva));
  if(tipo==="nocturna" && valorNumericoDefinido(j.config_precio_extra_nocturna)) return Math.max(0,Number(j.config_precio_extra_nocturna));
  if(valorNumericoDefinido(j.config_precio_extra)) return Math.max(0,Number(j.config_precio_extra));
  return null;
}

async function precioHoraExtra(usuarioId,tipo){
  if(esOffline()) return 0;

  try{
    if(window.ZENTRYX_LABORAL && typeof window.ZENTRYX_LABORAL.resolverUsuario==="function"){
      const c=await window.ZENTRYX_LABORAL.resolverUsuario(String(usuarioId));
      if(c){
        if(tipo==="festivo") return Math.max(0,Number(c.precio_extra_festiva ?? c.precio_extra ?? 0));
        if(tipo==="nocturna") return Math.max(0,Number(c.precio_extra_nocturna ?? c.precio_extra ?? 0));
        return Math.max(0,Number(c.precio_extra ?? 0));
      }
    }

    const r=await sb()
      .from("horarios_usuario")
      .select("precio_extra,precio_extra_festiva,precio_extra_nocturna,actualizado_en")
      .eq("usuario_id",String(usuarioId))
      .eq("activo",true)
      .order("actualizado_en",{ascending:false})
      .limit(1);

    if(r.error || !r.data || !r.data.length) return 0;
    const c=r.data[0];
    if(tipo==="festivo") return Math.max(0,Number(c.precio_extra_festiva ?? c.precio_extra ?? 0));
    if(tipo==="nocturna") return Math.max(0,Number(c.precio_extra_nocturna ?? c.precio_extra ?? 0));
    return Math.max(0,Number(c.precio_extra ?? 0));
  }catch(e){
    return 0;
  }
}

function detectarTipoHoraExtra(j){
  if(j.es_festivo) return "festivo";

  try{
    const f=new Date(j.fecha+"T12:00:00");
    const d=f.getDay();
    if(d===0 || d===6) return "festivo";
  }catch(e){}

  return "normal";
}

function textoEstado(e){
  const m={
    pendiente:"Pendiente trabajador",
    validada_usuario:"Validada trabajador",
    validada_admin:"Validada administrador",
    pagada:"Pagada administrador",
    cobrada:"Cobrada trabajador",
    rechazada:"Rechazada"
  };
  return m[e] || e || "-";
}

async function sincronizarDesdeJornadas(i=identidadHoras()){
  if(!mismaSesionHoras(i)||esOffline()){
    return;
  }

  const s={id:i.id};

  try{
    let q=sb()
      .from("jornadas")
      .select("*")
      .gt("minutos_extra",0)
      .order("created_at",{ascending:false});

    if(!i.admin){
      q=q.eq("usuario_id",String(s.id));
    }

    const r=await q;
    if(!mismaSesionHoras(i))return;

    if(r.error){
      if(esErrorRed(r.error)) return;
      console.warn("Horas extra: error leyendo jornadas",r.error);
      return;
    }

    const jornadas=r.data || [];

    for(const j of jornadas){
      if(!mismaSesionHoras(i)||esOffline()) return;
      if(!i.admin&&String(j.usuario_id??"")!==i.id)continue;

      const minutos=Number(j.minutos_extra || j.horas_extra || 0);
      if(!Number.isSafeInteger(minutos)||minutos<=0||!j.id||!String(j.usuario_id??"").trim()) continue;

      const jornadaId=String(j.id);

      const existe=await sb()
        .from("horas_extra_pro")
        .select("*")
        .eq("jornada_id",jornadaId)
        .limit(2);

      if(!mismaSesionHoras(i))return;
      if(existe.error){
        if(esErrorRed(existe.error)) return;
        continue;
      }

      if(!Array.isArray(existe.data)||existe.data.length>1)continue;
      const tipo=detectarTipoHoraExtra(j);
      const reg=existe.data[0] || null;
      // Una jornada no puede cambiar de propietario por una sincronización.
      // Solo se permite actualizar registros en los estados conocidos no liquidados.
      if(reg&&(!reg.id||String(reg.usuario_id??"")!==String(j.usuario_id)||
        String(reg.jornada_id??"")!==jornadaId||
        !["pendiente","validada_usuario","validada_admin","rechazada"].includes(reg.estado)))continue;

      // El precio de un registro existente es histórico. No se sustituye al abrir
      // Horas extra ni al cambiar posteriormente la tarifa del trabajador.
      let precio;
      if(reg && valorNumericoDefinido(reg.precio_hora)){
        precio=Math.max(0,Number(reg.precio_hora));
      }else{
        const snapshot=precioSnapshotJornada(j,tipo);
        precio=snapshot!==null ? snapshot : await precioHoraExtra(j.usuario_id,tipo);
      }

      if(!mismaSesionHoras(i)||esOffline())return;
      const horasDecimal=Number((minutos/60).toFixed(4));
      const importe=Number(((minutos*precio)/60).toFixed(2));

      if(reg){
        const upd=await sb()
          .from("horas_extra_pro")
          .update({
            usuario_id:String(j.usuario_id || ""),
            usuario:j.usuario || "",
            nombre:j.nombre || "",
            jornada_id:jornadaId,
            fecha:j.fecha,
            tipo,
            minutos,
            horas_decimal:horasDecimal,
            // precio_hora permanece con el valor histórico del registro.
            precio_hora:precio,
            importe,
            observacion:j.observacion_laboral || "",
            updated_at:new Date().toISOString()
          })
          .eq("id",reg.id)
          .eq("jornada_id",jornadaId)
          .eq("usuario_id",String(j.usuario_id))
          // PostgreSQL evalúa el estado actual al ejecutar el UPDATE.
          // Si otro dispositivo lo ha pagado o cambiado, no se escribe.
          .eq("estado",reg.estado);

        if(upd.error && esErrorRed(upd.error)) return;
        continue;
      }

      const ins=await sb()
        .from("horas_extra_pro")
        .insert([{
          usuario_id:String(j.usuario_id || ""),
          usuario:j.usuario || "",
          nombre:j.nombre || "",
          jornada_id:jornadaId,
          fecha:j.fecha,
          tipo,
          minutos,
          horas_decimal:horasDecimal,
          precio_hora:precio,
          importe,
          estado:"pendiente",
          observacion:j.observacion_laboral || ""
        }]);

      // El índice único instalado de jornada_id arbitra inserciones simultáneas.
      // No usar upsert: podría sobrescribir un registro ya validado o pagado.
      if(ins.error?.code==="23505")continue;
      if(ins.error && esErrorRed(ins.error)) return;
    }
  }catch(e){
    if(esErrorRed(e)) return;
    console.warn("Horas extra: sincronización no completada",e);
  }
}

async function cargarHoras(i=identidadHoras()){
  if(!mismaSesionHoras(i))return [];
  if(esOffline()){
    return datosOfflineHoras(i);
  }

  await sincronizarDesdeJornadas(i);
  if(!mismaSesionHoras(i))return [];

  const s={id:i.id};

  try{
    let q=sb()
      .from("horas_extra_pro")
      .select("*")
      .order("fecha",{ascending:false})
      .order("created_at",{ascending:false});

    if(!i.admin){
      q=q.eq("usuario_id",String(s.id));
    }

    const r=await q;
    if(!mismaSesionHoras(i))return [];

    if(r.error){
      if(esErrorRed(r.error)){
        return datosOfflineHoras(i);
      }
      console.warn("Horas extra: error cargando",r.error);
      return datosOfflineHoras(i);
    }

    ZX_HX_SCOPE=i;ZX_HX_CACHE=filtrarHoras(r.data,i);
    guardarCacheHoras(ZX_HX_CACHE,i);
    return ZX_HX_CACHE;
  }catch(e){
    if(esErrorRed(e)){
      return datosOfflineHoras(i);
    }
    console.warn("Horas extra: carga no completada",e);
    return datosOfflineHoras(i);
  }
}

async function actualizarEstado(id,estado){
  const i=identidadHoras();
  if(!i){limpiarMemoriaHoras();return;}
  if(esOffline()){
    alert("Sin conexión. No se puede cambiar el estado de horas extra ahora.");
    return;
  }

  const s=sesion();
  const h=registroPorId(id);

  if(!h){
    alert("No se ha encontrado el registro de horas extra.");
    return;
  }

  const actual=String(h.estado||"");

  if(estado==="validada_usuario"){
    if(actual!=="pendiente" || !esPropietario(h)){
      alert("Solo el trabajador puede validar sus horas pendientes.");
      return;
    }
  }

  if(estado==="validada_admin"){
    if(!esAdmin() || !["pendiente","validada_usuario"].includes(actual)){
      alert("Esta validación requiere un administrador y un registro pendiente.");
      return;
    }
  }

  if(estado==="pagada"){
    if(!esAdmin() || actual!=="validada_admin"){
      alert("Solo un administrador puede marcar como pagadas unas horas ya validadas.");
      return;
    }
  }

  if(estado==="cobrada"){
    if(actual!=="pagada" || !esPropietario(h)){
      alert("Solo el trabajador puede confirmar el cobro de sus propias horas extra.");
      return;
    }
  }

  const data={
    estado,
    updated_at:new Date().toISOString()
  };

  if(estado==="validada_usuario"){
    data.validada_usuario_at=new Date().toISOString();
    data.validada_usuario_por=s.usuario || "";
  }

  if(estado==="validada_admin"){
    data.validada_admin_at=new Date().toISOString();
    data.validada_admin_por=s.usuario || "";
  }

  if(estado==="pagada"){
    data.pagada_at=new Date().toISOString();
    data.pagada_por=s.usuario || "";
  }

  if(estado==="cobrada"){
    data.cobrada_at=new Date().toISOString();
    data.cobrada_por=s.usuario || "";
  }

  let r=null;

  try{
    r=await sb()
      .from("horas_extra_pro")
      .update(data)
      .eq("id",id);
  }catch(e){
    if(esErrorRed(e)){
      alert("Sin conexión. No se puede cambiar el estado de horas extra ahora.");
      return;
    }
    alert("No se pudo actualizar horas extra.");
    return;
  }

  if(r.error){
    if(esErrorRed(r.error)){
      alert("Sin conexión. No se puede cambiar el estado de horas extra ahora.");
      return;
    }
    alert("No se pudo actualizar horas extra.");
    return;
  }

  if(mismaSesionHoras(i))ZX_horas_extra();
}

function confirmarCambioHoras(id,estado,mensaje){
  if(!confirm(mensaje)) return;
  actualizarEstado(id,estado);
}

window.ZX_validarUsuario=function(id){
  confirmarCambioHoras(id,"validada_usuario","¿Validar estas horas extra?");
};

window.ZX_validarAdmin=function(id){
  confirmarCambioHoras(id,"validada_admin","¿Validar estas horas extra como administrador?");
};

window.ZX_pagar=function(id){
  confirmarCambioHoras(id,"pagada","¿Marcar estas horas extra como pagadas?");
};

window.ZX_cobrar=function(id){
  confirmarCambioHoras(id,"cobrada","¿Confirmas que has cobrado estas horas extra?");
};

function renderBotones(h){
  let html="";

  if(!esAdmin() && esPropietario(h) && h.estado==="pendiente"){
    html+=`
      <button class="zx_btn_big zx_azul" onclick="ZX_validarUsuario('${h.id}')">
        Validar horas
      </button>
    `;
  }

  if(esAdmin() && (h.estado==="pendiente" || h.estado==="validada_usuario")){
    html+=`
      <button class="zx_btn_big zx_azul" onclick="ZX_validarAdmin('${h.id}')">
        Validar admin
      </button>
    `;
  }

  if(esAdmin() && h.estado==="validada_admin"){
    html+=`
      <button class="zx_btn_big zx_naranja" onclick="ZX_pagar('${h.id}')">
        Marcar pagadas
      </button>
    `;
  }

  if(h.estado==="pagada" && esPropietario(h)){
    html+=`
      <button class="zx_btn_big zx_verde" onclick="ZX_cobrar('${h.id}')">
        Marcar cobradas
      </button>
    `;
  }

  return html;
}

function renderFila(h){
  return `
    <div class="zx_card zx_hx_record">
      <h2>${limpiar(h.nombre || h.usuario || "Usuario")}</h2>

      <div class="zx_text">
        Fecha: <b>${limpiar(formatoFecha(h.fecha))}</b><br>
        Tipo: <b>${limpiar(textoTipo(h.tipo))}</b><br>
        Horas: <b>${formatoDuracion(h.minutos)}</b><br>
        Precio hora: <b>${formatoPrecio(h.precio_hora)}</b><br>
        Importe: <b>${formatoDinero(h.importe)}</b><br>
        Estado: <b>${limpiar(textoEstado(h.estado))}</b>
        ${h.observacion ? `<br>Obs.: ${limpiar(h.observacion)}` : ""}
      </div>

      ${renderBotones(h)}
    </div>
  `;
}

function resumen(datos){
  let min=0;
  let imp=0;

  datos.forEach(h=>{
    min+=Number(h.minutos||0);
    imp+=Number(h.importe||0);
  });

  return `
    <div class="zx_card zx_hx_summary">
      <div class="zx_hx_summary_copy">
        <h2>Resumen</h2>
        <div class="zx_text">
          Registros: <b>${datos.length}</b><br>
          Total horas: <b>${formatoDuracion(min)}</b><br>
          Total importe: <b>${formatoDinero(imp)}</b>
        </div>
      </div>

      <button class="zx_btn_big zx_azul" onclick="ZX_imprimirHorasExtra()">
        Ver documento de horas extra
      </button>
    </div>
  `;
}

function filasDocumento(datos){
  return datos.map(h=>`
    <tr>
      <td data-label="Fecha">${limpiar(formatoFecha(h.fecha))}</td>
      <td data-label="Trabajador">${limpiar(h.nombre||h.usuario||"")}</td>
      <td data-label="Tipo">${limpiar(textoTipo(h.tipo))}</td>
      <td data-label="Horas">${formatoDuracion(h.minutos)}</td>
      <td data-label="Precio">${formatoPrecio(h.precio_hora)}</td>
      <td data-label="Importe">${formatoDinero(h.importe)}</td>
      <td data-label="Estado">${limpiar(textoEstado(h.estado))}</td>
    </tr>
  `).join("");
}

function cuerpoDocumento(datos){
  let totalMin=0;
  let totalImporte=0;

  datos.forEach(h=>{
    totalMin+=Number(h.minutos||0);
    totalImporte+=Number(h.importe||0);
  });

  return `
    <div class="zx_hx_doc_title">Documento de horas extra</div>
    <div class="zx_hx_doc_sub">Generado: ${limpiar(fechaHora())}</div>

    <div class="zx_hx_table_wrap">
      <table class="zx_hx_doc_table">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Trabajador</th>
            <th>Tipo</th>
            <th>Horas</th>
            <th>Precio</th>
            <th>Importe</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>${filasDocumento(datos)}</tbody>
      </table>
    </div>

    <div class="zx_hx_totales">
      Total horas: ${formatoDuracion(totalMin)}<br>
      Total importe: ${formatoDinero(totalImporte)}
    </div>

    <div class="zx_hx_firmas">
      <div class="zx_hx_firma">Firma trabajador</div>
      <div class="zx_hx_firma">Firma administrador</div>
    </div>
  `;
}

function nombrePDFHoras(){
  const d=new Date();
  const y=d.getFullYear();
  const m=String(d.getMonth()+1).padStart(2,"0");
  const dia=String(d.getDate()).padStart(2,"0");
  return `horas_extra_${y}${m}${dia}.pdf`;
}

function normalizarTextoPDF(v){
  return String(v??"")
    .replace(/[\r\n\t]+/g," ")
    .replace(/[“”]/g,'"')
    .replace(/[‘’]/g,"'")
    .replace(/[–—]/g,"-")
    .replace(/…/g,"...")
    .replace(/\s+/g," ")
    .trim();
}

function pdfEscape(v){
  return normalizarTextoPDF(v)
    .replaceAll("\\","\\\\")
    .replaceAll("(","\\(")
    .replaceAll(")","\\)");
}

function cp1252Byte(code){
  const mapa={
    0x20AC:0x80,0x201A:0x82,0x0192:0x83,0x201E:0x84,0x2026:0x85,
    0x2020:0x86,0x2021:0x87,0x02C6:0x88,0x2030:0x89,0x0160:0x8A,
    0x2039:0x8B,0x0152:0x8C,0x017D:0x8E,0x2018:0x91,0x2019:0x92,
    0x201C:0x93,0x201D:0x94,0x2022:0x95,0x2013:0x96,0x2014:0x97,
    0x02DC:0x98,0x2122:0x99,0x0161:0x9A,0x203A:0x9B,0x0153:0x9C,
    0x017E:0x9E,0x0178:0x9F
  };
  if(code<=255) return code;
  return mapa[code] ?? 0x3F;
}

function bytesWinAnsi(str){
  const s=String(str??"");
  const out=[];
  for(const ch of s){
    const code=ch.codePointAt(0);
    out.push(cp1252Byte(code));
  }
  return new Uint8Array(out);
}

function bytesASCII(str){
  const s=String(str??"");
  const out=new Uint8Array(s.length);
  for(let i=0;i<s.length;i++) out[i]=s.charCodeAt(i)&0x7F;
  return out;
}

function unirBytes(partes){
  const arrays=partes.map(p=>p instanceof Uint8Array ? p : bytesASCII(p));
  const total=arrays.reduce((n,a)=>n+a.length,0);
  const out=new Uint8Array(total);
  let pos=0;
  arrays.forEach(a=>{out.set(a,pos);pos+=a.length});
  return out;
}

function cortarPDF(v,max){
  const s=normalizarTextoPDF(v);
  if(s.length<=max) return s;
  return s.slice(0,Math.max(1,max-1))+"…";
}

function cmdTextoPDF(texto,x,y,tam,negrita=false){
  return `BT /${negrita?"F2":"F1"} ${tam} Tf 1 0 0 1 ${x} ${y} Tm (${pdfEscape(texto)}) Tj ET\n`;
}

function crearContenidoPaginaPDF(filas,indice,totalPaginas,totalMin,totalImporte,esUltima){
  const x0=34;
  const top=500;
  const altoCab=24;
  const altoFila=24;
  const anchos=[68,188,68,80,94,84,158];
  const cabeceras=["Fecha","Trabajador","Tipo","Horas","Precio","Importe","Estado"];
  const xs=[x0];
  for(const w of anchos) xs.push(xs[xs.length-1]+w);

  let c="";
  c+=cmdTextoPDF("Documento de horas extra",34,557,20,true);
  c+=cmdTextoPDF("Generado: "+fechaHora(),34,538,9,false);
  c+=cmdTextoPDF(`Página ${indice+1} de ${totalPaginas}`,730,557,8,false);

  // Cabecera de tabla.
  c+="0.92 0.94 0.97 rg\n";
  c+=`${x0} ${top-altoCab} ${xs[xs.length-1]-x0} ${altoCab} re f\n`;
  c+="0 0 0 rg 0 0 0 RG 0.55 w\n";
  c+=`${x0} ${top-altoCab} m ${xs[xs.length-1]} ${top-altoCab} l S\n`;
  c+=`${x0} ${top} m ${xs[xs.length-1]} ${top} l S\n`;
  for(const x of xs) c+=`${x} ${top-altoCab} m ${x} ${top} l S\n`;
  cabeceras.forEach((h,i)=>{c+=cmdTextoPDF(h,xs[i]+4,top-16,7.5,true)});

  filas.forEach((h,ri)=>{
    const yTop=top-altoCab-(ri*altoFila);
    const yBot=yTop-altoFila;
    c+=`${x0} ${yBot} m ${xs[xs.length-1]} ${yBot} l S\n`;
    for(const x of xs) c+=`${x} ${yBot} m ${x} ${yTop} l S\n`;

    const vals=[
      cortarPDF(formatoFecha(h.fecha),10),
      cortarPDF(h.nombre||h.usuario||"",28),
      cortarPDF(textoTipo(h.tipo),11),
      cortarPDF(formatoDuracion(h.minutos),12),
      cortarPDF(formatoPrecio(h.precio_hora),13),
      cortarPDF(formatoDinero(h.importe),12),
      cortarPDF(textoEstado(h.estado),24)
    ];
    vals.forEach((v,i)=>{c+=cmdTextoPDF(v,xs[i]+4,yBot+8,7.5,false)});
  });

  if(esUltima){
    c+=cmdTextoPDF("Total horas: "+formatoDuracion(totalMin),34,105,11,true);
    c+=cmdTextoPDF("Total importe: "+formatoDinero(totalImporte),34,88,11,true);
    c+="0.6 w\n34 50 m 360 50 l S\n480 50 m 806 50 l S\n";
    c+=cmdTextoPDF("Firma trabajador",145,34,9,false);
    c+=cmdTextoPDF("Firma administrador",585,34,9,false);
  }

  return c;
}

function crearPDFHorasExtra(datos){
  const registros=Array.isArray(datos)?datos:[];
  let totalMin=0;
  let totalImporte=0;
  registros.forEach(h=>{
    totalMin+=Number(h.minutos||0);
    totalImporte+=Number(h.importe||0);
  });

  const porPagina=13;
  const paginas=[];
  for(let i=0;i<registros.length;i+=porPagina){
    paginas.push(registros.slice(i,i+porPagina));
  }
  if(!paginas.length) paginas.push([]);

  const pageCount=paginas.length;
  const maxObj=4+(pageCount*2);
  const cuerpos=new Array(maxObj+1);
  const pageRefs=[];

  cuerpos[1]=bytesASCII("<< /Type /Catalog /Pages 2 0 R >>");
  cuerpos[3]=bytesASCII("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  cuerpos[4]=bytesASCII("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  paginas.forEach((filas,i)=>{
    const pageObj=5+(i*2);
    const contentObj=pageObj+1;
    pageRefs.push(`${pageObj} 0 R`);
    const contenido=crearContenidoPaginaPDF(filas,i,pageCount,totalMin,totalImporte,i===pageCount-1);
    const contenidoBytes=bytesWinAnsi(contenido);

    cuerpos[pageObj]=bytesASCII(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >>`
    );
    cuerpos[contentObj]=unirBytes([
      bytesASCII(`<< /Length ${contenidoBytes.length} >>\nstream\n`),
      contenidoBytes,
      bytesASCII("\nendstream")
    ]);
  });

  cuerpos[2]=bytesASCII(`<< /Type /Pages /Kids [${pageRefs.join(" ")}] /Count ${pageCount} >>`);

  const header=bytesASCII("%PDF-1.4\n%ZENTRYX\n");
  const partes=[header];
  const offsets=new Array(maxObj+1).fill(0);
  let pos=header.length;

  for(let i=1;i<=maxObj;i++){
    offsets[i]=pos;
    const obj=unirBytes([
      bytesASCII(`${i} 0 obj\n`),
      cuerpos[i],
      bytesASCII("\nendobj\n")
    ]);
    partes.push(obj);
    pos+=obj.length;
  }

  const xrefPos=pos;
  let xref=`xref\n0 ${maxObj+1}\n0000000000 65535 f \n`;
  for(let i=1;i<=maxObj;i++){
    xref+=String(offsets[i]).padStart(10,"0")+" 00000 n \n";
  }
  xref+=`trailer\n<< /Size ${maxObj+1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  partes.push(bytesASCII(xref));

  return new Blob(partes,{type:"application/pdf"});
}

function archivoPDFHoras(datos){
  const blob=crearPDFHorasExtra(datos);
  try{
    return new File([blob],nombrePDFHoras(),{type:"application/pdf",lastModified:Date.now()});
  }catch(e){
    blob.name=nombrePDFHoras();
    return blob;
  }
}

async function compartirPDFHoras(datos,modoImprimir=false){
  if(!datos.length){
    alert("No hay horas extra para enviar.");
    return false;
  }

  const archivo=archivoPDFHoras(datos);
  let puedeArchivos=!!navigator.share;
  if(puedeArchivos && navigator.canShare){
    try{puedeArchivos=!!navigator.canShare({files:[archivo]})}
    catch(e){puedeArchivos=false}
  }

  if(puedeArchivos){
    try{
      await navigator.share({
        title:modoImprimir ? "Imprimir horas extra" : "Horas extra",
        files:[archivo]
      });
      return true;
    }catch(e){
      if(e && e.name==="AbortError") return false;
    }
  }

  // Respaldo: abre/guarda el PDF como archivo si el dispositivo no permite compartir archivos.
  const blob=archivo instanceof Blob ? archivo : crearPDFHorasExtra(datos);
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;
  a.download=nombrePDFHoras();
  a.target="_blank";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  return false;
}

function asegurarEstiloVistaHoras(){
  if(document.getElementById("zx_hx_preview_style")) return;

  const style=document.createElement("style");
  style.id="zx_hx_preview_style";
  style.textContent=`
    #zx_hx_preview{
      position:fixed;inset:0;z-index:100000;background:var(--zx-bg,#f8fafc);
      color:#0f172a;display:flex;flex-direction:column;
      padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);
    }
    #zx_hx_preview_actions{
      position:sticky;top:0;z-index:3;background:var(--zx-card,#fff);
      border-bottom:1px solid var(--zx-line,#dbe3ee);padding:12px;
      display:grid;grid-template-columns:1fr 1.45fr;gap:8px;
    }
    #zx_hx_preview_actions button{
      border:0;border-radius:16px;padding:14px 8px;font-size:16px;font-weight:900;
    }
    #zx_hx_preview_back{background:#dbeafe;color:#0757c7}
    #zx_hx_preview_share{background:#16a34a;color:white}
    #zx_hx_preview_scroll{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:14px}
    #zx_hx_print_doc{
      width:100%;max-width:1080px;margin:0 auto;background:white;color:#111827;
      border-radius:20px;padding:20px;box-shadow:0 8px 28px rgba(15,23,42,.10);
      font-family:Arial,sans-serif;
    }
    .zx_hx_doc_title{font-size:28px;font-weight:900;margin-bottom:4px}
    .zx_hx_doc_sub{color:#6b7280;margin-bottom:18px}
    .zx_hx_table_wrap{width:100%}
    .zx_hx_doc_table{width:100%;border-collapse:collapse;margin-top:12px}
    .zx_hx_doc_table th,.zx_hx_doc_table td{border:1px solid #d1d5db;padding:8px;font-size:13px;text-align:left;vertical-align:top}
    .zx_hx_doc_table th{background:#f3f4f6}
    .zx_hx_totales{margin-top:20px;font-size:16px;font-weight:bold}
    .zx_hx_firmas{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:60px}
    .zx_hx_firma{border-top:1px solid #111827;padding-top:8px;text-align:center;font-size:14px}
@media(max-width:899px){.zx_hx_shell,.zx_hx_list{display:contents}}
    @media(min-width:900px){
      .zx_hx_shell{max-width:1500px;margin:0 auto;display:grid;gap:14px}
      .zx_hx_header{border-top:4px solid #2563eb;border-color:#cbd5e1;background:#f8fafc;box-shadow:0 8px 24px rgba(15,23,42,.055)}
      .zx_hx_header h2{font-size:28px;margin:0 0 5px;color:#0f172a}
      .zx_hx_summary{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:24px;padding:18px 20px;border-color:#cbd5e1;border-left:5px solid #2563eb;box-shadow:0 6px 18px rgba(15,23,42,.045)}
      .zx_hx_summary h2{margin:0 0 8px;color:#0f172a;font-size:22px}
      .zx_hx_summary .zx_text{line-height:1.55;color:#475569}
      .zx_hx_summary .zx_btn_big{width:auto!important;min-width:280px;max-width:380px;margin:0!important;padding-left:22px!important;padding-right:22px!important}
      .zx_hx_list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
      .zx_hx_list>.zx_card{margin:0;min-width:0}
      .zx_hx_record{border-color:#cbd5e1;border-left:5px solid #dbeafe;padding:16px 18px;box-shadow:0 6px 18px rgba(15,23,42,.045)}
      .zx_hx_record h2{margin:0 0 9px;color:#0f172a;font-size:21px;line-height:1.15}
      .zx_hx_record .zx_text{color:#475569;line-height:1.55}
    }

    @media(max-width:700px){
      #zx_hx_preview_actions{grid-template-columns:1fr 1.45fr;padding:10px 8px;gap:6px}
      #zx_hx_preview_actions button{font-size:14px;padding:13px 4px}
      #zx_hx_preview_scroll{padding:10px}
      #zx_hx_print_doc{padding:14px;border-radius:16px}
      .zx_hx_doc_title{font-size:23px}
      .zx_hx_doc_table,.zx_hx_doc_table tbody,.zx_hx_doc_table tr,.zx_hx_doc_table td{display:block;width:100%}
      .zx_hx_doc_table thead{display:none}
      .zx_hx_doc_table tr{border:1px solid #dbe3ee;border-radius:14px;margin:0 0 10px;padding:8px 12px;background:#fff}
      .zx_hx_doc_table td{border:0;border-bottom:1px solid #eef2f7;padding:7px 0;font-size:14px}
      .zx_hx_doc_table td:last-child{border-bottom:0}
      .zx_hx_doc_table td::before{content:attr(data-label) ": ";font-weight:900;color:#475569}
      .zx_hx_firmas{gap:20px;margin-top:46px}
    }
    @media print{
      body{background:#fff!important}
      body>*{visibility:hidden!important}
      #zx_hx_preview,#zx_hx_preview *{visibility:visible!important}
      #zx_hx_preview{
        position:absolute!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;
        width:100%!important;height:auto!important;overflow:visible!important;background:#fff!important;padding:0!important;
      }
      #zx_hx_preview_actions{display:none!important}
      #zx_hx_preview_scroll{display:block!important;overflow:visible!important;height:auto!important;padding:0!important}
      #zx_hx_print_doc{max-width:none!important;width:100%!important;margin:0!important;padding:8mm!important;box-shadow:none!important;border-radius:0!important}
      .zx_hx_table_wrap{overflow:visible!important}
      .zx_hx_doc_table{display:table!important;width:100%!important;border-collapse:collapse!important}
      .zx_hx_doc_table thead{display:table-header-group!important}
      .zx_hx_doc_table tbody{display:table-row-group!important}
      .zx_hx_doc_table tr{display:table-row!important;border:0!important;margin:0!important;padding:0!important}
      .zx_hx_doc_table th,.zx_hx_doc_table td{display:table-cell!important;width:auto!important;border:1px solid #d1d5db!important;font-size:9px!important;padding:4px!important}
      .zx_hx_doc_table td::before{display:none!important;content:none!important}
      .zx_hx_doc_title{font-size:20px!important}
      .zx_hx_firmas{margin-top:30px!important}
    }
  `;
  document.head.appendChild(style);
}

window.ZX_cerrarVistaHorasExtra=function(){
  const el=document.getElementById("zx_hx_preview");
  if(el) el.remove();
  document.body.style.overflow="";
};

window.ZX_compartirVistaHorasExtra=function(){
  compartirPDFHoras(cacheActualHoras(),false);
};

window.ZX_imprimirHorasExtra=function(){
  const datos=cacheActualHoras();

  if(!datos.length){
    alert("No hay horas extra para imprimir.");
    return;
  }

  asegurarEstiloVistaHoras();
  window.ZX_cerrarVistaHorasExtra();

  const vista=document.createElement("div");
  vista.id="zx_hx_preview";
  vista.innerHTML=`
    <div id="zx_hx_preview_actions">
      <button id="zx_hx_preview_back" type="button" onclick="ZX_cerrarVistaHorasExtra()">← Volver</button>
      <button id="zx_hx_preview_share" type="button" onclick="ZX_compartirVistaHorasExtra()">Compartir / imprimir PDF</button>
    </div>
    <div id="zx_hx_preview_scroll">
      <div id="zx_hx_print_doc">${cuerpoDocumento(datos)}</div>
    </div>
  `;

  document.body.appendChild(vista);
  document.body.style.overflow="hidden";
};

// Compatibilidad con botones o accesos antiguos.
window.ZX_enviarHorasExtra=function(){
  window.ZX_imprimirHorasExtra();
};

function renderHoras(datos){
  asegurarEstiloVistaHoras();
  app().innerHTML=`
    <div class="zx_hx_shell">
    <div class="zx_card zx_hx_header">
      <h2>Horas extra</h2>
      <div class="zx_text">
        Validación, pago, cobro y documento PDF.
      </div>
    </div>

    ${datos.length ? resumen(datos) : ""}

    <div class="zx_hx_list">
    ${
      datos.length
      ? datos.map(renderFila).join("")
      : `<div class="zx_card"><div class="zx_text">Sin registros</div></div>`
    }
    </div>
    </div>
  `;
}

window.ZX_horas_extra=async function(){
  document.querySelectorAll(".zx_nav_btn").forEach(b=>{
    b.classList.remove("zx_activo");
  });

  const i=identidadHoras();
  if(!i){limpiarMemoriaHoras();renderHoras([]);return;}
  if(esOffline()){
    renderHoras(datosOfflineHoras(i));
    return;
  }

  renderHoras(cacheActualHoras());

  const datos=await cargarHoras(i);
  if(mismaSesionHoras(i))renderHoras(datos);
};

})();