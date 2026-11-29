// Notas de crédito en la interfaz (escritorio simulado, ARCA simulada): devolución parcial de una venta facturada, anulación total,
// pendiente sin conexión con reintento seguro, error, "requiere nota de crédito", Comprobantes vinculado y ticket de la NC.
const assert = require('assert'), { JSDOM, HTML, until, api } = require('./helpers.js');
(async () => {
  const log = []; let nroNC = 0, respNC;
  const feF = (n) => ({ estado: 'ok', amb: 'produccion', tipo: 11, letra: 'C', ptoVta: 3, nro: n, fecha: '2026-11-28', cae: '7' + String(n).padStart(13, '0'), vto: '2026-12-08', receptor: { docTipo: 99, docNro: '0', condIva: 5 }, obs: [], iva: 0, neto: 100,
    emisor: { cuit: '20111111112', razon: 'Kiosco Ana', condIva: 'monotributo', domicilio: 'Calle 1', inicio: '01/01/2020' }, qr: 'https://www.afip.gob.ar/fe/qr/?p=eyJ2ZXIiOjF9' });
  const feNC = (n, asoc) => ({ ...feF(n), tipo: 13, nro: n, cae: '8' + String(n).padStart(13, '0'), nc: { tipo: 11, ptoVta: 3, nro: asoc } });
  respNC = async () => ({ ok: true, fe: feNC(++nroNC, 1) });
  const est = { cfg: { ambiente: 'produccion', modo: 'manual', alicuota: 21, cuit: '20111111112', razon: 'Kiosco Ana', condIva: 'monotributo', ptoVta: 3 }, configurado: true, tieneClave: true, tieneCert: true, certs: { homologacion: true, produccion: true }, vence: Date.now() + 300 * 864e5, listo: true, admin: true };
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, beforeParse(w) {
    w.sp = { conexiones: { verificar: async () => ({ ok: true, tipo: 'ok', aviso: '' }), estado: async () => ({ mp: null, arca: null }), alCambiar: () => {} }, load: () => '', save: async () => ({ ok: true, rev: 1 }), version: () => 0, defaults: () => ({}), info: async () => ({ dir: 'x', last: null, warn: '' }), now: async () => ({}), choose: async () => ({}), restore: async () => true, print: async () => ({ ok: true }),
      auth: { estado: () => ({ habilitado: false }), call: async () => [], ir: async () => true, login: async () => ({}), logout: async () => ({}) }, seg: { estado: async () => ({ disponible: true, activo: false }) },
      arca: { estado: async () => JSON.parse(JSON.stringify(est)), config: async () => ({ ok: true }), csr: async () => ({ ok: true }), cert: async () => ({ ok: true }), probar: async () => ({ ok: true }), facturar: async () => ({ ok: false, err: 'x' }), qr: async () => '<svg id="qrfake"></svg>',
        nc: async (id, devId) => { log.push(['nc', id, devId]); return respNC(id, devId); }, anular: async id => { log.push(['anular', id]); return { ok: true, fe: feNC(++nroNC, 1) }; } } };
  } });
  const A = { ...api(dom.window), w: dom.window }, ev = A.w.eval.bind(A.w), $ = A.$, jv = x => JSON.parse(ev('JSON.stringify(' + x + ')'));
  ev('toast=m=>{window.__t=m}'); A.w.confirm = () => true;
  await until(() => ev('FA.e') && ev('FA.e.listo'));
  const pasos = ms => new Promise(r => setTimeout(r, ms)), venta$ = id => jv(`db.sales.find(s=>s.id===${id})`), llamadas = id => log.filter(l => l[0] === 'nc' && l[1] === id).length;
  ev("db.prods.push({id:50,name:'Yerba mate 1 kg',code:'',price:100,cost:50,min:0,lots:[{id:200,n:'Inicial',qty:20,exp:''}]})");
  // venta facturada (Factura C 0003-00000001) de 2 unidades
  const facturada = (id, qty = 2) => ev(`(()=>{const p=db.prods.find(x=>x.id===50),lots=sell(p,${qty});db.sales.push({id:${id},date:new Date().toISOString(),items:[{id:50,name:'Yerba mate 1 kg',qty:${qty},price:100,cost:50,lots,tot:${qty * 100}}],total:${qty * 100},pay:'Efectivo',fe:${JSON.stringify(feF(1))}});db.sid=Math.max(db.sid,${id + 1});save();draw()})()`);
  const stock = () => ev("db.prods.find(x=>x.id===50).lots.reduce((a,l)=>a+l.qty,0)");
  assert(ev('CJ.abrir(1000,"Caja 1")').ok, 'caja abierta');

  // ---- devolución parcial de una venta facturada: devuelve, y genera su nota de crédito por el importe devuelto ----
  facturada(801); const s0 = stock(); assert.strictEqual(s0, 18);
  const d = ev("CJ.devolver(801,{0:1},'se rompió')"); assert(d.ok && d.monto === 100, JSON.stringify(d)); assert.strictEqual(stock(), s0 + 1, 'devuelve el stock');
  assert(await until(() => venta$(801).ncs && venta$(801).ncs[0].estado === 'ok'), 'la nota de crédito se emite sola'); const nc = venta$(801).ncs[0];
  assert.deepStrictEqual([nc.devId, nc.monto, nc.fe.letra, nc.fe.tipo], [1, 100, 'C', 13], 'NC C por el importe devuelto'); assert.deepStrictEqual(log.filter(l => l[1] === 801).map(l => l.slice(0, 3)), [['nc', 801, 1]]);
  assert.strictEqual(ev('FA.requiereNC(db.sales.find(s=>s.id===801))'), false, 'ya tiene su nota: no la requiere');
  // las devoluciones restan una sola vez en los reportes (la nota de crédito no agrega otra venta negativa)
  const hoy = ev('UT.hoy()'), rep = jv(`UT.ventas('${hoy}','${hoy}').filter(x=>x.id===801||x.venta===801).map(x=>x.total)`); assert.deepStrictEqual(rep.sort((a, b) => a - b), [-100, 200], 'venta 200 y devolución -100: nada doble');

  // ---- Comprobantes: la nota aparece vinculada a su factura ----
  A.click('#masmenu button[data-t="cpb"]'); assert(await until(() => !$('#cpb').classList.contains('hide')));
  assert(/Nota de crédito C 0003-00000001 · CAE 80+1 · de la Factura C 0003-00000001/.test(A.txt('#fc_l')) || /Nota de crédito C 0003-0000000\d · CAE 8\d+ · de la Factura C 0003-00000001/.test(A.txt('#fc_l')), 'NC vinculada a su factura: ' + A.txt('#fc_l'));
  // ---- ticket de la NC con el diseño nuevo ----
  A.click('#fc_l [data-fcv]'); assert(await until(() => /NOTA DE CRÉDITO C/.test(A.txt('#pvb'))), 'ticket de la NC');
  const t = A.txt('#pvb'); assert(/N\.º\s*0003-0000000\d/.test(t) && /Comprobante asociado:\s*Factura C 0003-00000001/.test(t) && /Yerba mate 1 kg/.test(t) && /TOTAL\s*\$\s*100,00/.test(t) && /Devolución\s*En efectivo/.test(t) && /CAE: 8\d+/.test(t) && A.$('#pvb #qrfake') && !/COMPROBANTE DE PAGO|Operación/.test(t), 'contenido del ticket: ' + t);
  A.click('#pvc');

  // ---- sin conexión con ARCA: la devolución queda hecha y la nota pendiente; el reintento no duplica ----
  respNC = async () => ({ ok: false, pendiente: true, err: 'No hay conexión con ARCA' }); facturada(802); const s1 = stock();
  assert(ev("CJ.devolver(802,{0:1},'sobró')").ok); assert(await until(() => venta$(802).ncs && venta$(802).ncs[0].estado === 'pendiente' && llamadas(802) === 1)); assert.strictEqual(stock(), s1 + 1, 'la devolución no se bloquea');
  assert(jv('FA.avisosLista()').some(a => /nota de crédito espera/.test(a.txt)), 'aviso de nota pendiente'); assert(/Pendiente/.test(A.txt('#fc_l')) || (ev('FA.dibujarTabla()'), /Pendiente/.test(A.txt('#fc_l'))), 'pendiente en Comprobantes');
  respNC = async () => ({ ok: true, fe: feNC(++nroNC, 1) }); await ev('FA.reintentarNC()'); assert.strictEqual(venta$(802).ncs[0].estado, 'ok'); assert.strictEqual(llamadas(802), 2, 'se reintentó una vez'); await ev('FA.reintentarNC()'); await ev('FA.reintentarNC()'); assert.strictEqual(llamadas(802), 2, 'una nota emitida no se vuelve a pedir');
  // dos pedidos simultáneos de la misma nota: uno solo
  facturada(803); respNC = async () => { await pasos(100); return { ok: true, fe: feNC(++nroNC, 1) }; }; ev("db.sales.find(s=>s.id===803).devs=[{id:1,date:new Date().toISOString(),items:[{i:0,q:1,m:100}],monto:100,motivo:'x'}];FA.nuevaNC(db.sales.find(s=>s.id===803),db.sales.find(s=>s.id===803).devs[0])");
  await Promise.all([ev('FA.emitirNC(803,1)'), ev('FA.emitirNC(803,1)')]); assert.strictEqual(llamadas(803), 1, 'cerrojo por nota');

  // ---- error de ARCA: queda con el motivo y Reintentar ----
  respNC = async () => ({ ok: false, err: 'ARCA rechazó: importe' }); facturada(804); assert(ev("CJ.devolver(804,{0:1},'x')").ok); assert(await until(() => venta$(804).ncs && venta$(804).ncs[0].estado === 'error'));
  assert(jv('FA.avisosLista()').some(a => /nota de crédito con error/.test(a.txt) && a.cls === 'out'), 'aviso rojo'); ev('FA.dibujarTabla()'); A.set('#fc_e', 'error'); assert(/ARCA rechazó: importe/.test(A.txt('#fc_l')), 'motivo a la vista'); await ev('FA.reintentarNC()'); assert.strictEqual(llamadas(804), 1, 'un error no se reintenta solo');
  respNC = async () => ({ ok: true, fe: feNC(++nroNC, 1) }); A.click('#fc_l [data-fcn]'); assert(await until(() => venta$(804).ncs[0].estado === 'ok'), 'Reintentar'); A.set('#fc_e', '');

  // ---- "requiere nota de crédito": devolución hecha antes de facturar; se emite a mano y la marca desaparece ----
  facturada(805); ev("db.sales.find(s=>s.id===805).devs=[{id:1,date:new Date().toISOString(),items:[{i:0,q:1,m:100}],monto:100,motivo:'antes de facturar'}]");
  assert.strictEqual(ev('FA.requiereNC(db.sales.find(s=>s.id===805))'), true); ev('FA.dibujarTabla()'); A.set('#fc_e', 'nc'); assert(/N\.º 000805/.test(A.txt('#fc_l')) && /Requiere nota de crédito/.test(A.txt('#fc_l')) && !/N\.º 000801/.test(A.txt('#fc_l')), 'marcada');
  A.click('#fc_l [data-fcq="805"]'); assert(await until(() => venta$(805).ncs && venta$(805).ncs[0].estado === 'ok')); assert.strictEqual(ev('FA.requiereNC(db.sales.find(s=>s.id===805))'), false, 'la marca desaparece al emitirla'); A.set('#fc_e', '');

  // ---- anulación total: su NC también se ve vinculada y con ticket ----
  facturada(806); ev("db.sales.find(s=>s.id===806).voidAt=new Date().toISOString();db.sales.find(s=>s.id===806).void=true;db.sales.find(s=>s.id===806).fe.nc=" + JSON.stringify(feNC(77, 1)));
  ev('FA.dibujarTabla()'); assert(/N\.º 000806[\s\S]*Nota de crédito C 0003-00000077 · CAE 8\d+ · de la Factura C 0003-00000001 \(anulación\)/.test(A.txt('#fc_l')), 'anulación total vinculada'); A.click('#fc_l [data-fcv="806|t"]'); assert(await until(() => /NOTA DE CRÉDITO C/.test(A.txt('#pvb')) && /TOTAL\s*\$\s*200,00/.test(A.txt('#pvb'))), 'ticket de la NC total'); A.click('#pvc');

  // ---- permisos: sin devoluciones.crear no se devuelve (y no se emite nada) ----
  facturada(807); const antes = log.length; ev("AU.habilitado=true;AU.permisos={ventas:['ver','crear'],caja:['ver','crear']}"); assert(/no puede/.test(ev("CJ.devolver(807,{0:1},'x').err")), 'sin permiso de devoluciones'); await pasos(100); assert.strictEqual(log.length, antes); ev('AU.habilitado=false');
  assert.deepStrictEqual(A.errs, []); console.log('arca-nc: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
