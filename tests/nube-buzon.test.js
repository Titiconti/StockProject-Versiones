// Buzón de pedidos por HTTP (servidor real sobre Redis simulado): precio con opId del celular (repetir no duplica), cabecera X-SP-Tipos en la cola de la PC y confirmación.
const assert = require('assert'), { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
console.log = (log => (...a) => { if (!/^\[(admin|registro)\]/.test(String(a[0]))) log(...a); })(console.log);
(async () => {
  let reloj = Date.parse('2026-12-05T15:00:00Z'); const SIM = require('./redis-simulado')({ reloj: () => reloj }), ADMIN = 'a'.repeat(40);
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir: SIM.pedir, ahora: () => reloj }), adminToken: ADMIN, ahora: () => reloj, frescuraMs: 720000 });
  const base = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  const J = async (u, { body, headers = {}, method } = {}) => { const r = await fetch(base + u, { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j }; };
  const ana = (await J('/admin/comercios', { body: { nombre: 'Kiosco Ana', sub: 'ana' }, headers: { Authorization: 'Bearer ' + ADMIN } })).j, aut = { Authorization: 'Bearer ' + ana.token };
  const ck = (await fetch(base + '/c/ana/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: ana.clave }) })).headers.get('set-cookie').split(';')[0];
  assert.strictEqual((await J('/ingesta', { body: { seq: 1, foto: { v: 1, negocio: { nombre: 'Ana' }, ventas: [], stock: [{ id: 1, n: 'Yerba', precio: 100, disp: 4, estado: 'ok' }], clientes: [{ id: 1, n: 'Luis', saldo: 500 }] } }, headers: aut })).s, 200);
  const precio = (b, h = {}) => J('/c/ana/api/precio', { body: b, headers: { Cookie: ck, ...h } }), pend = t => J('/ingesta/pendientes', { headers: { ...aut, ...(t ? { 'X-SP-Tipos': t } : {}) } });

  // precio con opId del celular: repetirlo devuelve el mismo cambio (200 + repetido) y no crea otro; sin opId sigue funcionando como siempre
  const op = 'prec-' + 'a'.repeat(16), r1 = await precio({ opId: op, pid: 1, precio: 120, visto: 100 }); assert.strictEqual(r1.s, 201); assert.strictEqual(r1.j.cambio.id, op); assert.strictEqual(r1.j.repetido, undefined);
  const r2 = await precio({ opId: op, pid: 1, precio: 120, visto: 100 }); assert.strictEqual(r2.s, 200); assert.strictEqual(r2.j.repetido, true); assert.strictEqual((await J('/c/ana/api/datos', { headers: { Cookie: ck } })).j.cambios.length, 1);
  // un cobro pendiente junto al precio
  assert.strictEqual((await J('/c/ana/api/cobro', { body: { opId: 'cobr-' + 'b'.repeat(16), cid: 1, monto: 100, medio: 'Efectivo', saldoVisto: 500 }, headers: { Cookie: ck } })).s, 201);
  // la cola según los tipos que el programa dice saber: sin cabecera (programa viejo) los de siempre; con la cabecera, solo esos
  const tipos = l => l.map(x => x.tipo || 'precio'); assert.deepStrictEqual(tipos((await pend()).j.pendientes), ['precio', 'cobro']);
  assert.deepStrictEqual(tipos((await pend('precio')).j.pendientes), ['precio']); assert.deepStrictEqual(tipos((await pend('precio, cobro, horario, transferencia')).j.pendientes), ['precio', 'cobro']); assert.deepStrictEqual((await pend('transferencia')).j.pendientes, [], 'tipos que el servidor no tiene');
  // confirmar: el panel recién ve "aplicado" cuando la PC lo confirma; un tipo desconocido en la confirmación se ignora
  assert.strictEqual((await J('/c/ana/api/datos', { headers: { Cookie: ck } })).j.cambios[0].estado, 'pendiente');
  const ack = await J('/ingesta/ack', { body: { resultados: [{ id: op, estado: 'aplicado' }, { id: 'x', tipo: 'transferencia', estado: 'aplicado' }] }, headers: aut }); assert.deepStrictEqual(ack.j, { ok: true, cambiados: 1 });
  assert.strictEqual((await J('/c/ana/api/datos', { headers: { Cookie: ck } })).j.cambios[0].estado, 'aplicado'); assert.deepStrictEqual(tipos((await pend()).j.pendientes), ['cobro']);
  console.log('nube-buzon OK'); srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
