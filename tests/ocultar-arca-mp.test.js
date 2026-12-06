// ARCA y Mercado Pago se ven solo si se usan (escritorio simulado: no se llama a ARCA ni a Mercado Pago).
// Comprobantes y "Facturarle siempre": solo con ARCA lista (Comprobantes también si ya hay comprobantes). Medios de pago de MP: solo con MP conectado.
const assert = require('assert'), { JSDOM, HTML, until, api } = require('./helpers.js');
(async () => {
  let arca = { cfg: { ambiente: 'homologacion' }, listo: false, admin: true }, mp = { configurado: false, modo: 'prueba', posQr: '', terminalId: '', fin: '', puedeQr: false, puedePoint: false };
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, beforeParse(w) {
    w.sp = { load: () => '', save: async () => ({ ok: true, rev: 1 }), version: () => 0, defaults: () => ({}), info: async () => ({ dir: 'x', last: null, warn: '' }), now: async () => ({}), print: async () => ({ ok: true }),
      auth: { estado: () => ({ habilitado: false }), call: async () => [], ir: async () => true, login: async () => ({}), logout: async () => ({}) },
      arca: { estado: async () => JSON.parse(JSON.stringify(arca)) }, mp: { estado: async () => ({ ...mp }) } };
  } });
  const A = { ...api(dom.window), w: dom.window }, ev = A.w.eval.bind(A.w), $ = A.$;
  const cpb = () => $('#masmenu button[data-t="cpb"]'), oculto = e => e.classList.contains('hide'), opMP = () => [...$('#pay').options].filter(o => /^Mercado Pago/.test(o.value)).length;
  const recargar = async () => { await ev('FA.cargar()'); await ev('MP.cargar()'); ev('draw()'); };
  assert(await until(() => cpb() && $('#cfg_fa #fa') && $('#cfg_mp #mpc')), 'la configuración de ARCA y de Mercado Pago está siempre');
  ev('db.sales=[];draw()'); await recargar();
  assert(oculto(cpb()), 'sin ARCA: Comprobantes oculto'); assert(oculto($('#cfa').closest('div')), 'sin ARCA: "Facturarle siempre" oculto');
  assert.strictEqual(opMP(), 0, 'sin Mercado Pago conectado: no hay opción de Mercado Pago en la venta');

  arca.listo = true; mp = { ...mp, configurado: true, posQr: 'CAJA1', puedeQr: true, puedePoint: false }; await recargar();
  assert(!oculto(cpb()), 'con ARCA facturando: Comprobantes visible'); assert(!oculto($('#cfa').closest('div')), 'con ARCA: "Facturarle siempre" visible');
  assert.strictEqual(opMP(), 1, 'con Mercado Pago conectado: aparece Mercado Pago QR');

  // Venta a medio armar con MP elegido y se desconecta: la opción se va y queda otro medio elegible.
  A.set('#pay', 'Mercado Pago QR'); arca.listo = false; mp = { ...mp, configurado: false, puedeQr: false }; await recargar();
  assert.strictEqual(opMP(), 0); assert(!/^Mercado Pago/.test($('#pay').value) && $('#pay').value, 'se puede cobrar con otro medio');
  assert(oculto(cpb()), 'ARCA desconectada y sin comprobantes: Comprobantes oculto');

  // Comprobantes ya emitidos en el historial: Comprobantes sigue visible; la venta vieja con MP se sigue viendo con su medio.
  ev("db.sales.push({id:1,date:new Date().toISOString(),items:[{id:1,name:'x',qty:1,price:10}],total:10,pay:'Mercado Pago QR',mp:{pago:'P1'},fe:{estado:'ok',cae:'1',letra:'C',ptoVta:1,nro:1}});save();draw()");
  assert(!oculto(cpb()), 'con comprobantes emitidos: Comprobantes visible');
  assert.strictEqual(ev("PL.medio(db.sales[0].pay)"), 'Mercado Pago', 'la venta vieja con MP se sigue contando como Mercado Pago');
  assert.deepStrictEqual(A.errs, []); console.log('ocultar-arca-mp: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
