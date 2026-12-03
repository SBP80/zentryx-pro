// ZX PDF semanal de horas extra Pruebas V1001. Reutiliza el PDF vectorial existente.
(function(){
"use strict";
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

function cmdTextoPDF(texto,x,y,tam,negrita=false){
  return `BT /${negrita?"F2":"F1"} ${tam} Tf 1 0 0 1 ${x} ${y} Tm (${pdfEscape(texto)}) Tj ET\n`;
}

function bytesASCII(str){
  const s=String(str??"");
  const out=new Uint8Array(s.length);
  for(let i=0;i<s.length;i++) out[i]=s.charCodeAt(i)&0x7F;
  return out;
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

function unirBytes(partes){
  const arrays=partes.map(p=>p instanceof Uint8Array ? p : bytesASCII(p));
  const total=arrays.reduce((n,a)=>n+a.length,0);
  const out=new Uint8Array(total);
  let pos=0;
  arrays.forEach(a=>{out.set(a,pos);pos+=a.length});
  return out;
}

function zxHxPDFPaginas(paginas,contenidoPagina){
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
    const contenido=contenidoPagina(filas,i,pageCount);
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

function formatoDuracion(min){
  min=Math.max(0,Math.round(Number(min||0)));
  const h=Math.floor(min/60);
  const m=min%60;
  return h+" h "+String(m).padStart(2,"0")+" min";
}

function formatoMin(min){
  min=Math.max(0,Math.round(Number(min||0)));
  const h=Math.floor(min/60);
  const m=min%60;
  return String(h).padStart(2,"0")+":"+String(m).padStart(2,"0");
}

function formatoDinero(v){
  const n=Number(v||0);
  return n.toLocaleString("es-ES",{minimumFractionDigits:2,maximumFractionDigits:2})+" €";
}


const formatoFecha=v=>v.split("-").reverse().join("/");
function crear(datos){
 const m=window.ZX_EXTRAS_SEMANAL_PRUEBAS.crear(datos);
 if(m.definitivo!==false||m.envio_permitido!==false||m.filas.length!==7)throw Error("Informe no válido.");
 const filas=m.filas.flatMap(f=>(f.tramos.length?f.tramos:[{inicio:"—",fin:"—"}]).map((t,i)=>({
 fecha:i===0?formatoFecha(f.fecha):"",inicio:t.inicio,fin:t.fin,
 horas:i===0?(f.estado==="Sin registros"||f.estado==="Día futuro"?"—":formatoMin(f.minutos)):"",
 importe:i===0?(f.estado==="Sin registros"||f.estado==="Día futuro"?"—":formatoDinero(f.cent/100)):"",
 estado:i===0?f.estado:""
 })));
 const paginas=[];for(let i=0;i<filas.length;i+=13)paginas.push(filas.slice(i,i+13));
 return zxHxPDFPaginas(paginas,(rows,pag,n)=>{
  let c="0.08 0.30 0.53 rg\n";
  c+=cmdTextoPDF("Zentryx PRO · PRUEBAS",34,563,12,true);
  c+=cmdTextoPDF("Horas extra semanales",34,534,23,true);
  c+="0.65 0.30 0.04 rg\n";
  c+=cmdTextoPDF("BORRADOR - NO VÁLIDO PARA ENVÍO",34,508,13,true);
  c+="0.10 0.20 0.35 rg\n";
  c+=cmdTextoPDF("Periodo: "+formatoFecha(m.desde)+" - "+formatoFecha(m.hasta),34,482,12,true);
  const x=[34,140,302,464,570,678,808],top=460,hh=26,rh=24;
  c+="0.90 0.94 0.98 rg\n34 434 774 26 re f\n0.10 0.20 0.35 rg\n";
  ["Fecha","Inicio extra","Final extra","Horas h:min","Importe","Estado"].forEach((v,i)=>c+=cmdTextoPDF(v,x[i]+7,top-17,10,true));
  rows.forEach((f,i)=>{
   const y=top-hh-(i+1)*rh;
   if(i%2){c+="0.96 0.97 0.99 rg\n34 "+y+" 774 24 re f\n";}
   c+="0.10 0.20 0.35 rg\n";
   [f.fecha,f.inicio,f.fin,f.horas,f.importe,f.estado].forEach((v,k)=>c+=cmdTextoPDF(v,x[k]+7,y+8,10,false));
  });
  const bottom=top-hh-rows.length*rh;
  c+="0.75 0.80 0.86 RG 0.5 w\n34 "+bottom+" m 808 "+bottom+" l S\n";
  if(pag===n-1){
   c+=cmdTextoPDF("Total registrado: "+formatoDuracion(m.totalMin),34,95,16,true);
   c+=cmdTextoPDF("Importe registrado: "+formatoDinero(m.totalCent/100),410,95,16,true);
   c+=cmdTextoPDF("Días pendientes o futuros: "+m.filas.filter(f=>f.pendiente||f.estado==="Día futuro").length,34,72,11,false);
  }
  c+="0.65 0.30 0.04 rg\n";
  c+=cmdTextoPDF("Documento de Pruebas. No se ha enviado por WhatsApp.",34,43,11,true);
  c+="0.10 0.20 0.35 rg\n";c+=cmdTextoPDF("Página "+(pag+1)+" de "+n,700,25,9);
  return c;
 });
}
window.ZX_EXTRAS_PDF_PRUEBAS=Object.freeze({crear});
})();
