// ===============================
// ZENTRYX PRO - AJUSTES
// V3124 - PREFERENCIAS DE AVISOS SEMANALES, BORRADOR LOCAL POR EMPRESA.
// V3123 - DATOS FISCALES DE EMPRESA PARA EL PARTE SEMANAL.
// V3122 - INTERFAZ PC/TABLET: AJUSTES PRIORIZA DOS COLUMNAS LEGIBLES, CABECERAS DE TARJETA MÁS CLARAS Y MEJOR SEPARACIÓN VISUAL. IPHONE NO CAMBIA.
// V3121 - PRESUPUESTOS: VALORES DE DOSIER POR EMPRESA
// V3119 - AJUSTES OPERATIVOS Y ESTADOS NO EDITABLES
// ===============================
(function(){
"use strict";

const ZX_VERSION="3124";
const SETTINGS_KEY="zentryx_settings";
const THEME_KEY="zentryx_theme";
const CONFIG_KEY="zentryx_config";
const DOSIER_EMPRESA_CACHE_PREFIX="zentryx_presupuestos_empresa_cache_v1:";

const ZX_CONFIG_LABORAL_ANTERIOR=window.ZX_configLaboral || window.ZX_config_laboral || null;

function app(){return document.getElementById("app")}
function zx(){return window.ZENTRYX || window.ZX || null}
function store(){return window.ZENTRYX_STORE || window.ZX_STORE || null}
function sb(){return window.sb || window.supabaseClient || null}
function sesion(){try{return JSON.parse(localStorage.getItem("zentryx_session")||"{}")}catch(e){return {}}}
function empresaId(){const s=sesion();return String(s.empresa_id||"demo").trim()||"demo"}
function dosierEmpresaCacheKey(){return DOSIER_EMPRESA_CACHE_PREFIX+empresaId()}
function guardarDosierEmpresaCache(x){try{localStorage.setItem(dosierEmpresaCacheKey(),JSON.stringify(x||{}))}catch(e){}}

function limpiar(v){
  return String(v ?? "")
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}

function leer(key,fallback){
  try{
    const raw=localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  }catch(e){
    return fallback;
  }
}

function guardar(key,value){
  try{
    localStorage.setItem(key,JSON.stringify(value));
    return true;
  }catch(e){
    alert("No se pudo guardar.");
    return false;
  }
}

function configBase(){
  return {
    empresa:{
      nombre:"Zentryx PRO",
      sector:"",
      logo:"",
      color:"#2563eb"
    },
    modulos:{
      inicio:true,
      fichaje:true,
      agenda:true,
      clientes:true,
      trabajos:true,
      proyectos:true,
      almacen:true,
      usuarios:true,
      vehiculos:true,
      manual:true,
      horas_extra:true,
      configuracion:true
    },
    app:{
      idioma:"es",
      formato_fecha:"DD/MM/AAAA",
      offline:true,
      sincronizacion_automatica:true,
      barra_inferior:true,
      boton_notas:true
    },
    presupuestos:{dosier:{}}
  };
}

function themeBase(){
  return {
    modo:"light",
    nombre:"Modern Light",
    color:"#2563eb",
    radio:"26px",
    compacto:false,
    alto_contraste:false
  };
}

function settingsBase(){
  return {
    notificaciones:{
      avisos:true,
      horas_extra:true,
      agenda:true,
      vehiculos:true
    },
    seguridad:{
      pin_admin:true,
      confirmar_borrados:true
    },
    funciones:{
      clima:false,
      trafico:false,
      voz:false
    }
  };
}

function unir(base,data){
  const out=JSON.parse(JSON.stringify(base));
  data=data || {};

  Object.keys(data).forEach(function(k){
    if(data[k] && typeof data[k]==="object" && !Array.isArray(data[k]) && out[k] && typeof out[k]==="object" && !Array.isArray(out[k])){
      out[k]=unir(out[k],data[k]);
    }else{
      out[k]=data[k];
    }
  });

  return out;
}

function dosierEmpresaBase(cfg){
  const e=cfg&&cfg.empresa||{};
  return {
    version:1,
    marca_nombre:String(e.nombre||"Zentryx PRO"),
    razon_social:"",
    nif:"",
    domicilio_fiscal:"",
    logo_url:String(e.logo||""),
    telefono:String(e.telefono||""),
    email:String(e.email||""),
    web:String(e.web||""),
    estilo:"comercial",
    color_primario:"#0f766e",
    color_acento:"#14b8a6",
    titulo:"Propuesta de climatización y ACS",
    etiqueta:"Propuesta recomendada",
    foto_portada_url:"",
    introduccion:"Una propuesta preparada a partir de los datos del inmueble, la instalación existente y las necesidades registradas en el proyecto.",
    beneficios:"Confort estable durante todo el año\nSolución adaptada a la instalación existente\nFuncionamiento claro y preparado para mantenimiento",
    texto_empresa:"",
    modo_precios:"capitulos",
    incluye:"Suministro de los elementos incluidos en la oferta\nInstalación y puesta en marcha según las partidas indicadas",
    no_incluye:"Trabajos no descritos expresamente en esta oferta",
    garantia:"Garantías según fabricante y normativa aplicable. Las condiciones concretas se indicarán en la documentación final.",
    forma_pago:"A definir con el cliente",
    plazo:"A concretar según disponibilidad de equipos y planificación de obra",
    validez_dias:30,
    cierre:"Si esta propuesta encaja con lo que necesitas, el siguiente paso es confirmar la opción elegida y programar la instalación.",
    recomendada:true,
    mostrar_inmueble:true,
    mostrar_calculo:false,
    mostrar_equipos:true,
    mostrar_funcionamiento:true,
    mostrar_incluye:true,
    mostrar_no_incluye:true,
    mostrar_garantia:true,
    mostrar_pago:true,
    mostrar_plazo:true,
    mostrar_firma:true,
    mostrar_contacto:true
  };
}
function normalizarDosierEmpresa(cfg,data){return unir(dosierEmpresaBase(cfg),data&&typeof data==="object"&&!Array.isArray(data)?data:{})}
async function cargarPresupuestosEmpresa(){
  let cfg=getConfig();
  if(!sb()||!navigator.onLine)return cfg;
  try{
    const r=await sb().from("config_empresa").select("empresa_id,presupuestos_meta").eq("empresa_id",empresaId()).maybeSingle();
    if(r.error)throw r.error;
    const pm=r.data&&r.data.presupuestos_meta&&typeof r.data.presupuestos_meta==="object"&&!Array.isArray(r.data.presupuestos_meta)?r.data.presupuestos_meta:{};
    cfg.presupuestos=cfg.presupuestos&&typeof cfg.presupuestos==="object"?cfg.presupuestos:{};
    cfg.presupuestos.dosier=normalizarDosierEmpresa(cfg,pm.dosier||{});
    guardar(CONFIG_KEY,cfg);guardarDosierEmpresaCache(cfg.presupuestos.dosier);
  }catch(e){console.warn("Zentryx Ajustes: no se pudo cargar la configuración de presupuestos de empresa",e)}
  return cfg;
}
async function guardarPresupuestosEmpresa(cfg){
  if(!sb()||!navigator.onLine)return {offline:true};
  const d=normalizarDosierEmpresa(cfg,cfg&&cfg.presupuestos&&cfg.presupuestos.dosier||{});
  const pm={version:1,dosier:d},u=sesion(),fila={presupuestos_meta:pm,updated_at:new Date().toISOString(),updated_by:u.usuario||u.id||""};
  try{
    let r=await sb().from("config_empresa").update(fila).eq("empresa_id",empresaId()).select("empresa_id").maybeSingle();
    if(r.error)throw r.error;
    if(!r.data){
      r=await sb().from("config_empresa").upsert([{empresa_id:empresaId(),...fila}],{onConflict:"empresa_id"}).select("empresa_id").single();
      if(r.error)throw r.error;
    }
    guardarDosierEmpresaCache(d);
    return {error:null};
  }catch(e){return {error:e}}
}

function getConfig(){
  let cfg=unir(configBase(),leer(CONFIG_KEY,{}));

  if(store() && typeof store().getEmpresa==="function"){
    const emp=store().getEmpresa() || {};
    cfg.empresa.nombre=emp.nombre || cfg.empresa.nombre;
    cfg.empresa.logo=emp.logo || cfg.empresa.logo;
    cfg.empresa.color=emp.color || cfg.empresa.color;
  }

  // Inicio y Ajustes no pueden quedar desactivados.
  cfg.modulos.inicio=true;
  cfg.modulos.configuracion=true;
  delete cfg.modulos.control_fichajes;
  delete cfg.modulos.solicitudes;
  cfg.presupuestos=cfg.presupuestos&&typeof cfg.presupuestos==="object"?cfg.presupuestos:{};
  cfg.presupuestos.dosier=normalizarDosierEmpresa(cfg,cfg.presupuestos.dosier||{});

  return cfg;
}

function getTheme(){
  if(store() && typeof store().getTheme==="function") return store().getTheme();
  return unir(themeBase(),leer(THEME_KEY,{}));
}

function getSettings(){
  return unir(settingsBase(),leer(SETTINGS_KEY,{}));
}

function setTema(t){
  guardar(THEME_KEY,t);

  if(store() && typeof store().saveTheme==="function"){
    store().saveTheme(t);
    return;
  }

  document.documentElement.style.setProperty("--zx-primary",t.color || "#2563eb");
  document.documentElement.style.setProperty("--zx-radius",t.radio || "26px");
  document.body.classList.toggle("zx_compacto",!!t.compacto);
  document.body.classList.toggle("zx_alto_contraste",!!t.alto_contraste);
  document.documentElement.dataset.zxTheme=String(t.modo||"light")==="dark" ? "dark" : "light";
}

async function guardarTodo(cfg,t,st){
  cfg.modulos=Object.assign({},cfg.modulos || {},{
    inicio:true,
    configuracion:true
  });
  delete cfg.modulos.control_fichajes;
  delete cfg.modulos.solicitudes;

  guardar(CONFIG_KEY,cfg);
  guardar(SETTINGS_KEY,st);
  setTema(t);

  if(store() && typeof store().saveEmpresa==="function"){
    store().saveEmpresa({
      nombre:cfg.empresa.nombre,
      logo:cfg.empresa.logo,
      color:t.color
    });
  }

  if(store() && typeof store().setModulo==="function"){
    Object.keys(cfg.modulos || {}).forEach(function(k){
      store().setModulo(k,!!cfg.modulos[k]);
    });
  }

  let remoto={error:null};
  if(zx() && typeof zx().guardarModulosEmpresa==="function"){
    remoto=await zx().guardarModulosEmpresa(cfg.modulos);
  }else if(zx() && typeof zx().guardarConfig==="function"){
    zx().guardarConfig(cfg);
  }

  const presupuestosRemoto=await guardarPresupuestosEmpresa(cfg);

  if(remoto && remoto.error){
    alert("Los ajustes se han guardado en este dispositivo, pero no se pudieron guardar todavía para la empresa: "+(remoto.error.message || remoto.error));
    return false;
  }
  if(presupuestosRemoto && presupuestosRemoto.error){
    alert("Los ajustes generales se han guardado, pero no se pudo guardar la configuración de presupuestos para la empresa: "+(presupuestosRemoto.error.message || presupuestosRemoto.error));
    return false;
  }

  alert((remoto && (remoto.offline || remoto.degradada)) || (presupuestosRemoto&&presupuestosRemoto.offline)
    ? "Ajustes guardados. La copia de empresa queda pendiente de sincronizar."
    : "Ajustes guardados.");
  return true;
}

function campoTexto(id,label,value,placeholder){
  return `
    <label class="zx_set_label" for="${id}">${limpiar(label)}</label>
    <input id="${id}" value="${limpiar(value || "")}" placeholder="${limpiar(placeholder || label)}">
  `;
}

function campoArea(id,label,value,rows,placeholder){
  return `
    <label class="zx_set_label" for="${id}">${limpiar(label)}</label>
    <textarea id="${id}" rows="${Number(rows)||3}" placeholder="${limpiar(placeholder || label)}">${limpiar(value || "")}</textarea>
  `;
}

function campoColor(id,label,value){
  return `
    <label class="zx_set_label" for="${id}">${limpiar(label)}</label>
    <div class="zx_set_colorrow">
      <input id="${id}" type="color" value="${limpiar(value || "#2563eb")}">
      <input id="${id}_txt" value="${limpiar(value || "#2563eb")}" placeholder="#2563eb">
    </div>
  `;
}

function toggle(id,label,checked,desc){
  return `
    <label class="zx_set_toggle" for="${id}">
      <div>
        <b>${limpiar(label)}</b>
        ${desc ? `<span>${limpiar(desc)}</span>` : ""}
      </div>
      <input id="${id}" type="checkbox" ${checked ? "checked" : ""}>
    </label>
  `;
}

function select(id,label,value,items){
  return `
    <label class="zx_set_label" for="${id}">${limpiar(label)}</label>
    <select id="${id}">
      ${items.map(function(it){
        return `<option value="${limpiar(it[0])}" ${String(value)===String(it[0]) ? "selected" : ""}>${limpiar(it[1])}</option>`;
      }).join("")}
    </select>
  `;
}

function estadoInfo(titulo,estado,detalle){
  return `
    <div class="zx_set_info">
      <div><b>${limpiar(titulo)}</b>${detalle ? `<span>${limpiar(detalle)}</span>` : ""}</div>
      <strong>${limpiar(estado)}</strong>
    </div>
  `;
}

function seccionEmpresa(cfg){
  return `
    <section class="zx_set_card" id="zx_set_empresa">
      <div class="zx_set_card_head">
        <div class="zx_set_icon blue">🏢</div>
        <div><h3>Empresa</h3><p>Nombre, sector, logo y datos generales.</p></div>
      </div>
      <div class="zx_set_grid2">
        <div>${campoTexto("set_empresa_nombre","Nombre empresa",cfg.empresa.nombre)}</div>
        <div>${campoTexto("set_empresa_sector","Sector",cfg.empresa.sector,"Climatización, talleres, SAT...")}</div>
      </div>
      ${campoTexto("set_empresa_logo","URL logo",cfg.empresa.logo,"https://...")}
      <h4 class="zx_set_subtitle">Datos fiscales para informes</h4>
      <div class="zx_set_grid2">
        <div>${campoTexto("set_empresa_razon","Razón social",cfg.presupuestos?.dosier?.razon_social||"")}</div>
        <div>${campoTexto("set_empresa_nif","NIF/CIF",cfg.presupuestos?.dosier?.nif||"")}</div>
      </div>
      ${campoTexto("set_empresa_domicilio","Domicilio fiscal",cfg.presupuestos?.dosier?.domicilio_fiscal||"")}
    </section>
  `;
}

function seccionApariencia(t){
  return `
    <section class="zx_set_card" id="zx_set_apariencia">
      <div class="zx_set_card_head">
        <div class="zx_set_icon purple">🎨</div>
        <div><h3>Apariencia</h3><p>Aspecto visual por usuario o empresa.</p></div>
      </div>
      <div class="zx_set_grid2">
        <div>
          ${select("set_theme_modo","Modo",t.modo,[["light","Claro"],["dark","Oscuro"],["auto","Automático"]])}
        </div>
        <div>
          ${select("set_theme_radio","Esquinas",t.radio,[["18px","Compactas"],["22px","Medias"],["26px","Redondeadas"],["32px","Muy redondeadas"]])}
        </div>
      </div>
      ${campoColor("set_theme_color","Color principal",t.color)}
      ${toggle("set_theme_compacto","Modo compacto",!!t.compacto,"Muestra más información por pantalla.")}
      ${toggle("set_theme_contraste","Alto contraste",!!t.alto_contraste,"Mejora lectura en exterior.")}
    </section>
  `;
}

function seccionModulos(cfg){
  const nombres={
    fichaje:"Fichaje",
    agenda:"Agenda",
    clientes:"Clientes",
    trabajos:"Trabajos",
    proyectos:"Proyectos",
    almacen:"Almacén",
    usuarios:"Usuarios",
    vehiculos:"Vehículos",
    horas_extra:"Horas",
    manual:"Manual"
  };

  return `
    <section class="zx_set_card" id="zx_set_modulos">
      <div class="zx_set_card_head">
        <div class="zx_set_icon green">🧩</div>
        <div><h3>Módulos de empresa</h3><p>Decide qué zonas utiliza la empresa. Inicio y Ajustes permanecen disponibles.</p></div>
      </div>
      <div class="zx_set_modgrid">
        ${Object.keys(nombres).map(function(k){
          return toggle("set_mod_"+k,nombres[k],cfg.modulos[k]!==false,"");
        }).join("")}
      </div>
    </section>
  `;
}

function seccionPresupuestos(cfg){
  const d=normalizarDosierEmpresa(cfg,cfg.presupuestos&&cfg.presupuestos.dosier||{});
  return `
    <section class="zx_set_card zx_set_budget_card" id="zx_set_presupuestos">
      <div class="zx_set_card_head">
        <div class="zx_set_icon cyan">💼</div>
        <div><h3>Presupuestos</h3><p>Valores de empresa usados como base para los dosieres comerciales.</p></div>
      </div>
      <div class="zx_set_info"><div><b>Base común para nuevas ofertas</b><span>Cada presupuesto en borrador puede cambiar estos valores sin afectar a los demás.</span></div><strong>Empresa</strong></div>
      <h4 class="zx_set_subtitle">Identidad comercial</h4>
      <div class="zx_set_grid2">
        <div>${campoTexto("set_dos_marca","Nombre mostrado",d.marca_nombre,"Nombre comercial")}</div>
        <div>${campoTexto("set_dos_logo","URL del logo",d.logo_url,"https://...")}</div>
        <div>${campoTexto("set_dos_telefono","Teléfono",d.telefono,"Teléfono comercial")}</div>
        <div>${campoTexto("set_dos_email","Email",d.email,"correo@empresa.es")}</div>
      </div>
      ${campoTexto("set_dos_web","Web",d.web,"www.empresa.es")}
      <div class="zx_set_grid2">
        <div>${select("set_dos_estilo","Estilo por defecto",d.estilo,[["comercial","Comercial visual"],["profesional","Profesional"],["tecnico","Técnico"]])}</div>
        <div>${select("set_dos_precios","Precios por defecto",d.modo_precios,[["total","Solo total"],["capitulos","Por capítulos"],["detallado","Partidas detalladas"]])}</div>
      </div>
      <div class="zx_set_grid2">
        <div>${campoColor("set_dos_primario","Color principal",d.color_primario)}</div>
        <div>${campoColor("set_dos_acento","Color de apoyo",d.color_acento)}</div>
      </div>
      ${campoTexto("set_dos_portada","Imagen de portada · URL",d.foto_portada_url,"https://...")}
      <h4 class="zx_set_subtitle">Texto comercial</h4>
      ${campoTexto("set_dos_titulo","Título por defecto",d.titulo)}
      ${campoTexto("set_dos_etiqueta","Etiqueta destacada",d.etiqueta)}
      ${campoArea("set_dos_intro","Texto inicial",d.introduccion,4)}
      ${campoArea("set_dos_beneficios","Beneficios · uno por línea",d.beneficios,5)}
      ${campoArea("set_dos_empresa_txt","Texto sobre la empresa · opcional",d.texto_empresa,3)}
      <h4 class="zx_set_subtitle">Apartados visibles</h4>
      <div class="zx_set_checks2">
        ${toggle("set_dos_recomendada","Destacar como recomendada",d.recomendada!==false,"")}
        ${toggle("set_dos_inmueble","Mostrar inmueble",d.mostrar_inmueble!==false,"")}
        ${toggle("set_dos_calculo","Mostrar cálculo",d.mostrar_calculo===true,"")}
        ${toggle("set_dos_equipos","Mostrar equipos",d.mostrar_equipos!==false,"")}
        ${toggle("set_dos_func","Mostrar funcionamiento",d.mostrar_funcionamiento!==false,"")}
        ${toggle("set_dos_incluye","Mostrar qué incluye",d.mostrar_incluye!==false,"")}
        ${toggle("set_dos_noincluye","Mostrar qué no incluye",d.mostrar_no_incluye!==false,"")}
        ${toggle("set_dos_garantia","Mostrar garantías",d.mostrar_garantia!==false,"")}
        ${toggle("set_dos_pago","Mostrar forma de pago",d.mostrar_pago!==false,"")}
        ${toggle("set_dos_plazo","Mostrar plazo",d.mostrar_plazo!==false,"")}
        ${toggle("set_dos_firma","Mostrar zona de aceptación",d.mostrar_firma!==false,"")}
        ${toggle("set_dos_contacto","Mostrar contacto al final",d.mostrar_contacto!==false,"")}
      </div>
      <h4 class="zx_set_subtitle">Condiciones por defecto</h4>
      ${campoArea("set_dos_incluye_txt","Qué incluye",d.incluye,4)}
      ${campoArea("set_dos_noincluye_txt","Qué no incluye",d.no_incluye,3)}
      ${campoArea("set_dos_garantia_txt","Garantías",d.garantia,3)}
      <div class="zx_set_grid2">
        <div>${campoArea("set_dos_pago_txt","Forma de pago",d.forma_pago,3)}</div>
        <div>${campoArea("set_dos_plazo_txt","Plazo estimado",d.plazo,3)}</div>
      </div>
      <label class="zx_set_label" for="set_dos_validez">Validez de la oferta · días</label>
      <input id="set_dos_validez" type="number" min="1" step="1" inputmode="numeric" value="${limpiar(d.validez_dias)}">
      ${campoArea("set_dos_cierre","Cierre comercial",d.cierre,4)}
    </section>
  `;
}

function seccionLaboral(){
  return `
    <section class="zx_set_card" id="zx_set_laboral">
      <div class="zx_set_card_head">
        <div class="zx_set_icon orange">🕒</div>
        <div><h3>Laboral</h3><p>Jornada, festivos, vacaciones y horas extra.</p></div>
      </div>
      <div class="zx_set_actions">
        <button class="blue" id="set_abrir_laboral">Abrir configuración laboral</button>
        <button class="purple" id="set_abrir_horas">Horas extra</button>
      </div>
    </section>
  `;
}


function preferenciasAvisosBase(){
  return {version:1,habilitado:false,avisar_comida:true,inicio_comida:"14:00",fin_comida:"15:00",avisar_normales:true,informe_normales:"17:05",avisar_extras:true,informe_extras:"17:05",margen_min:0};
}
function validarPreferenciasAvisos(v){
  const hora=x=>typeof x==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x);
  if(!v||!["habilitado","avisar_comida","avisar_normales","avisar_extras"].every(k=>typeof v[k]==="boolean")||
    !["inicio_comida","fin_comida","informe_normales","informe_extras"].every(k=>hora(v[k]))||
    (v.avisar_comida&&v.inicio_comida>=v.fin_comida)||
    !Number.isInteger(v.margen_min)||v.margen_min<0||v.margen_min>60)throw Error("Comprueba las horas y el margen de aviso (0 a 60 min).");
  return {version:1,habilitado:false,avisar_comida:v.avisar_comida,inicio_comida:v.inicio_comida,fin_comida:v.fin_comida,avisar_normales:v.avisar_normales,informe_normales:v.informe_normales,avisar_extras:v.avisar_extras,informe_extras:v.informe_extras,margen_min:v.margen_min};
}
function clavePreferenciasAvisos(){
  const u=sesion();
  if(!u.id||!u.empresa_id)throw Error("Necesitas una sesión válida.");
  return "zentryx_avisos_borrador_v1:"+encodeURIComponent(String(u.empresa_id));
}
function leerPreferenciasAvisos(){
  try{return validarPreferenciasAvisos(unir(preferenciasAvisosBase(),JSON.parse(localStorage.getItem(clavePreferenciasAvisos())||"{}")));}catch(_){return preferenciasAvisosBase();}
}
function guardarPreferenciasAvisos(v){
  const p=validarPreferenciasAvisos(v);
  localStorage.setItem(clavePreferenciasAvisos(),JSON.stringify(p));
  return p;
}
function seccionAvisos(){
  const p=leerPreferenciasAvisos();
  const campo=(id,label,v)=>'<label class="zx_set_label" for="'+id+'">'+label+'</label><input id="'+id+'" type="time" value="'+limpiar(v)+'">';
  return '<section class="zx_set_card" id="zx_set_avisos"><div class="zx_set_card_head"><div class="zx_set_icon cyan">🔔</div><div><h3>Avisos de fichaje e informes</h3><p>Horarios de referencia de la empresa.</p></div></div>'+
    estadoInfo("Notificaciones al iPhone","Pendiente","Configuración de prueba. Los avisos no se activan al guardar.")+
    estadoInfo("Entrada y salida","Horario personal","Se utilizan las horas de cada trabajador, sin duplicarlas aquí.")+
    '<details id="set_avisos_detalle"><summary style="cursor:pointer;font-weight:800;padding:12px 0;list-style:none">Configurar horarios <span data-zx-av-flecha style="color:#2563eb">↓</span></summary>'+
    toggle("set_av_comida","Avisar de la comida",p.avisar_comida,"")+
    '<div class="zx_set_grid2"><div>'+campo("set_av_inicio","Inicio de comida",p.inicio_comida)+'</div><div>'+campo("set_av_fin","Fin de comida",p.fin_comida)+'</div></div>'+
    toggle("set_av_extras","Informe de horas extra · jueves",p.avisar_extras,"Después de cerrar la jornada.")+
    campo("set_av_hora_extras","Hora del aviso",p.informe_extras)+
    toggle("set_av_normales","Parte ordinario · viernes",p.avisar_normales,"Después de cerrar la jornada.")+
    campo("set_av_hora_normales","Hora del aviso",p.informe_normales)+
    '<label class="zx_set_label" for="set_av_margen">Margen de fichaje · min</label><input id="set_av_margen" type="number" min="0" max="60" step="1" value="'+p.margen_min+'">'+
    '<button type="button" class="zx_set_save" id="set_av_guardar" style="margin-top:12px">Guardar horarios de prueba</button><p id="set_av_estado" role="status" style="font-size:13px;color:#475569">Se guardan solo en este dispositivo.</p></details></section>';
}
function conectarAvisos(){
  const d=document.getElementById("set_avisos_detalle");
  if(d){d.ontoggle=()=>{const f=d.querySelector("[data-zx-av-flecha]");if(f){f.textContent=d.open?"↑":"↓";f.style.color=d.open?"#16a34a":"#2563eb";}};}
  const b=document.getElementById("set_av_guardar");
  if(!b)return;
  b.onclick=()=>{
    const el=id=>document.getElementById("set_av_"+id),estado=el("estado");
    try{
      const m=el("margen").value;
      if(!/^\d+$/.test(m))throw Error("Indica el margen en minutos.");
      guardarPreferenciasAvisos({habilitado:false,avisar_comida:el("comida").checked,inicio_comida:el("inicio").value,fin_comida:el("fin").value,avisar_normales:el("normales").checked,informe_normales:el("hora_normales").value,avisar_extras:el("extras").checked,informe_extras:el("hora_extras").value,margen_min:Number(m)});
      estado.textContent="Horarios guardados en este dispositivo. Avisos todavía desactivados.";
    }catch(e){estado.textContent=e.message||"No se pudo guardar.";}
  };
}

function seccionApp(){
  return `
    <section class="zx_set_card" id="zx_set_app">
      <div class="zx_set_card_head">
        <div class="zx_set_icon cyan">📱</div>
        <div><h3>Aplicación</h3><p>Estado de funciones que no tienen un ajuste general operativo.</p></div>
      </div>
      ${estadoInfo("Idioma","Español","No existe todavía un selector general de idioma operativo.")}
      ${estadoInfo("Formato de fecha","DD/MM/AAAA","La interfaz actual usa el formato español; no hay un selector general operativo.")}
      ${estadoInfo("Trabajo sin conexión","Activo","La cola local y la caché se utilizan automáticamente cuando falta conexión.")}
      ${estadoInfo("Sincronización","Automática","Los cambios pendientes se reintentan al recuperar conexión y de forma periódica.")}
      ${estadoInfo("Barra inferior","Gestionada por la interfaz","No existe un interruptor general conectado a su comportamiento.")}
      ${estadoInfo("Avisos configurables","No disponible","Agenda y Vehículos no tienen todavía preferencias de aviso configurables aquí.")}
    </section>
  `;
}

function seccionFuturo(){
  return `
    <section class="zx_set_card" id="zx_set_servicios">
      <div class="zx_set_card_head">
        <div class="zx_set_icon amber">✨</div>
        <div><h3>Servicios</h3><p>Funciones que todavía no están disponibles como ajustes operativos.</p></div>
      </div>
      ${estadoInfo("Clima por obra","No disponible","No se muestra como interruptor hasta que exista una función real conectada.")}
      ${estadoInfo("Tráfico y rutas","No disponible","No se muestra como interruptor hasta que exista una función real conectada.")}
      ${estadoInfo("Modo voz","No disponible","No se muestra como interruptor hasta que exista una función real conectada.")}
    </section>
  `;
}

function seccionSeguridad(){
  return `
    <section class="zx_set_card" id="zx_set_seguridad">
      <div class="zx_set_card_head">
        <div class="zx_set_icon red">🔒</div>
        <div><h3>Seguridad</h3><p>Protecciones aplicadas por las operaciones sensibles.</p></div>
      </div>
      ${estadoInfo("PIN administrador","Obligatorio donde corresponde","No se ofrece un interruptor porque las acciones protegidas exigen validación.")}
      ${estadoInfo("Confirmación de borrados","Obligatoria donde corresponde","No se ofrece un interruptor si el flujo de borrado no admite desactivarla.")}
    </section>
  `;
}
function leerPantalla(){
  const cfg=getConfig();
  const t=getTheme();
  const st=getSettings();

  cfg.empresa.nombre=document.getElementById("set_empresa_nombre").value.trim() || "Zentryx PRO";
  cfg.empresa.sector=document.getElementById("set_empresa_sector").value.trim();
  cfg.empresa.logo=document.getElementById("set_empresa_logo").value.trim();

  const d=cfg.presupuestos&&cfg.presupuestos.dosier?cfg.presupuestos.dosier:{};
  d.version=1;
  d.razon_social=document.getElementById("set_empresa_razon").value.trim();
  d.nif=document.getElementById("set_empresa_nif").value.trim().toUpperCase();
  d.domicilio_fiscal=document.getElementById("set_empresa_domicilio").value.trim();
  d.marca_nombre=document.getElementById("set_dos_marca").value.trim()||cfg.empresa.nombre;
  d.logo_url=document.getElementById("set_dos_logo").value.trim();
  d.telefono=document.getElementById("set_dos_telefono").value.trim();
  d.email=document.getElementById("set_dos_email").value.trim();
  d.web=document.getElementById("set_dos_web").value.trim();
  d.estilo=document.getElementById("set_dos_estilo").value;
  d.modo_precios=document.getElementById("set_dos_precios").value;
  d.color_primario=document.getElementById("set_dos_primario_txt").value.trim()||document.getElementById("set_dos_primario").value;
  d.color_acento=document.getElementById("set_dos_acento_txt").value.trim()||document.getElementById("set_dos_acento").value;
  d.foto_portada_url=document.getElementById("set_dos_portada").value.trim();
  d.titulo=document.getElementById("set_dos_titulo").value.trim();
  d.etiqueta=document.getElementById("set_dos_etiqueta").value.trim();
  d.introduccion=document.getElementById("set_dos_intro").value.trim();
  d.beneficios=document.getElementById("set_dos_beneficios").value.trim();
  d.texto_empresa=document.getElementById("set_dos_empresa_txt").value.trim();
  d.recomendada=document.getElementById("set_dos_recomendada").checked;
  d.mostrar_inmueble=document.getElementById("set_dos_inmueble").checked;
  d.mostrar_calculo=document.getElementById("set_dos_calculo").checked;
  d.mostrar_equipos=document.getElementById("set_dos_equipos").checked;
  d.mostrar_funcionamiento=document.getElementById("set_dos_func").checked;
  d.mostrar_incluye=document.getElementById("set_dos_incluye").checked;
  d.mostrar_no_incluye=document.getElementById("set_dos_noincluye").checked;
  d.mostrar_garantia=document.getElementById("set_dos_garantia").checked;
  d.mostrar_pago=document.getElementById("set_dos_pago").checked;
  d.mostrar_plazo=document.getElementById("set_dos_plazo").checked;
  d.mostrar_firma=document.getElementById("set_dos_firma").checked;
  d.mostrar_contacto=document.getElementById("set_dos_contacto").checked;
  d.incluye=document.getElementById("set_dos_incluye_txt").value.trim();
  d.no_incluye=document.getElementById("set_dos_noincluye_txt").value.trim();
  d.garantia=document.getElementById("set_dos_garantia_txt").value.trim();
  d.forma_pago=document.getElementById("set_dos_pago_txt").value.trim();
  d.plazo=document.getElementById("set_dos_plazo_txt").value.trim();
  d.validez_dias=Math.max(1,Math.round(Number(document.getElementById("set_dos_validez").value)||30));
  d.cierre=document.getElementById("set_dos_cierre").value.trim();
  cfg.presupuestos={dosier:d};

  t.modo=document.getElementById("set_theme_modo").value;
  t.radio=document.getElementById("set_theme_radio").value;
  t.color=document.getElementById("set_theme_color_txt").value.trim() || document.getElementById("set_theme_color").value || "#2563eb";
  t.compacto=document.getElementById("set_theme_compacto").checked;
  t.alto_contraste=document.getElementById("set_theme_contraste").checked;

  Object.keys(cfg.modulos).forEach(function(k){
    const el=document.getElementById("set_mod_"+k);
    if(el) cfg.modulos[k]=el.checked;
  });

  return {cfg:cfg,t:t,st:st};
}

function pintar(){
  const cfg=getConfig();
  const t=getTheme();
  const st=getSettings();

  app().innerHTML=`
    <div class="zx_set_shell">
      <section class="zx_set_hero">
        <div>
          <h2>Ajustes</h2>
          <p>Empresa, módulos, apariencia, seguridad y estado de servicios.</p>
        </div>
        <div class="zx_set_hero_actions">
          <button class="zx_set_back" id="set_volver_top">← Volver</button>
          <button id="set_guardar_top">Guardar</button>
        </div>
      </section>

      <section class="zx_set_nav">
        <button data-go="zx_set_empresa">🏢 Empresa</button>
        <button data-go="zx_set_apariencia">🎨 Apariencia</button>
        <button data-go="zx_set_modulos">🧩 Módulos</button>
        <button data-go="zx_set_presupuestos">💼 Presupuestos</button>
        <button data-go="zx_set_laboral">🕒 Laboral</button>
        <button data-go="zx_set_avisos">🔔 Avisos</button>
        <button data-go="zx_set_app">📱 App</button>
        <button data-go="zx_set_servicios">✨ Servicios</button>
        <button data-go="zx_set_seguridad">🔒 Seguridad</button>
      </section>

      ${seccionEmpresa(cfg)}
      ${seccionApariencia(t)}
      ${seccionModulos(cfg)}
      ${seccionPresupuestos(cfg)}
      ${seccionLaboral()}
      ${seccionAvisos()}
      ${seccionApp()}
      ${seccionFuturo()}
      ${seccionSeguridad()}

      <section class="zx_set_card">
        <button class="zx_set_save" id="set_guardar_bottom">Guardar ajustes</button>
      </section>
    </div>
  `;

  conectar();
  conectarAvisos();
}

function conectar(){
  document.querySelectorAll("[data-go]").forEach(function(b){
    b.onclick=function(){
      const el=document.getElementById(b.dataset.go);
      if(el) el.scrollIntoView({behavior:"smooth",block:"start"});
    };
  });

  const color=document.getElementById("set_theme_color");
  const colorTxt=document.getElementById("set_theme_color_txt");

  if(color && colorTxt){
    color.oninput=function(){colorTxt.value=color.value;setTema(Object.assign(getTheme(),{color:color.value}))};
    colorTxt.onchange=function(){color.value=colorTxt.value || "#2563eb";setTema(Object.assign(getTheme(),{color:color.value}))};
  }
  [["set_dos_primario","#0f766e"],["set_dos_acento","#14b8a6"]].forEach(function(par){
    const c=document.getElementById(par[0]),t=document.getElementById(par[0]+"_txt");
    if(c&&t){c.oninput=function(){t.value=c.value};t.onchange=function(){if(/^#[0-9a-fA-F]{6}$/.test(t.value.trim()))c.value=t.value.trim();else t.value=c.value||par[1]}}
  });

  ["set_theme_modo","set_theme_compacto","set_theme_contraste","set_theme_radio"].forEach(function(id){
    const el=document.getElementById(id);
    if(el){
      el.onchange=function(){
        const vals=leerPantalla();
        setTema(vals.t);
      };
    }
  });

  async function guardarClick(){
    const vals=leerPantalla();
    const ok=await guardarTodo(vals.cfg,vals.t,vals.st);
    if(ok!==false) pintar();
  }

  document.getElementById("set_guardar_top").onclick=guardarClick;
  document.getElementById("set_guardar_bottom").onclick=guardarClick;
  const volver=document.getElementById("set_volver_top");
  if(volver) volver.onclick=function(){if(typeof window.ZX_inicio==="function") window.ZX_inicio()};

  const laboral=document.getElementById("set_abrir_laboral");
  if(laboral){
    laboral.onclick=function(){
      if(typeof ZX_CONFIG_LABORAL_ANTERIOR==="function"){
        ZX_CONFIG_LABORAL_ANTERIOR();
      }else{
        alert("Configuración laboral no está cargada.");
      }
    };
  }

  const horas=document.getElementById("set_abrir_horas");
  if(horas){
    horas.onclick=function(){
      if(window.ZX_abrirHorasExtra) window.ZX_abrirHorasExtra();
      else alert("Horas extra no está cargado.");
    };
  }
}

function instalarCSS(){
  const old=document.getElementById("zx_configuracion_css_v3121");
  if(old) old.remove();

  const s=document.createElement("style");
  s.id="zx_configuracion_css_v3121";
  s.innerHTML=`
    .zx_set_shell{display:grid;grid-template-columns:1fr;gap:14px;padding-bottom:calc(env(safe-area-inset-bottom) + 118px)}
    .zx_set_hero,.zx_set_card,.zx_set_nav{background:white;border:1px solid #dbe3ef;border-radius:26px;padding:18px;box-shadow:0 12px 28px rgba(15,23,42,.06);overflow:hidden}
    .zx_set_hero{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:start;background:linear-gradient(135deg,#ffffff,#f8fbff)}
    .zx_set_hero h2{margin:0;color:#071330;font-size:30px;line-height:1.05;font-weight:950;letter-spacing:-.5px}
    .zx_set_hero p{margin:8px 0 0;color:#64748b;font-size:15px;font-weight:850;line-height:1.35}
    .zx_set_hero_actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
    .zx_set_hero button,.zx_set_save{border:0;border-radius:18px;background:#16a34a;color:white;padding:14px 16px;font-size:16px;font-weight:950;white-space:nowrap}
    .zx_set_hero button.zx_set_back{background:#e2e8f0;color:#0f172a}
    .zx_set_save{width:100%;min-height:58px}
    .zx_set_nav{display:flex;gap:8px;overflow-x:auto;padding:12px}
    .zx_set_nav button{border:0;border-radius:999px;background:#f1f5f9;color:#334155;padding:10px 13px;font-size:13px;font-weight:950;white-space:nowrap}
    .zx_set_card_head{display:grid;grid-template-columns:52px minmax(0,1fr);gap:12px;align-items:center;margin-bottom:14px}
    .zx_set_icon{width:52px;height:52px;border-radius:18px;display:flex;align-items:center;justify-content:center;font-size:25px;box-shadow:0 8px 18px rgba(15,23,42,.06)}
    .zx_set_icon.blue{background:#dbeafe}.zx_set_icon.purple{background:#f3e8ff}.zx_set_icon.green{background:#dcfce7}.zx_set_icon.orange{background:#ffedd5}.zx_set_icon.cyan{background:#cffafe}.zx_set_icon.amber{background:#fef3c7}.zx_set_icon.red{background:#fee2e2}
    .zx_set_card h3{margin:0;color:#071330;font-size:23px;line-height:1.12;font-weight:950;letter-spacing:-.25px}
    .zx_set_card p{margin:5px 0 0;color:#64748b;font-size:14px;line-height:1.35;font-weight:850}
    .zx_set_label{display:block;margin:12px 0 6px;color:#475569;font-size:14px;font-weight:950}
    .zx_set_card input,.zx_set_card select,.zx_set_card textarea{width:100%;border:1px solid #dbe3ef;border-radius:16px;padding:13px;font-size:16px;font-weight:800;color:#071330;background:#f8fafc}.zx_set_card textarea{resize:vertical;min-height:84px;line-height:1.4}
    .zx_set_grid2{display:grid;grid-template-columns:1fr;gap:10px}
    .zx_set_colorrow{display:grid;grid-template-columns:74px 1fr;gap:10px;align-items:center}
    .zx_set_colorrow input[type=color]{height:50px;padding:5px}
    .zx_set_toggle{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:center;background:#f8fafc;border:1px solid #dbe3ef;border-radius:18px;padding:14px;margin-top:10px}
    .zx_set_toggle b{display:block;color:#071330;font-size:15px;line-height:1.2;font-weight:950}
    .zx_set_toggle span{display:block;color:#64748b;font-size:13px;line-height:1.3;font-weight:800;margin-top:4px}
    .zx_set_toggle input{width:28px;height:28px;margin:0;accent-color:var(--zx-primary)}
    .zx_set_info{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;background:#f8fafc;border:1px solid #dbe3ef;border-radius:18px;padding:14px;margin-top:10px}
    .zx_set_info b{display:block;color:#071330;font-size:15px;line-height:1.2;font-weight:950}
    .zx_set_info span{display:block;color:#64748b;font-size:13px;line-height:1.3;font-weight:800;margin-top:4px}
    .zx_set_info strong{color:#334155;font-size:13px;font-weight:950;text-align:right;max-width:150px}
    .zx_set_modgrid{display:grid;grid-template-columns:1fr;gap:0}
    .zx_set_actions{display:grid;grid-template-columns:1fr;gap:10px}
    .zx_set_actions button{border:0;border-radius:18px;padding:15px;color:white;font-size:16px;font-weight:950}
    .zx_set_actions .blue{background:var(--zx-primary);color:var(--zx-primary-contrast)}.zx_set_actions .purple{background:#7c3aed}
    .zx_set_subtitle{margin:18px 0 4px;color:#071330;font-size:16px;font-weight:950}
    .zx_set_checks2{display:grid;grid-template-columns:1fr;gap:0}
    body.zx_compacto .zx_set_hero,body.zx_compacto .zx_set_card{padding:14px;border-radius:20px}
    body.zx_alto_contraste .zx_set_card,body.zx_alto_contraste .zx_set_hero{border-color:#0f172a}
    @media(max-width:390px){.zx_set_hero{grid-template-columns:1fr}.zx_set_hero_actions{justify-content:stretch}.zx_set_hero_actions button{flex:1}.zx_set_hero h2{font-size:27px}.zx_set_card_head{grid-template-columns:46px 1fr}.zx_set_icon{width:46px;height:46px;border-radius:16px}.zx_set_info{grid-template-columns:1fr}.zx_set_info strong{text-align:left;max-width:none}}
    @media(min-width:700px){.zx_set_shell{padding-bottom:32px;grid-template-columns:1fr 1fr}.zx_set_hero,.zx_set_nav{grid-column:1/-1}.zx_set_grid2{grid-template-columns:repeat(2,minmax(0,1fr))}.zx_set_modgrid{grid-template-columns:1fr 1fr;gap:10px}.zx_set_actions{grid-template-columns:repeat(2,minmax(0,1fr))}.zx_set_budget_card{grid-column:1/-1}.zx_set_checks2{grid-template-columns:1fr 1fr;gap:10px}}
    @media(min-width:1100px){.zx_set_shell{grid-template-columns:repeat(3,minmax(0,1fr))}.zx_set_hero,.zx_set_nav{grid-column:1/-1}.zx_set_card{padding:22px}.zx_set_hero{padding:22px}.zx_set_modgrid{grid-template-columns:1fr}}
  `;
  document.head.appendChild(s);
}


function instalarCSSDesktopV3122(){
  if(document.getElementById("zx_configuracion_desktop_v3122")) return;
  const s=document.createElement("style");
  s.id="zx_configuracion_desktop_v3122";
  s.textContent=`
    @media(min-width:700px){
      .zx_set_shell{width:100%;max-width:1480px;margin:0 auto;gap:18px}
      .zx_set_hero,.zx_set_card,.zx_set_nav{border-color:#cbd5e1;box-shadow:0 9px 24px rgba(15,23,42,.055)}
      .zx_set_hero{padding:22px 24px;border-top:4px solid var(--zx-primary);background:linear-gradient(135deg,#fff,#f8fbff)}
      .zx_set_nav{padding:11px 14px;background:#f8fafc}
      .zx_set_nav button{border:1px solid #e2e8f0;background:#fff}
      .zx_set_card{padding:20px 22px;background:#fff}
      .zx_set_card_head{padding-bottom:13px;margin-bottom:15px;border-bottom:1px solid #e2e8f0}
      .zx_set_card h3{font-size:21px}
      .zx_set_card p{font-size:13.5px;color:#475569}
      .zx_set_toggle,.zx_set_info{background:#f8fafc;border-color:#dbe3ef}
      .zx_set_label{color:#334155}
      .zx_set_save{max-width:520px;justify-self:start}
    }
    @media(min-width:1100px){
      .zx_set_shell{grid-template-columns:repeat(2,minmax(0,1fr))!important}
      .zx_set_hero,.zx_set_nav,.zx_set_budget_card{grid-column:1/-1!important}
      .zx_set_modgrid{grid-template-columns:1fr 1fr;gap:10px}
    }
  `;
  document.head.appendChild(s);
}

window.ZX_configuracion=async function(){
  instalarCSS();
  instalarCSSDesktopV3122();

  if(zx() && typeof zx().marcarModuloActivo==="function"){
    zx().marcarModuloActivo("configuracion");
  }else{
    document.querySelectorAll(".zx_nav_btn").forEach(function(b){
      b.classList.remove("zx_activo");
      if(b.dataset.modulo==="configuracion") b.classList.add("zx_activo");
    });
  }

  await cargarPresupuestosEmpresa();
  pintar();
};

window.ZENTRYX_UI_configuracion=window.ZX_configuracion;

window.ZX_configLaboral=function(){
  window.ZX_configuracion();
};

window.ZX_config_laboral=function(){
  window.ZX_configuracion();
};

if(zx() && typeof zx().registrarModulo==="function"){
  zx().registrarModulo("configuracion",{
    nombre:"Ajustes",
    activo:true,
    version:ZX_VERSION
  });
}

console.log("ZENTRYX configuracion.js V"+ZX_VERSION+" cargado");

})();
