// ===============================
// ZENTRYX PRO - CLIENTES
// V3133 - INTERFAZ PC/TABLET: LISTADO MENOS DENSO, CABECERA MÁS CLARA Y FICHAS/MODALES MÁS ANCHOS EN ESCRITORIO. IPHONE NO CAMBIA.
// V3132 - NOMBRE ESTRUCTURADO EN VCARD COMPARTIDA
// ===============================
(function(){
"use strict";

const ZX_VERSION="3133";
const TABLA="clientes";
const TABLA_CONTACTOS="clientes_contactos";
const TABLA_DIRECCIONES="clientes_direcciones";
const TABLA_DOCUMENTOS="clientes_documentos";
const DOC_BUCKET="zentryx-clientes";
const CACHE_KEY="zentryx_cache_clientes";

let ZX_CLIENTES_CACHE=[];
let ZX_CLIENTES_BUSQUEDA="";
let ZX_CLIENTES_CARGANDO=false;


function uuid(){
  if(zx() && typeof zx().uuid==="function") return zx().uuid();
  if(window.crypto && typeof window.crypto.randomUUID==="function") return window.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,function(c){
    const r=Math.random()*16|0;
    const v=c==="x" ? r : (r&0x3|0x8);
    return v.toString(16);
  });
}

function contactosLegacy(c){
  const out=[];
  const t1=String(c && c.telefono || "").trim();
  const t2=String(c && c.telefono_2 || "").trim();
  const em=String(c && c.email || "").trim();
  if(t1) out.push({id:"legacy_tel_1",tipo:"telefono",etiqueta:"Principal",valor:t1,principal:true,orden:0,activo:true});
  if(t2) out.push({id:"legacy_tel_2",tipo:"telefono",etiqueta:"Secundario",valor:t2,principal:false,orden:1,activo:true});
  if(em) out.push({id:"legacy_email_1",tipo:"email",etiqueta:"Principal",valor:em,principal:true,orden:0,activo:true});
  return out;
}

function direccionDesdeLegacy(c){
  if(!c) return null;
  const tiene=[c.via_tipo,c.direccion,c.numero,c.portal,c.escalera,c.piso,c.puerta,c.codigo_postal,c.poblacion,c.provincia,c.pais].some(function(v){return String(v || "").trim()});
  if(!tiene && c.lat==null && c.lng==null) return null;
  return {
    id:"legacy_dir_1",etiqueta:"Dirección",via_tipo:c.via_tipo || "",direccion:c.direccion || "",numero:c.numero || "",
    portal:c.portal || "",escalera:c.escalera || "",piso:c.piso || "",puerta:c.puerta || "",
    codigo_postal:c.codigo_postal || "",poblacion:c.poblacion || "",provincia:c.provincia || "",pais:c.pais || "España",
    lat:c.lat ?? null,lng:c.lng ?? null,notas:"",principal:true,orden:0,activa:true
  };
}

function contactosCliente(c){
  const rel=Array.isArray(c && c.__zx_contactos) ? c.__zx_contactos.filter(function(x){return x && x.activo!==false && String(x.valor || "").trim()}) : [];
  return rel.length ? rel.slice().sort(function(a,b){
    return Number(!!b.principal)-Number(!!a.principal) || Number(a.orden || 0)-Number(b.orden || 0);
  }) : contactosLegacy(c);
}

function coincideDireccionLegacy(d,c){
  if(!d || !c) return false;
  const campos=["via_tipo","direccion","numero","portal","escalera","piso","puerta","codigo_postal","poblacion","provincia","pais"];
  let comparados=0;
  for(const campo of campos){
    const legacy=normalizar(c[campo]);
    if(!legacy) continue;
    comparados++;
    if(normalizar(d[campo])!==legacy) return false;
  }
  return comparados>0;
}

function normalizarPrincipalesDirecciones(c,lista){
  const dirs=(lista || []).map(function(d){
    const copia=Object.assign({},d);
    copia.etiqueta=normalizarEtiquetaDireccion(copia.etiqueta) || "Dirección";
    return copia;
  });
  if(!dirs.length) return dirs;

  const marcadas=dirs.filter(function(d){return !!d.principal});
  if(marcadas.length===1) return dirs;

  // Si una versión anterior dejó más de una dirección como principal,
  // la tabla clientes conserva la última principal usada por el resto de módulos.
  // La usamos para decidir cuál debe mantenerse sin pedir nada al usuario.
  let elegida=dirs.find(function(d){return coincideDireccionLegacy(d,c)}) || null;
  if(!elegida && marcadas.length) elegida=marcadas[0];
  if(!elegida) elegida=dirs[0];

  dirs.forEach(function(d){d.principal=(d===elegida)});
  return dirs;
}

function direccionesCliente(c){
  const rel=Array.isArray(c && c.__zx_direcciones) ? c.__zx_direcciones.filter(function(x){return x && x.activa!==false}) : [];
  if(rel.length){
    const normalizadas=normalizarPrincipalesDirecciones(c,rel);
    return normalizadas.sort(function(a,b){
      return Number(!!b.principal)-Number(!!a.principal) || Number(a.orden || 0)-Number(b.orden || 0);
    });
  }
  const legacy=direccionDesdeLegacy(c);
  return legacy ? [legacy] : [];
}

function direccionCompletaRegistro(d){
  if(!d) return "";
  return [
    d.via_tipo,
    d.direccion,
    d.numero ? "Nº "+d.numero : "",
    d.portal ? "Portal "+d.portal : "",
    d.escalera ? "Esc. "+d.escalera : "",
    d.piso ? "Piso "+d.piso : "",
    d.puerta ? "Puerta "+d.puerta : "",
    d.poblacion,
    d.provincia,
    d.codigo_postal,
    d.pais
  ].filter(Boolean).join(", ");
}

function app(){return document.getElementById("app")}
function sb(){return window.sb || window.supabaseClient || null}
function zx(){return window.ZENTRYX || window.ZX || null}

function sesion(){
  if(zx() && typeof zx().usuarioActual==="function") return zx().usuarioActual();
  try{return JSON.parse(localStorage.getItem("zentryx_session") || "{}")}
  catch(e){return {}}
}

function limpiar(v){
  return String(v ?? "")
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}

function normalizar(v){
  return String(v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .trim();
}

function soloNumeros(v){return String(v ?? "").replace(/\D/g,"")}

function rol(){return normalizar(sesion().rol || "")}
function usuario(){return normalizar(sesion().usuario || "")}
function esAdmin(){return window.ZENTRYX?.esAdmin?.()===true}
function esInvitado(){return rol()==="invitado" || rol()===""}
function puedeEntrar(){return !esInvitado()}
function puedeGestionar(){return esAdmin() || ["gerente","supervisor","encargado","administrativo","oficina"].includes(rol())}
function puedeCrear(){return puedeGestionar()}
function puedeEditar(){return puedeGestionar()}
function puedeBorrar(){return esAdmin()}
function puedeDocs(){return puedeGestionar()}

function clienteArchivado(c){
  return normalizar(c && c.estado)==="archivado";
}

function clientesActivos(){
  return (ZX_CLIENTES_CACHE || []).filter(function(c){return !clienteArchivado(c)});
}

function clientesArchivados(){
  return (ZX_CLIENTES_CACHE || []).filter(clienteArchivado);
}

function leerCache(){
  try{return JSON.parse(localStorage.getItem(CACHE_KEY) || "[]")}
  catch(e){return []}
}

function guardarCache(lista){
  try{localStorage.setItem(CACHE_KEY,JSON.stringify(lista || []))}
  catch(e){}
}

function cerrarModal(){
  const m=document.getElementById("zx_modal_cliente");
  if(m) m.remove();
  document.body.classList.remove("zx_modal_abierto");
}

function modal(html){
  cerrarModal();
  document.body.classList.add("zx_modal_abierto");
  const d=document.createElement("div");
  d.id="zx_modal_cliente";
  d.className="zx_modal_fondo";
  d.innerHTML=`<div class="zx_modal_caja">${html}</div>`;
  document.body.appendChild(d);
}

async function pedirPinAdmin(accion){
  const textoAccion=String(accion || "continuar").trim();
  return new Promise(function(resolve){
    modal(`
      <h2>PIN administrador</h2>
      <div class="zx_text">Introduce el PIN para ${limpiar(textoAccion)}.</div>
      <input id="cli_pin_admin" type="password" inputmode="numeric" maxlength="4" placeholder="PIN">
      <div id="cli_pin_error" class="zx_cli_error"></div>
      <button class="zx_btn_big zx_verde" id="cli_pin_ok">Confirmar</button>
      <button class="zx_btn_big zx_gris" id="cli_pin_cancelar">Cancelar</button>
    `);

    const input=document.getElementById("cli_pin_admin");
    const error=document.getElementById("cli_pin_error");

    document.getElementById("cli_pin_cancelar").onclick=function(){cerrarModal();resolve(false)};

    document.getElementById("cli_pin_ok").onclick=async function(){
      const pin=input.value.trim();

      if(!/^[0-9]{4}$/.test(pin)){
        error.textContent="PIN inválido.";
        input.value="";
        input.focus();
        return;
      }

      if(!navigator.onLine || !sb()){
        error.textContent="Necesitas conexión para validar el PIN.";
        return;
      }

      const s=sesion();
      const r=await sb()
        .from("usuarios")
        .select("id,usuario,rol,pin_hash")
        .eq("id",s.id)
        .maybeSingle();

      if(r.error || !r.data){
        error.textContent="No se pudo validar el usuario.";
        input.value="";
        input.focus();
        return;
      }

      const admin=normalizar(r.data.rol)==="administrador" || window.ZENTRYX?.esPropietario?.(r.data.id)===true;

      if(!admin){
        error.textContent="Solo un administrador puede realizar esta acción.";
        input.value="";
        input.focus();
        return;
      }

      const security=window.ZENTRYX_SECURITY;
      let pinCorrecto=false;

      if(security && typeof security.verifyPin==="function"){
        const verificacion=await security.verifyPin(pin,String(r.data.pin_hash || ""));
        pinCorrecto=!!(verificacion && verificacion.ok);
      }else{
        try{pinCorrecto=btoa(String(pin))===String(r.data.pin_hash || "")}
        catch(e){pinCorrecto=false}
      }

      if(!pinCorrecto){
        error.textContent="PIN incorrecto.";
        input.value="";
        input.focus();
        return;
      }

      cerrarModal();
      resolve(true);
    };

    setTimeout(function(){input.focus()},100);
  });
}

function direccionCompleta(c){
  const dirs=direccionesCliente(c);
  if(dirs.length) return direccionCompletaRegistro(dirs[0]);
  return "";
}

function textoBusqueda(c){
  const contactos=contactosCliente(c).map(function(x){return [x.tipo,x.etiqueta,x.valor].join(" ")}).join(" ");
  const direcciones=direccionesCliente(c).map(function(x){
    return [x.etiqueta,x.via_tipo,x.direccion,x.numero,x.portal,x.escalera,x.piso,x.puerta,x.codigo_postal,x.poblacion,x.provincia,x.pais,x.notas,direccionCompletaRegistro(x)].join(" ");
  }).join(" ");
  return normalizar([
    c.nombre,c.razon_social,c.cliente,c.empresa,c.nombre_comercial,c.tipo,
    c.nif,c.persona_contacto,c.telefono,c.telefono_2,c.email,
    c.notas,c.documento_nombre,
    contactos,direcciones,nombreCliente(c)
  ].join(" "));
}

function coincide(c,busqueda){
  const q=normalizar(busqueda);
  if(!q) return true;

  const txt=c.__zx_busqueda || textoBusqueda(c);
  if(txt.includes(q)) return true;

  const palabras=q.split(/\s+/).filter(Boolean);
  if(palabras.length && palabras.every(p=>txt.includes(p))) return true;

  const qNum=soloNumeros(q);
  if(qNum){
    const nums=soloNumeros([c.nif].concat(contactosCliente(c).map(function(x){return x.valor})).concat(direccionesCliente(c).map(function(x){return [x.codigo_postal,x.numero].join(" ")})).join(" "));
    if(nums.includes(qNum)) return true;
  }

  return false;
}

function prepararCliente(c){
  c.__zx_dir=direccionCompleta(c);
  c.__zx_busqueda=textoBusqueda(c);
  return c;
}

function nombreCliente(c){return c.nombre || c.razon_social || c.cliente || c.empresa || c.nombre_comercial || "Cliente"}

function telefonoLimpio(tel){
  let n=String(tel || "").replace(/[^\d+]/g,"");
  if(n.startsWith("+")) return n;
  if(n.length===9) return "+34"+n;
  return n;
}

function menuTelefono(tel){
  const n=telefonoLimpio(tel);
  if(!n){alert("Sin teléfono.");return}

  modal(`
    <h2>Teléfono</h2>
    <button class="zx_btn_big zx_azul" id="cli_tel_llamar">Llamar</button>
    <button class="zx_btn_big zx_verde" id="cli_tel_sms">SMS</button>
    <button class="zx_btn_big zx_verde" id="cli_tel_was">WhatsApp</button>
    <button class="zx_btn_big zx_gris" id="cli_tel_cerrar">Cerrar</button>
  `);

  document.getElementById("cli_tel_llamar").onclick=function(){location.href="tel:"+n};
  document.getElementById("cli_tel_sms").onclick=function(){location.href="sms:"+n};
  document.getElementById("cli_tel_was").onclick=function(){location.href="https://wa.me/"+n.replace("+","")};
  document.getElementById("cli_tel_cerrar").onclick=cerrarModal;
}

function enviarMail(email){
  if(!email){alert("Sin email.");return}
  location.href="mailto:"+email;
}

function menuMapa(dir){
  if(!dir){alert("Sin dirección.");return}
  const q=encodeURIComponent(dir);

  modal(`
    <h2>Mapa</h2>
    <button class="zx_btn_big zx_azul" id="cli_map_apple">Apple Maps</button>
    <button class="zx_btn_big zx_verde" id="cli_map_google">Google Maps</button>
    <button class="zx_btn_big zx_naranja" id="cli_map_waze">Waze</button>
    <button class="zx_btn_big zx_gris" id="cli_map_cerrar">Cerrar</button>
  `);

  document.getElementById("cli_map_apple").onclick=function(){location.href="https://maps.apple.com/?q="+q};
  document.getElementById("cli_map_google").onclick=function(){location.href="https://www.google.com/maps/search/?api=1&query="+q};
  document.getElementById("cli_map_waze").onclick=function(){location.href="https://waze.com/ul?q="+q};
  document.getElementById("cli_map_cerrar").onclick=cerrarModal;
}


function etiquetaContacto(c){
  const e=String(c && c.etiqueta || "").trim();
  if(e) return e;
  return c && c.tipo==="email" ? "Email" : "Teléfono";
}

function principalDe(lista){
  return (lista || []).find(function(x){return x && x.principal}) || (lista || [])[0] || null;
}

function adjuntarRelaciones(clientes,contactos,direcciones){
  const mapC={};
  const mapD={};
  (contactos || []).forEach(function(x){
    const k=String(x.cliente_id || "");
    if(!k) return;
    (mapC[k]||(mapC[k]=[])).push(x);
  });
  (direcciones || []).forEach(function(x){
    const k=String(x.cliente_id || "");
    if(!k) return;
    (mapD[k]||(mapD[k]=[])).push(x);
  });
  return (clientes || []).map(function(c){
    const copia=Object.assign({},c);
    copia.__zx_contactos=mapC[String(c.id)] || [];
    copia.__zx_direcciones=mapD[String(c.id)] || [];
    return prepararCliente(copia);
  });
}

async function cargarTablaRelacion(tabla){
  try{
    if(zx() && typeof zx().selectCache==="function"){
      const r=await zx().selectCache(tabla,function(q){return q.select("*")});
      return r && !r.error && Array.isArray(r.data) ? r.data : [];
    }
    if(sb()){
      const r=await sb().from(tabla).select("*");
      return r && !r.error && Array.isArray(r.data) ? r.data : [];
    }
  }catch(e){}
  return [];
}

async function cargarRelacionesCliente(id){
  const local=ZX_CLIENTES_CACHE.find(function(x){return String(x.id)===String(id)}) || null;
  if(!navigator.onLine || !sb()){
    return {
      contactos:local ? contactosCliente(local) : [],
      direcciones:local ? direccionesCliente(local) : []
    };
  }
  try{
    const resultados=await Promise.all([
      sb().from(TABLA_CONTACTOS).select("*").eq("cliente_id",id).order("principal",{ascending:false}).order("orden",{ascending:true}),
      sb().from(TABLA_DIRECCIONES).select("*").eq("cliente_id",id).order("principal",{ascending:false}).order("orden",{ascending:true})
    ]);
    return {
      contactos:resultados[0] && !resultados[0].error ? (resultados[0].data || []) : (local ? contactosCliente(local) : []),
      direcciones:resultados[1] && !resultados[1].error ? (resultados[1].data || []) : (local ? direccionesCliente(local) : [])
    };
  }catch(e){
    return {
      contactos:local ? contactosCliente(local) : [],
      direcciones:local ? direccionesCliente(local) : []
    };
  }
}

function vcardDesescapar(v){
  return String(v || "")
    .replace(/\\n/gi,"\n")
    .replace(/\\,/g,",")
    .replace(/\\;/g,";")
    .replace(/\\\\/g,"\\");
}

function vcardEscapar(v){
  return String(v || "")
    .replace(/\\/g,"\\\\")
    .replace(/\r?\n/g,"\\n")
    .replace(/,/g,"\\,")
    .replace(/;/g,"\\;");
}

function dividirVcard(v,separador){
  const out=[];
  let actual="";
  let escape=false;
  for(const ch of String(v || "")){
    if(escape){actual+=ch;escape=false;continue}
    if(ch==="\\"){actual+=ch;escape=true;continue}
    if(ch===separador){out.push(actual);actual="";continue}
    actual+=ch;
  }
  out.push(actual);
  return out;
}

function parametrosVcard(cabecera){
  const partes=String(cabecera || "").split(";");
  const propiedadBruta=(partes.shift() || "");
  const punto=propiedadBruta.lastIndexOf(".");
  const grupo=punto>=0 ? propiedadBruta.slice(0,punto) : "";
  const propiedad=(punto>=0 ? propiedadBruta.slice(punto+1) : propiedadBruta).toUpperCase();
  const params={};

  partes.forEach(function(p){
    const pos=p.indexOf("=");
    if(pos>0){
      const clave=p.slice(0,pos).toUpperCase();
      const valor=p.slice(pos+1);
      if(clave==="TYPE") params.TYPE=(params.TYPE ? params.TYPE+"," : "")+valor;
      else params[clave]=valor;
    }else if(p){
      params.TYPE=(params.TYPE ? params.TYPE+"," : "")+p;
    }
  });

  return {propiedad:propiedad,params:params,grupo:grupo};
}

function limpiarEtiquetaVcard(v){
  let e=vcardDesescapar(v || "").trim();
  if((e.startsWith('"') && e.endsWith('"')) || (e.startsWith("'") && e.endsWith("'"))) e=e.slice(1,-1).trim();

  const apple=e.match(/^_\$!<(.+)>!\$_$/);
  if(apple) e=String(apple[1] || "").trim();

  return e;
}

function normalizarEtiquetaVcard(etiqueta,tipo){
  const original=limpiarEtiquetaVcard(etiqueta);
  if(!original) return "";

  const n=normalizar(original);

  if(tipo==="telefono"){
    if(["mobile","movil","cell","cellular","celular","iphone"].includes(n)) return "Móvil";
    if(["home","casa"].includes(n)) return "Casa";
    if(["work","trabajo","business","empresa"].includes(n)) return "Trabajo";
    if(["office","oficina"].includes(n)) return "Oficina";
    if(["personal","private","privado"].includes(n)) return "Personal";
    if(["whatsapp","whats app"].includes(n)) return "WhatsApp";
    if(["voice","phone","telefono","telephone","main","primary","principal","pref","preferred"].includes(n)) return "Móvil";
    if(n==="fax") return "Fax";
    return original;
  }

  if(tipo==="email"){
    if([
      "home","casa","personal","private","privado","email","e-mail","internet",
      "main","primary","principal","pref","preferred",
      "gmail","googlemail","icloud","me","mac","hotmail","outlook","live","msn",
      "yahoo","ymail","aol","protonmail","proton","gmx"
    ].includes(n)) return "Personal";
    if(["work","trabajo","business","empresa","office","oficina"].includes(n)) return "Trabajo";
    if(["billing","facturacion"].includes(n)) return "Facturación";
    if(["administration","administracion","admin"].includes(n)) return "Administración";
    if(["orders","pedidos","pedido"].includes(n)) return "Pedidos";
    return original;
  }

  if(tipo==="direccion"){
    if(["home","casa"].includes(n)) return "Casa";
    if(["work","trabajo","business","empresa","office","oficina"].includes(n)) return "Trabajo";
    if(["billing","facturacion"].includes(n)) return "Facturación";
    if(["shipping","delivery","entrega"].includes(n)) return "Entrega";
    if(["warehouse","almacen"].includes(n)) return "Almacén";
    if(["site","obra"].includes(n)) return "Obra";
    if(["address","direccion","main","primary","principal","pref","preferred"].includes(n)) return "Dirección";
    return original;
  }

  return original;
}

function etiquetaDesdeParams(params,tipo,etiquetaGrupo){
  const propia=normalizarEtiquetaVcard(params["X-ZENTRYX-LABEL"] || "",tipo);
  if(propia) return propia;

  const apple=normalizarEtiquetaVcard(etiquetaGrupo || "",tipo);
  if(apple) return apple;

  const tipos=String(params.TYPE || "")
    .split(",")
    .map(function(x){return limpiarEtiquetaVcard(x).toUpperCase()})
    .filter(Boolean);

  if(tipo==="telefono"){
    if(tipos.includes("CELL") || tipos.includes("MOBILE") || tipos.includes("IPHONE")) return "Móvil";
    if(tipos.includes("WORK")) return "Trabajo";
    if(tipos.includes("HOME")) return "Casa";
    if(tipos.includes("FAX")) return "Fax";
    return "Móvil";
  }

  if(tipo==="email"){
    if(tipos.includes("WORK")) return "Trabajo";
    if(tipos.includes("HOME")) return "Personal";
    return "Personal";
  }

  if(tipo==="direccion"){
    if(tipos.includes("WORK")) return "Trabajo";
    if(tipos.includes("HOME")) return "Casa";
    return "Dirección";
  }

  return "";
}

function parsearVcardBloque(texto){
  const lineas=String(texto || "").replace(/\r?\n[ \t]/g,"").split(/\r?\n/);
  const c={tipo:"particular",nombre:"",nif:"",persona_contacto:"",notas:"",__zx_contactos:[],__zx_direcciones:[]};
  let nombreN="";
  const etiquetasApple={};

  lineas.forEach(function(linea){
    const pos=linea.indexOf(":");
    if(pos<0) return;
    const cab=linea.slice(0,pos);
    const valorBruto=linea.slice(pos+1);
    const info=parametrosVcard(cab);
    if(info.propiedad==="X-ABLABEL" && info.grupo){
      etiquetasApple[info.grupo]=limpiarEtiquetaVcard(valorBruto);
    }
  });

  lineas.forEach(function(linea){
    const pos=linea.indexOf(":");
    if(pos<0) return;
    const cab=linea.slice(0,pos);
    const valorBruto=linea.slice(pos+1);
    const info=parametrosVcard(cab);
    const prop=info.propiedad;
    const valor=vcardDesescapar(valorBruto).trim();
    const etiquetaGrupo=info.grupo ? (etiquetasApple[info.grupo] || "") : "";

    if(prop==="FN") c.nombre=valor;
    else if(prop==="N"){
      const p=dividirVcard(valorBruto,";").map(vcardDesescapar);
      nombreN=[p[1],p[2],p[0]].filter(Boolean).join(" ").trim();
    }else if(prop==="ORG" && !c.nombre) c.nombre=vcardDesescapar(dividirVcard(valorBruto,";")[0] || "");
    else if(prop==="TEL" && valor){
      c.__zx_contactos.push({
        id:uuid(),
        tipo:"telefono",
        etiqueta:etiquetaDesdeParams(info.params,"telefono",etiquetaGrupo),
        valor:valor,
        principal:c.__zx_contactos.filter(function(x){return x.tipo==="telefono"}).length===0,
        activo:true
      });
    }else if(prop==="EMAIL" && valor){
      c.__zx_contactos.push({
        id:uuid(),
        tipo:"email",
        etiqueta:etiquetaDesdeParams(info.params,"email",etiquetaGrupo),
        valor:valor.toLowerCase(),
        principal:c.__zx_contactos.filter(function(x){return x.tipo==="email"}).length===0,
        activo:true
      });
    }else if(prop==="ADR"){
      const p=dividirVcard(valorBruto,";").map(vcardDesescapar);
      const calle=String(p[2] || "").trim();
      const dir={
        id:uuid(),
        etiqueta:etiquetaDesdeParams(info.params,"direccion",etiquetaGrupo),
        via_tipo:"",
        direccion:calle,
        numero:"",
        portal:"",
        escalera:"",
        piso:"",
        puerta:"",
        poblacion:p[3] || "",
        provincia:p[4] || "",
        codigo_postal:p[5] || "",
        pais:p[6] || "España",
        notas:"",
        principal:c.__zx_direcciones.length===0,
        activa:true
      };
      const m=calle.match(/^(Calle|Avenida|Plaza|Camino|Carretera|Paseo|Ronda|Travesía|Urbanización|Polígono)\s+(.+?)(?:,?\s+(\d+[A-Za-z]?))?$/i);
      if(m){dir.via_tipo=m[1];dir.direccion=m[2] || calle;dir.numero=m[3] || ""}
      c.__zx_direcciones.push(dir);
    }else if(prop==="NOTE") c.notas=valor;
    else if(prop==="X-ZENTRYX-TIPO") c.tipo=normalizar(valor) || "particular";
    else if(prop==="X-ZENTRYX-NIF") c.nif=valor;
    else if(prop==="X-ZENTRYX-CONTACTO") c.persona_contacto=valor;
  });

  if(!c.nombre) c.nombre=nombreN || "";
  c.__zx_contactos.forEach(function(x,i){x.orden=i});
  c.__zx_direcciones.forEach(function(x,i){x.orden=i});
  return c;
}

function parsearVcards(texto){
  const bloques=String(texto || "").match(/BEGIN:VCARD[\s\S]*?END:VCARD/gi) || [];
  return bloques.map(parsearVcardBloque).filter(function(c){return c.nombre || c.__zx_contactos.length || c.__zx_direcciones.length});
}

function contactoClave(x){
  if(!x) return "";
  if(x.tipo==="email") return normalizar(x.valor);
  const n=soloNumeros(x.valor);
  return n.length>9 ? n.slice(-9) : n;
}

function buscarDuplicadosImportado(imp){
  const nif=normalizar(imp.nif || "");
  const nombre=normalizar(imp.nombre || "");
  const claves=new Set(contactosCliente(imp).map(contactoClave).filter(Boolean));
  const out=[];
  ZX_CLIENTES_CACHE.forEach(function(c){
    const motivos=[];
    if(nif && normalizar(c.nif || "")===nif) motivos.push("NIF/CIF");
    const clavesC=contactosCliente(c).map(contactoClave).filter(Boolean);
    if(claves.size && clavesC.some(function(k){return claves.has(k)})) motivos.push("teléfono/email");
    if(nombre && normalizar(nombreCliente(c))===nombre) motivos.push("nombre");
    if(motivos.length) out.push({cliente:c,motivos:Array.from(new Set(motivos))});
  });
  return out;
}

function combinarImportado(existente,imp){
  const base=Object.assign({},existente);
  ["nombre","tipo","nif","persona_contacto"].forEach(function(k){if(!String(base[k] || "").trim() && String(imp[k] || "").trim()) base[k]=imp[k]});
  const contactos=contactosCliente(existente).map(function(x){return Object.assign({},x)});
  contactosCliente(imp).forEach(function(x){
    const clave=contactoClave(x);
    if(!contactos.some(function(y){return y.tipo===x.tipo && contactoClave(y)===clave})) contactos.push(Object.assign({},x,{id:uuid(),principal:false}));
  });
  const direcciones=direccionesCliente(existente).map(function(x){return Object.assign({},x)});
  direccionesCliente(imp).forEach(function(x){
    const clave=normalizar(direccionCompletaRegistro(x));
    if(clave && !direcciones.some(function(y){return normalizar(direccionCompletaRegistro(y))===clave})) direcciones.push(Object.assign({},x,{id:uuid(),principal:false}));
  });
  base.__zx_contactos=contactos;
  base.__zx_direcciones=direcciones;
  base.__zx_importando=true;
  return prepararCliente(base);
}

function resumenImportado(imp){
  const contactos=contactosCliente(imp);
  const dirs=direccionesCliente(imp);
  return `
    <div class="zx_cli_import_preview">
      <b>${limpiar(imp.nombre || "Sin nombre")}</b>
      ${imp.nif ? `<span>NIF/CIF: ${limpiar(imp.nif)}</span>` : ""}
      ${imp.persona_contacto ? `<span>Contacto: ${limpiar(imp.persona_contacto)}</span>` : ""}
      ${contactos.map(function(x){return `<span>${limpiar(etiquetaContacto(x))}: ${limpiar(x.valor)}</span>`}).join("")}
      ${dirs.map(function(x){return `<span>${limpiar(x.etiqueta || "Dirección")}: ${limpiar(direccionCompletaRegistro(x))}</span>`}).join("")}
    </div>
  `;
}

function revisarImportado(imp){
  const duplicados=buscarDuplicadosImportado(imp);

  // Si no hay coincidencias, abrir directamente Nuevo cliente con los datos cargados.
  if(!duplicados.length){
    imp.__zx_importando=true;
    formulario(imp);
    return;
  }

  // Solo interrumpir el flujo cuando exista riesgo real de duplicado.
  modal(`
    <h2>Posible cliente existente</h2>
    <div class="zx_text">El contacto recibido coincide con datos que ya existen. Revisa antes de crear otro cliente.</div>
    ${resumenImportado(imp)}
    <div class="zx_cli_notice danger">${duplicados.map(function(d){return limpiar(nombreCliente(d.cliente))+" ("+limpiar(d.motivos.join(", "))+")"}).join(" · ")}</div>
    ${duplicados.slice(0,3).map(function(d){return `<button class="zx_btn_big zx_azul" type="button" data-import-update="${limpiar(d.cliente.id)}">Revisar ${limpiar(nombreCliente(d.cliente))}</button>`}).join("")}
    <button class="zx_btn_big zx_verde" type="button" id="cli_import_nuevo">Crear como cliente nuevo</button>
    <button class="zx_btn_big zx_gris" type="button" id="cli_import_cancelar">Cancelar</button>
  `);
  document.getElementById("cli_import_cancelar").onclick=cerrarModal;
  document.getElementById("cli_import_nuevo").onclick=function(){
    cerrarModal();
    imp.__zx_importando=true;
    formulario(imp);
  };
  document.querySelectorAll("[data-import-update]").forEach(function(btn){
    btn.onclick=function(){
      const existente=ZX_CLIENTES_CACHE.find(function(c){return String(c.id)===String(btn.dataset.importUpdate)});
      if(!existente) return;
      cerrarModal();
      formulario(combinarImportado(existente,imp));
    };
  });
}

function seleccionarVcard(cards){
  if(cards.length===1){revisarImportado(cards[0]);return}
  modal(`
    <h2>Seleccionar contacto recibido</h2>
    <div class="zx_text">La tarjeta contiene ${cards.length} contactos. Elige cuál quieres guardar.</div>
    ${cards.slice(0,50).map(function(c,i){return `<button class="zx_btn_big zx_azul" type="button" data-vcard-index="${i}">${limpiar(c.nombre || "Contacto "+(i+1))}</button>`}).join("")}
    <button class="zx_btn_big zx_gris" type="button" id="cli_vcard_cancelar">Cancelar</button>
  `);
  document.getElementById("cli_vcard_cancelar").onclick=cerrarModal;
  document.querySelectorAll("[data-vcard-index]").forEach(function(btn){btn.onclick=function(){cerrarModal();revisarImportado(cards[Number(btn.dataset.vcardIndex)])}});
}

async function importarVcard(file){
  if(!file) return;
  try{
    const texto=await file.text();
    const cards=parsearVcards(texto);
    if(!cards.length){alert("No se ha encontrado una tarjeta de contacto válida.");return}
    seleccionarVcard(cards);
  }catch(e){alert("No se pudo leer la tarjeta de contacto.")}
}

function tipoVcardDesdeEtiqueta(etiqueta,tipo){
  const e=normalizar(etiqueta || "");
  if(e.includes("movil") || e.includes("móvil")) return "CELL";
  if(e.includes("trabajo") || e.includes("empresa") || e.includes("oficina")) return "WORK";
  if(e.includes("casa") || e.includes("particular")) return "HOME";
  if(e.includes("fax")) return "FAX";
  return tipo==="email" ? "INTERNET" : "VOICE";
}

function parametroEtiqueta(etiqueta){
  return String(etiqueta || "").replace(/[;:,\r\n]/g," ").trim();
}

function etiquetaAppleVcard(etiqueta,tipo){
  const e=normalizar(etiqueta || "");
  if(tipo==="telefono"){
    if(e==="movil" || e==="móvil") return "_$!<Mobile>!$_";
    if(e==="casa") return "_$!<Home>!$_";
    if(e==="trabajo" || e==="empresa" || e==="oficina") return "_$!<Work>!$_";
  }
  if(tipo==="email"){
    if(e==="trabajo" || e==="empresa" || e==="oficina") return "_$!<Work>!$_";
    if(e==="personal") return "Personal";
  }
  if(tipo==="direccion"){
    if(e==="casa") return "_$!<Home>!$_";
    if(e==="trabajo" || e==="empresa" || e==="oficina") return "_$!<Work>!$_";
  }
  return parametroEtiqueta(etiqueta || (tipo==="email" ? "Personal" : tipo==="direccion" ? "Dirección" : "Teléfono"));
}

function tipoVcardDireccion(etiqueta){
  const e=normalizar(etiqueta || "");
  if(e.includes("trabajo") || e.includes("empresa") || e.includes("oficina")) return "WORK";
  if(e.includes("casa") || e.includes("personal")) return "HOME";
  return "OTHER";
}

function nombreEstructuradoVcard(c){
  const nombre=String(nombreCliente(c) || "").trim();
  if(!nombre) return {nombre:"",apellidos:""};

  // Para particulares usamos el primer término como nombre y el resto como apellidos.
  // FN conserva siempre el nombre completo tal como se ve en Zentryx.
  if(normalizar(c.tipo)!=="empresa"){
    const partes=nombre.split(/\s+/).filter(Boolean);
    if(partes.length===1) return {nombre:partes[0],apellidos:""};
    return {nombre:partes[0],apellidos:partes.slice(1).join(" ")};
  }

  // En empresas N sigue siendo obligatorio para algunos lectores.
  return {nombre:nombre,apellidos:""};
}

function generarVcard(c){
  const nombre=nombreCliente(c);
  const estructurado=nombreEstructuradoVcard(c);
  const lineas=[
    "BEGIN:VCARD",
    "VERSION:3.0",
    "N:"+vcardEscapar(estructurado.apellidos)+";"+vcardEscapar(estructurado.nombre)+";;;",
    "FN:"+vcardEscapar(nombre)
  ];
  if(normalizar(c.tipo)==="empresa") lineas.push("ORG:"+vcardEscapar(nombre));
  lineas.push("X-ZENTRYX-TIPO:"+vcardEscapar(c.tipo || "particular"));
  if(c.nif) lineas.push("X-ZENTRYX-NIF:"+vcardEscapar(c.nif));
  if(c.persona_contacto) lineas.push("X-ZENTRYX-CONTACTO:"+vcardEscapar(c.persona_contacto));

  let item=1;

  contactosCliente(c).forEach(function(x){
    const grupo="item"+(item++);
    let tipo=tipoVcardDesdeEtiqueta(x.etiqueta,x.tipo);

    // "Personal" en email debe conservarse como etiqueta de uso.
    // HOME ayuda a otros lectores; X-ABLabel conserva "Personal" en Apple.
    if(x.tipo==="email" && normalizar(x.etiqueta)==="personal") tipo="HOME";

    const tipos=[tipo];
    if(x.principal) tipos.push("PREF");

    const etiqueta=parametroEtiqueta(x.etiqueta || (x.tipo==="email" ? "Personal" : "Teléfono"));
    const apple=etiquetaAppleVcard(x.etiqueta,x.tipo);

    if(x.tipo==="email"){
      lineas.push(`${grupo}.EMAIL;TYPE=${tipos.join(",")};X-ZENTRYX-LABEL=${etiqueta}:${vcardEscapar(x.valor)}`);
    }else{
      lineas.push(`${grupo}.TEL;TYPE=${tipos.join(",")};X-ZENTRYX-LABEL=${etiqueta}:${vcardEscapar(x.valor)}`);
    }
    lineas.push(`${grupo}.X-ABLabel:${vcardEscapar(apple)}`);
  });

  direccionesCliente(c).forEach(function(d){
    const grupo="item"+(item++);
    const calle=[d.via_tipo,d.direccion,d.numero].filter(Boolean).join(" ");
    const etiqueta=parametroEtiqueta(d.etiqueta || "Dirección");
    const apple=etiquetaAppleVcard(d.etiqueta || "Dirección","direccion");
    const tipos=[tipoVcardDireccion(d.etiqueta)];
    if(d.principal) tipos.push("PREF");

    lineas.push(`${grupo}.ADR;TYPE=${tipos.join(",")};X-ZENTRYX-LABEL=${etiqueta}:;;${vcardEscapar(calle)};${vcardEscapar(d.poblacion)};${vcardEscapar(d.provincia)};${vcardEscapar(d.codigo_postal)};${vcardEscapar(d.pais)}`);
    lineas.push(`${grupo}.X-ABLabel:${vcardEscapar(apple)}`);
  });

  lineas.push("END:VCARD");
  return lineas.join("\r\n")+"\r\n";
}

function nombreArchivoCliente(c){
  const base=nombreCliente(c).normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9_-]+/g,"_").replace(/^_+|_+$/g,"") || "cliente";
  return base+".vcf";
}

