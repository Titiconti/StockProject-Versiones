// Cobros de deudas pedidos desde el celular: reglas del proceso principal (cobros-remoto.js), sin Electron ni red.
const assert = require('assert'), crearAplicador = require('../cobros-remoto');
const OP = n => 'op-' + String(n).padStart(16, '0');
function mundo(extra = {}) {
  let db = { clients: [{ id: 1, name: 'Luis' }, { id: 2, name: 'Ana' }, { id: 3, name: 'Sin deuda' }], prods: [],
    sales: [{ id: 1, cid: 1, total: 1000, pay: 'Cuenta corriente' }, { id: 2, cid: 2, total: 300, pay: 'Cuenta corriente' }, { id: 3, cid: 1, total: 50, pay: 'Efectivo' }, { id: 4, cid: 2, total: 999, pay: 'Cuenta corriente', void: true }],
    pays: [], cargos: [], cajas: [{ id: 1, movs: [] }], ...extra };
  let rev = 1, falla = false; const t = new Date('2026-11-28T15:00:00Z').getTime();
  const apl = crearAplicador({ leer: () => JSON.stringify(db), guardar: (s, base) => { if (falla || base !== rev) return { ok: false }; db = JSON.parse(s); return { ok: true, rev: ++rev }; }, rev: () => rev, ahora: () => t });
  return { apl, db: () => db, falla: v => { falla = v; }, editar: f => { f(db); rev++; } };
}
const cobro = (n, o = {}) => ({ tipo: 'cobro', id: OP(n), cid: 1, monto: 400, medio: 'Efectivo', nota: 'a cuenta', saldoVisto: 1000, ...o });

// 1) aplica: baja la deuda, queda como pago con origen "celular", sin caja
let m = mundo(), r = m.apl([cobro(1)]);
assert.deepStrictEqual(r.resultados, [{ id: OP(1), tipo: 'cobro', estado: 'aplicado', motivo: '' }]);
assert.strictEqual(m.db().pays.length, 1); const p = m.db().pays[0];
assert.deepStrictEqual([p.cid, p.amount, p.method, p.origen, p.opId, p.user, p.note], [1, 400, 'Efectivo', 'celular', OP(1), 'dueño desde el celular', 'a cuenta']);
assert.strictEqual(p.caja, undefined, 'no entra a ninguna caja'); assert.strictEqual(m.db().cajas[0].movs.length, 0);
assert.strictEqual(require('../cobros-remoto').saldoDe(m.db(), 1), 600, 'la deuda bajó 400');
assert.strictEqual(m.db().cobrosCel.length, 1); assert.deepStrictEqual(r.aplicados, [{ cid: 1, cliente: 'Luis', monto: 400 }]); assert(r.pays.length === 1 && r.payid > p.id);

// 2) idempotencia: el mismo opId (doble envío, reintento tras corte) nunca suma dos veces
r = m.apl([cobro(1)]); assert.strictEqual(r.resultados[0].estado, 'aplicado'); assert.strictEqual(m.db().pays.length, 1, 'no se duplicó');
r = m.apl([cobro(1), cobro(1)]); assert.strictEqual(m.db().pays.length, 1, 'ni dentro del mismo lote');
const m2 = mundo(); m2.apl([cobro(7), cobro(7)]); assert.strictEqual(m2.db().pays.length, 1, 'dos iguales en el mismo lote: uno solo');
// el pago existe pero falta el registro (se perdió cobrosCel): igual se reconoce por el opId del pago
m.editar(db => { db.cobrosCel = []; }); r = m.apl([cobro(1)]); assert.strictEqual(r.resultados[0].estado, 'aplicado'); assert.strictEqual(m.db().pays.length, 1);

