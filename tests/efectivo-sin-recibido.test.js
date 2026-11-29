// El "Recibido" en efectivo es opcional: vacío se cobra igual (sin vuelto), con valor alcanza o no, y F8 cobra sin completar nada.
const assert = require('assert'), { web } = require('./helpers');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web();
  const ev = w.eval.bind(w), id = () => db().prods[0].id, precio = () => db().prods[0].price;
  ev('CJ.abrir(1000)'); tab('v');
  const vender = (rec) => { ev(`cart={};cart[${id()}]=2;$('#pay').value='Efectivo'`); set('#rec', rec); const n = db().sales.length; click('#cobrar'); return db().sales.length - n; };
  const total = 2 * precio();

  // sin recibido: se cobra igual, no se guarda rec y el ticket no muestra Recibido ni Vuelto
  assert.strictEqual(vender(''), 1, 'efectivo sin recibido se cobra'); let s = db().sales.at(-1); assert.strictEqual(s.rec, undefined); assert.strictEqual(s.pay, 'Efectivo'); assert.strictEqual(s.total, total); assert($('#recerr').classList.contains('hide'));
  ev('printTicket(db.sales.at(-1))'); let tk = txt('#pvb'); assert(!/Recibido|Vuelto/.test(tk), 'ticket sin vuelto: ' + tk); click('#pvc');
  // la caja ciega suma bien: el esperado cuenta la venta en efectivo
  assert.strictEqual(ev('CJ.calc(CJ.abierta()).esperado'), 1000 + total, 'esperado = inicial + venta'); assert.strictEqual(ev('CJ.calc(CJ.abierta()).efVentas'), total);

  // con valor suficiente: vuelto como siempre
  assert.strictEqual(vender(String(total + 500)), 1); s = db().sales.at(-1); assert.strictEqual(s.rec, total + 500);
  ev('printTicket(db.sales.at(-1))'); tk = txt('#pvb'); assert(/Recibido/.test(tk) && /Vuelto/.test(tk), 'ticket con vuelto'); click('#pvc'); assert.strictEqual(ev('CJ.calc(CJ.abierta()).esperado'), 1000 + 2 * total);
  // recibido exacto
  assert.strictEqual(vender(String(total)), 1);
  // con valor menor al total: error y no cobra
  const n0 = db().sales.length; assert.strictEqual(vender(String(total - 1)), 0, 'recibido menor no cobra'); assert(/El recibido es menor que el total/.test($('#recerr').textContent) && !$('#recerr').classList.contains('hide')); assert.strictEqual(db().sales.length, n0);
  // 0 se trata como vacío
  assert.strictEqual(vender('0'), 1, 'recibido 0 = sin recibido'); assert.strictEqual(db().sales.at(-1).rec, undefined);

  // F8: abre la confirmación y cobra sin tener que completar nada
  ev(`cart={};cart[${id()}]=1;$('#pay').value='Efectivo';$('#rec').value='';drawCart()`); const n1 = db().sales.length;
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'F8', bubbles: true, cancelable: true })); assert($('#atov'), 'F8 pide confirmar'); click('#at_ok'); assert.strictEqual(db().sales.length, n1 + 1, 'F8 cobra sin recibido'); assert.strictEqual(db().sales.at(-1).rec, undefined);
  assert.strictEqual(require('../validar')(null, db()), null); assert.deepStrictEqual(errs, []); console.log('EFECTIVO_SIN_RECIBIDO_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