async function compartirCliente(c){
  const contenido=generarVcard(c);
  const nombre=nombreArchivoCliente(c);
  const blob=new Blob([contenido],{type:"text/vcard;charset=utf-8"});
  let file=null;
  try{file=new File([blob],nombre,{type:"text/vcard"})}catch(e){}
  try{
    if(navigator.share && file){
      const datos={title:nombreCliente(c),text:"Ficha de contacto de "+nombreCliente(c),files:[file]};
      if(!navigator.canShare || navigator.canShare({files:[file]})){
        await navigator.share(datos);
        return;
      }
    }
    if(navigator.share && !file){
      await navigator.share({title:nombreCliente(c),text:contenido});
      return;
    }
  }catch(e){
    if(e && e.name==="AbortError") return;
  }
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;a.download=nombre;document.body.appendChild(a);a.click();a.remove();
  setTimeout(function(){URL.revokeObjectURL(url)},1500);
  alert("Se ha preparado el archivo .vcf del cliente.");
}

function cerrarModalDocumentosCliente(){
  const m=document.getElementById("zx_cli_docs_modal");
  if(m) m.remove();
}

function modalDocumentosCliente(html){
  cerrarModalDocumentosCliente();
  const fondo=document.createElement("div");
  fondo.id="zx_cli_docs_modal";
  fondo.className="zx_cli_docs_modal";
  fondo.innerHTML=`<div class="zx_cli_docs_caja">${html}</div>`;
  fondo.onclick=function(e){if(e.target===fondo) cerrarModalDocumentosCliente()};
  document.body.appendChild(fondo);
}

