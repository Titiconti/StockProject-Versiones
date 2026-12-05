// Buzón de pedidos de la PC (buzon-pc.js): lo común a todos los tipos (reparto, idempotencia, registro, guardar con versión, auditoría, aviso, tipo desconocido).
// Los tres tipos reales (precio, cobro, horario) tienen además sus pruebas propias, que son el contrato; acá se prueba el buzón con un tipo de juguete.
const assert = require('assert'), crearBuzon = require('../buzon-pc');
const OP = n => 'op-' + String(n).padStart(16, '0');
// Tipo de juguete: "nota" suma un texto a db.notas. Es TODO lo que hace falta para sumar un tipo nuevo.
const nota = {
  nombre: 'nota', canal: 'notas:cambiadas', auditoria: 'nota.celular', quien: 'dueño desde el celular', registro: 'notasCel', maxRegistro: 3, conTipo: true,
  preparar: db => { db.notas = Array.isArray(db.notas) ? db.notas : []; },
  decidir: (db, c) => typeof c.texto === 'string' && c.texto ? { estado: 'aplicado', motivo: '' } : { estado: 'rechazado', motivo: 'Texto vacío' },
  aplicar: (db, c) => { db.notas.push(c.texto); return c.texto; },
  entrada: (c, r, fecha) => ({ opId: c.id, estado: r.estado, motivo: r.motivo, date: fecha }),
  vacio: resultados => ({ resultados, aplicados: [] }),
  salida: (db, aplicados, g) => ({ aplicados, rev: g.rev, notas: db.notas }),
  evento: r => r.resultados.length && r.rev !== undefined ? { notas: r.notas, rev: r.rev } : null,
  textoAuditoria: x => x.id.slice(0, 8) + ': ' + x.estado
};
function mundo(extra = {}) {
  let db = { prods: [{ id: 1, name: 'Yerba', price: 100, lots: [] }], clients: [], ...extra }, rev = 1, falla = false; const auditoria = [], avisos = [], t = new Date('2026-12-05T15:00:00Z').getTime();
  const buzon = crearBuzon({ tipos: [require('../precios-remoto').tipo, nota], leer: () => JSON.stringify(db), guardar: (s, base) => { if (falla || base !== rev) return { ok: false }; db = JSON.parse(s); return { ok: true, rev: ++rev }; }, rev: () => rev, ahora: () => t,
    auditar: (q, a, x) => auditoria.push([q.user, a, x]), avisar: (c, p) => avisos.push([c, p]) });
  return { buzon, db: () => db, falla: v => { falla = v; }, auditoria, avisos };
}
const pedido = (n, texto = 'hola') => ({ tipo: 'nota', id: OP(n), texto });

// 1) un tipo nuevo funciona solo con su definición: se aplica, se anota, se audita y se avisa a la ventana
let m = mundo(), r = m.buzon.aplicar([pedido(1)]);
assert.deepStrictEqual(r, [{ id: OP(1), tipo: 'nota', estado: 'aplicado', motivo: '' }]); assert.deepStrictEqual(m.db().notas, ['hola']); assert.strictEqual(m.db().notasCel.length, 1);
assert.deepStrictEqual(m.auditoria, [['dueño desde el celular', 'nota.celular', OP(1).slice(0, 8) + ': aplicado']]); assert.strictEqual(m.avisos.length, 1); assert.deepStrictEqual(m.avisos[0], ['notas:cambiadas', { notas: ['hola'], rev: 2 }]);
assert.deepStrictEqual(m.buzon.nombres, ['precio', 'nota']);

// 2) doble envío: el mismo pedido nunca se aplica dos veces (reintento, ack perdido, repetido dentro del mismo lote)
r = m.buzon.aplicar([pedido(1)]); assert.strictEqual(r[0].estado, 'aplicado'); assert.deepStrictEqual(m.db().notas, ['hola'], 'no se repitió');
r = m.buzon.aplicar([pedido(2), pedido(2)]); assert.deepStrictEqual(m.db().notas, ['hola', 'hola'], 'dos iguales en un lote: uno solo'); assert.strictEqual(r.length, 2, 'los dos reciben respuesta');
// un rechazo también es definitivo
r = m.buzon.aplicar([pedido(3, '')]); assert.strictEqual(r[0].estado, 'rechazado'); r = m.buzon.aplicar([pedido(3, 'ahora sí')]); assert.strictEqual(r[0].estado, 'rechazado'); assert.strictEqual(m.db().notas.length, 2);

// 3) tipos mezclados: cada uno al suyo, y un pedido sin "tipo" es un cambio de precio (la primera versión)
m = mundo(); r = m.buzon.aplicar([{ id: 'p_abc', pid: 1, precio: 120, visto: 100 }, pedido(5), { id: 'p_def', pid: 99, precio: 5, visto: 1 }]);
assert.deepStrictEqual(r.map(x => [x.id, x.estado]), [['p_abc', 'aplicado'], ['p_def', 'rechazado'], [OP(5), 'aplicado']], 'resultados en el orden de los tipos'); assert.strictEqual(m.db().prods[0].price, 120);
assert.deepStrictEqual(m.avisos.map(a => a[0]).sort(), ['notas:cambiadas', 'precios:cambiados']);

// 4) un tipo que este programa no conoce NO se confirma: queda pendiente (si el programa se actualiza, lo aplica)
m = mundo(); r = m.buzon.aplicar([{ tipo: 'transferencia', id: OP(7) }, pedido(8)]); assert.deepStrictEqual(r.map(x => x.id), [OP(8)], 'solo se confirma lo conocido');
assert.strictEqual(m.buzon.aplicar([{ tipo: 'transferencia', id: OP(7) }]), null, 'solo desconocidos: no hay nada que confirmar');

// 5) si no se puede guardar no queda nada aplicado ni anotado, se devuelve null (se reintenta) y después se aplica una sola vez
m = mundo(); m.falla(true); assert.strictEqual(m.buzon.aplicar([pedido(9)]), null); assert.strictEqual(m.db().notas, undefined); assert.strictEqual(m.auditoria.length, 0, 'ni auditoría ni aviso'); assert.strictEqual(m.avisos.length, 0);
m.falla(false); assert.strictEqual(m.buzon.aplicar([pedido(9)])[0].estado, 'aplicado'); assert.deepStrictEqual(m.db().notas, ['hola']);

// 6) el registro de lo resuelto se recorta (últimos 3) y lo que salió del registro ya no está protegido por él
m = mundo(); for (let i = 20; i < 25; i++) m.buzon.aplicar([pedido(i, 'n' + i)]); assert.deepStrictEqual(m.db().notasCel.map(x => x.opId), [OP(22), OP(23), OP(24)]);

// 7) datos ilegibles o lista inválida
assert.strictEqual(m.buzon.aplicar('x'), null); assert.strictEqual(crearBuzon({ tipos: [nota], leer: () => 'no es json', guardar: () => ({ ok: true }), rev: () => 1 }).aplicar([pedido(1)]), null);
assert.strictEqual(mundo().buzon.aplicar([null, {}, { tipo: 'nota' }, 5]), null, 'basura en la lista: nada que confirmar');
console.log('buzon-pc OK');
