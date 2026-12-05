// Buzón de pedidos del servidor (nube/buzon.js): lo común a todos los tipos (opId sin duplicar, cupo, cola, confirmación, vencimiento, tipo desconocido).
// Se prueba con un tipo de juguete (basta con su definición) y con los tipos reales precio y cobro. Almacén en carpeta temporal; sin red.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { crearBuzon } = require('../nube/buzon'), { archivos } = require('../nube/almacen'), { ErrorHttp } = require('../nube/sync'), { precio, cobro, horario } = require('../nube/pedidos');
const OP = n => 'op-' + String(n).padStart(16, '0'), DIA = 864e5;
(async () => {
  let reloj = Date.parse('2026-12-05T15:00:00Z');
  const almacen = archivos(fs.mkdtempSync(path.join(os.tmpdir(), 'sp-buzon-')));
  const K = { cmds: id => 'cmds:' + id, cola: h => 'cola:' + h, cmdv: id => 'cmdv:' + id, cobron: id => 'cobron:' + id, cobro: (id, n) => 'cobro:' + id + ':' + n, copid: (id, o) => 'copid:' + id + ':' + o,
    hon: id => 'horn:' + id, hor: (id, n) => 'hor:' + id + ':' + n, hopid: (id, o) => 'hopid:' + id + ':' + o, noton: id => 'noton:' + id, nota: (id, n) => 'nota:' + id + ':' + n, notopid: (id, o) => 'notopid:' + id + ':' + o };
  // Tipo de juguete (kind items, vence al día, máximo 2 pendientes): TODO lo que hace falta para un tipo nuevo.
  const nota = { nombre: 'nota', kind: 'items', claves: { contador: 'noton', item: 'nota', opid: 'notopid' }, visibles: 10, maxPendientes: 2, venceDias: 1, estados: ['aplicado', 'rechazado'], motivoMax: 50, quien: 'dueño (celular)', cupoMsg: 'Demasiadas notas pendientes',
    validar: b => { if (typeof b.opId !== 'string' || b.opId.length < 16) throw new ErrorHttp(400, 'Falta el identificador'); if (typeof b.texto !== 'string' || !b.texto) throw new ErrorHttp(400, 'Falta el texto'); },
    item: b => ({ texto: b.texto }), publico: it => ({ opId: it.opId, texto: it.texto }), colaItem: it => ({ tipo: 'nota', id: it.opId, texto: it.texto, cuando: it.cuando }) };
  const baseDe = async () => ({ stock: [{ id: 1, n: 'Yerba' }], clientes: [{ id: 1, n: 'Luis', saldo: 500 }] });
  const buzon = crearBuzon({ almacen, K, ahora: () => reloj, ErrorHttp, baseDe, nuevoId: () => 'p_' + Math.random().toString(16).slice(2, 10), tipos: [precio, cobro, horario, nota] });
  const c = { id: 'store_001', tokenHash: 'hash1' }, d = { id: 'store_002', tokenHash: 'hash2' };

  // 1) tipo nuevo: se recibe, queda pendiente y aparece en la cola y en la lista del panel
  let r = await buzon.recibir(c, 'nota', { opId: OP(1), texto: 'hola' }); assert.strictEqual(r.repetido, false); assert.deepStrictEqual([r.pedido.estado, r.pedido.texto], ['pendiente', 'hola']);
  assert.deepStrictEqual((await buzon.cola('hash1', ['nota'])).map(x => x.id), [OP(1)]); assert.strictEqual((await buzon.listar(c, 'nota')).length, 1);
  assert.deepStrictEqual(await buzon.cola('hash1'), [], 'sin la cabecera de tipos, un tipo nuevo no se le ofrece a un programa viejo'); assert.strictEqual(await buzon.cola('hash-que-no-existe'), null, 'comercio sin cola');
  assert.strictEqual(Number(await almacen.leer(K.cmdv(c.id))), 1, 'sube el contador de novedades');

  // 2) doble envío y envíos simultáneos con el mismo opId: un solo pedido
  r = await buzon.recibir(c, 'nota', { opId: OP(1), texto: 'otra cosa' }); assert.strictEqual(r.repetido, true); assert.strictEqual(r.pedido.texto, 'hola', 'devuelve el original');
  const par = await Promise.all(Array.from({ length: 5 }, () => buzon.recibir(d, 'nota', { opId: OP(2), texto: 'par' }))); assert.strictEqual(new Set(par.map(x => x.pedido.opId)).size, 1); assert.strictEqual((await buzon.listar(d, 'nota')).length, 1, 'cinco iguales a la vez: uno solo');
  assert.strictEqual((await buzon.cola('hash1', ['nota'])).length, 1, 'y el otro comercio no se mezcla');

  // 3) validación, cupo de pendientes y tipo desconocido
  await assert.rejects(() => buzon.recibir(c, 'nota', { opId: OP(3) }), e => e.estado === 400); await assert.rejects(() => buzon.recibir(c, 'transferencia', { opId: OP(3) }), e => e.estado === 404 && /desconocido/.test(e.message));
  await buzon.recibir(c, 'nota', { opId: OP(4), texto: 'dos' }); await assert.rejects(() => buzon.recibir(c, 'nota', { opId: OP(5), texto: 'tres' }), e => e.estado === 429 && /Demasiadas/.test(e.message));
  r = await buzon.recibir(c, 'nota', { opId: OP(4), texto: 'dos' }); assert.strictEqual(r.repetido, true, 'un repetido no cuenta contra el cupo');

  // 4) confirmar: solo la PC lo pasa a aplicado; repetir la confirmación (ack perdido) no cambia nada; estados inválidos se rechazan
  assert.strictEqual((await buzon.listar(c, 'nota')).find(x => x.opId === OP(1)).estado, 'pendiente', 'sin confirmación de la PC no hay "aplicado"');
  assert.strictEqual(await buzon.confirmar(c, [{ id: OP(1), tipo: 'nota', estado: 'aplicado', motivo: '' }, { id: OP(4), tipo: 'nota', estado: 'rechazado', motivo: 'x'.repeat(80) }]), 2);
  let l = await buzon.listar(c, 'nota'); assert.deepStrictEqual(l.map(x => x.estado).sort(), ['aplicado', 'rechazado']); assert.strictEqual(l.find(x => x.opId === OP(4)).motivo.length, 50, 'motivo recortado');
  assert.strictEqual(await buzon.confirmar(c, [{ id: OP(1), tipo: 'nota', estado: 'rechazado', motivo: 'tarde' }]), 0, 'lo ya resuelto no se toca'); assert.strictEqual((await buzon.listar(c, 'nota')).find(x => x.opId === OP(1)).estado, 'aplicado');
  assert.strictEqual(await buzon.confirmar(c, [{ id: 'nada', tipo: 'nota', estado: 'aplicado' }, { id: OP(9), tipo: 'otro-tipo-desconocido', estado: 'aplicado' }]), 0, 'un id o un tipo desconocidos se ignoran');
  for (const malo of [[{ id: OP(1), tipo: 'nota', estado: 'revision' }], [{ id: OP(1), tipo: 'nota' }], [5], 'x', Array.from({ length: 51 }, () => ({ id: 'a', estado: 'aplicado' }))]) await assert.rejects(() => buzon.confirmar(c, malo), e => e.estado === 400);
  assert.deepStrictEqual(await buzon.cola('hash1', ['nota']), [], 'lo resuelto sale de la cola');

  // 5) vencimiento: un tipo que vence deja de ofrecerse a la PC y se muestra "vencido"; uno que no vence (precio) queda pendiente para siempre
  await buzon.recibir(c, 'nota', { opId: OP(6), texto: 'vence' }); const pr = await buzon.recibir(c, 'precio', { pid: 1, precio: 120, visto: 100 }); assert.strictEqual(pr.pedido.estado, 'pendiente'); assert(/^p_/.test(pr.pedido.id), 'sin opId, el servidor le pone el número');
  reloj += 2 * DIA; assert.strictEqual((await buzon.listar(c, 'nota')).find(x => x.opId === OP(6)).estado, 'vencido'); assert.deepStrictEqual((await buzon.cola('hash1', ['nota', 'precio'])).map(x => x.id), [pr.pedido.id], 'solo el precio sigue en la cola');
  assert.strictEqual((await buzon.listar(c, 'precio'))[0].estado, 'pendiente', 'los precios no vencen'); reloj += 400 * DIA; assert.strictEqual((await buzon.listar(c, 'precio'))[0].estado, 'pendiente');
  assert.strictEqual(await buzon.confirmar(c, [{ id: OP(6), tipo: 'nota', estado: 'aplicado' }]), 1, 'si la PC igual lo aplicó, queda lo que pasó de verdad'); assert.strictEqual((await buzon.listar(c, 'nota')).find(x => x.opId === OP(6)).estado, 'aplicado');
  const ped = await buzon.recibir(c, 'nota', { opId: OP(7), texto: 'otra' }); reloj += 2 * DIA; await buzon.recibir(c, 'nota', { opId: OP(8), texto: 'y otra' }); assert.strictEqual((await buzon.listar(c, 'nota')).find(x => x.opId === OP(7)).estado, 'vencido', 'un vencido no ocupa lugar en el cupo');

  // 6) precios con opId del celular: repetirlo no crea otro cambio; una baja pendiente se resuelve con pend + accion; un precio sin cambiar de producto no se repite mientras está pendiente
  const o1 = 'pre-' + OP(10); r = await buzon.recibir(d, 'precio', { opId: o1, pid: 1, precio: 130, visto: 100 }); assert.strictEqual(r.pedido.id, o1); r = await buzon.recibir(d, 'precio', { opId: o1, pid: 1, precio: 130, visto: 100 }); assert.strictEqual(r.repetido, true); assert.strictEqual((await buzon.listar(d, 'precio')).length, 1);
  await assert.rejects(() => buzon.recibir(d, 'precio', { pid: 1, precio: 140, visto: 100 }), e => e.estado === 409 && /pendiente/.test(e.message));
  r = await buzon.recibir(d, 'precio', { pid: 1, pend: 7, accion: 'aprobar' }); assert.deepStrictEqual([r.pedido.pend, r.pedido.accion], [7, 'aprobar']); await assert.rejects(() => buzon.recibir(d, 'precio', { pid: 1, pend: 7, accion: 'rechazar' }), e => e.estado === 409);
  const colaP = await buzon.cola('hash2'); assert.deepStrictEqual(colaP.map(x => [x.id, x.pend || null]), [[o1, null], [r.pedido.id, 7]], 'los precios viajan sin "tipo" (programas viejos)'); assert(colaP.every(x => !('tipo' in x)));

  // 7) cobro (tipo real): validación contra los datos del local, y la cola lo ofrece solo a programas que lo saben aplicar
  await assert.rejects(() => buzon.recibir(c, 'cobro', { opId: OP(20), cid: 1, monto: 900, medio: 'Efectivo' }), e => e.estado === 400 && /mayor que la deuda/.test(e.message));
  r = await buzon.recibir(c, 'cobro', { opId: OP(20), cid: 1, monto: 200, medio: 'Efectivo', saldoVisto: 500 }); assert.strictEqual(r.pedido.estado, 'pendiente'); assert.strictEqual(r.pedido.cn, 'Luis');
  assert.deepStrictEqual((await buzon.cola('hash1')).map(x => x.tipo || 'precio'), ['precio', 'cobro'], 'sin cabecera: los tipos de siempre (precio, cobro, horario)'); assert.deepStrictEqual((await buzon.cola('hash1', ['precio'])).map(x => x.tipo || 'precio'), ['precio'], 'un programa que solo sabe precios no recibe cobros');
  console.log('buzon OK');
})().catch(e => { console.error(e); process.exit(1); });
