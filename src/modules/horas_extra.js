// ===============================
// ZENTRYX PRO - HORAS EXTRA
// V3089 - INTERFAZ PC/TABLET: ACTIVA EL ESTILO DESKTOP EN LA PANTALLA PRINCIPAL, RESUMEN COMPACTO Y REGISTROS EN DOS COLUMNAS. IPHONE NO CAMBIA.
// V3088 - INTERFAZ PC/TABLET: CONTENIDO CENTRADO, CABECERA DIFERENCIADA Y REGISTROS EN DOS COLUMNAS EN ESCRITORIO. IPHONE NO CAMBIA.
// V3087 - UN SOLO FLUJO PARA VER, COMPARTIR E IMPRIMIR PDF
// ===============================
(function(){
"use strict";

let ZX_HX_CACHE=[];

const ZX_HX_CACHE_KEY="zentryx_cache_horas_extra_pro";

function leerCacheHoras(){
  try{
    const raw=localStorage.getItem(ZX_HX_CACHE_KEY);
    const data=raw ? JSON.parse(raw) : [];
    return Array.isArray(data) ? data : [];
  }catch(e){
    return [];
  }
}

function guardarCacheHoras(datos){
  try{
    localStorage.setItem(ZX_HX_CACHE_KEY,JSON.stringify(Array.isArray(datos) ? datos : []));
  }catch(e){}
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

function datosOfflineHoras(){
  ZX_HX_CACHE=leerCacheHoras();
  return ZX_HX_CACHE;
}

function app(){return document.getElementById("app")}
function sb(){return window.sb || window.supabaseClient}

function sesion(){
  try{return JSON.parse(localStorage.getItem("zentryx_session")||"{}")}
  catch(e){return {}}
}

function esAdmin(){return window.ZENTRYX?.esAdmin?.()===true}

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
  return (ZX_HX_CACHE||[]).find(h=>String(h.id)===String(id)) || null;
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

async function sincronizarDesdeJornadas(){
  if(esOffline()){
    return;
  }

  const s=sesion();

  try{
    let q=sb()
      .from("jornadas")
      .select("*")
      .gt("minutos_extra",0)
      .order("created_at",{ascending:false});

    if(!esAdmin()){
      q=q.eq("usuario_id",String(s.id));
    }

    const r=await q;

    if(r.error){
      if(esErrorRed(r.error)) return;
      console.warn("Horas extra: error leyendo jornadas",r.error);
      return;
    }

    const jornadas=r.data || [];

    for(const j of jornadas){
      if(esOffline()) return;

      const minutos=Number(j.minutos_extra || j.horas_extra || 0);
      if(minutos<=0) continue;

      const jornadaId=String(j.id);

      const existe=await sb()
        .from("horas_extra_pro")
        .select("*")
        .eq("jornada_id",jornadaId)
        .limit(1);

      if(existe.error){
        if(esErrorRed(existe.error)) return;
        continue;
      }

      const tipo=detectarTipoHoraExtra(j);
      const reg=existe.data && existe.data.length ? existe.data[0] : null;

      // El precio de un registro existente es histórico. No se sustituye al abrir
      // Horas extra ni al cambiar posteriormente la tarifa del trabajador.
      let precio;
      if(reg && valorNumericoDefinido(reg.precio_hora)){
        precio=Math.max(0,Number(reg.precio_hora));
      }else{
        const snapshot=precioSnapshotJornada(j,tipo);
        precio=snapshot!==null ? snapshot : await precioHoraExtra(j.usuario_id,tipo);
      }

      const horasDecimal=Number((minutos/60).toFixed(4));
      const importe=Number(((minutos*precio)/60).toFixed(2));

      if(reg){
        if(["pagada","cobrada","cobrada_trabajador"].includes(reg.estado)){
          continue;
        }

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
          .eq("id",reg.id);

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

      if(ins.error && esErrorRed(ins.error)) return;
    }
  }catch(e){
    if(esErrorRed(e)) return;
    console.warn("Horas extra: sincronización no completada",e);
  }
}

async function cargarHoras(){
  if(esOffline()){
    return datosOfflineHoras();
  }

  await sincronizarDesdeJornadas();

  const s=sesion();

  try{
    let q=sb()
      .from("horas_extra_pro")
      .select("*")
      .order("fecha",{ascending:false})
      .order("created_at",{ascending:false});

    if(!esAdmin()){
      q=q.eq("usuario_id",String(s.id));
    }

    const r=await q;

    if(r.error){
      if(esErrorRed(r.error)){
        return datosOfflineHoras();
      }
      console.warn("Horas extra: error cargando",r.error);
      return datosOfflineHoras();
    }

    ZX_HX_CACHE=r.data || [];
    guardarCacheHoras(ZX_HX_CACHE);
    return ZX_HX_CACHE;
  }catch(e){
    if(esErrorRed(e)){
      return datosOfflineHoras();
    }
    console.warn("Horas extra: carga no completada",e);
    return datosOfflineHoras();
  }
}

async function actualizarEstado(id,estado){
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

  ZX_horas_extra();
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

// El viernes de entrega cierra el periodo anterior, de viernes a jueves.
const fechaES=f=>f.split("-").reverse().join("/");
const dia=(f,n)=>new Date(Date.parse(f+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
function madrid(d){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day;
}
function semana(f){
 const viernes=dia(f,(12-new Date(f+"T12:00:00Z").getUTCDay())%7||7);
 return {viernes,desde:dia(viernes,-7),hasta:dia(viernes,-1)};
}
function marca(v,f){
 if(!v||!Number.isFinite(Date.parse(v)))return "-";
 const d=new Date(v),fecha=madrid(d);
 return d.toLocaleTimeString("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",hourCycle:"h23"})+(fecha===f?"":" "+fechaES(fecha).slice(0,5));
}
function documentoSemana(d,extra){
 const filas=[],avisos=new Set(),valido=x=>Number.isSafeInteger(x)&&x>=0;
 let min=0,cent=0;
 for(const j of d.jornadas){
  if(j.fecha<d.desde||j.fecha>d.hasta)throw Error();
  if(j.estado!=="cerrada"||!j.entrada||!j.salida||!(Date.parse(j.entrada)<Date.parse(j.salida)))avisos.add("Revisa las jornadas abiertas o incompletas.");
  if(!valido(j.trabajo)||!valido(j.extra)||j.extra>j.trabajo){avisos.add("Revisa la duración de las jornadas.");continue;}
  if(extra){
   const regs=d.extras.filter(x=>x.id===j.id&&x.fecha===j.fecha);
   if(regs.length>1||regs.reduce((sum,x)=>sum+x.minutos,0)!==j.extra)avisos.add("Revisa la sincronización en Horas extra.");
   continue;
  }
  if(j.trabajo===j.extra&&j.extra>0)continue;
  const horas=t=>j.marcas.filter(m=>m.tipo===t).map(m=>m.hora);
  const a=horas("entrada"),b=horas("inicio_comida"),c=horas("fin_comida"),e=horas("salida");
  const ini=a[0]||j.entrada,fin=e[0]||j.salida;
  if(a.length>1||e.length>1||b.length!==c.length||b.length>1||!(Date.parse(ini)<Date.parse(fin))||
     (b.length&&!(Date.parse(ini)<=Date.parse(b[0])&&Date.parse(b[0])<Date.parse(c[0])&&Date.parse(c[0])<=Date.parse(fin))))
    avisos.add("Revisa las marcas del "+fechaES(j.fecha)+".");
  const ordinarios=j.trabajo-j.extra;
  min+=ordinarios;
  const fila=[fechaES(j.fecha),...[ini,b[0],c[0],fin].map(v=>marca(v,j.fecha)),formatoDuracion(ordinarios),""];
  fila.firma=d.firmas?.[j.id]||null;
  if(ordinarios>0&&j.estado==="cerrada"&&Date.parse(j.entrada)<Date.parse(j.salida)&&a.length<=1&&e.length<=1&&b.length===c.length&&b.length<=1&&!avisos.has("Revisa las marcas del "+fechaES(j.fecha)+"."))fila.jornada=j;
  filas.push(fila);
 }
 if(extra)for(const h of d.extras){
  if(!d.jornadas.some(j=>j.id===h.id&&j.fecha===h.fecha)||!valido(h.minutos)||!Number.isFinite(h.precio)||!Number.isFinite(h.importe)||h.precio<0||h.importe<0||Math.abs(h.minutos*h.precio/60-h.importe)>0.011||h.estado==="rechazada"){
   avisos.add("Revisa la jornada, el estado y el importe en Horas extra.");continue;
  }
  min+=h.minutos;cent+=Math.round(h.importe*100);
  filas.push([fechaES(h.fecha),textoTipo(h.tipo),formatoDuracion(h.minutos),formatoPrecio(h.precio),formatoDinero(h.importe),textoEstado(h.estado)]);
 }
 return {viernes:dia(d.hasta,1),filas,extra,avisos:[...avisos],total:formatoDuracion(min)+(extra?" · "+formatoDinero(cent/100):""),
  titulo:extra?"Horas extra":"Registro de jornada",persona:(extra?"":d.empresa+"   /   ")+d.nombre,
  periodo:fechaES(d.desde)+" al "+fechaES(d.hasta),archivo:(extra?"horasextras":"horasnormales")+"_"+d.desde+"_"+d.hasta+".pdf",
  columnas:extra?["Fecha","Tipo","Duración","Tarifa","Importe","Estado"]:["Fecha","Entrada","Inicio comida","Fin comida","Salida","Ordinarias","Firma"]};
}
function paginaSemana(doc,filas,i,n){
 const txt=cmdTextoPDF,anchos=doc.extra?[100,110,110,110,110,230]:[90,90,100,100,90,105,195];
 let c="0.04 0.12 0.25 rg\n"+txt(doc.titulo,36,548,21,true)+txt((i+1)+" / "+n,765,550,10);
 c+=txt(cortarPDF(doc.persona,95),36,522,12,true)+txt(doc.periodo,36,503,11);
 function fila(celdas,y,cab){
  let x=36;
  if(cab)c+="0.9 0.94 1 rg 36 "+(y-10)+" 770 30 re f 0.04 0.12 0.25 rg\n";
  celdas.forEach((v,k)=>{c+=txt(cortarPDF(v,Math.floor(anchos[k]/6.6)),x+5,y,10,cab);x+=anchos[k];});
  if(!cab&&!doc.extra&&celdas.firma){
   c+="q 0.02 0.16 0.42 RG 0.9 w 1 J 1 j\n";
   for(const line of celdas.firma)c+=line.map(([u,v],k)=>(673+u*.118).toFixed(2)+" "+(y+14-v*.118).toFixed(2)+(k?" l":" m")).join(" ")+" S\n";
   c+="Q\n";
  }
  c+="0.76 0.8 0.85 RG 36 "+(y-12)+" m 806 "+(y-12)+" l S\n";
 }
 fila(doc.columnas,465,true);filas.forEach((f,j)=>fila(f,435-j*28,false));
 if(i===n-1)c+=txt("Total   "+doc.total,36,64,13,true);
 if(!doc.extra)c+=txt("Marcas reales en hora de Madrid. El guion indica que no consta esa marca.",36,36,9);
 return c;
}
window.ZX_misInformesSemana=function(){
 const s=sesion(),valida=()=>s.id&&s.session_id&&window.ZENTRYX_sessionValid?.()&&sesion().session_id===s.session_id&&sesion().id===s.id;
 if(!valida()||document.getElementById("zxSemana"))return;
 const dlg=document.createElement("dialog");dlg.id="zxSemana";
 dlg.style.cssText="width:min(92vw,650px);max-width:92vw;max-height:86dvh;overflow:auto;border:0;border-radius:22px;padding:18px;color:#0b1936;background:#fff;margin:auto;box-sizing:border-box";
 dlg.innerHTML=`<style>#zxSemana::backdrop{background:#07153399}#zxSemana button,#zxSemana a{box-sizing:border-box;display:block;font:inherit;font-weight:700;text-decoration:none;text-align:center;padding:13px 10px;border:0;border-radius:14px;background:#e6efff;color:#074cb9;cursor:pointer}#zxSemana .primario{background:#075de7;color:white}#zxSemana article{border:1px solid #d6e0ed;border-radius:16px;padding:14px;margin-top:12px}#zxSemana p{font-size:15px;line-height:1.45;margin:10px 0}#zxSemana h3{margin:0;font-size:19px}#zxSemana summary{cursor:pointer;font-weight:700;padding:10px 0}#zxSemana a{margin-top:8px}#zxSemana button{min-height:44px}</style>
 <div style="display:flex;align-items:center;justify-content:space-between"><h2 style="margin:0;font-size:23px">Mis informes</h2><button id="sCerrar">Cerrar</button></div>
 <p>Elige una fecha de la semana de trabajo, de viernes a jueves.</p>
 <div style="display:flex;gap:6px"><button aria-label="Semana anterior" id="sAnt">←</button><input aria-label="Fecha de la semana" type="date" id="sFecha" style="min-width:0;flex:1;font-size:16px;border:1px solid #b9c9de;border-radius:12px;padding:6px;background:white;color:#102448"><button aria-label="Semana siguiente" id="sSig">→</button></div>
 <p id="sPeriodo" style="font-weight:750"></p><div id="sContenido" aria-live="polite"></div><p>Solo tus datos sincronizados. Comprueba la vista previa antes de compartir. No se envía nada automáticamente.</p>`;
 document.body.appendChild(dlg);
 const el=id=>dlg.querySelector("#s"+id),fecha=el("Fecha"),panel=el("Contenido");
 const urls=[];let turno=0;
 function limpiarVista(){panel.replaceChildren();while(urls.length)URL.revokeObjectURL(urls.pop());}
 function pendientes(){try{return JSON.parse(localStorage.getItem("zentryx_backend_queue")||"[]").some(x=>["fichajes","jornadas","horas_extra_pro"].includes(x.table));}catch{return true;}}
 const hoy=()=>madrid(new Date());
 function firmar(doc,f){
  if(!valida()||esOffline()||pendientes()){cargar();return;}
  const box=document.createElement("dialog");
  box.style.cssText=dlg.style.cssText+";overscroll-behavior:contain";
  box.innerHTML=`<h3 style="margin:0">Firmar jornada</h3><p></p><canvas aria-label="Firma con el dedo" width="600" height="200" style="display:block;width:100%;height:auto;background:#f3f8ff;outline:2px solid #94b9ed;border-radius:10px;touch-action:none;user-select:none;-webkit-touch-callout:none"></canvas>
  <p role="status">Firma con el dedo dentro del recuadro.</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button>Cancelar</button><button>Limpiar</button><button class="primario" style="flex:1">Guardar firma</button></div>`;
  dlg.appendChild(box);
  box.querySelector("p").textContent=doc.persona+" · "+f.slice(0,6).map((v,i)=>doc.columnas[i]+" "+v).join(" · ");
  const cv=box.querySelector("canvas"),ctx=cv.getContext("2d"),msg=box.querySelector("[role=status]");
  const [cancel,clear,save]=box.querySelectorAll("button");
  let lines=[],ptr=null,num=0,busy=false,full=false;
  ctx.lineWidth=4;ctx.lineCap="round";ctx.strokeStyle="#06296b";
  function punto(e){
   if(ptr!==e.pointerId||busy||full)return;
   const r=cv.getBoundingClientRect(),coord=(v,m)=>Math.max(0,Math.min(m,Math.round(v*m)));
   const x=coord((e.clientX-r.left)/r.width,600),y=coord((e.clientY-r.top)/r.height,200);
   const line=lines[lines.length-1],prev=line[line.length-1];
   if(prev&&prev[0]===x&&prev[1]===y)return;
   if(num>=3000||lines.length>60){full=true;msg.textContent="Firma demasiado larga. Pulsa Limpiar y repite.";return;}
   if(prev){ctx.beginPath();ctx.moveTo(...prev);ctx.lineTo(x,y);ctx.stroke();}
   line.push([x,y]);num++;
  }
  cv.onpointerdown=e=>{if(ptr!==null||busy||full)return;e.preventDefault();cv.setPointerCapture(e.pointerId);ptr=e.pointerId;lines.push([]);punto(e);};
  cv.onpointermove=punto;
  cv.onpointerup=e=>{punto(e);if(ptr===e.pointerId)ptr=null;};
  cv.onpointercancel=cv.onlostpointercapture=e=>{if(ptr===e.pointerId){ptr=null;full=true;msg.textContent="Trazo interrumpido. Pulsa Limpiar y repite.";}};
  clear.onclick=()=>{ptr=null;lines=[];num=0;full=false;ctx.clearRect(0,0,600,200);msg.textContent="Firma con el dedo.";};
  cancel.onclick=()=>box.close();box.oncancel=e=>{if(busy)e.preventDefault();};
  box.onclose=()=>{lines=[];box.remove();};
  save.onclick=async()=>{
   if(busy||ptr!==null||full)return;
   const trazos=lines.filter(l=>l.length>1);
   if(trazos.reduce((n,l)=>n+l.length,0)<3){msg.textContent="Falta la firma.";return;}
   if(!valida()){box.close();dlg.close();return;}
   if(esOffline()||pendientes()){msg.textContent="Conéctate y sincroniza antes de firmar.";return;}
   busy=save.disabled=clear.disabled=cancel.disabled=true;msg.textContent="Guardando…";
   try{
    const {data,error}=await sb().rpc("zx_firmar_jornada_v1",{p_viernes:doc.viernes,p_ficha:f.jornada,p_trazos:trazos});
    if(error||typeof data!=="boolean")throw Error();
    box.close();if(dlg.open)await cargar();
   }catch{busy=save.disabled=clear.disabled=cancel.disabled=false;msg.textContent="No se pudo confirmar la firma. Cancela y vuelve a consultar la jornada.";}
  };
  box.showModal();
 }
 function vista(doc,completo){
  const card=document.createElement("article");panel.appendChild(card);
  card.innerHTML="<h3>"+doc.titulo+"</h3>";
  const aviso=t=>{const p=document.createElement("p");p.textContent=t;card.appendChild(p);};
  if(doc.avisos.length)aviso(doc.avisos.join(" "));
  if(!doc.filas.length){if(!doc.avisos.length)aviso("Sin registros en este periodo.");return;}
  aviso(doc.total);
  if(!doc.extra)for(const f of doc.filas){
   if(f.firma){aviso(f[0]+" · "+f[1]+" · Firmada");continue;}
   if(!f.jornada||f.jornada.fecha>hoy())continue;
   const b=document.createElement("button");b.style.cssText="margin:8px 0;width:100%";b.textContent="Firmar "+f[0]+" · "+f[1]+" – "+f[4];
   b.onclick=()=>firmar(doc,f);card.appendChild(b);
  }
  const det=document.createElement("details");det.innerHTML="<summary>Vista previa</summary>";
  for(const f of doc.filas){
   const fila=document.createElement("p");fila.style.borderTop="1px solid #dde6ef";fila.style.paddingTop="8px";
   fila.textContent=f.map((x,i)=>x?doc.columnas[i]+" "+x:"").filter(Boolean).join(" · ");det.appendChild(fila);
  }
  card.appendChild(det);
  if(!completo||doc.avisos.length)return;
  if(!doc.extra&&doc.filas.some(f=>!f.firma))aviso("Hay jornadas sin firmar. El PDF dejará esos espacios en blanco.");
  const blob=crearPDFHorasExtra(doc.filas,doc),url=URL.createObjectURL(blob);urls.push(url);
  const link=document.createElement("a");link.href=url;link.download=doc.archivo;link.textContent="Guardar PDF";link.className="primario";
  function permitir(ev){if(!valida()||pendientes()){ev.preventDefault();dlg.close();return false;}return true;}
  link.onclick=permitir;card.appendChild(link);
  const abrir=document.createElement("a");abrir.href=url;abrir.target="_blank";abrir.rel="noopener";abrir.textContent="Abrir PDF para imprimir";abrir.onclick=permitir;card.appendChild(abrir);
  if(typeof File==="function"&&navigator.share){
   const files=[new File([blob],doc.archivo,{type:"application/pdf"})];
   if(navigator.canShare?.({files})){
    const btn=document.createElement("button");btn.style.cssText="margin-top:8px;width:100%";btn.textContent="Compartir PDF";
    btn.onclick=async ev=>{if(!permitir(ev))return;try{await navigator.share({files});}catch(e){if(e.name!=="AbortError")aviso("Usa Guardar PDF para conservar una copia.");}};card.appendChild(btn);
   }
  }
 }
 async function cargar(){
  const n=++turno;limpiarVista();el("Periodo").textContent="";
  if(!fecha.value)return;
  const {viernes,desde,hasta}=semana(fecha.value);
  el("Periodo").textContent=fechaES(desde)+" – "+fechaES(hasta)+" · Entrega "+fechaES(viernes);
  try{
   if(!valida()){dlg.close();return;}
   if(esOffline()||pendientes()){panel.textContent="Conéctate y sincroniza los fichajes antes de preparar los informes.";return;}
   panel.textContent="Consultando jornadas…";
   const {data:d,error}=await sb().rpc("zx_semana_firmada_v1",{p_viernes:viernes});
   if(!dlg.open||n!==turno)return;
   if(!valida()){dlg.close();return;}
   if(error||d?.usuario_id!==s.id||d.empresa_id!==s.empresa_id||d.desde!==desde||d.hasta!==hasta||!d.nombre||!d.empresa||pendientes())throw Error();
   const completo=viernes<=hoy();
   panel.textContent=completo?"":"Semana en curso o futura. Los PDF se habilitan el viernes de entrega.";
   vista(documentoSemana(d,false),completo);vista(documentoSemana(d,true),completo);
  }catch{if(n===turno){limpiarVista();panel.textContent="No se pudo verificar el periodo. Vuelve a abrir Mis informes con conexión.";}}
 }
 el("Cerrar").onclick=()=>dlg.close();dlg.onclose=()=>{turno++;limpiarVista();dlg.remove();};
 fecha.value=zxDiaInicial();
 function zxDiaInicial(){const f=hoy();return new Date(f+"T12:00:00Z").getUTCDay()===5?dia(f,-1):f;}
 fecha.onchange=cargar;
 for(const [id,n] of [["Ant",-7],["Sig",7]])el(id).onclick=()=>{fecha.value=dia(fecha.value||hoy(),n);cargar();};
 dlg.showModal();cargar();
};

function crearPDFHorasExtra(datos,doc=null){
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
    const contenido=doc?paginaSemana(doc,filas,i,pageCount):crearContenidoPaginaPDF(filas,i,pageCount,totalMin,totalImporte,i===pageCount-1);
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
  compartirPDFHoras(ZX_HX_CACHE||[],false);
};

window.ZX_imprimirHorasExtra=function(){
  const datos=ZX_HX_CACHE || [];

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

  if(esOffline()){
    renderHoras(datosOfflineHoras());
    return;
  }

  renderHoras(ZX_HX_CACHE.length ? ZX_HX_CACHE : leerCacheHoras());

  const datos=await cargarHoras();
  renderHoras(datos);
};

})();