function fechaDocumentoES(v){
  const t=String(v || "").trim();
  if(!t) return "";
  const m=t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if(m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d=new Date(t);
  if(Number.isNaN(d.getTime())) return t;
  return d.toLocaleDateString("es-ES",{day:"2-digit",month:"2-digit",year:"numeric"});
}

function fechaHoyISO(){
  const d=new Date();
  const y=d.getFullYear();
  const m=String(d.getMonth()+1).padStart(2,"0");
  const dia=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${dia}`;
}

function fechaDocumentoISO(v){
  const t=String(v || "").trim();
  if(!t) return "";

  let m=t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if(m){
    const dia=Number(m[1]);
    const mes=Number(m[2]);
    const ano=Number(m[3]);
    const d=new Date(ano,mes-1,dia);
    if(d.getFullYear()!==ano || d.getMonth()!==mes-1 || d.getDate()!==dia) return "";
    return `${String(ano).padStart(4,"0")}-${String(mes).padStart(2,"0")}-${String(dia).padStart(2,"0")}`;
  }

  m=t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m){
    const ano=Number(m[1]);
    const mes=Number(m[2]);
    const dia=Number(m[3]);
    const d=new Date(ano,mes-1,dia);
    if(d.getFullYear()!==ano || d.getMonth()!==mes-1 || d.getDate()!==dia) return "";
    return `${m[1]}-${m[2]}-${m[3]}`;
  }

  return "";
}

function prepararCampoFechaDocumento(id){
  const input=document.getElementById(id);
  if(!input) return;
  input.oninput=function(){
    const digitos=String(input.value || "").replace(/\D/g,"").slice(0,8);
    if(digitos.length<=2) input.value=digitos;
    else if(digitos.length<=4) input.value=digitos.slice(0,2)+"/"+digitos.slice(2);
    else input.value=digitos.slice(0,2)+"/"+digitos.slice(2,4)+"/"+digitos.slice(4);
  };
  input.onblur=function(){
    const iso=fechaDocumentoISO(input.value);
    if(iso) input.value=fechaDocumentoES(iso);
  };
}

function tipoDocumentoConocido(v){
  return ["general","factura","presupuesto","contrato","certificado","parte","foto","albaran","pedido"].includes(normalizar(v));
}

function textoTipoDocumentoCliente(v){
  const t=String(v || "general").trim();
  const n=normalizar(t);
  const mapa={
    general:"General",factura:"Factura",presupuesto:"Presupuesto",contrato:"Contrato",
    certificado:"Certificado",parte:"Parte",foto:"Foto",albaran:"Albarán",pedido:"Pedido"
  };
  return mapa[n] || t || "General";
}

function opcionesTipoDocumento(valor){
  const actual=normalizar(valor || "general");
  const base=[
    ["general","General"],["factura","Factura"],["presupuesto","Presupuesto"],["contrato","Contrato"],
    ["certificado","Certificado"],["parte","Parte"],["foto","Foto"],["albaran","Albarán"],["pedido","Pedido"]
  ];
  return base.map(function(x){return `<option value="${x[0]}" ${actual===x[0]?"selected":""}>${x[1]}</option>`}).join("")+
    `<option value="personalizar" ${actual && !tipoDocumentoConocido(actual)?"selected":""}>Personalizar…</option>`;
}

function iconoDocumentoCliente(d){
  const tipo=normalizar(d && d.mime_type || "");
  const nombre=normalizar(d && d.nombre || "");
  const url=normalizar(d && d.url || "");
  if(tipo.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|heic)(\?|$)/.test(url) || /\.(jpg|jpeg|png|webp|gif|heic)$/.test(nombre)) return "🖼️";
  if(tipo.includes("pdf") || /\.pdf(\?|$)/.test(url) || nombre.endsWith(".pdf")) return "📕";
  if(tipo.includes("word") || /\.(doc|docx)$/.test(nombre)) return "📘";
  if(tipo.includes("sheet") || /\.(xls|xlsx|csv)$/.test(nombre)) return "📗";
  return "📎";
}

function tamanoDocumentoCliente(bytes){
  const n=Number(bytes || 0);
  if(!n) return "";
  if(n<1024) return n+" B";
  if(n<1024*1024) return (n/1024).toFixed(n<10*1024?1:0)+" KB";
  return (n/(1024*1024)).toFixed(n<10*1024*1024?1:0)+" MB";
}

function rutaStorageDocumentoCliente(d){
  if(d && d.storage_path) return String(d.storage_path);
  const url=String(d && d.url || "");
  const marca="/storage/v1/object/public/"+DOC_BUCKET+"/";
  const pos=url.indexOf(marca);
  if(pos<0) return "";
  try{return decodeURIComponent(url.slice(pos+marca.length).split("?")[0])}catch(e){return url.slice(pos+marca.length).split("?")[0]}
}

async function consultarDocumentosCliente(clienteId){
  if(!clienteId || !navigator.onLine || !sb()) return {disponible:false,offline:true,lista:[]};
  try{
    const r=await sb().from(TABLA_DOCUMENTOS)
      .select("*")
      .eq("cliente_id",String(clienteId))
      .or("eliminado.is.null,eliminado.eq.false")
      .order("fecha_documento",{ascending:false})
      .order("created_at",{ascending:false});
    if(r.error) return {disponible:false,error:r.error,lista:[]};
    return {disponible:true,lista:r.data || []};
  }catch(e){return {disponible:false,error:e,lista:[]}}
}

async function subirDocumentoCliente(file,clienteId){
  if(!puedeDocs()) throw new Error("No tienes permiso para subir documentos de clientes.");
  if(!file) throw new Error("Selecciona un archivo.");
  if(!navigator.onLine || !sb()) throw new Error("Necesitas conexión para subir documentos.");
  const limpio=String(file.name || "documento").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-zA-Z0-9._-]+/g,"_");
  const path="clientes/"+String(clienteId)+"/"+Date.now()+"_"+Math.random().toString(36).slice(2,8)+"_"+limpio;
  const r=await sb().storage.from(DOC_BUCKET).upload(path,file,{upsert:false,contentType:file.type || undefined});
  if(r.error) throw r.error;
  const data=sb().storage.from(DOC_BUCKET).getPublicUrl(path);
  const url=data && data.data ? data.data.publicUrl : "";
  if(!url) throw new Error("No se pudo obtener la dirección del archivo.");
  return {url:url,path:path};
}

async function quitarArchivoDocumentoCliente(d){
  const path=rutaStorageDocumentoCliente(d);
  if(!path || !sb()) return;
  try{await sb().storage.from(DOC_BUCKET).remove([path])}catch(e){}
}

function tarjetaDocumentoCliente(d){
  const meta=[textoTipoDocumentoCliente(d.tipo),fechaDocumentoES(d.fecha_documento || d.created_at),tamanoDocumentoCliente(d.tamano)].filter(Boolean).join(" · ");
  const origen=String(d.origen_modulo || "clientes");
  const origenTxt=normalizar(origen)==="clientes" || normalizar(origen)==="clientes_legacy" ? "" : ` · ${origen}`;
  return `<article class="zx_cli_doc_card" data-doc-id="${limpiar(d.id)}">
    <div class="zx_cli_doc_icon">${iconoDocumentoCliente(d)}</div>
    <div class="zx_cli_doc_text">
      <b>${limpiar(d.nombre || "Documento")}</b>
      <span>${limpiar(meta+origenTxt)}</span>
      ${d.notas ? `<small>${limpiar(d.notas)}</small>` : ""}
    </div>
    <div class="zx_cli_doc_actions">
      <button type="button" class="zx_cli_doc_open" data-doc-open="${limpiar(d.id)}">Ver</button>
      <button type="button" class="zx_cli_doc_more" data-doc-more="${limpiar(d.id)}">•••</button>
    </div>
  </article>`;
}

async function compartirDocumentoCliente(d){
  if(ZXArchivos.privado(d?.url)) return ZXArchivos.compartir(d.url,d.nombre);
  if(!d || !d.url) return;
  try{
    if(navigator.share){
      try{
        const r=await fetch(d.url);
        if(r.ok){
          const blob=await r.blob();
          let file=null;
          try{file=new File([blob],d.nombre || "documento",{type:d.mime_type || blob.type || "application/octet-stream"})}catch(e){}
          if(file && (!navigator.canShare || navigator.canShare({files:[file]}))){
            await navigator.share({title:d.nombre || "Documento",files:[file]});
            return;
          }
        }
      }catch(e){}
      await navigator.share({title:d.nombre || "Documento",url:d.url});
      return;
    }
    if(navigator.clipboard && navigator.clipboard.writeText){
      await navigator.clipboard.writeText(d.url);
      alert("Enlace del documento copiado.");
      return;
    }
    ZXArchivos.abrir(d.url);
  }catch(e){if(!e || e.name!=="AbortError") ZXArchivos.abrir(d.url)}
}

function pintarListaDocumentosCliente(lista,contenedor){
  if(!contenedor) return;
  contenedor.innerHTML=lista.length ? lista.map(tarjetaDocumentoCliente).join("") : `<div class="zx_cli_ficha_vacio">No hay documentos que coincidan.</div>`;
}

function abrirFormularioDocumentoCliente(c){
  modalDocumentosCliente(`
    <div class="zx_cli_docs_top">
      <button type="button" id="cli_doc_nuevo_volver">← Volver</button>
      <button type="button" class="primary" id="cli_doc_nuevo_guardar">💾 Guardar</button>
    </div>
    <h2>Nuevo documento</h2>
    <div class="zx_cli_docs_form">
      <label>Tipo de documento</label>
      <div class="zx_cli_select_shell"><select id="cli_doc_tipo">${opcionesTipoDocumento("general")}</select></div>
      <input id="cli_doc_tipo_custom" class="zx_cli_doc_custom" placeholder="Escribe el tipo de documento" hidden>
      <label>Archivo</label>
      <input id="cli_doc_file" type="file">
      <label>Nombre visible</label>
      <input id="cli_doc_nombre" placeholder="Se usará el nombre del archivo si lo dejas vacío">
      <label>Fecha</label>
      <input id="cli_doc_fecha" type="text" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="DD/MM/AAAA" value="${fechaDocumentoES(fechaHoyISO())}">
      <label>Notas</label>
      <textarea id="cli_doc_notas" rows="3" placeholder="Referencia, observaciones…"></textarea>
    </div>
  `);
  const volver=document.getElementById("cli_doc_nuevo_volver");
  const guardar=document.getElementById("cli_doc_nuevo_guardar");
  const tipo=document.getElementById("cli_doc_tipo");
  const custom=document.getElementById("cli_doc_tipo_custom");
  const file=document.getElementById("cli_doc_file");
  prepararCampoFechaDocumento("cli_doc_fecha");
  if(volver) volver.onclick=function(){abrirGestorDocumentosCliente(c)};
  if(tipo) tipo.onchange=function(){custom.hidden=tipo.value!=="personalizar";if(!custom.hidden) custom.focus()};
  if(file) file.onchange=function(){const f=file.files && file.files[0];const nombre=document.getElementById("cli_doc_nombre");if(f && nombre && !nombre.value.trim()) nombre.value=f.name};
  if(guardar) guardar.onclick=async function(){
    const f=file && file.files ? file.files[0] : null;
    if(!f){alert("Selecciona un archivo.");return}
    let tipoValor=tipo ? tipo.value : "general";
    if(tipoValor==="personalizar") tipoValor=String(custom && custom.value || "").trim();
    if(!tipoValor){alert("Indica el tipo de documento.");return}
    const nombre=String(document.getElementById("cli_doc_nombre")?.value || f.name || "Documento").trim();
    const fechaVisible=String(document.getElementById("cli_doc_fecha")?.value || "").trim();
    const fecha=fechaDocumentoISO(fechaVisible || fechaDocumentoES(fechaHoyISO()));
    if(!fecha){alert("Escribe la fecha en formato DD/MM/AAAA.");return}
    const notas=String(document.getElementById("cli_doc_notas")?.value || "").trim();
    guardar.disabled=true;guardar.textContent="Guardando…";
    let subido=null;
    try{
      subido=await subirDocumentoCliente(f,c.id);
      const ss=sesion();
      const r=await sb().from(TABLA_DOCUMENTOS).insert([{
        id:uuid(),cliente_id:String(c.id),tipo:tipoValor,nombre:nombre,url:subido.url,storage_path:subido.path,
        mime_type:f.type || "",tamano:Number(f.size || 0),notas:notas,fecha_documento:fecha,
        origen_modulo:"clientes",origen_id:null,version:1,eliminado:false,creado_por:ss.usuario || "",
        created_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }]);
      if(r.error) throw r.error;
      await abrirGestorDocumentosCliente(c);
    }catch(e){
      if(subido) await quitarArchivoDocumentoCliente({storage_path:subido.path,url:subido.url});
      alert("No se pudo guardar el documento.\n\n"+(e.message || "Error"));
      guardar.disabled=false;guardar.textContent="💾 Guardar";
    }
  };
}

function editarDatosDocumentoCliente(c,d){
  const conocido=tipoDocumentoConocido(d.tipo);
  modalDocumentosCliente(`
    <div class="zx_cli_docs_top">
      <button type="button" id="cli_doc_edit_volver">← Volver</button>
      <button type="button" class="primary" id="cli_doc_edit_guardar">💾 Guardar</button>
    </div>
    <h2>Editar documento</h2>
    <div class="zx_cli_docs_form">
      <label>Tipo de documento</label>
      <div class="zx_cli_select_shell"><select id="cli_doc_edit_tipo">${opcionesTipoDocumento(d.tipo)}</select></div>
      <input id="cli_doc_edit_tipo_custom" class="zx_cli_doc_custom" value="${limpiar(conocido?"":d.tipo || "")}" placeholder="Escribe el tipo de documento" ${conocido?"hidden":""}>
      <label>Nombre visible</label>
      <input id="cli_doc_edit_nombre" value="${limpiar(d.nombre || "")}">
      <label>Fecha</label>
      <input id="cli_doc_edit_fecha" type="text" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="DD/MM/AAAA" value="${limpiar(fechaDocumentoES(String(d.fecha_documento || "").slice(0,10) || fechaHoyISO()))}">
      <label>Notas</label>
      <textarea id="cli_doc_edit_notas" rows="3">${limpiar(d.notas || "")}</textarea>
    </div>
  `);
  const volver=document.getElementById("cli_doc_edit_volver");
  const guardar=document.getElementById("cli_doc_edit_guardar");
  const tipo=document.getElementById("cli_doc_edit_tipo");
  const custom=document.getElementById("cli_doc_edit_tipo_custom");
  prepararCampoFechaDocumento("cli_doc_edit_fecha");
  if(volver) volver.onclick=function(){abrirOpcionesDocumentoCliente(c,d)};
  if(tipo) tipo.onchange=function(){custom.hidden=tipo.value!=="personalizar";if(!custom.hidden) custom.focus()};
  if(guardar) guardar.onclick=async function(){
    let tipoValor=tipo.value;
    if(tipoValor==="personalizar") tipoValor=String(custom.value || "").trim();
    const nombre=String(document.getElementById("cli_doc_edit_nombre")?.value || "").trim();
    if(!tipoValor || !nombre){alert("Completa tipo y nombre.");return}
    const fechaVisible=String(document.getElementById("cli_doc_edit_fecha")?.value || "").trim();
    const fecha=fechaVisible ? fechaDocumentoISO(fechaVisible) : null;
    if(fechaVisible && !fecha){alert("Escribe la fecha en formato DD/MM/AAAA.");return}
    const datos={tipo:tipoValor,nombre:nombre,fecha_documento:fecha,notas:String(document.getElementById("cli_doc_edit_notas")?.value || "").trim(),updated_at:new Date().toISOString()};
    guardar.disabled=true;
    const r=await sb().from(TABLA_DOCUMENTOS).update(datos).eq("id",d.id);
    if(r.error){alert("No se pudo actualizar el documento.\n\n"+r.error.message);guardar.disabled=false;return}
    await abrirGestorDocumentosCliente(c);
  };
}

function reemplazarDocumentoCliente(c,d){
  modalDocumentosCliente(`
    <div class="zx_cli_docs_top">
      <button type="button" id="cli_doc_replace_volver">← Volver</button>
      <button type="button" class="primary" id="cli_doc_replace_guardar">💾 Sustituir</button>
    </div>
    <h2>Sustituir archivo</h2>
    <div class="zx_cli_doc_replace_info"><b>${limpiar(d.nombre || "Documento")}</b><span>Versión actual: ${Number(d.version || 1)}</span></div>
    <div class="zx_cli_docs_form">
      <label>Nuevo archivo</label>
      <input id="cli_doc_replace_file" type="file">
    </div>
  `);
  const volver=document.getElementById("cli_doc_replace_volver");
  const guardar=document.getElementById("cli_doc_replace_guardar");
  if(volver) volver.onclick=function(){abrirOpcionesDocumentoCliente(c,d)};
  if(guardar) guardar.onclick=async function(){
    const file=document.getElementById("cli_doc_replace_file")?.files?.[0] || null;
    if(!file){alert("Selecciona el nuevo archivo.");return}
    guardar.disabled=true;
    let subido=null;
    try{
      subido=await subirDocumentoCliente(file,c.id);
      const r=await sb().from(TABLA_DOCUMENTOS).update({
        url:subido.url,storage_path:subido.path,mime_type:file.type || "",tamano:Number(file.size || 0),
        version:Number(d.version || 1)+1,updated_at:new Date().toISOString()
      }).eq("id",d.id);
      if(r.error) throw r.error;
      await quitarArchivoDocumentoCliente(d);
      await abrirGestorDocumentosCliente(c);
    }catch(e){
      if(subido) await quitarArchivoDocumentoCliente({storage_path:subido.path,url:subido.url});
      alert("No se pudo sustituir el archivo.\n\n"+(e.message || "Error"));
      guardar.disabled=false;
    }
  };
}

async function borrarDocumentoCliente(c,d){
  if(!puedeBorrar()){alert("Solo un administrador puede borrar documentos.");return}
  if(!confirm("¿Borrar este documento?")) return;
  const ok=await pedirPinAdmin();
  if(!ok) return;
  const ss=sesion();
  const r=await sb().from(TABLA_DOCUMENTOS).update({
    eliminado:true,eliminado_at:new Date().toISOString(),eliminado_por:ss.usuario || "",updated_at:new Date().toISOString()
  }).eq("id",d.id);
  if(r.error){alert("No se pudo borrar el documento.\n\n"+r.error.message);return}
  await quitarArchivoDocumentoCliente(d);
  await abrirGestorDocumentosCliente(c);
}

function abrirOpcionesDocumentoCliente(c,d){
  modalDocumentosCliente(`
    <div class="zx_cli_docs_top zx_cli_docs_one">
      <button type="button" id="cli_doc_opts_volver">← Volver</button>
    </div>
    <h2>Opciones del documento</h2>
    <div class="zx_cli_doc_replace_info"><b>${limpiar(d.nombre || "Documento")}</b><span>${limpiar(textoTipoDocumentoCliente(d.tipo))} · ${limpiar(fechaDocumentoES(d.fecha_documento || d.created_at))}</span></div>
    <button class="zx_btn_big zx_azul" type="button" id="cli_doc_opts_ver">👁 Ver archivo</button>
    <button class="zx_btn_big zx_cli_share_btn" type="button" id="cli_doc_opts_share">↗ Compartir / Enviar</button>
    <button class="zx_btn_big zx_cli_options_btn" type="button" id="cli_doc_opts_edit">✏️ Editar datos</button>
    <button class="zx_btn_big zx_cli_options_btn" type="button" id="cli_doc_opts_replace">🔁 Sustituir archivo</button>
    ${puedeBorrar()?`<button class="zx_btn_big zx_rojo" type="button" id="cli_doc_opts_delete">🗑️ Borrar documento</button>`:""}
  `);
  document.getElementById("cli_doc_opts_volver").onclick=function(){abrirGestorDocumentosCliente(c)};
  document.getElementById("cli_doc_opts_ver").onclick=function(){ZXArchivos.abrir(d.url)};
  document.getElementById("cli_doc_opts_share").onclick=function(){compartirDocumentoCliente(d)};
  document.getElementById("cli_doc_opts_edit").onclick=function(){editarDatosDocumentoCliente(c,d)};
  document.getElementById("cli_doc_opts_replace").onclick=function(){reemplazarDocumentoCliente(c,d)};
  const del=document.getElementById("cli_doc_opts_delete");
  if(del) del.onclick=function(){borrarDocumentoCliente(c,d)};
}

async function abrirGestorDocumentosCliente(c){
  if(!c || !c.id){alert("Guarda primero el cliente para añadir documentos.");return}
  if(!navigator.onLine || !sb()){alert("Necesitas conexión para gestionar documentos.");return}
  const res=await consultarDocumentosCliente(c.id);
  if(!res.disponible){
    const detalle=res.error && res.error.message ? "\n\n"+res.error.message : "";
    alert("La biblioteca de documentos del cliente no está disponible. Instala primero el SQL de clientes_documentos."+detalle);
    return;
  }
  const docs=res.lista || [];
  const tipos=Array.from(new Set(docs.map(function(d){return String(d.tipo || "general")}))).sort(function(a,b){return textoTipoDocumentoCliente(a).localeCompare(textoTipoDocumentoCliente(b),"es")});
  modalDocumentosCliente(`
    <div class="zx_cli_docs_top">
      <button type="button" id="cli_docs_cerrar">← Volver</button>
      ${puedeDocs()?`<button type="button" class="primary" id="cli_docs_nuevo">＋ Añadir</button>`:""}
    </div>
    <div class="zx_cli_docs_head"><div><span>DOCUMENTACIÓN DEL CLIENTE</span><h2>${limpiar(nombreCliente(c))}</h2></div><b>${docs.length}</b></div>
    <div class="zx_cli_docs_toolbar">
      <input id="cli_docs_buscar" placeholder="Buscar por nombre, tipo, fecha o notas">
      <div class="zx_cli_select_shell"><select id="cli_docs_tipo"><option value="">Todos los tipos</option>${tipos.map(function(t){return `<option value="${limpiar(t)}">${limpiar(textoTipoDocumentoCliente(t))}</option>`}).join("")}</select></div>
    </div>
    <div id="cli_docs_lista" class="zx_cli_docs_lista"></div>
  `);
  const listaEl=document.getElementById("cli_docs_lista");
  const buscar=document.getElementById("cli_docs_buscar");
  const filtro=document.getElementById("cli_docs_tipo");
  const pintar=function(){
    const q=normalizar(buscar && buscar.value || "");
    const tipo=String(filtro && filtro.value || "");
    const filtrados=docs.filter(function(d){
      if(tipo && String(d.tipo || "")!==tipo) return false;
      if(!q) return true;
      const txt=normalizar([d.nombre,textoTipoDocumentoCliente(d.tipo),d.notas,fechaDocumentoES(d.fecha_documento || d.created_at),d.origen_modulo].filter(Boolean).join(" "));
      return txt.includes(q);
    });
    pintarListaDocumentosCliente(filtrados,listaEl);
    listaEl.querySelectorAll("[data-doc-open]").forEach(function(btn){btn.onclick=function(){const d=docs.find(function(x){return String(x.id)===String(btn.dataset.docOpen)});if(d) ZXArchivos.abrir(d.url)}});
    listaEl.querySelectorAll("[data-doc-more]").forEach(function(btn){btn.onclick=function(){const d=docs.find(function(x){return String(x.id)===String(btn.dataset.docMore)});if(d) abrirOpcionesDocumentoCliente(c,d)}});
  };
  if(buscar) buscar.oninput=pintar;
  if(filtro) filtro.onchange=pintar;
  pintar();
  document.getElementById("cli_docs_cerrar").onclick=async function(){
    cerrarModalDocumentosCliente();
    if(document.getElementById("cli_docs_resumen")) await refrescarResumenDocumentosFicha(c);
    if(document.getElementById("cli_form_docs_estado")) await refrescarResumenDocumentosEdicion(c);
  };
  const nuevo=document.getElementById("cli_docs_nuevo");
  if(nuevo) nuevo.onclick=function(){abrirFormularioDocumentoCliente(c)};
}

async function refrescarResumenDocumentosFicha(c){
  const box=document.getElementById("cli_docs_resumen");
  const count=document.getElementById("cli_docs_count");
  if(!box || !c || !c.id) return;
  const res=await consultarDocumentosCliente(c.id);
  if(!res.disponible){
    if(c.documento_url){
      if(count) count.textContent="1";
      box.innerHTML=`<div class="zx_cli_doc_summary_item"><span>📎</span><div><b>${limpiar(c.documento_nombre || "Documento del cliente")}</b><small>Documento actual</small></div><button type="button" data-doc-legacy-open>Ver</button></div>`;
      const b=box.querySelector("[data-doc-legacy-open]");if(b) b.onclick=function(){ZXArchivos.abrir(c.documento_url)};
    }else{
      if(count) count.textContent="0";
      box.innerHTML=`<div class="zx_cli_ficha_vacio">Sin documentos.</div>`;
    }
    return;
  }
  const docs=res.lista || [];
  if(count) count.textContent=String(docs.length);
  box.innerHTML=docs.length ? docs.slice(0,3).map(function(d){return `<div class="zx_cli_doc_summary_item"><span>${iconoDocumentoCliente(d)}</span><div><b>${limpiar(d.nombre || "Documento")}</b><small>${limpiar(textoTipoDocumentoCliente(d.tipo))} · ${limpiar(fechaDocumentoES(d.fecha_documento || d.created_at))}</small></div><button type="button" data-doc-summary-open="${limpiar(d.id)}">Ver</button></div>`}).join("") : `<div class="zx_cli_ficha_vacio">Sin documentos.</div>`;
  box.querySelectorAll("[data-doc-summary-open]").forEach(function(btn){btn.onclick=function(){const d=docs.find(function(x){return String(x.id)===String(btn.dataset.docSummaryOpen)});if(d) ZXArchivos.abrir(d.url)}});
}

async function refrescarResumenDocumentosEdicion(c){
  const el=document.getElementById("cli_form_docs_estado");
  if(!el || !c || !c.id) return;
  const res=await consultarDocumentosCliente(c.id);
  if(!res.disponible){el.textContent=c.documento_url ? "1 documento guardado (modo anterior)" : "Biblioteca pendiente de SQL";return}
  const n=(res.lista || []).length;
  el.textContent=n===1 ? "1 documento guardado" : n+" documentos guardados";
}

function filtrarClientes(){
  let lista=clientesActivos();

  if(ZX_CLIENTES_BUSQUEDA.trim()){
    lista=lista.filter(c=>coincide(c,ZX_CLIENTES_BUSQUEDA));
  }

  return lista;
}

async function cargarClientes(){
  if(!puedeEntrar()) return [];

  if(!navigator.onLine || !sb()){
    ZX_CLIENTES_CACHE=leerCache().map(prepararCliente);
    return filtrarClientes();
  }

  if(ZX_CLIENTES_CARGANDO) return filtrarClientes();
  ZX_CLIENTES_CARGANDO=true;

  try{
    let r;

    if(zx() && typeof zx().selectCache==="function"){
      r=await zx().selectCache(TABLA,function(q){
        return q.select("*").order("nombre",{ascending:true});
      });
    }else{
      r=await sb().from(TABLA).select("*").order("nombre",{ascending:true});
    }

    if(r.error) throw r.error;

    const relaciones=await Promise.all([
      cargarTablaRelacion(TABLA_CONTACTOS),
      cargarTablaRelacion(TABLA_DIRECCIONES)
    ]);

    ZX_CLIENTES_CACHE=adjuntarRelaciones(r.data || [],relaciones[0],relaciones[1]);
    guardarCache(ZX_CLIENTES_CACHE);

  }catch(e){
    ZX_CLIENTES_CACHE=leerCache().map(prepararCliente);
  }

  ZX_CLIENTES_CARGANDO=false;
  return filtrarClientes();
}

function resumen(){
  const activos=clientesActivos();
  const total=activos.length;
  const empresas=activos.filter(c=>normalizar(c.tipo)==="empresa").length;
  const particulares=activos.filter(c=>normalizar(c.tipo)==="particular").length;
  const comunidades=activos.filter(c=>normalizar(c.tipo)==="comunidad").length;

  return `
    <div class="zx_cli_kpis" aria-label="Resumen de clientes">
      <div><b>${total}</b><span>Total</span></div>
      <div><b>${particulares}</b><span>Particulares</span></div>
      <div><b>${empresas}</b><span>Empresas</span></div>
      <div><b>${comunidades}</b><span>Comunidades</span></div>
    </div>
  `;
}

function toolbar(){
  const archivados=clientesArchivados().length;
  return `
    <div class="zx_cli_toolbar">
      <div class="zx_cli_search">
        <input id="zx_buscar_clientes" type="search" value="${limpiar(ZX_CLIENTES_BUSQUEDA)}" placeholder="Buscar clientes…" autocomplete="off">
        ${ZX_CLIENTES_BUSQUEDA ? `<button id="zx_limpiar_clientes" type="button" aria-label="Limpiar búsqueda">✕</button>` : ""}
      </div>
      ${esAdmin() && archivados ? `<button id="zx_clientes_archivados" class="zx_cli_archived_btn" type="button">Archivados (${archivados})</button>` : ""}
    </div>
  `;
}

function contactoPrincipal(c){
  const contactos=contactosCliente(c);
  const primero=contactos.find(function(x){return x.principal}) || contactos[0] || null;
  return String(c.persona_contacto || (primero && primero.valor) || "").trim();
}

function renderCliente(c){
  const dir=c.__zx_dir || direccionCompleta(c);
  const nombre=nombreCliente(c);
  const contacto=contactoPrincipal(c);

  return `
    <article class="zx_cli_card" data-id="${limpiar(c.id)}" data-cli-open="${limpiar(c.id)}" role="button" tabindex="0" aria-label="Abrir ficha de ${limpiar(nombre)}">
      <div class="zx_cli_top">
        <div class="zx_cli_avatar">${limpiar((nombre || "C").slice(0,1).toUpperCase())}</div>
        <div class="zx_cli_titlebox">
          <h3>${limpiar(nombre)}</h3>
          <div class="zx_cli_type">${limpiar(c.tipo || "Sin tipo")}</div>
        </div>
        <div class="zx_cli_open_mark" aria-hidden="true">›</div>
      </div>

      ${(contacto || dir) ? `
        <div class="zx_cli_meta">
          ${contacto ? `<div><b>Contacto</b><span>${limpiar(contacto)}</span></div>` : ""}
          ${dir ? `<div><b>Dirección</b><span>${limpiar(dir)}</span></div>` : ""}
        </div>
      ` : ""}
    </article>
  `;
}


function fichaCampo(label,valor){
  if(valor===null || valor===undefined || String(valor).trim()==="") return "";
  return `
    <div class="zx_cli_ficha_campo">
      <b>${limpiar(label)}</b>
      <span>${limpiar(valor)}</span>
    </div>
  `;
}

function modalFicha(html){
  cerrarModal();
  document.body.classList.add("zx_modal_abierto");
  const d=document.createElement("div");
  d.id="zx_modal_cliente";
  d.className="zx_modal_fondo";
  d.innerHTML=`<div class="zx_modal_caja zx_cli_ficha_modal">${html}</div>`;
  document.body.appendChild(d);
}

function mostrarFichaCliente(c){
  if(!c) return;

  c=prepararCliente(c);
  const nombre=nombreCliente(c);
  const contactos=contactosCliente(c);
  const dirs=direccionesCliente(c);

  const htmlContactos=contactos.map(function(x){
    const esTel=x.tipo==="telefono";
    return `
      <div class="zx_cli_contact_view">
        <div class="zx_cli_contact_text">
          <b>${limpiar(etiquetaContacto(x))}${x.principal ? ` <span class="zx_cli_badge">Principal</span>` : ""}</b>
          <span>${limpiar(x.valor)}</span>
        </div>
        ${esTel ? `<button class="green" type="button" data-ficha-tel="${limpiar(x.valor)}">☎</button>` : `<button class="blue" type="button" data-ficha-mail="${limpiar(x.valor)}">✉</button>`}
      </div>
    `;
  }).join("");

  const htmlDirs=dirs.map(function(d){
    const dir=direccionCompletaRegistro(d);
    if(!dir) return "";
    return `
      <div class="zx_cli_address_view">
        <div>
          <b>${limpiar(d.etiqueta || "Dirección")}${mostrarBadgePrincipalDireccion(d) ? ` <span class="zx_cli_badge">Principal</span>` : ""}</b>
          <span>${limpiar(dir)}</span>
          ${d.notas ? `<small>${limpiar(d.notas)}</small>` : ""}
        </div>
        <button class="purple" type="button" data-ficha-map="${limpiar(dir)}">📍 Mapa</button>
      </div>
    `;
  }).join("");

  modalFicha(`
    <div class="zx_cli_top_actions">
      <button type="button" class="zx_cli_top_back" id="cli_ficha_volver">← Volver</button>
      ${puedeEditar() ? `<button type="button" class="zx_cli_top_edit" id="cli_ficha_editar">✏️ Editar</button>` : `<button type="button" class="zx_cli_top_back" id="cli_ficha_cerrar_top">Cerrar</button>`}
    </div>

    <div class="zx_cli_ficha_head">
      <div class="zx_cli_ficha_avatar">${limpiar((nombre || "C").slice(0,1).toUpperCase())}</div>
      <div>
        <div class="zx_cli_ficha_kicker">FICHA DE CLIENTE</div>
        <h2>${limpiar(nombre)}</h2>
        <div class="zx_cli_ficha_tipo">${limpiar(c.tipo || "Sin tipo")}</div>
      </div>
    </div>

    <button class="zx_btn_big zx_cli_share_btn" type="button" id="cli_ficha_compartir">📤 Compartir contacto</button>

    <section class="zx_cli_ficha_section">
      <h3>Datos principales</h3>
      <div class="zx_cli_ficha_grid">
        ${fichaCampo("Tipo",c.tipo || "Sin tipo")}
        ${puedeGestionar() ? fichaCampo("DNI / NIF / CIF",c.nif) : ""}
        ${fichaCampo("Persona de contacto",c.persona_contacto)}
      </div>
    </section>

    <section class="zx_cli_ficha_section">
      <h3>Contacto</h3>
      ${htmlContactos || `<div class="zx_cli_ficha_vacio">Sin datos de contacto.</div>`}
    </section>

    <section class="zx_cli_ficha_section">
      <h3>Direcciones</h3>
      ${htmlDirs || `<div class="zx_cli_ficha_vacio">Sin direcciones registradas.</div>`}
    </section>

    ${puedeDocs() ? `
      <section class="zx_cli_ficha_section">
        <div class="zx_cli_ficha_section_head"><h3>Documentación</h3><span id="cli_docs_count">…</span></div>
        <div id="cli_docs_resumen"><div class="zx_cli_ficha_vacio">Cargando documentos…</div></div>
        <button class="zx_btn_big zx_azul zx_cli_docs_manage" type="button" id="cli_docs_gestionar">📚 Ver y gestionar documentos</button>
      </section>
    ` : ""}

    <section class="zx_cli_ficha_section">
      <h3>Notas</h3>
      ${c.notas ? `<div class="zx_cli_ficha_text">${limpiar(c.notas)}</div>` : `<div class="zx_cli_ficha_vacio">Sin notas.</div>`}
    </section>


    ${puedeBorrar() ? `<button class="zx_btn_big zx_cli_options_btn" type="button" id="cli_ficha_opciones">••• Opciones</button>` : ""}
    <button class="zx_btn_big zx_gris" type="button" id="cli_ficha_cerrar">Cerrar</button>
  `);

  const volver=document.getElementById("cli_ficha_volver");
  const cerrar=document.getElementById("cli_ficha_cerrar");
  const cerrarTop=document.getElementById("cli_ficha_cerrar_top");
  const editar=document.getElementById("cli_ficha_editar");
  const opciones=document.getElementById("cli_ficha_opciones");
  const compartir=document.getElementById("cli_ficha_compartir");

  if(volver) volver.onclick=cerrarModal;
  if(cerrar) cerrar.onclick=cerrarModal;
  if(cerrarTop) cerrarTop.onclick=cerrarModal;
  if(compartir) compartir.onclick=function(){compartirCliente(c)};
  if(editar){
    editar.onclick=function(){
      cerrarModal();
      editarCliente(c.id);
    };
  }
  if(opciones){
    opciones.onclick=function(){opcionesCliente(c)};
  }

  document.querySelectorAll("[data-ficha-tel]").forEach(function(btn){
    btn.onclick=function(e){e.stopPropagation();menuTelefono(btn.dataset.fichaTel)};
  });
  document.querySelectorAll("[data-ficha-mail]").forEach(function(btn){
    btn.onclick=function(e){e.stopPropagation();enviarMail(btn.dataset.fichaMail)};
  });
  document.querySelectorAll("[data-ficha-map]").forEach(function(btn){
    btn.onclick=function(e){e.stopPropagation();menuMapa(btn.dataset.fichaMap)};
  });
  const docsGestionar=document.getElementById("cli_docs_gestionar");
  if(docsGestionar) docsGestionar.onclick=function(){abrirGestorDocumentosCliente(c)};
  refrescarResumenDocumentosFicha(c);
}

function opcionesCliente(c){
  if(!c || !puedeBorrar()) return;

  modal(`
    <div class="zx_cli_top_actions zx_cli_one_action">
      <button type="button" class="zx_cli_top_back" id="cli_opciones_volver">← Volver</button>
    </div>
    <h2>Opciones del cliente</h2>
    <div class="zx_text">${limpiar(nombreCliente(c))}</div>
    <button class="zx_btn_big zx_rojo" type="button" id="cli_opciones_borrar">🗑️ Borrar cliente</button>
    <button class="zx_btn_big zx_gris" type="button" id="cli_opciones_cerrar">Cerrar</button>
  `);

  const volver=document.getElementById("cli_opciones_volver");
  const cerrar=document.getElementById("cli_opciones_cerrar");
  const borrar=document.getElementById("cli_opciones_borrar");

  const regresar=function(){
    cerrarModal();
    mostrarFichaCliente(c);
  };

  if(volver) volver.onclick=regresar;
  if(cerrar) cerrar.onclick=regresar;
  if(borrar){
    borrar.onclick=function(){
      cerrarModal();
      borrarCliente(c.id);
    };
  }
}

async function abrirFichaCliente(id){
  const local=ZX_CLIENTES_CACHE.find(function(x){return String(x.id)===String(id)}) || null;

  if(local){
    mostrarFichaCliente(local);
    return;
  }

  if(navigator.onLine && sb()){
    try{
      const r=await sb().from(TABLA).select("*").eq("id",id).maybeSingle();
      if(!r.error && r.data){
        const rel=await cargarRelacionesCliente(id);
        const c=prepararCliente(Object.assign({},r.data,{__zx_contactos:rel.contactos,__zx_direcciones:rel.direcciones}));
        mostrarFichaCliente(c);
        return;
      }
    }catch(e){}
  }

  alert("Cliente no encontrado.");
}

function renderListado(lista){
  if(!lista.length){
    return `<div class="zx_cli_empty">${ZX_CLIENTES_BUSQUEDA.trim() ? "No hay clientes que coincidan con la búsqueda." : "No hay clientes."}</div>`;
  }

  return lista.map(renderCliente).join("");
}

function pintarShell(lista){
  app().innerHTML=`
    <div class="zx_cli_shell">
      <section class="zx_cli_panel zx_cli_header">
        <div>
          <h2>Clientes</h2>
          <p>Clientes, datos de contacto, direcciones y documentación.</p>
        </div>
        ${puedeCrear() ? `
          <div class="zx_cli_header_actions">
            <button class="zx_cli_import" id="btn_importar_cliente" type="button">📥 Añadir contacto</button>
            <button class="zx_cli_new" id="btn_nuevo_cliente" type="button">＋ Crear</button>
            <input id="cli_import_file" type="file" accept=".vcf,text/vcard,text/x-vcard" style="display:none">
          </div>
        ` : ""}
        ${!puedeCrear() ? `<div class="zx_cli_notice">Modo consulta: no puedes crear ni editar clientes.</div>` : ""}
      </section>

      <section class="zx_cli_panel">
        ${resumen()}
        ${toolbar()}
      </section>

      <section class="zx_cli_panel">
        <div class="zx_cli_list_head">
          <h3>Listado</h3>
          <span id="zx_clientes_contador">${lista.length} cliente(s)</span>
        </div>
        <div id="zx_clientes_lista" class="zx_cli_list">${renderListado(lista)}</div>
      </section>
    </div>
  `;

  const nuevo=document.getElementById("btn_nuevo_cliente");
  const importar=document.getElementById("btn_importar_cliente");
  const archivo=document.getElementById("cli_import_file");
  if(nuevo) nuevo.onclick=function(){formulario({})};
  if(importar && archivo) importar.onclick=function(){archivo.value="";archivo.click()};
  if(archivo) archivo.onchange=function(){const f=(archivo.files || [])[0];if(f) importarVcard(f)};

  conectarBuscador();
  conectarAcciones();
}

function repintarLista(){
  const lista=filtrarClientes();
  const cont=document.getElementById("zx_clientes_contador");
  const box=document.getElementById("zx_clientes_lista");

  if(cont) cont.textContent=lista.length+" cliente(s)";
  if(box){
    box.innerHTML=renderListado(lista);
    conectarAcciones();
  }
}

function refrescarListadoTrasCambio(){
  const kpis=document.querySelector(".zx_cli_kpis");
  if(kpis) kpis.outerHTML=resumen();
  repintarLista();
}

function conectarBuscador(){
  const buscar=document.getElementById("zx_buscar_clientes");

  if(buscar){
    buscar.oninput=function(){
      ZX_CLIENTES_BUSQUEDA=buscar.value || "";
      repintarLista();

      const caja=buscar.closest(".zx_cli_search");
      let b=document.getElementById("zx_limpiar_clientes");

      if(ZX_CLIENTES_BUSQUEDA && !b && caja){
        caja.insertAdjacentHTML("beforeend",`<button id="zx_limpiar_clientes" type="button">✕</button>`);
        conectarLimpiar();
      }

      if(!ZX_CLIENTES_BUSQUEDA && b) b.remove();
    };
  }

  conectarLimpiar();

  const archivados=document.getElementById("zx_clientes_archivados");
  if(archivados) archivados.onclick=abrirClientesArchivados;
}

function conectarLimpiar(){
  const b=document.getElementById("zx_limpiar_clientes");
  const buscar=document.getElementById("zx_buscar_clientes");

  if(b){
    b.onclick=function(){
      ZX_CLIENTES_BUSQUEDA="";
      if(buscar) buscar.value="";
      b.remove();
      repintarLista();
      if(buscar) buscar.focus();
    };
  }
}

function conectarAcciones(){
  document.querySelectorAll("[data-cli-tel]").forEach(btn=>{
    btn.onclick=function(e){
      if(e) e.stopPropagation();
      menuTelefono(btn.dataset.cliTel,btn.dataset.cliMsg);
    };
  });

  document.querySelectorAll("[data-cli-mail]").forEach(btn=>{
    btn.onclick=function(e){
      if(e) e.stopPropagation();
      enviarMail(btn.dataset.cliMail);
    };
  });

  document.querySelectorAll("[data-cli-map]").forEach(btn=>{
    btn.onclick=function(e){
      if(e) e.stopPropagation();
      menuMapa(btn.dataset.cliMap);
    };
  });

  document.querySelectorAll("[data-cli-doc]").forEach(btn=>{
    btn.onclick=function(e){
      if(e) e.stopPropagation();
      ZXArchivos.abrir(btn.dataset.cliDoc);
    };
  });

  document.querySelectorAll("[data-cli-edit]").forEach(btn=>{
    btn.onclick=function(e){
      if(e) e.stopPropagation();
      editarCliente(btn.dataset.cliEdit);
    };
  });

  document.querySelectorAll("[data-cli-del]").forEach(btn=>{
    btn.onclick=function(e){
      if(e) e.stopPropagation();
      borrarCliente(btn.dataset.cliDel);
    };
  });

  document.querySelectorAll("[data-cli-open]").forEach(card=>{
    card.onclick=function(e){
      if(e && e.target && e.target.closest("button,a,input,select,textarea,label")) return;
      abrirFichaCliente(card.dataset.cliOpen);
    };

    card.onkeydown=function(e){
      if(e.target && e.target.closest("button,a,input,select,textarea,label")) return;
      if(e.key==="Enter" || e.key===" "){
        e.preventDefault();
        abrirFichaCliente(card.dataset.cliOpen);
      }
    };
  });
}

function input(id,label,value,type){
  return `
    <label class="zx_cli_label" for="${id}">${limpiar(label)}</label>
    <input id="${id}" type="${type || "text"}" value="${limpiar(value || "")}" placeholder="${limpiar(label)}">
  `;
}

function selectTipo(valor){
  const opciones=["particular","empresa","comunidad","administración","otro"];
  return `
    <label class="zx_cli_label" for="c_tipo_valor">Tipo</label>
    <select id="c_tipo_valor">
      ${opciones.map(o=>`<option value="${limpiar(o)}" ${String(valor || "particular")===o ? "selected" : ""}>${limpiar(o)}</option>`).join("")}
    </select>
  `;
}

function opcionesVia(valor){
  const opciones=["","Calle","Avenida","Plaza","Camino","Carretera","Paseo","Ronda","Travesía","Urbanización","Polígono"];
  return opciones.map(function(o){return `<option value="${limpiar(o)}" ${String(valor || "")===o ? "selected" : ""}>${limpiar(o || "Seleccionar")}</option>`}).join("");
}

function uuidValido(v){
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v || ""));
}

function etiquetasContacto(tipo){
  if(tipo==="telefono") return ["Móvil","Personal","Trabajo","Casa","Oficina","WhatsApp"];
  return ["Personal","Trabajo","Facturación","Administración","Pedidos"];
}

function normalizarEtiquetaDireccion(etiqueta){
  const e=String(etiqueta || "").trim();
  // "Principal" era una etiqueta antigua de dirección. Ahora "Principal"
  // describe únicamente el estado de la dirección, no su tipo.
  if(!e || e==="Nueva dirección") return "";
  if(normalizar(e)==="principal") return "Dirección";
  return e;
}

function etiquetasDireccion(){
  return ["Dirección","Casa","Trabajo","Facturación","Obra","Almacén","Entrega","Otra"];
}

function resumenDireccionEtiqueta(d){
  const e=normalizarEtiquetaDireccion(d && d.etiqueta);
  return e || "Nueva dirección";
}

function mostrarBadgePrincipalDireccion(d){
  return !!(d && d.principal);
}

function renderContactoEditor(tipo,x){
  x=x || {};
  const id=uuidValido(x.id) ? x.id : uuid();
  const esTel=tipo==="telefono";
  const opciones=etiquetasContacto(tipo);
  const etiquetaActual=String(x.etiqueta || (esTel ? "Móvil" : "Personal")).trim() || (esTel ? "Móvil" : "Personal");
  const personalizada=!opciones.includes(etiquetaActual);
  return `
    <div class="zx_cli_subcard zx_cli_contacto_row" data-contacto-tipo="${tipo}" data-id="${limpiar(id)}">
      <div class="zx_cli_subcard_head">
        <b>${esTel ? "Teléfono" : "Email"}</b>
        <button type="button" class="zx_cli_remove_small" data-remove-contacto>🗑️</button>
      </div>
      <div class="zx_cli_grid2 zx_cli_compact_grid">
        <div>
          <label class="zx_cli_label">Etiqueta</label>
          <div class="zx_cli_select_shell">
            <select class="zx_cli_contact_label_select" data-contacto-etiqueta-select aria-label="Etiqueta">
              ${opciones.map(function(o){return `<option value="${limpiar(o)}" ${!personalizada && etiquetaActual===o ? "selected" : ""}>${limpiar(o)}</option>`}).join("")}
              <option value="__personalizar__" ${personalizada ? "selected" : ""}>Personalizar…</option>
            </select>
          </div>
          <input class="zx_cli_custom_label" data-contacto-campo="etiqueta" data-contacto-etiqueta-custom value="${limpiar(etiquetaActual)}" placeholder="Escribe la etiqueta" ${personalizada ? "" : "hidden"}>
        </div>
        <div>
          <label class="zx_cli_label">${esTel ? "Número" : "Dirección de email"}</label>
          <input data-contacto-campo="valor" type="${esTel ? "tel" : "email"}" value="${limpiar(x.valor || "")}" placeholder="${esTel ? "Teléfono" : "Email"}">
        </div>
      </div>
      <label class="zx_cli_checkline"><input type="radio" name="principal_${tipo}" data-contacto-principal ${x.principal ? "checked" : ""}> Principal</label>
    </div>
  `;
}

function renderDireccionEditor(d,abierta){
  d=d || {};
  const esNueva=!d.id;
  const id=uuidValido(d.id) ? d.id : uuid();
  const opcionesEtiqueta=etiquetasDireccion();
  const etiquetaOriginal=normalizarEtiquetaDireccion(d.etiqueta);
  const etiquetaActual=etiquetaOriginal;
  const personalizada=!!etiquetaActual && !opcionesEtiqueta.includes(etiquetaActual);
  const viaActual=String(d.via_tipo || (esNueva ? "Calle" : "")).trim();
  const resumen=resumenDireccionEtiqueta(d);
  return `
    <details class="zx_cli_address_editor" data-id="${limpiar(id)}" data-lat="${limpiar(d.lat ?? "")}" data-lng="${limpiar(d.lng ?? "")}" data-principal="${d.principal ? "1" : "0"}" ${abierta ? "open" : ""}>
      <summary>
        <span data-dir-resumen>${limpiar(resumen)}</span>
        <span class="zx_cli_badge" data-dir-principal-badge ${mostrarBadgePrincipalDireccion(d) ? "" : "hidden"}>Principal</span>
      </summary>
      <div class="zx_cli_address_body">
        <div class="zx_cli_subcard_head">
          <b>Dirección</b>
          <button type="button" class="zx_cli_remove_small" data-remove-direccion>🗑️</button>
        </div>

        <label class="zx_cli_label">Tipo de dirección</label>
        <div class="zx_cli_select_shell">
          <select class="zx_cli_dir_label_select" data-dir-etiqueta-select aria-label="Tipo de dirección">
            <option value="" ${!etiquetaActual ? "selected" : ""} disabled>Seleccionar…</option>
            ${opcionesEtiqueta.map(function(o){return `<option value="${limpiar(o)}" ${!personalizada && etiquetaActual===o ? "selected" : ""}>${limpiar(o)}</option>`}).join("")}
            <option value="__personalizar__" ${personalizada ? "selected" : ""}>Personalizar…</option>
          </select>
        </div>
        <input class="zx_cli_custom_label" data-dir-campo="etiqueta" data-dir-etiqueta-custom value="${limpiar(etiquetaActual)}" placeholder="Escribe el nombre de la dirección" ${personalizada ? "" : "hidden"}>

        <label class="zx_cli_checkline"><input type="radio" name="principal_direccion" data-dir-principal ${d.principal ? "checked" : ""}> Dirección principal</label>

        <div class="zx_cli_address_quick2">
          <div>
            <label class="zx_cli_label">Tipo de vía</label>
            <select data-dir-campo="via_tipo">${opcionesVia(viaActual)}</select>
          </div>
          <div>
            <label class="zx_cli_label">Número</label>
            <input data-dir-campo="numero" value="${limpiar(d.numero || "")}" inputmode="text" autocomplete="off">
          </div>
        </div>

        <label class="zx_cli_label">Nombre de la vía</label>
        <input data-dir-campo="direccion" value="${limpiar(d.direccion || "")}" placeholder="Calle, avenida, plaza…" autocomplete="address-line1">

        <div class="zx_cli_address_quick2">
          <div>
            <label class="zx_cli_label">Código postal</label>
            <input data-dir-campo="codigo_postal" inputmode="numeric" value="${limpiar(d.codigo_postal || "")}" autocomplete="postal-code">
          </div>
          <div>
            <label class="zx_cli_label">Población</label>
            <input data-dir-campo="poblacion" value="${limpiar(d.poblacion || "")}" autocomplete="address-level2">
          </div>
        </div>

        <label class="zx_cli_label">Provincia</label>
        <input data-dir-campo="provincia" value="${limpiar(d.provincia || "")}" autocomplete="address-level1">

        <details class="zx_cli_address_more">
          <summary>Más datos <span>Portal, piso, puerta, país y notas</span></summary>
          <div class="zx_cli_address_more_body">
            <div class="zx_cli_address_quick2">
              <div><label class="zx_cli_label">Portal</label><input data-dir-campo="portal" value="${limpiar(d.portal || "")}"></div>
              <div><label class="zx_cli_label">Escalera</label><input data-dir-campo="escalera" value="${limpiar(d.escalera || "")}"></div>
            </div>
            <div class="zx_cli_address_quick2">
              <div><label class="zx_cli_label">Piso</label><input data-dir-campo="piso" value="${limpiar(d.piso || "")}"></div>
              <div><label class="zx_cli_label">Puerta</label><input data-dir-campo="puerta" value="${limpiar(d.puerta || "")}"></div>
            </div>
            <label class="zx_cli_label">País</label>
            <input data-dir-campo="pais" value="${limpiar(d.pais || "España")}" autocomplete="country-name">
            <label class="zx_cli_label">Notas de esta dirección</label>
            <textarea data-dir-campo="notas" rows="2" placeholder="Acceso, horario, referencia…">${limpiar(d.notas || "")}</textarea>
          </div>
        </details>
      </div>
    </details>
  `;
}

function asegurarPrincipal(tipo){
  const rows=Array.from(document.querySelectorAll(`[data-contacto-tipo="${tipo}"]`));
  if(rows.length && !rows.some(function(r){return r.querySelector("[data-contacto-principal]")?.checked})){
    const radio=rows[0].querySelector("[data-contacto-principal]");
    if(radio) radio.checked=true;
  }
}

function actualizarPrincipalDireccionesUI(principalRow){
  const rows=Array.from(document.querySelectorAll(".zx_cli_address_editor"));
  rows.forEach(function(row){
    const radio=row.querySelector("[data-dir-principal]");
    const esPrincipal=!!principalRow && row===principalRow;
    if(radio) radio.checked=esPrincipal;
    row.dataset.principal=esPrincipal ? "1" : "0";

    const badge=row.querySelector("[data-dir-principal-badge]");
    if(badge) badge.hidden=!esPrincipal;
  });
}

function asegurarPrincipalDireccion(){
  const rows=Array.from(document.querySelectorAll(".zx_cli_address_editor"));
  if(!rows.length) return;
  let principal=rows.find(function(r){return r.dataset.principal==="1"}) ||
                rows.find(function(r){return !!r.querySelector("[data-dir-principal]")?.checked}) || null;
  if(!principal) principal=rows[0];
  actualizarPrincipalDireccionesUI(principal);
}

function conectarFormularioDinamico(){
  const telBox=document.getElementById("cli_telefonos_box");
  const emailBox=document.getElementById("cli_emails_box");
  const dirBox=document.getElementById("cli_direcciones_box");
  const addTel=document.getElementById("cli_add_telefono");
  const addEmail=document.getElementById("cli_add_email");
  const addDir=document.getElementById("cli_add_direccion");

  if(addTel) addTel.onclick=function(){telBox.insertAdjacentHTML("beforeend",renderContactoEditor("telefono",{etiqueta:"Móvil",principal:!telBox.children.length}));conectarFormularioDinamico()};
  if(addEmail) addEmail.onclick=function(){emailBox.insertAdjacentHTML("beforeend",renderContactoEditor("email",{etiqueta:"Personal",principal:!emailBox.children.length}));conectarFormularioDinamico()};
  if(addDir) addDir.onclick=function(){dirBox.insertAdjacentHTML("beforeend",renderDireccionEditor({etiqueta:"",principal:!dirBox.children.length},true));conectarFormularioDinamico()};

  document.querySelectorAll("[data-contacto-etiqueta-select]").forEach(function(sel){
    if(sel.dataset.zxReady) return;sel.dataset.zxReady="1";
    const aplicar=function(enfocar){
      const row=sel.closest(".zx_cli_contacto_row");
      const inp=row?.querySelector("[data-contacto-etiqueta-custom]");
      if(!inp) return;
      if(sel.value==="__personalizar__"){
        inp.hidden=false;
        const opciones=etiquetasContacto(row?.dataset.contactoTipo || "telefono");
        if(opciones.includes(String(inp.value || "").trim())) inp.value="";
        if(enfocar) setTimeout(function(){inp.focus()},0);
      }else{
        inp.value=sel.value;
        inp.hidden=true;
      }
    };
    sel.onchange=function(){aplicar(true)};
    aplicar(false);
  });

  document.querySelectorAll("[data-dir-etiqueta-select]").forEach(function(sel){
    if(sel.dataset.zxReady) return;sel.dataset.zxReady="1";
    const aplicar=function(enfocar){
      const row=sel.closest(".zx_cli_address_editor");
      const inp=row?.querySelector("[data-dir-etiqueta-custom]");
      const span=row?.querySelector("[data-dir-resumen]");
      if(!inp) return;
      if(sel.value==="__personalizar__"){
        inp.hidden=false;
        const opciones=etiquetasDireccion();
        if(opciones.includes(String(inp.value || "").trim())) inp.value="";
        if(span) span.textContent=inp.value.trim() || "Nueva dirección";
        if(row && row.dataset.principal==="1") actualizarPrincipalDireccionesUI(row);
        if(enfocar) setTimeout(function(){inp.focus()},0);
      }else if(sel.value){
        inp.value=sel.value;
        inp.hidden=true;
        if(span) span.textContent=sel.value;
        if(row && row.dataset.principal==="1") actualizarPrincipalDireccionesUI(row);
      }
    };
    sel.onchange=function(){aplicar(true)};
    aplicar(false);
  });

  // iOS/Safari puede mantener marcado el radio de una dirección dentro de un <details> cerrado.
  // No dependemos del comportamiento nativo: la dirección seleccionada se guarda también en data-principal
  // y se desmarca de forma explícita en todas las demás, estén abiertas o plegadas.
  document.querySelectorAll("[data-dir-principal]").forEach(function(radio){
    if(radio.dataset.zxPrincipalReady) return;radio.dataset.zxPrincipalReady="1";
    const activar=function(){
      if(!radio.checked) return;
      const row=radio.closest(".zx_cli_address_editor");
      if(row) actualizarPrincipalDireccionesUI(row);
    };
    radio.onclick=activar;
    radio.onchange=activar;
  });

  document.querySelectorAll("[data-remove-contacto]").forEach(function(btn){
    if(btn.dataset.zxReady) return;btn.dataset.zxReady="1";
    btn.onclick=function(){const row=btn.closest(".zx_cli_contacto_row");const tipo=row?.dataset.contactoTipo;row?.remove();if(tipo) asegurarPrincipal(tipo)};
  });
  document.querySelectorAll("[data-remove-direccion]").forEach(function(btn){
    if(btn.dataset.zxReady) return;btn.dataset.zxReady="1";
    btn.onclick=function(e){e.preventDefault();e.stopPropagation();btn.closest(".zx_cli_address_editor")?.remove();asegurarPrincipalDireccion()};
  });
  document.querySelectorAll("[data-dir-campo=\"etiqueta\"]").forEach(function(inp){
    if(inp.dataset.zxReady) return;inp.dataset.zxReady="1";
    inp.oninput=function(){const row=inp.closest(".zx_cli_address_editor");const span=row?.querySelector("[data-dir-resumen]");if(span) span.textContent=inp.value.trim() || "Nueva dirección";if(row && row.dataset.principal==="1") actualizarPrincipalDireccionesUI(row)};
  });

  // Mantiene radio, data-principal y distintivo visual sincronizados también
  // cuando las tarjetas están plegadas o llegan datos antiguos duplicados.
  asegurarPrincipalDireccion();
}

function formulario(c){
  c=c || {};

  if(c.id && !puedeEditar()){alert("No tienes permiso para editar clientes.");return}
  if(!c.id && !puedeCrear()){alert("No tienes permiso para crear clientes.");return}

  const contactos=contactosCliente(c);
  const telefonos=contactos.filter(function(x){return x.tipo==="telefono"});
  const emails=contactos.filter(function(x){return x.tipo==="email"});
  const dirs=direccionesCliente(c);

  modal(`
    <div class="zx_cli_top_actions zx_cli_form_top">
      <button type="button" class="zx_cli_top_back" id="btn_cancelar_cliente_top">← Volver</button>
      <button type="button" class="zx_cli_top_save" id="btn_guardar_cliente_top">💾 Guardar</button>
    </div>

    <h2>${c.id ? "Editar cliente" : "Nuevo cliente"}</h2>
    ${c.__zx_importando ? `<div class="zx_cli_notice">Contacto recibido cargado. Revisa los datos y pulsa Guardar.</div>` : ""}

    <div class="zx_cli_form">
      <h3>Datos principales</h3>
      ${selectTipo(c.tipo || "particular")}
      ${input("c_nombre","Nombre / razón social",nombreCliente(c)==="Cliente" ? "" : nombreCliente(c))}
      ${input("c_nif","DNI / NIF / CIF",c.nif)}
      ${input("c_persona_contacto","Persona de contacto",c.persona_contacto)}

      <div class="zx_cli_section_title"><h3>Teléfonos</h3><button type="button" class="zx_cli_add_small" id="cli_add_telefono">＋ Teléfono</button></div>
      <div id="cli_telefonos_box" class="zx_cli_dynamic_box">${telefonos.map(function(x){return renderContactoEditor("telefono",x)}).join("")}</div>
      ${telefonos.length ? "" : `<div class="zx_cli_hint">Añade solo los teléfonos que necesites.</div>`}

      <div class="zx_cli_section_title"><h3>Emails</h3><button type="button" class="zx_cli_add_small" id="cli_add_email">＋ Email</button></div>
      <div id="cli_emails_box" class="zx_cli_dynamic_box">${emails.map(function(x){return renderContactoEditor("email",x)}).join("")}</div>
      ${emails.length ? "" : `<div class="zx_cli_hint">Puedes guardar varios emails.</div>`}

      <div class="zx_cli_section_title"><h3>Direcciones</h3><button type="button" class="zx_cli_add_small" id="cli_add_direccion">＋ Dirección</button></div>
      <div id="cli_direcciones_box" class="zx_cli_dynamic_box">${dirs.map(function(d){return renderDireccionEditor(d,false)}).join("")}</div>
      ${dirs.length ? "" : `<div class="zx_cli_hint">Añade domicilio, dirección fiscal, obras, almacenes u otras ubicaciones.</div>`}

      ${puedeDocs() ? `
        <h3>Documentación</h3>
        ${c.id ? `
          <div class="zx_cli_docs_edit_box">
            <div><b id="cli_form_docs_estado">Comprobando documentos…</b><span>Los archivos se guardan por separado y no sustituyen a los anteriores.</span></div>
            <button type="button" class="zx_btn_big zx_azul" id="cli_form_docs_gestionar">📚 Gestionar documentación</button>
          </div>
        ` : `<div class="zx_cli_hint">Guarda primero el cliente. Después podrás añadir todos los documentos que necesites.</div>`}
      ` : ""}

      <h3>Notas</h3>
      <label class="zx_cli_label" for="c_notas">Notas técnicas</label>
      <textarea id="c_notas" rows="4">${limpiar(c.notas || "")}</textarea>

    </div>

    <button class="zx_btn_big zx_verde" id="btn_guardar_cliente">Guardar cliente</button>
    <button class="zx_btn_big zx_gris" id="btn_cancelar_cliente">Cancelar</button>
  `);

  const cancelarTop=document.getElementById("btn_cancelar_cliente_top");
  const guardarTop=document.getElementById("btn_guardar_cliente_top");
  const cancelarBottom=document.getElementById("btn_cancelar_cliente");
  const guardarBottom=document.getElementById("btn_guardar_cliente");

  if(cancelarTop) cancelarTop.onclick=cerrarModal;
  if(cancelarBottom) cancelarBottom.onclick=cerrarModal;

  const guardar=function(){guardarCliente(c.id || null,c.documento_url || null,c.documento_nombre || null)};
  if(guardarTop) guardarTop.onclick=guardar;
  if(guardarBottom) guardarBottom.onclick=guardar;
  conectarFormularioDinamico();
  const docsBtn=document.getElementById("cli_form_docs_gestionar");
  if(docsBtn) docsBtn.onclick=function(){abrirGestorDocumentosCliente(c)};
  if(c.id) refrescarResumenDocumentosEdicion(c);
}

function valor(id){
  const el=document.getElementById(id);
  return el ? String(el.value || "").trim() : "";
}

function valorDentro(row,selector){
  const el=row.querySelector(selector);
  return el ? String(el.value || "").trim() : "";
}

function leerContactosFormulario(){
  const out=[];
  document.querySelectorAll(".zx_cli_contacto_row").forEach(function(row){
    const tipo=row.dataset.contactoTipo;
    let v=valorDentro(row,"[data-contacto-campo=\"valor\"]");
    if(!v) return;
    if(tipo==="email") v=v.toLowerCase();
    out.push({
      id:uuidValido(row.dataset.id) ? row.dataset.id : uuid(),
      tipo:tipo,
      etiqueta:valorDentro(row,"[data-contacto-campo=\"etiqueta\"]") || (tipo==="email" ? "Email" : "Teléfono"),
      valor:v,
      principal:!!row.querySelector("[data-contacto-principal]")?.checked,
      activo:true
    });
  });
  ["telefono","email"].forEach(function(tipo){
    const lista=out.filter(function(x){return x.tipo===tipo});
    if(lista.length && !lista.some(function(x){return x.principal})) lista[0].principal=true;
    lista.forEach(function(x,i){x.orden=i});
  });
  return out;
}

function leerDireccionesFormulario(){
  const out=[];
  document.querySelectorAll(".zx_cli_address_editor").forEach(function(row){
    const get=function(campo){return valorDentro(row,`[data-dir-campo="${campo}"]`)};
    const d={
      id:uuidValido(row.dataset.id) ? row.dataset.id : uuid(),
      etiqueta:normalizarEtiquetaDireccion(get("etiqueta")) || "Dirección",
      via_tipo:get("via_tipo"),direccion:get("direccion"),numero:get("numero"),portal:get("portal"),
      escalera:get("escalera"),piso:get("piso"),puerta:get("puerta"),codigo_postal:get("codigo_postal"),
      poblacion:get("poblacion"),provincia:get("provincia"),pais:get("pais") || "España",notas:get("notas"),
      lat:row.dataset.lat ? Number(row.dataset.lat) : null,
      lng:row.dataset.lng ? Number(row.dataset.lng) : null,
      principal:row.dataset.principal==="1",
      activa:true
    };
    const tiene=[d.direccion,d.numero,d.codigo_postal,d.poblacion,d.provincia,d.notas].some(function(v){return String(v || "").trim()}) || d.lat!=null || d.lng!=null;
    if(tiene) out.push(d);
  });
  if(out.length){
    const elegida=out.find(function(x){return x.principal}) || out[0];
    out.forEach(function(x){x.principal=(x===elegida)});
  }
  out.forEach(function(x,i){x.orden=i});
  return out;
}

async function guardarRelaciones(clienteId,contactos,direcciones){
  const contactosPayload=(contactos || []).map(function(x){return Object.assign({},x,{cliente_id:clienteId})});
  const direccionesPayload=(direcciones || []).map(function(x){return Object.assign({},x,{cliente_id:clienteId})});

  if(zx() && typeof zx().remove==="function" && typeof zx().insert==="function"){
    let r=await zx().remove(TABLA_CONTACTOS,"cliente_id",clienteId);
    if(r && r.error) throw r.error;
    if(contactosPayload.length){r=await zx().insert(TABLA_CONTACTOS,contactosPayload);if(r && r.error) throw r.error}
    r=await zx().remove(TABLA_DIRECCIONES,"cliente_id",clienteId);
    if(r && r.error) throw r.error;
    if(direccionesPayload.length){r=await zx().insert(TABLA_DIRECCIONES,direccionesPayload);if(r && r.error) throw r.error}
    return;
  }

  if(!sb()) throw new Error("Backend no disponible");
  let r=await sb().from(TABLA_CONTACTOS).delete().eq("cliente_id",clienteId);
  if(r.error) throw r.error;
  if(contactosPayload.length){r=await sb().from(TABLA_CONTACTOS).insert(contactosPayload);if(r.error) throw r.error}
  r=await sb().from(TABLA_DIRECCIONES).delete().eq("cliente_id",clienteId);
  if(r.error) throw r.error;
  if(direccionesPayload.length){r=await sb().from(TABLA_DIRECCIONES).insert(direccionesPayload);if(r.error) throw r.error}
}

async function guardarCliente(id,documentoActual,nombreDocActual){
  if(id && !puedeEditar()){alert("No tienes permiso para editar clientes.");return}
  if(!id && !puedeCrear()){alert("No tienes permiso para crear clientes.");return}

  const nombre=valor("c_nombre");
  if(!nombre){alert("Nombre obligatorio.");return}

  const contactos=leerContactosFormulario();
  const direcciones=leerDireccionesFormulario();
  const telefonos=contactos.filter(function(x){return x.tipo==="telefono"});
  const emails=contactos.filter(function(x){return x.tipo==="email"});
  const telPrincipal=principalDe(telefonos);
  const tel2=telefonos.find(function(x){return !telPrincipal || x.id!==telPrincipal.id}) || null;
  const emailPrincipal=principalDe(emails);
  const dirPrincipal=principalDe(direcciones);

  const s=sesion();
  const clienteId=id || uuid();

  const datos={
    nombre:nombre,
    tipo:valor("c_tipo_valor") || "particular",
    nif:valor("c_nif"),
    persona_contacto:valor("c_persona_contacto"),
    telefono:telPrincipal ? telPrincipal.valor : "",
    telefono_2:tel2 ? tel2.valor : "",
    email:emailPrincipal ? emailPrincipal.valor.toLowerCase() : "",
    via_tipo:dirPrincipal ? dirPrincipal.via_tipo : "",
    direccion:dirPrincipal ? dirPrincipal.direccion : "",
    numero:dirPrincipal ? dirPrincipal.numero : "",
    portal:dirPrincipal ? dirPrincipal.portal : "",
    escalera:dirPrincipal ? dirPrincipal.escalera : "",
    piso:dirPrincipal ? dirPrincipal.piso : "",
    puerta:dirPrincipal ? dirPrincipal.puerta : "",
    codigo_postal:dirPrincipal ? dirPrincipal.codigo_postal : "",
    poblacion:dirPrincipal ? dirPrincipal.poblacion : "",
    provincia:dirPrincipal ? dirPrincipal.provincia : "",
    pais:dirPrincipal ? dirPrincipal.pais : "",
    lat:dirPrincipal ? dirPrincipal.lat : null,
    lng:dirPrincipal ? dirPrincipal.lng : null,
    notas:valor("c_notas"),
    // Se conservan los campos antiguos por compatibilidad. La biblioteca nueva usa clientes_documentos.
    documento_url:documentoActual || null,
    documento_nombre:nombreDocActual || null,
    creado_por:s.usuario || "",
    usuario_id:String(s.id || "")
  };

  try{
    let r;
    if(zx() && typeof zx().update==="function" && typeof zx().insert==="function"){
      r=id ? await zx().update(TABLA,datos,"id",clienteId) : await zx().insert(TABLA,[Object.assign({id:clienteId},datos)]);
    }else if(id){
      r=await sb().from(TABLA).update(datos).eq("id",clienteId);
    }else{
      r=await sb().from(TABLA).insert([Object.assign({id:clienteId},datos)]);
    }
    if(r && r.error) throw r.error;

    await guardarRelaciones(clienteId,contactos,direcciones);

    const actualizado=prepararCliente(Object.assign({},ZX_CLIENTES_CACHE.find(function(c){return String(c.id)===String(clienteId)}) || {},datos,{
      id:clienteId,
      __zx_contactos:contactos.map(function(x){return Object.assign({},x,{cliente_id:clienteId})}),
      __zx_direcciones:direcciones.map(function(x){return Object.assign({},x,{cliente_id:clienteId})})
    }));
    const pos=ZX_CLIENTES_CACHE.findIndex(function(c){return String(c.id)===String(clienteId)});
    if(pos>=0) ZX_CLIENTES_CACHE[pos]=actualizado; else ZX_CLIENTES_CACHE.push(actualizado);
    ZX_CLIENTES_CACHE.sort(function(a,b){return nombreCliente(a).localeCompare(nombreCliente(b),"es",{sensitivity:"base"})});
    guardarCache(ZX_CLIENTES_CACHE);

    // La ficha se abre sobre el listado. Sin este repintado, al cerrar la ficha
    // se veía la tarjeta anterior aunque la caché y la base ya estuvieran actualizadas.
    refrescarListadoTrasCambio();
    cerrarModal();
    mostrarFichaCliente(actualizado);

  }catch(e){
    alert("Error guardando cliente: "+(e.message || "Error"));
  }
}

async function editarCliente(id){
  if(!puedeEditar()){alert("No tienes permiso para editar clientes.");return}

  const local=ZX_CLIENTES_CACHE.find(function(c){return String(c.id)===String(id)}) || null;

  if(!navigator.onLine || !sb()){
    if(local){formulario(local);return}
    alert("Cliente no encontrado sin conexión.");
    return;
  }

  try{
    const r=await sb().from(TABLA).select("*").eq("id",id).maybeSingle();
    if(r.error || !r.data) throw r.error || new Error("Cliente no encontrado");
    const rel=await cargarRelacionesCliente(id);
    formulario(prepararCliente(Object.assign({},r.data,{__zx_contactos:rel.contactos,__zx_direcciones:rel.direcciones})));
  }catch(e){
    if(local){formulario(local);return}
    alert("Cliente no encontrado.");
  }
}

async function contarDependenciaCliente(tabla,columna,id,config){
  const cfg=config || {};
  try{
    let q=sb().from(tabla).select("id",{count:"exact",head:true}).eq(columna,String(id));
    if(cfg.soloActivos) q=q.eq("eliminado",false);
    const r=await q;
    if(r.error) return {tabla:tabla,count:0,error:r.error.message || "Error"};
    return {tabla:tabla,count:Number(r.count || 0),error:""};
  }catch(e){
    return {tabla:tabla,count:0,error:e.message || "Error"};
  }
}

async function comprobarDependenciasCliente(id){
  if(!navigator.onLine || !sb()) throw new Error("Necesitas conexión para comprobar si el cliente conserva información relacionada.");
  const resultados=await Promise.all([
    contarDependenciaCliente("trabajos","cliente_id",id),
    contarDependenciaCliente("agenda_eventos","cliente_id",id),
    contarDependenciaCliente(TABLA_DOCUMENTOS,"cliente_id",id,{soloActivos:true})
  ]);
  const out={trabajos:0,agenda:0,documentos:0,errores:[]};
  const claves=["trabajos","agenda","documentos"];
  resultados.forEach(function(r,i){
    out[claves[i]]=Number(r.count || 0);
    if(r.error) out.errores.push(r.tabla+": "+r.error);
  });
  out.total=out.trabajos+out.agenda+out.documentos;
  out.requiereArchivo=out.total>0 || out.errores.length>0;
  return out;
}

function detalleDependenciasCliente(dep){
  const filas=[];
  if(dep.trabajos) filas.push(`<div><b>Trabajos</b><span>${dep.trabajos}</span></div>`);
  if(dep.agenda) filas.push(`<div><b>Agenda</b><span>${dep.agenda}</span></div>`);
  if(dep.documentos) filas.push(`<div><b>Documentos</b><span>${dep.documentos}</span></div>`);
  if(dep.errores && dep.errores.length) filas.push(`<div><b>Comprobación incompleta</b><span>Se archivará por seguridad</span></div>`);
  return filas.length ? `<div class="zx_cli_delete_rel">${filas.join("")}</div>` : `<div class="zx_cli_notice">No se han encontrado trabajos, eventos ni documentos activos asociados.</div>`;
}

function detalleErrorSupabase(e){
  if(!e) return "Error desconocido";
  const partes=[];
  if(e.message) partes.push("message: "+String(e.message));
  if(e.code) partes.push("code: "+String(e.code));
  if(e.details) partes.push("details: "+String(e.details));
  if(e.hint) partes.push("hint: "+String(e.hint));
  if(e.status) partes.push("status: "+String(e.status));
  if(e.statusCode) partes.push("statusCode: "+String(e.statusCode));
  if(!partes.length){
    try{partes.push(JSON.stringify(e))}
    catch(_){partes.push(String(e))}
  }
  return partes.join("\n");
}

async function registrarAuditoriaCliente(accion,c,motivo,detalle){
  if(!sb()) throw new Error("No hay conexión con la auditoría.");
  const ss=sesion();
  const clienteId=String(c && c.id || "").trim();
  if(!clienteId) throw new Error("No se puede registrar la auditoría sin cliente.");

  const datos={
    motivo:String(motivo || "").trim(),
    detalle:detalle || {},
    estado_cliente:c && c.estado != null ? c.estado : null
  };

  const payload={
    id:uuid(),
    cliente_id:clienteId,
    nombre:nombreCliente(c || {}),
    accion:String(accion || ""),
    usuario_id:String(ss.id || ss.usuario_id || "") || null,
    usuario:String(ss.nombre || ss.usuario || ""),
    fecha:new Date().toISOString(),
    datos:datos
  };

  let r;
  try{
    r=await sb().from("clientes_auditoria").insert([payload]);
  }catch(e){
    throw new Error("INSERT clientes_auditoria lanzó una excepción.\n"+detalleErrorSupabase(e));
  }

  if(r && r.error){
    throw new Error("Supabase rechazó INSERT clientes_auditoria.\n"+detalleErrorSupabase(r.error));
  }
}

async function archivarClienteSeguro(c,motivo,dep){
  const estadoAnterior=c.estado == null ? null : c.estado;
  const r=await sb().from(TABLA).update({estado:"archivado",updated_at:new Date().toISOString()}).eq("id",c.id);
  if(r.error) throw r.error;
  try{
    await registrarAuditoriaCliente("archivar_cliente",c,motivo,dep);
  }catch(e){
    let rollbackError=null;
    try{
      const rb=await sb().from(TABLA).update({estado:estadoAnterior,updated_at:new Date().toISOString()}).eq("id",c.id);
      if(rb && rb.error) rollbackError=rb.error;
    }catch(rbEx){
      rollbackError=rbEx;
    }

    let mensaje="No se pudo registrar la auditoría. El cliente no se ha archivado.\n\nDETALLE TÉCNICO:\n"+detalleErrorSupabase(e);
    if(rollbackError){
      mensaje+="\n\nATENCIÓN: también falló la reversión del estado:\n"+detalleErrorSupabase(rollbackError);
    }
    throw new Error(mensaje);
  }
}

async function borrarClienteDefinitivo(c,motivo,dep){
  // La autorización queda registrada antes del borrado físico para no dejar
  // una eliminación definitiva sin usuario, fecha y motivo.
  await registrarAuditoriaCliente("borrar_cliente_definitivo",c,motivo,dep);
  let r;
  if(zx() && typeof zx().remove==="function") r=await zx().remove(TABLA,"id",c.id);
  else r=await sb().from(TABLA).delete().eq("id",c.id);
  if(r && r.error) throw r.error;
}

async function restaurarCliente(id){
  if(!esAdmin()){alert("Solo un administrador puede restaurar clientes.");return}
  const c=ZX_CLIENTES_CACHE.find(function(x){return String(x.id)===String(id)});
  if(!c) return;
  const ok=await pedirPinAdmin("restaurar el cliente");
  if(!ok) return;
  try{
    const r=await sb().from(TABLA).update({estado:"activo",updated_at:new Date().toISOString()}).eq("id",c.id);
    if(r.error) throw r.error;
    try{
      await registrarAuditoriaCliente("restaurar_cliente",c,"Restauración manual de cliente archivado",{});
    }catch(e){
      let rollbackError=null;
      try{
        const rb=await sb().from(TABLA).update({estado:"archivado",updated_at:new Date().toISOString()}).eq("id",c.id);
        if(rb && rb.error) rollbackError=rb.error;
      }catch(rbEx){
        rollbackError=rbEx;
      }

      let mensaje="No se pudo registrar la auditoría. El cliente sigue archivado.\n\nDETALLE TÉCNICO:\n"+detalleErrorSupabase(e);
      if(rollbackError){
        mensaje+="\n\nATENCIÓN: también falló la reversión del estado:\n"+detalleErrorSupabase(rollbackError);
      }
      throw new Error(mensaje);
    }
    await window.ZX_clientes();
  }catch(e){
    alert("No se pudo restaurar el cliente.\n\n"+(e.message || "Error"));
  }
}

function abrirClientesArchivados(){
  const lista=clientesArchivados().slice().sort(function(a,b){return nombreCliente(a).localeCompare(nombreCliente(b),"es",{sensitivity:"base"})});
  modal(`
    <h2>Clientes archivados</h2>
    <div class="zx_text">Se conservan para mantener trabajos, agenda, documentos e historial.</div>
    <div class="zx_cli_archived_list">
      ${lista.length ? lista.map(function(c){return `<div class="zx_cli_archived_item"><div><b>${limpiar(nombreCliente(c))}</b><span>${limpiar(c.tipo || "Cliente")}</span></div><button type="button" data-cli-restore="${limpiar(c.id)}">Restaurar</button></div>`}).join("") : `<div class="zx_cli_ficha_vacio">No hay clientes archivados.</div>`}
    </div>
    <button class="zx_btn_big zx_gris" type="button" id="cli_archivados_cerrar">Cerrar</button>
  `);
  document.getElementById("cli_archivados_cerrar").onclick=cerrarModal;
  document.querySelectorAll("[data-cli-restore]").forEach(function(btn){btn.onclick=function(){restaurarCliente(btn.dataset.cliRestore)}});
}

async function borrarCliente(id){
  if(!puedeBorrar()){alert("No tienes permiso para borrar clientes.");return}

  const c=ZX_CLIENTES_CACHE.find(function(x){return String(x.id)===String(id)});
  if(!c){alert("Cliente no encontrado.");return}
  const nombre=nombreCliente(c);

  modal(`
    <h2>Borrar cliente</h2>
    <div class="zx_cli_notice danger">
      Vas a gestionar la baja de:<br><b>${limpiar(nombre)}</b><br><br>
      Zentryx comprobará primero si conserva trabajos, agenda o documentación.
    </div>
    <label class="zx_cli_label" for="cli_borrar_motivo">Motivo obligatorio</label>
    <textarea id="cli_borrar_motivo" rows="4" placeholder="Indica por qué se elimina o archiva este cliente"></textarea>
    <div id="cli_borrar_error" class="zx_cli_error"></div>
    <button class="zx_btn_big zx_rojo" id="cli_borrar_confirmar">Comprobar y continuar</button>
    <button class="zx_btn_big zx_gris" id="cli_borrar_cancelar">Cancelar</button>
  `);

  document.getElementById("cli_borrar_cancelar").onclick=cerrarModal;

  document.getElementById("cli_borrar_confirmar").onclick=async function(){
    const motivo=String(document.getElementById("cli_borrar_motivo").value || "").trim();
    const error=document.getElementById("cli_borrar_error");
    if(motivo.length<3){error.textContent="Escribe el motivo antes de continuar.";return}
    if(!navigator.onLine || !sb()){error.textContent="Necesitas conexión para comprobar la información relacionada.";return}

    const btn=this;
    btn.disabled=true;
    btn.textContent="Comprobando…";
    let dep;
    try{
      dep=await comprobarDependenciasCliente(c.id);
    }catch(e){
      error.textContent=e.message || "No se pudo comprobar el cliente.";
      btn.disabled=false;
      btn.textContent="Comprobar y continuar";
      return;
    }

    const archivar=dep.requiereArchivo;
    modal(`
      <h2>${archivar ? "Archivar cliente" : "Borrado definitivo"}</h2>
      <div class="zx_cli_notice ${archivar ? "warning" : "danger"}">
        <b>${limpiar(nombre)}</b><br><br>
        ${archivar
          ? "El cliente conserva información relacionada. No se borrará físicamente: quedará archivado y fuera del listado habitual."
          : "No se han encontrado datos relacionados que obliguen a conservarlo. Se permite el borrado definitivo."}
      </div>
      ${detalleDependenciasCliente(dep)}
      <div class="zx_cli_delete_reason"><b>Motivo</b><span>${limpiar(motivo)}</span></div>
      <button class="zx_btn_big ${archivar ? "zx_naranja" : "zx_rojo"}" id="cli_borrar_ejecutar">${archivar ? "Archivar con PIN" : "Borrar definitivamente con PIN"}</button>
      <button class="zx_btn_big zx_gris" id="cli_borrar_atras">Cancelar</button>
    `);
    document.getElementById("cli_borrar_atras").onclick=cerrarModal;
    document.getElementById("cli_borrar_ejecutar").onclick=async function(){
      const ok=await pedirPinAdmin(archivar ? "archivar el cliente" : "borrar definitivamente el cliente");
      if(!ok) return;
      try{
        if(archivar) await archivarClienteSeguro(c,motivo,dep);
        else await borrarClienteDefinitivo(c,motivo,dep);
        cerrarModal();
        await window.ZX_clientes();
        alert(archivar ? "Cliente archivado. Sus datos históricos se conservan." : "Cliente borrado definitivamente.");
      }catch(e){
        alert((archivar ? "No se pudo archivar el cliente.\n\n" : "No se pudo borrar el cliente.\n\n")+(e.message || "Error"));
      }
    };
  };
}

function instalarCSS(){
  ["zx_clientes_css_v3109","zx_clientes_css_v3111","zx_clientes_css_v3112","zx_clientes_css_v3113","zx_clientes_css_v3114"].forEach(function(id){
    const old=document.getElementById(id);
    if(old) old.remove();
  });

  const s=document.createElement("style");
  s.id="zx_clientes_css_v3114";
  s.innerHTML=`
    .zx_cli_shell{display:grid;grid-template-columns:1fr;gap:14px;padding-bottom:calc(env(safe-area-inset-bottom) + 118px)}
    .zx_cli_panel{background:white;border:1px solid #dbe3ef;border-radius:26px;padding:18px;box-shadow:0 12px 28px rgba(15,23,42,.06);overflow:hidden}
    .zx_cli_header{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:start}
    .zx_cli_header h2{margin:0;color:#071330;font-size:30px;line-height:1.05;font-weight:950;letter-spacing:-.5px}
    .zx_cli_header p{margin:8px 0 0;color:#64748b;font-size:15px;font-weight:850;line-height:1.35}
    .zx_cli_header_actions{display:grid;grid-template-columns:auto auto;gap:8px;align-items:start}
    .zx_cli_new,.zx_cli_import{border:0;border-radius:18px;color:white;padding:14px 14px;font-size:15px;font-weight:950;white-space:nowrap;min-height:48px}
    .zx_cli_new{background:#16a34a}.zx_cli_import{background:#2563eb}
    .zx_cli_notice{grid-column:1/-1;background:#f8fafc;border:1px solid #dbe3ef;border-left:7px solid #64748b;border-radius:18px;padding:14px;color:#334155;font-size:15px;font-weight:900;line-height:1.35}
    .zx_cli_notice.danger{border-left-color:#dc2626;background:#fef2f2;color:#991b1b}
    .zx_cli_notice.warning{border-left-color:#f59e0b;background:#fffbeb;color:#92400e}
    .zx_cli_kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:10px}
    .zx_cli_kpis div{background:#f8fafc;border:1px solid #dbe3ef;border-radius:15px;padding:9px 4px;text-align:center;min-width:0}
    .zx_cli_kpis b{display:block;color:#071330;font-size:20px;font-weight:950;line-height:1}
    .zx_cli_kpis span{display:block;color:#64748b;font-size:10px;font-weight:900;margin-top:4px;line-height:1.05;overflow-wrap:anywhere}
    .zx_cli_toolbar{display:grid;grid-template-columns:1fr;gap:9px}
    .zx_cli_archived_btn{justify-self:start;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;border-radius:14px;padding:9px 13px;font-weight:900;font-size:13px}
    .zx_cli_archived_list{display:grid;gap:10px;margin:12px 0 16px}
    .zx_cli_archived_item{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;border:1px solid #dbe3ef;border-radius:18px;padding:13px;background:#f8fafc}
    .zx_cli_archived_item b,.zx_cli_archived_item span{display:block}.zx_cli_archived_item span{color:#64748b;font-weight:800;margin-top:3px}
    .zx_cli_archived_item button{border:0;border-radius:13px;background:#2563eb;color:#fff;padding:10px 12px;font-weight:900}
    .zx_cli_delete_rel{display:grid;gap:8px;margin:12px 0}.zx_cli_delete_rel>div{display:flex;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid #dbe3ef;border-radius:15px;background:#f8fafc}.zx_cli_delete_rel b{color:#071330}.zx_cli_delete_rel span{color:#475569;font-weight:900}
    .zx_cli_delete_reason{display:grid;gap:5px;margin:12px 0;padding:13px 14px;border:1px solid #dbe3ef;border-radius:15px;background:#f8fafc}.zx_cli_delete_reason b{color:#64748b;font-size:13px}.zx_cli_delete_reason span{color:#071330;font-weight:900}
    .zx_cli_search{position:relative}
    .zx_cli_search input{width:100%;margin:0!important;padding-right:48px!important;border:1px solid #dbe3ef;border-radius:18px;padding:14px 15px;font-size:16px;font-weight:850;background:#f8fafc;color:#071330}
    .zx_cli_search button{position:absolute;right:8px;top:50%;transform:translateY(-50%);border:0;background:#e2e8f0;width:34px;height:34px;border-radius:12px;font-weight:950;color:#334155}
    .zx_cli_list_head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
    .zx_cli_list_head h3{margin:0;color:#071330;font-size:25px;font-weight:950;letter-spacing:-.3px}
    .zx_cli_list_head span{color:#64748b;font-size:13px;font-weight:950;white-space:nowrap}
    .zx_cli_list{display:grid;grid-template-columns:1fr;gap:9px}
    .zx_cli_card{background:#f8fafc;border:1px solid #dbe3ef;border-radius:20px;padding:13px;overflow:hidden}
    .zx_cli_top{display:grid;grid-template-columns:44px minmax(0,1fr) 20px;gap:10px;align-items:center}
    .zx_cli_avatar{width:44px;height:44px;border-radius:15px;background:#dbeafe;color:#2563eb;display:flex;align-items:center;justify-content:center;font-size:21px;font-weight:950}
    .zx_cli_titlebox{min-width:0}
    .zx_cli_top h3{margin:0;color:#071330;font-size:19px;line-height:1.12;font-weight:950;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .zx_cli_type{margin-top:3px;color:#64748b;font-size:12px;font-weight:950;text-transform:capitalize}
    .zx_cli_open_mark{color:#94a3b8;font-size:30px;font-weight:700;line-height:1;text-align:right}
    .zx_cli_meta{margin-top:10px;padding-top:9px;border-top:1px solid #e2e8f0;display:grid;grid-template-columns:1fr;gap:7px}
    .zx_cli_meta div{min-width:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;align-items:start}
    .zx_cli_meta b{color:#64748b;font-size:11px;font-weight:950;line-height:1.3}
    .zx_cli_meta span{color:#071330;font-size:13px;font-weight:850;line-height:1.3;word-break:break-word}
    .zx_cli_empty{color:#64748b;font-size:16px;font-weight:850;padding:12px 0}
    .zx_cli_error{color:#dc2626;font-weight:950;margin-top:10px}
    .zx_cli_form h3{margin:20px 0 8px;color:#071330;font-size:22px;font-weight:950}
    .zx_cli_label{display:block;margin:12px 0 6px;color:#475569;font-size:14px;font-weight:950}
    .zx_cli_form input,.zx_cli_form select,.zx_cli_form textarea,#zx_modal_cliente input,#zx_modal_cliente select,#zx_modal_cliente textarea{width:100%;border:1px solid #dbe3ef;border-radius:16px;padding:13px;font-size:16px;font-weight:800;color:#071330;background:#f8fafc}
    .zx_cli_grid2,.zx_cli_grid3{display:grid;grid-template-columns:1fr;gap:10px}
    .zx_cli_card[data-cli-open]{cursor:pointer;transition:transform .12s ease,box-shadow .12s ease,border-color .12s ease}
    .zx_cli_card[data-cli-open]:active{transform:scale(.992);border-color:#93c5fd}
    .zx_cli_card[data-cli-open]:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}
    .zx_cli_top_actions{position:sticky;top:0;z-index:8;display:grid;grid-template-columns:1fr 1fr;gap:10px;background:rgba(255,255,255,.97);padding:4px 0 14px;margin:0 0 16px;border-bottom:1px solid #e2e8f0;backdrop-filter:blur(10px)}
    .zx_cli_top_actions button{border:1px solid #bfdbfe;border-radius:16px;padding:12px 14px;min-height:48px;font-size:15px;font-weight:950}
    .zx_cli_one_action{grid-template-columns:1fr}
    .zx_cli_options_btn{background:#f8fafc!important;color:#334155!important;border:1px solid #cbd5e1!important}
    .zx_cli_top_back{background:#eff6ff;color:#1d4ed8}
    .zx_cli_top_edit,.zx_cli_top_save{background:#2563eb!important;color:white!important;border-color:#2563eb!important}
    .zx_cli_ficha_modal{padding-top:12px}
    .zx_cli_ficha_head{display:grid;grid-template-columns:62px 1fr;gap:14px;align-items:center;margin-bottom:16px}
    .zx_cli_ficha_avatar{width:62px;height:62px;border-radius:20px;background:#dbeafe;color:#2563eb;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:950}
    .zx_cli_ficha_kicker{color:#64748b;font-size:12px;font-weight:950;letter-spacing:.08em}
    .zx_cli_ficha_head h2{margin:3px 0 0;color:#071330;font-size:28px;line-height:1.05;font-weight:950;letter-spacing:-.4px}
    .zx_cli_ficha_tipo{margin-top:6px;color:#4338ca;background:#eef2ff;border-radius:999px;display:inline-block;padding:6px 10px;font-size:13px;font-weight:950;text-transform:capitalize}
    .zx_cli_ficha_section{background:#f8fafc;border:1px solid #dbe3ef;border-radius:22px;padding:15px;margin:12px 0}
    .zx_cli_ficha_section h3{margin:0 0 12px;color:#071330;font-size:20px;font-weight:950}
    .zx_cli_ficha_grid{display:grid;grid-template-columns:1fr;gap:9px}
    .zx_cli_ficha_campo{background:white;border:1px solid #e6edf5;border-radius:16px;padding:11px}
    .zx_cli_ficha_campo b{display:block;color:#64748b;font-size:12px;font-weight:950;margin-bottom:4px}
    .zx_cli_ficha_campo span{display:block;color:#071330;font-size:16px;font-weight:850;line-height:1.35;word-break:break-word}
    .zx_cli_ficha_address,.zx_cli_ficha_text{background:white;border:1px solid #e6edf5;border-radius:16px;padding:12px;color:#071330;font-size:16px;font-weight:850;line-height:1.4;white-space:pre-wrap;word-break:break-word}
    .zx_cli_ficha_actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}
    .zx_cli_ficha_actions button,.zx_cli_ficha_doc button{border:0;border-radius:15px;padding:12px;color:white;font-size:14px;font-weight:950;min-height:46px}
    .zx_cli_ficha_actions .green{background:#16a34a}.zx_cli_ficha_actions .blue{background:#2563eb}.zx_cli_ficha_actions .purple{background:#7c3aed}.zx_cli_ficha_actions .gray,.zx_cli_ficha_doc .gray{background:#64748b}
    .zx_cli_ficha_doc{display:grid;grid-template-columns:1fr;gap:10px}
    .zx_cli_ficha_doc span{color:#334155;font-size:15px;font-weight:850;word-break:break-word}
    .zx_cli_ficha_vacio{color:#64748b;font-size:15px;font-weight:850;padding:4px 0}
    .zx_cli_share_btn{background:#0f766e!important;color:white!important;border:0!important;margin:0 0 12px!important}
    .zx_cli_contact_view,.zx_cli_address_view{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;background:white;border:1px solid #e6edf5;border-radius:16px;padding:11px;margin-top:8px}
    .zx_cli_contact_view:first-of-type,.zx_cli_address_view:first-of-type{margin-top:0}
    .zx_cli_contact_text,.zx_cli_address_view>div{min-width:0}
    .zx_cli_contact_text b,.zx_cli_address_view b{display:block;color:#64748b;font-size:12px;font-weight:950;margin-bottom:4px}
    .zx_cli_contact_text span,.zx_cli_address_view span{display:block;color:#071330;font-size:15px;font-weight:850;line-height:1.35;word-break:break-word}
    .zx_cli_address_view small{display:block;color:#64748b;font-size:12px;font-weight:800;margin-top:6px}
    .zx_cli_contact_view button,.zx_cli_address_view button{border:0;border-radius:14px;color:white;font-weight:950;min-width:48px;min-height:44px;padding:9px 11px}
    .zx_cli_contact_view .green{background:#16a34a}.zx_cli_contact_view .blue{background:#2563eb}.zx_cli_address_view .purple{background:#7c3aed}
    .zx_cli_badge{display:inline-block!important;width:auto!important;background:#dcfce7;color:#166534!important;border-radius:999px;padding:3px 7px;font-size:10px!important;font-weight:950!important;vertical-align:middle}
    .zx_cli_badge[hidden],[data-dir-principal-badge][hidden]{display:none!important}
    .zx_cli_section_title{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:18px}
    .zx_cli_section_title h3{margin:0!important}
    .zx_cli_add_small{border:0;border-radius:14px;background:#2563eb;color:white;padding:10px 12px;font-size:13px;font-weight:950;white-space:nowrap}
    .zx_cli_dynamic_box{display:grid;grid-template-columns:1fr;gap:9px;margin-top:9px}
    .zx_cli_subcard,.zx_cli_address_editor{background:#f8fafc;border:1px solid #dbe3ef;border-radius:18px;padding:12px}
    .zx_cli_subcard_head{display:flex;align-items:center;justify-content:space-between;gap:10px}
    .zx_cli_subcard_head b{color:#071330;font-size:15px;font-weight:950}
    .zx_cli_remove_small{border:0;border-radius:11px;background:#fee2e2;color:#b91c1c;width:38px;height:38px;font-size:16px;font-weight:950}
    .zx_cli_compact_grid{margin-top:2px}
    .zx_cli_select_shell{position:relative;width:100%}
    .zx_cli_select_shell:after{content:"▾";position:absolute;right:16px;top:50%;transform:translateY(-50%);font-size:20px;font-weight:950;color:#071330;pointer-events:none;line-height:1}
    .zx_cli_contact_label_select,.zx_cli_dir_label_select{-webkit-appearance:none!important;appearance:none!important;padding-right:50px!important;cursor:pointer}
    .zx_cli_custom_label[hidden]{display:none!important}
    .zx_cli_checkline{display:flex;align-items:center;gap:9px;margin-top:10px;color:#334155;font-size:13px;font-weight:950}
    .zx_cli_checkline input{width:20px!important;height:20px!important;margin:0!important;padding:0!important}
    .zx_cli_hint{color:#64748b;font-size:13px;font-weight:800;margin:7px 0 3px}
    .zx_cli_address_editor{padding:0;overflow:hidden}
    .zx_cli_address_editor>summary{cursor:pointer;list-style:none;padding:13px 14px;color:#071330;font-size:15px;font-weight:950;background:#f8fafc}
    .zx_cli_address_editor>summary::-webkit-details-marker{display:none}
    .zx_cli_address_editor>summary:after{content:'›';float:right;color:#94a3b8;font-size:23px;line-height:.8;transform:rotate(90deg)}
    .zx_cli_address_editor[open]>summary:after{transform:rotate(-90deg)}
    .zx_cli_address_body{padding:0 12px 13px;border-top:1px solid #e2e8f0}
.zx_cli_address_quick2{display:grid;grid-template-columns:minmax(0,.78fr) minmax(0,1.22fr);gap:9px;align-items:end}
    .zx_cli_address_more{margin-top:13px;border:1px solid #dbe3ef;border-radius:15px;background:white;overflow:hidden}
    .zx_cli_address_more>summary{position:relative;padding:12px 42px 12px 13px!important;background:#eff6ff!important;color:#1d4ed8!important;font-size:14px!important;display:flex;flex-direction:column;gap:2px}
    .zx_cli_address_more>summary span{color:#64748b;font-size:11px;font-weight:850}
    .zx_cli_address_more>summary:after{content:'›';position:absolute;right:16px;top:50%;transform:translateY(-50%) rotate(90deg);color:#64748b;font-size:21px;line-height:1}
    .zx_cli_address_more[open]>summary:after{transform:translateY(-50%) rotate(-90deg)}
    .zx_cli_address_more_body{padding:2px 12px 12px}
    .zx_cli_import_preview{display:grid;gap:5px;background:#f8fafc;border:1px solid #dbe3ef;border-radius:16px;padding:12px;margin:12px 0}
    .zx_cli_import_preview b{color:#071330;font-size:18px}.zx_cli_import_preview span{color:#475569;font-size:13px;font-weight:850;line-height:1.35}
    .zx_cli_ficha_section_head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.zx_cli_ficha_section_head h3{margin:0!important}.zx_cli_ficha_section_head>span{min-width:28px;height:28px;padding:0 8px;border-radius:999px;background:#dbeafe;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:950}
    .zx_cli_docs_manage{margin-top:10px!important}
    .zx_cli_doc_summary_item{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:9px;align-items:center;background:#fff;border:1px solid #e6edf5;border-radius:15px;padding:10px;margin-top:8px}.zx_cli_doc_summary_item:first-child{margin-top:0}.zx_cli_doc_summary_item>span{font-size:22px}.zx_cli_doc_summary_item div{min-width:0}.zx_cli_doc_summary_item b{display:block;color:#071330;font-size:14px;font-weight:950;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.zx_cli_doc_summary_item small{display:block;color:#64748b;font-size:11px;font-weight:850;margin-top:3px}.zx_cli_doc_summary_item button{border:0;border-radius:12px;background:#64748b;color:#fff;padding:9px 11px;font-weight:950}
    .zx_cli_docs_edit_box{background:#f8fafc;border:1px solid #dbe3ef;border-radius:18px;padding:12px;display:grid;gap:10px}.zx_cli_docs_edit_box b{display:block;color:#071330;font-size:15px;font-weight:950}.zx_cli_docs_edit_box span{display:block;color:#64748b;font-size:12px;font-weight:800;margin-top:3px;line-height:1.35}
    .zx_cli_docs_modal{position:fixed;inset:0;z-index:100200;background:rgba(15,23,42,.68);display:flex;align-items:center;justify-content:center;padding:14px}.zx_cli_docs_caja{width:min(680px,100%);max-height:92dvh;overflow-y:auto;background:#fff;border-radius:28px;padding:20px;box-shadow:0 28px 80px rgba(15,23,42,.45)}
    .zx_cli_docs_top{position:sticky;top:0;z-index:3;display:grid;grid-template-columns:1fr 1fr;gap:10px;background:rgba(255,255,255,.98);padding:3px 0 12px;margin-bottom:14px;border-bottom:1px solid #e2e8f0}.zx_cli_docs_top.zx_cli_docs_one{grid-template-columns:1fr}.zx_cli_docs_top button{border:1px solid #bfdbfe;border-radius:16px;min-height:48px;padding:11px 12px;background:#eff6ff;color:#1d4ed8;font-size:15px;font-weight:950}.zx_cli_docs_top button.primary{background:#2563eb;color:#fff;border-color:#2563eb}
    .zx_cli_docs_head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:14px}.zx_cli_docs_head span{display:block;color:#64748b;font-size:11px;font-weight:950;letter-spacing:.08em}.zx_cli_docs_head h2,.zx_cli_docs_caja>h2{margin:3px 0 0;color:#071330;font-size:27px;line-height:1.08;font-weight:950}.zx_cli_docs_head>b{min-width:38px;height:38px;border-radius:14px;background:#dbeafe;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:950}
    .zx_cli_docs_toolbar{display:grid;grid-template-columns:minmax(0,1fr) 180px;gap:9px;margin-bottom:12px}.zx_cli_docs_toolbar input,.zx_cli_docs_toolbar select,.zx_cli_docs_form input,.zx_cli_docs_form select,.zx_cli_docs_form textarea{width:100%;border:1px solid #dbe3ef;border-radius:15px;padding:12px;font-size:15px;font-weight:800;background:#f8fafc;color:#071330}.zx_cli_docs_form input[inputmode="numeric"]{font-variant-numeric:tabular-nums}.zx_cli_docs_form{display:grid;gap:7px}.zx_cli_docs_form label{margin-top:8px;color:#475569;font-size:13px;font-weight:950}.zx_cli_doc_custom[hidden]{display:none!important}
    .zx_cli_docs_lista{display:grid;gap:9px}.zx_cli_doc_card{display:grid;grid-template-columns:46px minmax(0,1fr) auto;gap:10px;align-items:center;background:#f8fafc;border:1px solid #dbe3ef;border-radius:18px;padding:11px}.zx_cli_doc_icon{width:46px;height:46px;border-radius:14px;background:#fff;border:1px solid #e6edf5;display:flex;align-items:center;justify-content:center;font-size:23px}.zx_cli_doc_text{min-width:0}.zx_cli_doc_text b{display:block;color:#071330;font-size:15px;font-weight:950;line-height:1.25;word-break:break-word}.zx_cli_doc_text span,.zx_cli_doc_text small{display:block;color:#64748b;font-size:11px;font-weight:850;margin-top:4px;line-height:1.3}.zx_cli_doc_actions{display:flex;gap:6px}.zx_cli_doc_actions button{border:0;border-radius:12px;min-height:40px;padding:9px 11px;font-size:12px;font-weight:950}.zx_cli_doc_open{background:#2563eb;color:white}.zx_cli_doc_more{background:#e2e8f0;color:#334155}.zx_cli_doc_replace_info{background:#f8fafc;border:1px solid #dbe3ef;border-radius:16px;padding:12px;margin:12px 0}.zx_cli_doc_replace_info b{display:block;color:#071330;font-size:16px;font-weight:950}.zx_cli_doc_replace_info span{display:block;color:#64748b;font-size:12px;font-weight:850;margin-top:4px}
    @media(max-width:520px){.zx_cli_docs_toolbar{grid-template-columns:1fr}.zx_cli_doc_card{grid-template-columns:40px minmax(0,1fr);align-items:start}.zx_cli_doc_icon{width:40px;height:40px}.zx_cli_doc_actions{grid-column:1/-1;display:grid;grid-template-columns:1fr auto}.zx_cli_doc_actions button{min-height:42px}.zx_cli_docs_caja{padding:16px;border-radius:24px}}
    @media(max-width:390px){.zx_cli_panel{padding:15px;border-radius:22px}.zx_cli_header{grid-template-columns:1fr}.zx_cli_header_actions{grid-template-columns:1fr 1fr}.zx_cli_header_actions button{padding:11px 10px;font-size:14px}.zx_cli_header h2{font-size:27px}.zx_cli_kpis{gap:5px}.zx_cli_kpis span{font-size:9px}.zx_cli_top h3{font-size:18px}.zx_cli_ficha_actions{grid-template-columns:1fr}.zx_cli_top_actions{grid-template-columns:1fr 1fr}.zx_cli_top_actions button{font-size:14px;padding:11px 8px}}
    @media(min-width:700px){.zx_cli_shell{padding-bottom:32px}.zx_cli_kpis b{font-size:22px}.zx_cli_kpis span{font-size:11px}.zx_cli_list{grid-template-columns:repeat(2,minmax(0,1fr))}.zx_cli_grid2{grid-template-columns:repeat(2,minmax(0,1fr))}.zx_cli_grid3{grid-template-columns:repeat(3,minmax(0,1fr))}.zx_cli_ficha_grid{grid-template-columns:repeat(2,minmax(0,1fr))}.zx_cli_ficha_doc{grid-template-columns:1fr auto;align-items:center}}
    @media(min-width:900px){.zx_cli_shell{max-width:1600px;margin:0 auto}.zx_cli_header{border-top:4px solid #2563eb}#zx_modal_cliente .zx_modal_caja{width:min(920px,calc(100vw - 56px));max-width:920px}.zx_cli_ficha_modal{max-width:1180px!important}}
    @media(min-width:1100px){.zx_cli_panel{padding:22px}.zx_cli_list{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(min-width:1400px){.zx_cli_list{grid-template-columns:repeat(3,minmax(0,1fr))}}
  `;
  document.head.appendChild(s);
}

window.ZX_clientes=async function(){
  instalarCSS();

  if(zx() && typeof zx().marcarModuloActivo==="function"){
    zx().marcarModuloActivo("clientes");
  }else{
    document.querySelectorAll(".zx_nav_btn").forEach(function(b){
      b.classList.remove("zx_activo");
      if(b.dataset.modulo==="clientes") b.classList.add("zx_activo");
    });
  }

  if(!puedeEntrar()){
    app().innerHTML=`
      <div class="zx_cli_panel">
        <h2>Clientes</h2>
        <div class="zx_text">No tienes permiso para acceder a Clientes.</div>
      </div>
    `;
    return;
  }

  ZX_CLIENTES_CACHE=leerCache().map(prepararCliente);
  pintarShell(filtrarClientes());

  setTimeout(async function(){
    const lista=await cargarClientes();
    pintarShell(lista);
  },20);
};

window.ZX_abrirClientes=window.ZX_clientes;

if(zx() && typeof zx().registrarModulo==="function"){
  zx().registrarModulo("clientes",{
    nombre:"Clientes",
    activo:true,
    version:ZX_VERSION
  });
}

console.log("ZENTRYX clientes.js V"+ZX_VERSION+" cargado");

})();