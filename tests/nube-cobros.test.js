// Cobrar una deuda desde el celular: el dueño lo pide en el panel (con un opId propio), el servidor lo guarda como PENDIENTE, el proceso
// principal de la PC lo aplica una sola vez y confirma. Servidor real sobre Redis simulado, datos reales (store.js en carpeta temporal),
// cliente real (nube.js) y aplicador real (cobros-remoto.js).
for (const k of Object.keys(process.env)) if (/^onedrive/i.test(k)) delete process.env[k];   // nunca el OneDrive real
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { web } = require('./helpers'), crearPC = require('../nube'), { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
const OP = n => 'op-' + String(n).padStart(16, '0');
(async () => {
  let reloj = Date.now(); const SIM = require('./redis-simulado')({ reloj: () => reloj }), ADMIN = 'a'.repeat(40);
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir: SIM.pedir, ahora: () => reloj }), adminToken: ADMIN, ahora: () => reloj, frescuraMs: 720000 });
  const base = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  const J = async (u, o = {}) => { const r = await fetch(base + u, o); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j }; };
  const adm = b => J('/admin/comercios', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const ana = (await adm({ nombre: 'Kiosco Ana', sub: 'ana' })).j, beto = (await adm({ nombre: 'Almacen Beto', sub: 'beto' })).j;
  const entrar = async (sub, clave) => (await fetch(base + '/c/' + sub + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave }) })).headers.get('set-cookie').split(';')[0];
  const ckA = await entrar('ana', ana.clave), ckB = await entrar('beto', beto.clave);
  const datos = async (sub, ck) => (await J('/c/' + sub + '/api/datos', { headers: { Cookie: ck } })).j;
  const cobrar = (sub, ck, b) => J('/c/' + sub + '/api/cobro', { method: 'POST', headers: { Cookie: ck, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const pend = tok => J('/ingesta/pendientes', { headers: { Authorization: 'Bearer ' + tok } });

  // ---- la PC de Ana: datos reales en una carpeta temporal ----
  const W = web(), w = W.w, T = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-cob-')), dataFile = path.join(T, 'datos.json');
  const seed = JSON.parse(w.eval('JSON.stringify(db)'));
  seed.clients = [{ id: 9001, name: 'Luis' }, { id: 9002, name: 'Marta' }, { id: 9003, name: 'Sin deuda' }];
  seed.sales = [{ id: 9001, date: new Date(reloj).toISOString(), items: [], total: 1500, pay: 'Cuenta corriente', cid: 9001, cname: 'Luis' }, { id: 9002, date: new Date(reloj).toISOString(), items: [], total: 300, pay: 'Cuenta corriente', cid: 9002, cname: 'Marta' }];
  seed.pays = []; seed.cargos = [];
  fs.writeFileSync(dataFile, JSON.stringify(seed));
  const st = require('../store')({ dataFile, configFile: path.join(T, 'config.json'), docsDir: T, home: T }); st.load();
  const dbPC = () => JSON.parse(st.snapshot()), editarPC = f => { const o = dbPC(); f(o); const r = st.put(JSON.stringify(o), st.rev()); assert(r.ok, JSON.stringify(r)); };
  const apl = require('../cobros-remoto')({ leer: () => st.snapshot(), guardar: (s, b) => st.put(s, b), rev: () => st.rev(), ahora: () => reloj }), aplicados = [];
  let red = 'ok', perderAck = false, cfg = {};
  const enviar = async (u, o) => { if (red === 'caida') throw new TypeError('fetch failed'); if (perderAck && /\/ingesta\/ack$/.test(u)) throw new TypeError('respuesta perdida'); return fetch(u, o); };
  const PC = crearPC({ leer: () => st.snapshot(), getCfg: () => cfg, setCfg: p => { cfg = { ...cfg, ...p }; }, enviar, ahora: () => reloj, programar: () => 1, cancelar: () => {}, esperar: () => 1, noEsperar: () => {},
    aplicar: async lista => { const r = apl(lista); if (!r) return null; aplicados.push(r); return r.resultados; } });
  assert(PC.configurar({ url: base, token: ana.token }).ok); await PC.sincronizar();
  const saldoPC = cid => require('../cobros-remoto').saldoDe(dbPC(), cid), paysDe = cid => dbPC().pays.filter(p => p.cid === cid);

  // 1) el panel conoce el número y el saldo de cada cliente con deuda
  let d = await datos('ana', ckA); const luis = d.foto.clientes.find(c => c.n === 'Luis'); assert.deepStrictEqual([luis.id, luis.saldo], [9001, 1500]); assert.deepStrictEqual(d.cobros, []);

  // 2) validación y permisos en el servidor
  const bien = { opId: OP(1), cid: 9001, monto: 500, medio: 'Efectivo', nota: 'a cuenta', saldoVisto: 1500 };
  assert.strictEqual((await J('/c/ana/api/cobro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bien) })).s, 401, 'sin sesión no se puede');
  assert.strictEqual((await cobrar('ana', ckB, bien)).s, 401, 'la sesión de otro comercio no sirve');
  assert.strictEqual((await J('/c/ana/api/cobro', { method: 'GET', headers: { Cookie: ckA } })).s, 405);
  const malos = [[{ opId: 'corto' }, 'identificador'], [{ monto: 0 }, 'mayor que 0'], [{ monto: -1 }, 'mayor que 0'], [{ monto: '500' }, 'mayor que 0'], [{ monto: 2e6 }, 'demasiado alto'], [{ monto: 10.555 }, 'decimales'],
    [{ monto: 1500.01 }, 'mayor que la deuda'], [{ medio: 'Cripto' }, 'cómo te pagó'], [{ cid: 'x' }, 'cliente'], [{ cid: 4242 }, 'no tiene deuda'], [{ cid: 9003 }, 'no tiene deuda'], [{ saldoVisto: -3 }, 'saldo']];
  for (const [o, txt] of malos) { const r = await cobrar('ana', ckA, { ...bien, ...o }); assert([400, 404, 409].includes(r.s), JSON.stringify(o) + ' → ' + r.s); assert(r.j.error.includes(txt), r.j.error + ' ~ ' + txt); }
  assert.deepStrictEqual((await datos('ana', ckA)).cobros, [], 'ningún pedido inválido dejó rastro');

  reloj += 61000;   // pasa el minuto del freno de pedidos
  // 3) alta + idempotencia: doble toque, reintento tras un corte y pedidos simultáneos con el mismo opId crean UN solo cobro
  const r1 = await cobrar('ana', ckA, bien); assert.strictEqual(r1.s, 201); assert.strictEqual(r1.j.cobro.estado, 'pendiente'); assert.strictEqual(r1.j.repetido, false);
  const r2 = await cobrar('ana', ckA, bien); assert.strictEqual(r2.s, 200); assert.strictEqual(r2.j.repetido, true); assert.strictEqual(r2.j.cobro.opId, OP(1));
  const r3 = await cobrar('ana', ckA, { ...bien, monto: 900 }); assert.strictEqual(r3.j.cobro.monto, 500, 'repetir el opId devuelve el original, nunca uno nuevo');
  const par = await Promise.all(Array.from({ length: 5 }, () => cobrar('ana', ckA, { ...bien, opId: OP(2), cid: 9002, monto: 100, saldoVisto: 300 })));
  assert.strictEqual(par.filter(x => x.s === 201).length + par.filter(x => x.s === 200).length, 5); assert.strictEqual(new Set(par.map(x => x.j.cobro.opId)).size, 1);
  d = await datos('ana', ckA); assert.strictEqual(d.cobros.length, 2, 'dos cobros distintos, no siete'); assert(d.cobros.every(c => c.estado === 'pendiente'));
  const cola = (await pend(ana.token)).j.pendientes; assert.deepStrictEqual(cola.map(x => [x.tipo, x.id]).sort(), [['cobro', OP(1)], ['cobro', OP(2)]].sort(), 'la PC los ve una sola vez');
  assert.strictEqual(d.foto.clientes.find(c => c.id === 9001).saldo, 1500, 'el celular NO baja la deuda por su cuenta');
  assert.strictEqual(saldoPC(9001), 1500, 'y la PC todavía no aplicó nada');
  assert.strictEqual((await pend(beto.token)).j.pendientes.length, 0, 'el otro comercio no ve nada');

  // 4) la PC aplica; se pierde el ack: sigue "pendiente" en el panel (nunca Confirmado sin el ack) y al reintentar NO se suma dos veces
  perderAck = true; await PC.consultar(); perderAck = false;
  assert.strictEqual(paysDe(9001).length, 1, 'la PC ya guardó el pago'); assert.strictEqual(saldoPC(9001), 1000);
  d = await datos('ana', ckA); assert.strictEqual(d.cobros.find(c => c.opId === OP(1)).estado, 'pendiente', 'sin ack no hay "Confirmado"');
  await PC.consultar();
  assert.strictEqual(paysDe(9001).length, 1, 'reintento tras perder el ack: no se registra dos veces'); assert.strictEqual(saldoPC(9001), 1000); assert.strictEqual(paysDe(9002).length, 1);
  const pago = paysDe(9001)[0]; assert.deepStrictEqual([pago.amount, pago.method, pago.origen, pago.opId, pago.note, pago.caja], [500, 'Efectivo', 'celular', OP(1), 'a cuenta', undefined]);
  d = await datos('ana', ckA); assert.deepStrictEqual(d.cobros.map(c => c.estado).sort(), ['aplicado', 'aplicado'], 'recién con el ack aparece confirmado');
  assert.strictEqual((await pend(ana.token)).j.pendientes.length, 0);
  await PC.sincronizar(true); assert.strictEqual((await datos('ana', ckA)).foto.clientes.find(c => c.id === 9001).saldo, 1000, 'la deuda del panel baja con la sincronización');
  // el mismo ack repetido no cambia nada
  assert.strictEqual((await J('/ingesta/ack', { method: 'POST', headers: { Authorization: 'Bearer ' + ana.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ resultados: [{ id: OP(1), tipo: 'cobro', estado: 'rechazado', motivo: 'x' }] }) })).s, 200);
  assert.strictEqual((await datos('ana', ckA)).cobros.find(c => c.opId === OP(1)).estado, 'aplicado', 'lo ya resuelto no se pisa');

  // 5) corte de red al enviar: el celular reintenta con el mismo opId y no hay doble cobro
  const op3 = { opId: OP(3), cid: 9001, monto: 200, medio: 'Transferencia', nota: '', saldoVisto: 1000 };
  assert.strictEqual((await cobrar('ana', ckA, op3)).s, 201); assert.strictEqual((await cobrar('ana', ckA, op3)).s, 200);
  red = 'caida'; await PC.consultar(); red = 'ok'; assert.strictEqual(paysDe(9001).length, 1, 'sin red la PC no aplica nada');
  await PC.consultar(); assert.strictEqual(paysDe(9001).length, 2); assert.strictEqual(saldoPC(9001), 800);

  reloj += 61000;
  // 6) la deuda cambió en el local entretanto -> "Requiere revisión" (no se aplica solo)
  assert.strictEqual((await cobrar('ana', ckA, { opId: OP(4), cid: 9001, monto: 700, medio: 'Efectivo', nota: '', saldoVisto: 1000 })).s, 201);   // el panel todavía veía 1000 (la foto de antes)
  editarPC(db => db.pays.push({ id: 9999, date: new Date(reloj).toISOString(), cid: 9001, amount: 400, method: 'Efectivo' }));   // en el local cobraron 400: quedan 400
  await PC.consultar(); assert.strictEqual(paysDe(9001).length, 3, 'solo el pago del local: el del celular no se aplicó');
  d = await datos('ana', ckA); const c4 = d.cobros.find(c => c.opId === OP(4)); assert.strictEqual(c4.estado, 'revision'); assert(c4.motivo.includes('cambió'));

  // 7) rechazo con motivo: el cliente ya no existe en el local
  assert.strictEqual((await cobrar('ana', ckA, { opId: OP(5), cid: 9002, monto: 50, medio: 'Otro', nota: '', saldoVisto: 200 })).s, 201);
  editarPC(db => { db.clients = db.clients.filter(c => c.id !== 9002); });
  await PC.consultar(); d = await datos('ana', ckA); const c5 = d.cobros.find(c => c.opId === OP(5)); assert.strictEqual(c5.estado, 'rechazado'); assert(c5.motivo.includes('ya no existe'));
  assert.strictEqual(paysDe(9002).length, 1, 'el cobro rechazado no movió plata');

  reloj += 61000;
  // 8) rechazo por monto mayor a la deuda real de la PC (el celular veía una deuda vieja)
  await PC.sincronizar(true);
  editarPC(db => { db.cargos.push({ id: 9100, cid: 9003, date: new Date(reloj).toISOString(), desc: 'Saldo', amount: 100 }); });
  await PC.sincronizar(true); assert.strictEqual((await cobrar('ana', ckA, { opId: OP(6), cid: 9003, monto: 100, medio: 'Efectivo', nota: '', saldoVisto: 100 })).s, 201);
  editarPC(db => { db.cargos = [{ id: 9101, cid: 9003, date: new Date(reloj).toISOString(), desc: 'Saldo', amount: 60 }]; });
  await PC.consultar(); d = await datos('ana', ckA); const c6 = d.cobros.find(c => c.opId === OP(6)); assert.strictEqual(c6.estado, 'revision', 'la deuda bajó de 100 a 60: revisión'); assert.strictEqual(paysDe(9003).length, 0);

  // 9) vencimiento: si la PC no lo toma en 3 días queda "vencido", sale de la cola y la PC no lo aplica
  assert.strictEqual((await cobrar('ana', ckA, { opId: OP(7), cid: 9001, monto: 10, medio: 'Efectivo', nota: '', saldoVisto: 400 })).s, 201);
  reloj += 4 * 864e5;
  d = await datos('ana', ckA); assert.strictEqual(d.cobros.find(c => c.opId === OP(7)).estado, 'vencido');
  assert((await pend(ana.token)).j.pendientes.every(x => x.id !== OP(7)), 'ya no se le ofrece a la PC'); const antes = paysDe(9001).length; await PC.consultar(); assert.strictEqual(paysDe(9001).length, antes);

  // 10) el cobro va al comercio del panel: Beto no puede cobrar a un cliente de Ana ni ve sus cobros
  assert.strictEqual((await cobrar('beto', ckB, { opId: OP(8), cid: 9001, monto: 10, medio: 'Efectivo', nota: '', saldoVisto: 400 })).s, 404, 'Beto no tiene ese cliente');
  assert.deepStrictEqual((await datos('beto', ckB)).cobros || [], [], 'Beto no ve cobros de Ana');
  assert.strictEqual(dbPC().cobrosCel.length >= 5, true, 'la PC lleva su registro de cobros del celular');
  srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
  console.log('nube-cobros OK');
})().catch(e => { console.error(e); process.exit(1); });