// 3) rechazos
m = mundo();
const casos = [[{ monto: 0 }, 'inválido'], [{ monto: -5 }, 'inválido'], [{ monto: '100' }, 'inválido'], [{ monto: 10.123 }, 'inválido'], [{ monto: 1e7 }, 'inválido'], [{ monto: NaN }, 'inválido'],
  [{ medio: 'Bitcoin' }, 'Medio'], [{ cid: 99 }, 'no existe'], [{ cid: 3 }, 'ya no tiene deuda'], [{ monto: 1500 }, 'mayor que la deuda'], [{ cid: 2, monto: 301, saldoVisto: 300 }, 'mayor que la deuda']];
casos.forEach(([o, txt], i) => { const x = m.apl([cobro(100 + i, o)]); assert.strictEqual(x.resultados[0].estado, 'rechazado', JSON.stringify(o)); assert(x.resultados[0].motivo.includes(txt), x.resultados[0].motivo + ' ~ ' + txt); });
assert.strictEqual(m.db().pays.length, 0, 'ningún rechazo mueve plata'); assert.strictEqual(m.db().cobrosCel.length, casos.length, 'todos quedan registrados');
// un rechazo es definitivo: repetir el mismo opId devuelve lo mismo aunque ahora el monto fuera válido
r = m.apl([cobro(109, { monto: 100 })]); assert.strictEqual(r.resultados[0].estado, 'rechazado'); assert.strictEqual(m.db().pays.length, 0);

// 4) la deuda cambió entretanto
m = mundo(); m.editar(db => db.pays.push({ id: 1, cid: 1, amount: 700, method: 'Efectivo', date: 'x' }));   // en el local cobraron 700 (quedan 300)
r = m.apl([cobro(1, { monto: 400, saldoVisto: 1000 })]);
assert.strictEqual(r.resultados[0].estado, 'revision'); assert(r.resultados[0].motivo.includes('cambió')); assert.strictEqual(m.db().pays.length, 1, 'en revisión no se aplica solo');
m = mundo(); m.editar(db => db.pays.push({ id: 1, cid: 1, amount: 300, method: 'Efectivo', date: 'x' }));   // quedan 700: alcanza para 400
r = m.apl([cobro(1, { monto: 400, saldoVisto: 1000 })]); assert.strictEqual(r.resultados[0].estado, 'aplicado'); assert.strictEqual(require('../cobros-remoto').saldoDe(m.db(), 1), 300);

// 5) dos cobros del mismo cliente en un lote: el segundo ve el saldo que dejó el primero
m = mundo(); r = m.apl([cobro(1, { monto: 700 }), cobro(2, { monto: 400, saldoVisto: 1000 })]);
assert.deepStrictEqual(r.resultados.map(x => x.estado), ['aplicado', 'revision'], 'el segundo ve que la deuda bajó: no se aplica solo'); assert.strictEqual(m.db().pays.length, 1);

// 6) si no se puede guardar, no queda nada aplicado y se devuelve null (quedan pendientes y se reintenta)
m = mundo(); m.falla(true); assert.strictEqual(m.apl([cobro(1)]), null); assert.strictEqual(m.db().pays.length, 0);
m.falla(false); assert.strictEqual(m.apl([cobro(1)]).resultados[0].estado, 'aplicado'); assert.strictEqual(m.db().pays.length, 1);
// datos ilegibles o lista inválida
assert.strictEqual(crearAplicador({ leer: () => 'no es json', guardar: () => ({ ok: true }), rev: () => 1 })([cobro(1)]), null);
assert.strictEqual(mundo().apl('x'), null);
// los pedidos de precio (sin tipo) no se tocan acá
assert.deepStrictEqual(mundo().apl([{ id: 'p_abc', pid: 1, precio: 5, visto: 4 }]).resultados, []);
// registro acotado
m = mundo(); const muchos = Array.from({ length: 520 }, (_, i) => cobro(1000 + i, { monto: 0 })); m.apl(muchos); assert.strictEqual(m.db().cobrosCel.length, 500);
console.log('cobros-remoto OK');
