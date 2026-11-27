// ZENTRYX PRO - INTERFAZ ARCHIVO DE INFORMES V1001
(function(){
"use strict";
function el(tag,txt){const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;}
function fecha(v){const p=String(v).split("-");return p.length===3?p[2]+"/"+p[1]+"/"+p[0]:String(v);}
function fechaEnvio(v){return new Date(v).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"});}
function boton(txt,principal=false){
  const n=el("button",txt);n.type="button";n.style.cssText="min-height:44px;padding:8px 14px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;font-weight:700;cursor:pointer;background:"+(principal?"#2563eb":"#fff")+";color:"+(principal?"#fff":"#1d4ed8");return n;
}
let cerrarActual=null;
function abrir(tipo){
  const api=window.ZX_ARCHIVO_INFORMES;
  if(!api||!Object.hasOwn(api.tipos,tipo))return;
  if(cerrarActual)cerrarActual();
  const anterior=document.activeElement,overflow=document.body.style.overflow;
  const capa=el("section");capa.id="zx_archivo_informes";capa.setAttribute("role","dialog");capa.setAttribute("aria-modal","true");capa.setAttribute("aria-label","Archivo de "+api.tipos[tipo]);
  capa.style.cssText="position:fixed;inset:0;z-index:30000;background:#f1f5f9;color:#0f172a;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);font-family:system-ui,-apple-system,sans-serif";
  const cab=el("div");cab.style.cssText="background:#fff;border-bottom:1px solid #cbd5e1;padding:12px;display:flex;gap:12px;align-items:center";
  const volver=boton("‹ Volver");cab.append(volver,el("strong",api.tipos[tipo]));capa.append(cab);
  const contenido=el("div");contenido.style.cssText="flex:1;min-height:0;overflow:auto;padding:12px";
  const centro=el("div");centro.style.cssText="max-width:760px;margin:auto";contenido.append(centro);capa.append(contenido);
  const titulo=el("h2","Informes enviados");titulo.style.cssText="font-size:23px;margin:6px 0 12px";centro.append(titulo);
  if(api.esPrueba()){const aviso=el("p","PRUEBA · documentos ficticios, ningún envío real.");aviso.style.cssText="background:#dbeafe;color:#1e40af;border-radius:8px;padding:9px;font-size:13px;font-weight:700";centro.append(aviso);}
  const form=el("form");form.style.cssText="background:#fff;padding:12px;border:1px solid #d5deeb;border-radius:12px";
  form.append(el("strong","Buscar por fechas del informe"));
  const campos=el("div");campos.style.cssText="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0";
  function campo(t){const label=el("label",t);label.style.cssText="font-size:13px;color:#475569;min-width:0";const input=el("input");input.type="date";input.style.cssText="display:block;width:100%;min-width:0;box-sizing:border-box;min-height:44px;padding:5px;border:1px solid #cbd5e1;border-radius:8px;font-size:16px;background:white;color:#0f172a";label.append(input);campos.append(label);return input;}
  const desde=campo("Desde"),hasta=campo("Hasta");form.append(campos);
  const acciones=el("div");acciones.style.cssText="display:flex;gap:8px";
  const buscar=boton("Buscar",true),limpiar=boton("Todas las fechas");buscar.type="submit";buscar.style.flex="1";acciones.append(buscar,limpiar);form.append(acciones);centro.append(form);
  const lista=el("div");lista.style.marginTop="12px";centro.append(lista);
  const urls=new Set();let peticion=0,activo=true;
  function liberar(){for(const url of urls)URL.revokeObjectURL(url);urls.clear();}
  function cerrar(){activo=false;peticion++;liberar();capa.remove();document.body.style.overflow=overflow;cerrarActual=null;if(anterior?.isConnected){try{anterior.focus({preventScroll:true});}catch(_){}}}
  cerrarActual=cerrar;volver.onclick=cerrar;
  capa.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();cerrar();}});
  document.body.append(capa);document.body.style.overflow="hidden";
  async function cargar(){
    const n=++peticion;liberar();lista.replaceChildren(el("p","Consultando informes..."));buscar.disabled=true;
    try{
      const filas=await api.listar(tipo,desde.value,hasta.value);
      if(!activo||n!==peticion)return;
      lista.replaceChildren();
      const cuenta=el("p",filas.length+" informe"+(filas.length===1?"":"s"));cuenta.style.cssText="font-size:14px;color:#475569";lista.append(cuenta);
      if(!filas.length){lista.append(el("p","No hay informes en esas fechas."));return;}
      filas.forEach(r=>{
        const tarjeta=el("article");tarjeta.style.cssText="background:#fff;border:1px solid #d5deeb;border-radius:12px;padding:12px;margin-bottom:8px";
        const periodo=el("strong",fecha(r.desde)+" – "+fecha(r.hasta));periodo.style.fontSize="17px";
        const enviado=el("div",(api.esPrueba()?"Envío simulado: ":"Enviado: ")+fechaEnvio(r.enviado_en));enviado.style.cssText="font-size:13px;color:#475569;margin:5px 0";
        const b=boton("Ver / imprimir PDF",true);b.style.width="100%";
        const estado=el("div");estado.setAttribute("role","status");estado.style.cssText="font-size:13px;color:#475569;margin-top:5px";
        tarjeta.append(periodo,enviado,b,estado);lista.append(tarjeta);
        b.onclick=async()=>{
          b.disabled=true;estado.textContent="Recuperando PDF original...";
          try{
            const pdf=await api.obtener(r);
            if(!activo||n!==peticion||!b.isConnected)return;
            const url=URL.createObjectURL(pdf);urls.add(url);
            // En iPhone, el visor PDF nativo permite compartir e imprimir mediante AirPrint.
            // Se prepara el enlace primero para que su apertura sea un gesto directo.
            const a=el("a","Abrir PDF / imprimir");a.href=url;a.target="_blank";a.rel="noopener";
            a.style.cssText="display:block;text-align:center;padding:12px;background:#2563eb;color:#fff;border-radius:10px;font-size:16px;font-weight:700;text-decoration:none";
            b.replaceWith(a);
            estado.textContent="PDF original comprobado. En el visor puedes elegir Imprimir.";
          }catch(e){if(activo&&n===peticion&&b.isConnected){estado.textContent=e.message||"No se pudo recuperar el PDF.";b.disabled=false;}}
        };
      });
    }catch(e){if(activo&&n===peticion)lista.replaceChildren(el("p",e.message||"No se pudo consultar el archivo."));}
    finally{if(activo&&n===peticion)buscar.disabled=false;}
  }
  form.onsubmit=e=>{e.preventDefault();cargar();};
  limpiar.onclick=()=>{desde.value="";hasta.value="";cargar();};
  cargar();
}
window.ZX_abrirArchivoInformes=abrir;
})();
