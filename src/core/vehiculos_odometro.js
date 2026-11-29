// ZENTRYX PRO - Odómetro común V1001. Sin red, datos ni almacenamiento.
(function(){
"use strict";
function lecturaOdometro(v){
  if(typeof v!=="string"&&typeof v!=="number")return null;
  const texto=String(v).trim();
  if(!/^\d+(?:[.,]0+)?$/.test(texto))return null;
  const n=Number(texto.replace(",","."));
  return Number.isSafeInteger(n)&&n>=0&&n<=2147483647?n:null;
}
window.ZENTRYX_ODOMETRO=Object.freeze({version:"1001",leer:lecturaOdometro});
})();
