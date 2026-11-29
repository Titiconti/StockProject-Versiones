// Los resultados de la verificación aparecen en la campana de avisos (solo para quien administra) y se pueden apagar en las preferencias.
const assert = require('assert'), { web } = require('./helpers');
(async () => {
  const { w, errs } = web(), ev = w.eval.bind(w), lista = () => JSON.parse(ev("JSON.stringify(AV.lista().filter(a=>a.t==='conexiones'))"));
  assert.deepStrictEqual(lista(), [], 'sin problemas no hay avisos');
  ev(`CX.estado={mp:{clase:'usuario',tipo:'token_invalido',aviso:'Mercado Pago no aceptó el token.',accion:'Generá uno nuevo.'},arca:{clase:'sistema',tipo:'servicio_caido',aviso:'ARCA no responde. Ya lo estamos revisando.',accion:''}}`);
  let l = lista(); assert.strictEqual(l.length, 2); assert(/Mercado Pago no aceptó el token\. Generá uno nuevo\./.test(l[0].txt) && l[0].cls === 'out' && l[0].ir === 'g', JSON.stringify(l[0])); assert(/Ya lo estamos revisando/.test(l[1].txt) && l[1].cls === 'low');
  ev(`CX.estado={mp:{clase:'ok',tipo:'ok',aviso:''},arca:{clase:'usuario',tipo:'cert_por_vencer',aviso:'El certificado vence en 7 días.',accion:''}}`); l = lista(); assert(l.length === 1 && l[0].cls === 'low', 'lo que está bien no avisa; por vencer es suave');
  ev(`AU.habilitado=true;AU.permisos={ventas:['ver','crear']}`); assert.deepStrictEqual(lista(), [], 'quien no administra no ve avisos de conexión');
  ev(`AU.permisos={usuarios:['ver','editar']}`); assert.strictEqual(lista().length, 1);
  ev(`AV.set(p=>{p.avisos.conexiones=false})`); assert.strictEqual(lista().length, 0, 'se pueden apagar en las preferencias');
  ev('AV.draw()'); assert.deepStrictEqual(errs, [], 'sin errores');
  console.log('OK conexiones-ui'); process.exit(0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
