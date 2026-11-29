// Horarios desde el celular: el dueño cambia un turno o copia la semana en el panel (con un opId propio), el servidor lo guarda como PENDIENTE,
// el proceso principal de la PC lo valida como el programa, lo aplica una sola vez, lo anota en el historial (canal "celular") y confirma.
// Servidor real sobre Redis simulado, datos reales (store.js en carpeta temporal), cliente real (nube.js) y aplicador real (horarios-remoto.js).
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
  const pedir = (sub, ck, b) => J('/c/' + sub + '/api/horario', { method: 'POST', headers: { Cookie: ck, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const pend = tok => J('/ingesta/pendientes', { headers: { Authorization: 'Bearer ' + tok } });

  // ---- la PC de Ana: datos reales en una carpeta temporal ----
  const hoyLocal = new Date(reloj - new Date(reloj).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const W = web(), w = W.w, T = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-hor-')), dataFile = path.join(T, 'datos.json');
  const seed = JSON.parse(w.eval('JSON.stringify(db)')), dn = f => Math.floor(Date.parse(f + 'T00:00:00Z') / 864e5), fd = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const lunesDe = f => { const n = dn(f); return fd(n - (new Date(n * 864e5).getUTCDay() + 6) % 7); }, mas = (f, n) => fd(dn(f) + n), L0 = lunesDe(hoyLocal), L1 = mas(L0, 7);
  seed.horarios = { emp: [{ id: 1, uid: 7, user: 'anita', nombre: 'Ana' }, { id: 2, uid: null, user: '', nombre: 'Beto' }], nid: 3, hist: [],
    plan: { 1: { [mas(L0, 0)]: { t: [['09:00', '17:00']] }, [mas(L0, 1)]: { t: [['22:00', '06:00']], nota: 'cubre' } }, 2: { [mas(L0, 2)]: { f: 1 } } } };
  fs.writeFileSync(dataFile, JSON.stringify(seed));
  const st = require('../store')({ dataFile, configFile: path.join(T, 'config.json'), docsDir: T, home: T }); st.load();
  const dbPC = () => JSON.parse(st.snapshot()), editarPC = f => { const o = dbPC(); f(o); const r = st.put(JSON.stringify(o), st.rev()); assert(r.ok, JSON.stringify(r)); };
  const apl = require('../horarios-remoto')({ leer: () => st.snapshot(), guardar: (s, b) => st.put(s, b), rev: () => st.rev(), ahora: () => reloj });
  let red = 'ok', perderAck = false, cfg = {};
  const enviar = async (u, o) => { if (red === 'caida') throw new TypeError('fetch failed'); if (perderAck && /\/ingesta\/ack$/.test(u)) throw new TypeError('respuesta perdida'); return fetch(u, o); };
  const aplicar = async lista => { const r = apl(lista); return r ? r.resultados : null; };
  const PC = crearPC({ leer: () => st.snapshot(), getCfg: () => cfg, setCfg: p => { cfg = { ...cfg, ...p }; }, enviar, ahora: () => reloj, programar: () => 1, cancelar: () => {}, esperar: () => 1, noEsperar: () => {}, aplicar });
  assert(PC.configurar({ url: base, token: ana.token }).ok); await PC.sincronizar();
  const celdaPC = (e, f) => ((dbPC().horarios.plan[e] || {})[f]) || null, hist = () => dbPC().horarios.hist;

  // 1) la foto: nombres y turnos de las dos semanas, nada de usuarios
  let d = await datos('ana', ckA); const Hf = d.foto.horarios; assert.deepStrictEqual(Hf.emp, [{ id: 1, nombre: 'Ana' }, { id: 2, nombre: 'Beto' }], 'solo id y nombre del empleado');
  assert(!JSON.stringify(Hf).includes('anita') && !JSON.stringify(Hf).includes('uid'), 'sin usuarios ni datos sensibles');
  assert.deepStrictEqual(Hf.semanas.map(s => s.lunes), [L0, L1]); assert.deepStrictEqual(Hf.semanas[0].plan[1][mas(L0, 0)], { t: [['09:00', '17:00']] }); assert.deepStrictEqual(Hf.semanas[0].plan[2][mas(L0, 2)], { f: 1 });
  const h0 = Hf.semanas[0].h, h1 = Hf.semanas[1].h; assert(h0 && h1); assert.deepStrictEqual(d.pedidosHorario || [], []);
  // un negocio que no usa Horarios no manda nada
  assert.deepStrictEqual((await datos('beto', ckB)).foto, null);

  // 2) validación y permisos en el servidor
  const bien = { opId: OP(1), op: 'celda', e: 2, f: mas(L0, 3), t: [['08:00', '16:00']], fr: false, nota: 'cambio', lunes: L0, vs: h0, resumen: 'Beto, jue: sin horario → 08:00–16:00' };
  assert.strictEqual((await J('/c/ana/api/horario', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bien) })).s, 401, 'sin sesión no se puede');
  assert.strictEqual((await pedir('ana', ckB, bien)).s, 401, 'la sesión de otro comercio no sirve');
  assert.strictEqual((await J('/c/ana/api/horario', { method: 'GET', headers: { Cookie: ckA } })).s, 405);
  const malos = [[{ opId: 'corto' }, 'identificador'], [{ op: 'borrar' }, 'desconocido'], [{ lunes: 'ayer' }, 'semana'], [{ vs: '' }, 'semana'], [{ resumen: 5 }, 'resumen'], [{ e: 'x' }, 'empleado'], [{ f: 'mañana' }, 'día'],
    [{ t: [['1', '2'], ['3', '4'], ['5', '6'], ['7', '8']] }, 'turnos'], [{ t: 'todo el día' }, 'turnos'], [{ nota: 'x'.repeat(121) }, 'nota'],
    [{ e: 99 }, 'no está en la grilla'], [{ f: mas(L0, 9) }, 'no es de esa semana'], [{ lunes: mas(L0, 14) }, 'no está en los datos'], [{ vs: 'vieja' }, 'cambió en el local']];
  for (const [o, txt] of malos) { const r = await pedir('ana', ckA, { ...bien, ...o }); assert([400, 404, 409].includes(r.s), JSON.stringify(o) + ' → ' + r.s); assert(r.j.error.includes(txt), r.j.error + ' ~ ' + txt); }
  assert.deepStrictEqual((await datos('ana', ckA)).pedidosHorario || [], [], 'ningún pedido inválido dejó rastro');

  reloj += 61000;   // pasa el minuto del freno de pedidos
  // 3) alta + idempotencia: doble toque, reintento y simultáneos
  const r1 = await pedir('ana', ckA, bien); assert.strictEqual(r1.s, 201); assert.strictEqual(r1.j.pedido.estado, 'pendiente'); assert.strictEqual(r1.j.repetido, false);
  const r2 = await pedir('ana', ckA, bien); assert.strictEqual(r2.s, 200); assert.strictEqual(r2.j.repetido, true);
  const r3 = await pedir('ana', ckA, { ...bien, t: [['01:00', '02:00']] }); assert.strictEqual(r3.j.pedido.resumen, bien.resumen, 'repetir el opId devuelve el original');
  const par = await Promise.all(Array.from({ length: 5 }, () => pedir('ana', ckA, { ...bien, opId: OP(9), e: 1, f: mas(L1, 0), lunes: L1, vs: h1, resumen: 'Ana, lun: x' })));
  assert.strictEqual(new Set(par.map(x => x.j.pedido.opId)).size, 1); assert((await datos('ana', ckA)).pedidosHorario.filter(p => p.lunes === L1).length === 1, 'simultáneos: un solo pedido');
  assert.strictEqual((await pedir('ana', ckA, { ...bien, opId: OP(2), e: 1, f: mas(L0, 4) })).s, 409, 'otro cambio de la misma semana con uno pendiente: espera');
  const cola = (await pend(ana.token)).j.pendientes.filter(x => x.tipo === 'horario'); assert.deepStrictEqual(cola.map(x => x.id).sort(), [OP(1), OP(9)].sort());
  assert.strictEqual((await pend(beto.token)).j.pendientes.length, 0, 'el otro comercio no ve nada'); assert.strictEqual(celdaPC(2, mas(L0, 3)), null, 'la PC todavía no aplicó nada');

  // 4) la PC aplica; se pierde el ack: sigue "pendiente" (nunca Aplicado sin el ack) y reintentar NO lo anota dos veces
  perderAck = true; await PC.consultar(); perderAck = false;
  assert.deepStrictEqual(celdaPC(2, mas(L0, 3)), { t: [['08:00', '16:00']], nota: 'cambio' }); const n1 = hist().length; assert.strictEqual(n1, 2, 'dos cambios aplicados (el de esta semana y el de la siguiente)');
  d = await datos('ana', ckA); assert.strictEqual(d.pedidosHorario.find(p => p.opId === OP(1)).estado, 'pendiente', 'sin ack no hay "Aplicado"');
  await PC.consultar(); assert.strictEqual(hist().length, n1, 'reintento tras perder el ack: no se registra dos veces');
  const hh = hist().find(x => x.txt.includes('Beto')); assert.deepStrictEqual([hh.canal, hh.quien], ['celular', 'dueño desde el celular']); assert(hh.txt.includes('sin horario') && hh.txt.includes('08:00–16:00'));
  d = await datos('ana', ckA); assert.deepStrictEqual(d.pedidosHorario.map(p => p.estado).sort(), ['aplicado', 'aplicado'], 'recién con el ack aparece Aplicado');
  await PC.sincronizar(true); d = await datos('ana', ckA); assert.notStrictEqual(d.foto.horarios.semanas[0].h, h0, 'la huella de la semana cambió'); assert.deepStrictEqual(d.foto.horarios.semanas[0].plan[2][mas(L0, 3)], { t: [['08:00', '16:00']], nota: 'cambio' });
  const h0b = d.foto.horarios.semanas[0].h, h1b = d.foto.horarios.semanas[1].h;

  // 5) conflicto: la semana cambió en la PC entre que el celular la vio y que se aplicó -> no se pisa, se rechaza con motivo
  assert.strictEqual((await pedir('ana', ckA, { ...bien, opId: OP(3), e: 1, f: mas(L0, 5), vs: h0b, t: [['10:00', '14:00']], nota: '', resumen: 'Ana, sáb' })).s, 201);
  editarPC(db => { db.horarios.plan[2][mas(L0, 6)] = { f: 1 }; });   // en el local cargaron otro día de esa semana
  await PC.consultar(); assert.strictEqual(celdaPC(1, mas(L0, 5)), null, 'no se aplicó sobre una semana que cambió');
  d = await datos('ana', ckA); const c3 = d.pedidosHorario.find(p => p.opId === OP(3)); assert.strictEqual(c3.estado, 'rechazado'); assert(c3.motivo.includes('Conflicto'));

  reloj += 61000;
  // 6) la PC valida como el programa: turnos que se pisan, entrada = salida, fecha ajena
  await PC.sincronizar(true); let hv = (await datos('ana', ckA)).foto.horarios.semanas[0].h;
  const reglas = [[{ t: [['09:00', '17:00'], ['16:00', '20:00']] }, 'se pisan'], [{ t: [['09:00', '09:00']] }, 'inválido'], [{ t: [['9', '17']] }, 'inválido']];
  let k = 10; for (const [o, txt] of reglas) {
    const rr = await pedir('ana', ckA, { ...bien, opId: OP(k++), e: 1, f: mas(L0, 5), vs: hv, nota: '', resumen: 'x', ...o }); assert.strictEqual(rr.s, 201, JSON.stringify(rr.j));
    await PC.consultar(); const p = (await datos('ana', ckA)).pedidosHorario.find(x => x.opId === OP(k - 1)); assert.strictEqual(p.estado, 'rechazado', JSON.stringify(o)); assert(p.motivo.includes(txt), p.motivo + ' ~ ' + txt);
  }
  assert.strictEqual(celdaPC(1, mas(L0, 5)), null, 'ningún rechazo cambió la grilla');
  // franco y "sin horario"
  assert.strictEqual((await pedir('ana', ckA, { ...bien, opId: OP(20), e: 1, f: mas(L0, 5), vs: hv, t: [], fr: true, nota: '', resumen: 'Ana, sáb: franco' })).s, 201); await PC.consultar();
  assert.deepStrictEqual(celdaPC(1, mas(L0, 5)), { f: 1 }); await PC.sincronizar(true); hv = (await datos('ana', ckA)).foto.horarios.semanas[0].h;
  assert.strictEqual((await pedir('ana', ckA, { ...bien, opId: OP(21), e: 1, f: mas(L0, 5), vs: hv, t: [], fr: false, nota: '', resumen: 'Ana, sáb: sin horario' })).s, 201); await PC.consultar();
  assert.strictEqual(celdaPC(1, mas(L0, 5)), null, 'sin horario borra la celda');

  reloj += 61000;
  // 7) copiar la semana: con la siguiente vacía se copia (sin las notas); si en el local la cargaron mientras tanto, conflicto
  await PC.sincronizar(true); d = await datos('ana', ckA); let [s0, s1] = d.foto.horarios.semanas;
  assert.strictEqual((await pedir('ana', ckA, { opId: OP(30), op: 'copiar', lunes: s0.lunes, vs: s0.h, vd: 'otra', reemplazar: false, resumen: 'c' })).s, 409, 'la semana siguiente cambió');
  assert.strictEqual((await pedir('ana', ckA, { opId: OP(31), op: 'copiar', lunes: s1.lunes, vs: s1.h, vd: s1.h, reemplazar: false, resumen: 'c' })).s, 400, 'solo se copia la semana actual');
  // la siguiente tiene el cambio del paso 3 (Ana, lun): hay que pedir reemplazar
  await pedir('ana', ckA, { opId: OP(32), op: 'copiar', lunes: s0.lunes, vs: s0.h, vd: s1.h, reemplazar: false, resumen: 'Semana copiada' }); await PC.consultar();
  let p32 = (await datos('ana', ckA)).pedidosHorario.find(x => x.opId === OP(32)); assert.strictEqual(p32.estado, 'rechazado'); assert(p32.motivo.includes('ya tiene horarios'), p32.motivo);
  await pedir('ana', ckA, { opId: OP(33), op: 'copiar', lunes: s0.lunes, vs: s0.h, vd: s1.h, reemplazar: true, resumen: 'Semana copiada (reemplaza)' }); await PC.consultar();
  p32 = (await datos('ana', ckA)).pedidosHorario.find(x => x.opId === OP(33)); assert.strictEqual(p32.estado, 'aplicado');
  assert.deepStrictEqual(celdaPC(1, mas(L1, 1)), { t: [['22:00', '06:00']] }, 'se copió sin la nota'); assert.deepStrictEqual(celdaPC(2, mas(L1, 3)), { t: [['08:00', '16:00']] }); assert(hist().some(x => x.txt.startsWith('Semana del') && x.canal === 'celular'));
  assert.strictEqual(dbPC().horariosCel.length >= 8, true, 'la PC lleva su registro de pedidos del celular');

  // 8) un pedido que la PC no toma en 3 días vence y no se le ofrece
  await PC.sincronizar(true); hv = (await datos('ana', ckA)).foto.horarios.semanas[0].h;
  assert.strictEqual((await pedir('ana', ckA, { ...bien, opId: OP(40), e: 1, f: mas(L0, 5), vs: hv, t: [['10:00', '12:00']], nota: '', resumen: 'Ana, sáb' })).s, 201);
  reloj += 4 * 864e5; assert.strictEqual((await datos('ana', ckA)).pedidosHorario.find(p => p.opId === OP(40)).estado, 'vencido');
  assert((await pend(ana.token)).j.pendientes.every(x => x.id !== OP(40))); await PC.consultar(); assert.strictEqual(celdaPC(1, mas(L0, 5)), null);

  // 9) una PC con el módulo sin empleados rechaza con motivo
  editarPC(db => { db.horarios.emp = []; }); const rr = apl([{ tipo: 'horario', id: OP(50), op: 'celda', e: 1, f: mas(L0, 0), lunes: L0, vs: 'x', t: [] }]); assert.strictEqual(rr.resultados[0].estado, 'rechazado');
  srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
  console.log('nube-horarios OK');
})().catch(e => { console.error(e); process.exit(1); });
