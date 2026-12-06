// El motor de ventas directo, en Node y sin jsdom: validaciones en orden, atomicidad, venta armada, guardar antes de avisar y eventos.
const assert = require('assert'), MV = require('../src-modulos/motor-ventas.js');
const mundo = () => {
  const db = { sid: 7, sales: [], prods: [
    { id: 1, name: 'Pan', price: 1000, cost: 400, stock: 5 }, { id: 2, name: 'Queso', price: 12000, cost: 7000, unidad: 'kg', stock: 5000 },
    { id: 3, name: 'Tele', price: 5000, minimo: 2, stock: 9 }, { id: 4, name: 'Sin precio', price: 0, stock: 9 }, { id: 5, name: 'Serie', price: 100, control: 'serie', garantia: 6, stock: 9 }] };
  const log = [];
  const env = { db: () => db, prod: id => db.prods.find(p => p.id == id), cliente: id => (id === 9 ? { id: 9, name: 'Luis' } : null), fmt: n => '$' + n, descuento: () => 10, ahora: () => '2026-12-05T12:00:00.000Z',
    sinPrecio: p => !!p && !(p.price > 0), avisoSinPrecio: n => n + ' no tiene precio', esPeso: p => !!p && p.unidad === 'kg', esSerie: p => !!p && p.control === 'serie', serieOk: (p, s, q) => (s || []).length === q,
    avail: p => p.stock, sell: (p, q) => { log.push('descuenta ' + p.name + ' ' + q); p.stock -= q; return [{ n: 'L', exp: '', qty: q }]; }, sellSerie: (p, s) => { p.stock -= s.length; return s.map(n => ({ n })); },
    precio: p => p.price, linea: (p, q) => (!p ? 0 : p.unidad === 'kg' ? p.price * q / 1000 : p.price * q), precioLista: p => p.price, garantiaHasta: m => 'garantía+' + m + 'm', total: () => cart.reduce((a, l) => a + env.linea(env.prod(l.id), l.q), 0) };
  let cart = []; const M = MV.crear(env), V = (c, pago, ctx = {}) => { cart = c; return M.vender(c, pago, { usuario: 'Eli', guardar: () => log.push('guarda'), ...ctx }); };
  return { db, M, V, log, stock: id => env.prod(id).stock };
};
(() => {
  // venta común y por peso: misma forma que la venta de siempre
  let w = mundo(), r = w.V([{ id: 1, q: 2 }, { id: 2, q: 350, imp: { g: 350 } }], { medio: 'Efectivo', recibido: 20000 }, { caja: 3, cliente: 9 });
  assert(r.ok && r.venta.id === 7 && w.db.sid === 8 && w.db.sales[0] === r.venta);
  assert.deepStrictEqual(r.venta.items[1], { id: 2, name: 'Queso', qty: 0.35, price: 12000, lp: 12000, cost: 7000, lots: [{ n: 'L', exp: '', qty: 350 }], tot: 4200, g: 350, u: 'kg', porImporte: true });
  assert.deepStrictEqual(Object.keys(r.venta), ['id', 'date', 'items', 'total', 'pay', 'cid', 'cname', 'disc', 'caja', 'user', 'rec'], 'mismas claves y mismo orden que la venta de siempre');
  assert.deepStrictEqual([r.venta.total, r.venta.disc, r.venta.rec, w.stock(1), w.stock(2)], [6200, 10, 20000, 3, 4650]);
  // orden: el stock se descuenta, se guarda, y recién ahí se avisa
  w = mundo(); const vistos = []; w.M.on('venta-guardada', v => vistos.push(w.log.slice())); w.V([{ id: 1, q: 1 }], { medio: 'Tarjeta' });
  assert.deepStrictEqual(vistos[0], ['descuenta Pan 1', 'guarda'], 'guardar antes de facturar');
  // validaciones: cada una frena sin tocar nada, con su código
  const falla = (carro, pago, ctx, codigo) => { const k = mundo(); const r = k.V(carro, pago, ctx); assert(!r.ok && r.codigo === codigo, codigo + ': ' + JSON.stringify(r)); assert.strictEqual(k.db.sales.length, 0); assert.strictEqual(k.db.sid, 7); assert(!k.log.length, 'no se tocó el stock ni se guardó'); return r; };
  assert.strictEqual(falla([{ id: 1, q: 1 }], { medio: 'Cuenta corriente' }, {}, 'CLIENTE').err, 'Elegí un cliente para vender en cuenta corriente');
  assert.strictEqual(falla([{ id: 1, q: 3 }], { medio: 'Efectivo', recibido: 2000 }, {}, 'RECIBIDO_CORTO').err, 'El recibido es menor que el total: faltan $1000.');
  assert(mundo().V([{ id: 1, q: 3 }], { medio: 'Efectivo', recibido: NaN }).ok, 'sin recibido se cobra igual');
  assert.strictEqual(falla([{ id: 4, q: 1 }], { medio: 'Efectivo' }, {}, 'PRECIO').err, 'Sin precio no tiene precio');
  assert.strictEqual(falla([{ id: 3, q: 1 }], { medio: 'Efectivo' }, {}, 'MINIMO').err, 'Tele: la compra mínima es de 2 unidades');
  falla([{ id: 5, q: 2, series: ['a'] }], { medio: 'Efectivo' }, {}, 'SERIE');
  falla([{ id: 1, q: 6 }], { medio: 'Efectivo' }, {}, 'STOCK'); falla([{ id: 99, q: 1 }], { medio: 'Efectivo' }, {}, 'STOCK');
  // atomicidad: si el segundo renglón no alcanza, el primero tampoco se descuenta
  const a = mundo(); assert(!a.V([{ id: 1, q: 2 }, { id: 3, q: 20 }], { medio: 'Efectivo' }).ok); assert.strictEqual(a.stock(1), 5);
  // series y garantía
  w = mundo(); r = w.V([{ id: 5, q: 2, series: ['x', 'y'] }], { medio: 'Efectivo' }); assert.deepStrictEqual([r.venta.items[0].series, r.venta.items[0].garantiaHasta], [['x', 'y'], 'garantía+6m']);
  // puertas: frenan en orden, con acción para la pantalla
  w = mundo(); let abrio = 0; w.M.on('antes-de-cobrar', () => ({ codigo: 'SIN_CAJA', err: 'Abrí la caja antes de cobrar', accion: () => abrio++ }));
  r = w.V([{ id: 1, q: 1 }], { medio: 'Efectivo' }); assert(!r.ok && r.codigo === 'SIN_CAJA' && abrio === 0, 'revisar no ejecuta la acción'); r.accion(); assert.strictEqual(abrio, 1);
  // pago externo (Mercado Pago): espera, no guarda ni descuenta; al aprobarse se vuelve a llamar
  w = mundo(); let aprobado = false; w.M.on('pago-externo', () => (aprobado ? null : { espera: true }));
  r = w.V([{ id: 1, q: 1 }], { medio: 'Mercado Pago QR' }); assert(!r.ok && r.espera && !w.log.length); aprobado = true; assert(w.V([{ id: 1, q: 1 }], { medio: 'Mercado Pago QR' }).ok);
  // anotaciones: completan la venta antes de guardarla; una que falla no pierde la venta ni frena a las demás
  w = mundo(); w.M.on('armando-venta', (v, c, p) => { v.mp = { pago: 'p1' }; }); const fact = []; w.M.on('venta-guardada', () => { throw new Error('ARCA caída'); }); w.M.on('venta-guardada', v => fact.push(v.id));
  r = w.V([{ id: 1, q: 1 }], { medio: 'Mercado Pago QR' }); assert(r.ok && r.venta.mp.pago === 'p1' && fact[0] === r.venta.id && w.db.sales.length === 1, 'la venta queda y se factura aunque otra anotación falle');
  const off = w.M.on('venta-guardada', () => fact.push('x')); off(); w.V([{ id: 1, q: 1 }], { medio: 'Efectivo' }); assert(!fact.includes('x'), 'on() devuelve cómo desuscribirse');
  // caja cerrada
  let cerro = null; w.M.on('caja-cerrada', c => { cerro = c; }); w.M.emit('caja-cerrada', { id: 4 }); assert.deepStrictEqual(cerro, { id: 4 });
  // stock puro (sell/restore/avail/promoDisp), sin jsdom: lotes vencidos, primero vence primero sale, promo, envase, sin control
  const hoy = '2026-12-05', base = () => ({ lid: 50, prods: [
    { id: 1, name: 'Leche', lots: [{ id: 1, n: 'B', qty: 4, exp: '2026-12-20' }, { id: 2, n: 'A', qty: 3, exp: '2026-12-10' }, { id: 3, n: 'V', qty: 9, exp: '2026-12-01' }] },
    { id: 2, name: 'Combo', tipo: 'promo', comp: [{ id: 1, q: 2 }, { id: 3, q: 1 }] }, { id: 3, name: 'Vaso', lots: [{ id: 4, n: '', qty: 10, exp: '' }] },
    { id: 4, name: '1/4 kg', env: 5 }, { id: 5, name: 'Envase 1/4', envase: true, lots: [{ id: 5, n: '', qty: 2, exp: '' }] }, { id: 6, name: 'Servicio', sinStock: true, lots: [] }] });
  let d = base(); const P = id => d.prods.find(p => p.id === id);
  assert.deepStrictEqual([1, 2, 3, 4, 6].map(id => MV.avail(d, hoy, P(id))), [7, 3, 10, 2, 9999], 'el lote vencido no cuenta; promo = mínimo; tamaño = su envase');
  assert.deepStrictEqual(MV.sell(d, hoy, P(1), 5), [{ n: 'A', exp: '2026-12-10', qty: 3 }, { n: 'B', exp: '2026-12-20', qty: 2 }], 'primero el que vence antes');
  assert.deepStrictEqual(P(1).lots.map(l => l.n + l.qty), ['B2', 'V9'], 'los lotes en cero se van; el vencido queda');
  d = base(); const usados = MV.sell(d, hoy, P(2), 2); assert.deepStrictEqual(usados.map(u => [u.pid, u.q]), [[1, 4], [3, 2]]); assert.strictEqual(MV.avail(d, hoy, P(2)), 1);
  MV.restore(d, P(2), usados); assert.deepStrictEqual([MV.avail(d, hoy, P(1)), MV.avail(d, hoy, P(3))], [7, 10], 'anular la promo devuelve los componentes');
  d = base(); MV.sell(d, hoy, P(4), 1); assert.strictEqual(P(5).lots[0].qty, 1, 'el tamaño descuenta su envase'); assert.deepStrictEqual(MV.sell(d, hoy, P(6), 3), []);
  MV.restore(d, P(1), null, 2); assert.deepStrictEqual(P(1).lots.slice(-1)[0], { id: 50, n: 'Anulación', qty: 2, exp: '' }); assert.strictEqual(d.lid, 51, 'sin lotes guardados vuelve como lote "Anulación"');
  assert.deepStrictEqual(MV.partes([{ n: 'A', exp: '', qty: 3 }, { n: 'B', exp: '', qty: 2 }], 4, 5), [{ n: 'A', exp: '', qty: 3 }, { n: 'B', exp: '', qty: 1 }]);
  assert.deepStrictEqual(MV.partes([{ pid: 1, q: 4, lots: [{ n: 'A', exp: '', qty: 4 }] }], 1, 2), [{ pid: 1, q: 2, lots: [{ n: 'A', exp: '', qty: 2 }] }], 'promo: la parte de cada componente');
  // devolver y anular por el motor (con el stock de verdad): stock de vuelta, registro, eventos; nunca se borra una venta anulada
  d = base(); d.sales = []; const ev = [], M2 = MV.crear({ db: () => d, prod: id => d.prods.find(p => p.id == id), ahora: () => 'T', restore: (p, u, q) => MV.restore(d, p, u, q), cantStock: i => i.qty });
  M2.on('devolucion-hecha', (s, dev) => ev.push('dev' + dev.id)); M2.on('venta-anulada', (s, c) => ev.push(c.corregir ? 'corregida' : 'anulada'));
  const vta = { id: 1, items: [{ id: 1, qty: 5, lots: MV.sell(d, hoy, P(1), 5) }], total: 500 };
  r = M2.devolver(vta, { items: [{ i: 0, q: 2, m: 200 }], monto: 200 }, { usuario: 'Eli', uid: 2, caja: 3, motivo: ' roto ' });
  assert.deepStrictEqual(vta.devs, [{ id: 1, date: 'T', user: 'Eli', uid: 2, caja: 3, items: [{ i: 0, q: 2, m: 200 }], monto: 200, motivo: ' roto ' }]); assert(r.ok && r.monto === 200 && d.devsN === 1);
  assert.strictEqual(MV.avail(d, hoy, P(1)), 4, 'vuelven 2 al lote que se vendió primero');
  assert.deepStrictEqual(M2.anular(vta, { usuario: 'Eli' }), { ok: false, err: 'Esa venta tiene devoluciones en efectivo: ya no se puede anular ni corregir' }); assert(!vta.void);
  const v2 = { id: 2, items: [{ id: 1, qty: 3, lots: MV.sell(d, hoy, P(1), 3) }] }; assert.strictEqual(MV.avail(d, hoy, P(1)), 1);
  assert(M2.anular(v2, { usuario: 'Ana' }).ok && v2.void === true && v2.voidAt === 'T' && v2.voidBy === 'Ana' && MV.avail(d, hoy, P(1)) === 4);
  const v3 = { id: 3, items: [{ id: 1, qty: 1, lots: MV.sell(d, hoy, P(1), 1) }] }; assert(M2.anular(v3, { usuario: 'Ana', corregir: true }).ok && !('void' in v3) && MV.avail(d, hoy, P(1)) === 4);
  assert.deepStrictEqual(ev, ['dev1', 'anulada', 'corregida']);
  console.log('OK motor-ventas'); process.exit(0);
})();
