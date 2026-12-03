// ZX parte semanal de Pruebas V1001. PDF de borrador, sin envío.
(function(){
"use strict";
function zxPartePDFBytes(jpeg,w,h){
  if(!(jpeg instanceof Uint8Array)||jpeg.length<4||jpeg[0]!==255||jpeg[1]!==216) throw Error("Imagen PDF no válida.");
  const enc=new TextEncoder(),partes=[],offsets=[0];let longitud=0;
  function add(v){const b=typeof v==="string"?enc.encode(v):v;partes.push(b);longitud+=b.length;}
  function obj(n,body){offsets[n]=longitud;add(n+" 0 obj\n");add(body);add("\nendobj\n");}
  add("%PDF-1.4\n%ZENTRYX\n");
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  obj(2,"<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>");
  offsets[4]=longitud;add("4 0 obj\n<< /Type /XObject /Subtype /Image /Width "+w+" /Height "+h+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");add(jpeg);add("\nendstream\nendobj\n");
  const stream="q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n";
  obj(5,"<< /Length "+enc.encode(stream).length+" >>\nstream\n"+stream+"endstream");
  const xref=longitud;
  add("xref\n0 6\n0000000000 65535 f \n"+offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
  return new Blob(partes,{type:"application/pdf"});
}

const estados={firma_vigente:"Marca de prueba vigente",sin_firma:"Pendiente de firma",revisar_firma:"Revisar firma",revisar_jornada:"Revisar jornada",sin_registros:"Sin registros",futuro:"Día futuro"};
const fecha=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
function tiempo(s){if(!Number.isSafeInteger(s)||s<0)throw Error("Tiempo no válido.");return [Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(n=>String(n).padStart(2,"0")).join(":");}
function validar(m){
 if(m?.version!==2||m.definitivo!==false||m.envio_permitido!==false||!fecha(m.desde)||!fecha(m.hasta)||new Date(m.desde+"T00:00:00Z").getUTCDay()!==1||!Array.isArray(m.dias)||m.dias.length!==5)throw Error("Parte de prueba no válido.");
 let total=0,n=0;
 for(let i=0;i<5;i++){
  const d=m.dias[i],f=new Date(Date.parse(m.desde+"T00:00:00Z")+i*86400000).toISOString().slice(0,10);
  if(d?.fecha!==f||!Object.hasOwn(estados,d.estado)||i===4&&m.hasta!==f)throw Error("Periodo incorrecto.");
  if(d.ordinario_seg!==null){tiempo(d.ordinario_seg);total+=d.ordinario_seg;}
  if(d.estado==="firma_vigente"){
   if(d.ordinario_seg===null||typeof d.firma_png!=="string"||d.firma_png.length>350000||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(d.firma_png))throw Error("Marca no válida.");
   n++;
  }else if(d.firma_png!==null)throw Error("Marca no vigente.");
  for(const k of ["entrada","salida"])if(d[k]!==null&&(typeof d[k]!=="string"||!Number.isFinite(Date.parse(d[k]))))throw Error("Hora incorrecta.");
 }
 if(total!==m.ordinario_seg||n!==m.firmadas)throw Error("Totales no coincidentes.");
 return m;
}
function cargar(src){return new Promise((ok,no)=>{const i=new Image();i.onload=()=>i.width>0&&i.height>0&&i.width<=2048&&i.height<=2048?ok(i):no(Error("Dimensiones no válidas."));i.onerror=()=>no(Error("No se pudo leer la marca."));i.src=src;});}
const hora=v=>v?new Date(v).toLocaleTimeString("es-ES",{timeZone:"Europe/Madrid",hour:"2-digit",minute:"2-digit",second:"2-digit"}):"—";
const es=v=>v.split("-").reverse().join("/");
async function crear(m){
 validar(m);
 const c=document.createElement("canvas");c.width=1240;c.height=1754;
 const g=c.getContext("2d");if(!g)throw Error("No se puede generar el PDF.");
 const txt=(v,x,y,z=27,b=false,col="#172e48")=>{g.fillStyle=col;g.font=(b?"700 ":"400 ")+z+"px Arial,sans-serif";g.fillText(String(v),x,y);};
 g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.fillStyle="#145ba4";g.fillRect(0,0,c.width,20);
 txt("Zentryx PRO · PRUEBAS",70,95,34,true,"#145ba4");txt("Parte ordinario semanal",70,172,49,true);
 txt("BORRADOR · NO VÁLIDO PARA ENVÍO",70,232,31,true,"#994c15");
 txt("Periodo: "+es(m.desde)+" – "+es(m.hasta),70,303,32,true);
 txt("Entrada y salida reales; no son el horario previsto.",70,358,27);
 txt("Las marcas de prueba no constituyen una firma definitiva.",70,405,26);
 const nombres=["Lunes","Martes","Miércoles","Jueves","Viernes"],xs=[70,285,470,655,840],top=460,rh=180;
 g.fillStyle="#e4eef9";g.fillRect(70,top,1100,76);
 ["Día","Entrada","Salida","Ordinarias","Marca / estado"].forEach((v,i)=>txt(v,xs[i]+12,top+46,27,true));
 for(let i=0;i<5;i++){
  const d=m.dias[i],y=top+76+i*rh;
  g.fillStyle=i%2?"#f3f7fc":"#fff";g.fillRect(70,y,1100,rh);
  txt(nombres[i],82,y+50,28,true);txt(es(d.fecha),82,y+90,26);
  txt(hora(d.entrada),297,y+75,28);txt(hora(d.salida),482,y+75,28);
  txt(d.ordinario_seg===null?"—":tiempo(d.ordinario_seg),667,y+75,29,true);
  if(d.estado==="firma_vigente"){
   const im=await cargar(d.firma_png),scale=Math.min(290/im.width,110/im.height);
   g.drawImage(im,852,y+12,im.width*scale,im.height*scale);txt("Marca de prueba vigente",852,y+151,22,true,"#23603a");
  }else txt(estados[d.estado],852,y+75,24,false,"#74501d");
  g.strokeStyle="#cdd9e7";g.beginPath();g.moveTo(70,y+rh);g.lineTo(1170,y+rh);g.stroke();
 }
 txt("Total ordinario: "+tiempo(m.ordinario_seg)+" h:min:s",70,1498,36,true);
 txt("Marcas vigentes: "+m.firmadas+" / 5",70,1555,31);
 txt("Documento incompleto de Pruebas. No se ha enviado.",70,1640,27,true,"#994c15");
 txt("No sustituye el registro completo de jornada.",70,1685,25);
 const jpeg=c.toDataURL("image/jpeg",.92),raw=atob(jpeg.split(",")[1]);
 return zxPartePDFBytes(Uint8Array.from(raw,v=>v.charCodeAt(0)),c.width,c.height);
}
window.ZX_PARTE_SEMANAL_PRUEBAS=Object.freeze({validar,crear,tiempo,estados});
})();
