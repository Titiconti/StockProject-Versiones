// Multi-local fase 1, revisión de seguridad: acceso decidido por la pertenencia atómica de cada local (no por una lista que puede quedar vieja),
// topes y altas sin carreras, clave de la cuenta propia (con cierre de sesiones), salida del local desde su PC y nada a medias si algo falla.
const assert = require('assert'), { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
const err0 = console.error; console.error = (...a) => { if (!/^\[error\]/.test(String(a[0]))) err0(...a); };
console.log = (log => (...a) => { if (!/^\[(admin|registro|cuenta|vincular)\]/.test(String(a[0]))) log(...a); })(console.log);
(async () => {
  const sec = n => !process.env.SEC || process.env.SEC.split(',').includes(String(n));   // SEC=2,3 corre solo esas secciones
  let reloj = Date.parse('2026-11-30T12:00:00Z'), falla = null; const reservas = []; const SIM = require('./redis-simulado')({ reloj: () => reloj }), ADMIN = 'a'.repeat(40);
  const pedir = async (u, o) => { await new Promise(r => setImmediate(r));   // cede el turno en cada comando de la base: los pedidos en paralelo se mezclan como en producción
    const cuerpo = String(o.body); if (falla && (typeof falla === 'function' ? falla(cuerpo) : cuerpo.includes(falla))) { falla = null; throw new TypeError('fetch failed'); } reservas.push(...(cuerpo.includes('reservado:') ? [cuerpo] : [])); return SIM.pedir(u, o); };
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir, ahora: () => reloj }), adminToken: ADMIN, ahora: () => reloj, confiarProxy: true, frescuraMs: 720000 });
  const base = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  let ipN = 0; const ip = () => '10.1.' + Math.floor(++ipN / 250) + '.' + (ipN % 250 + 1);
  const J = async (u, { body, headers = {}, method } = {}) => { const r = await fetch(base + u, { method: method || (body !== undefined ? 'POST' : 'GET'), headers: { 'X-Forwarded-For': ip(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, t, r }; };
  const reg = async n => (await J('/registro', { body: { nombre: n } })).j, aut = c => ({ Authorization: 'Bearer ' + c.token });
  const entrar = async (ruta, clave) => { const r = await J(ruta + '/api/login', { body: { clave } }); return { s: r.s, ck: (r.r.headers.get('set-cookie') || '').split(';')[0] }; };
  const enviar = (c, n) => J('/ingesta', { body: { seq: ++seq, foto: { v: 1, negocio: { nombre: n }, ventas: [], stock: [{ id: 1, n: 'Café ' + n, precio: 100, disp: 4, estado: 'ok' }] } }, headers: aut(c) });
  let seq = 1000; const adm = async () => (await J('/admin/comercios', { headers: { Authorization: 'Bearer ' + ADMIN } })).j;
  const nuevaCuenta = async nombre => { const c = await reg(nombre); await enviar(c, nombre); const r = await J('/cuenta-instalacion', { body: { local: 'Centro' }, headers: aut(c) }); assert.strictEqual(r.s, 201, r.t); const ck = (await entrar('/cuenta/' + r.j.cuenta.sub, c.clave)).ck; return { c, cta: r.j.cuenta, base: '/cuenta/' + r.j.cuenta.sub, ck }; };
  const codigo = async (cu, sinSalto) => { if (!sinSalto) reloj += 61 * 60000; const k = await J(cu.base + '/api/vincular', { body: {}, headers: { Cookie: cu.ck } }); assert.strictEqual(k.s, 201, k.t); return k.j.codigo; };
  const locales = async cu => (await J(cu.base + '/api/datos', { headers: { Cookie: cu.ck } })).j.cuenta.locales;
  const snap = pref => [...SIM.R.entries()].filter(([k]) => k.startsWith(pref)), poner = es => es.forEach(([k, v]) => SIM.R.set(k, v));

  if (sec(1)) {
  // 1) desvincular corta el acceso aunque la lista de la cuenta quede vieja (carrera de escrituras): se decide por la pertenencia del local
  const A = await nuevaCuenta('Kiosco Ana'), beto = await reg('Almacen Beto'); await enviar(beto, 'Beto');
  assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(A), local: 'Pichincha' }, headers: aut(beto) })).s, 200);
  assert.strictEqual((await J(A.base + '/api/local', { body: { local: beto.id }, headers: { Cookie: A.ck } })).s, 200); assert.strictEqual((await J(A.base + '/api/datos', { headers: { Cookie: A.ck } })).j.foto.stock[0].n, 'Café Beto');
  const viejo = snap('sp:cuenta:').concat(snap('sp:slot:')); assert.strictEqual((await J(A.base + '/api/desvincular', { body: { local: beto.id }, headers: { Cookie: A.ck } })).s, 200);
  poner(viejo);   // lo que dejaría una escritura perdida: la lista (o el lugar) de la cuenta sigue nombrando a Beto
  const dv = await J(A.base + '/api/datos', { headers: { Cookie: A.ck } }); assert.notStrictEqual(dv.j && dv.j.foto && dv.j.foto.stock[0].n, 'Café Beto', 'la sesión no puede seguir mirando un local que salió');
  assert.strictEqual((await J(A.base + '/api/local', { body: { local: beto.id }, headers: { Cookie: A.ck } })).s, 404, 'ni volver a elegirlo');
  assert.strictEqual((await J(A.base + '/api/precio', { body: { pid: 1, precio: 120, visto: 100 }, headers: { Cookie: A.ck } })).s !== 201 || (await J('/ingesta/pendientes', { headers: aut(beto) })).j.pendientes.length === 0, true, 'y no le puede mandar pedidos');
  assert(!(await locales(A)).some(l => l.id === beto.id), 'tampoco figura en el selector');

  }
  if (sec(2)) {
  // 2) concurrencia: un comercio no puede quedar en dos cuentas, ni una cuenta pasar de 10 locales
  const x = await reg('Local Doble'); const conv = await Promise.all([J('/cuenta-instalacion', { body: {}, headers: aut(x) }), J('/cuenta-instalacion', { body: {}, headers: aut(x) })]);
  assert.deepStrictEqual(conv.map(r => r.s).sort(), [201, 409], 'convertir en paralelo: una sola cuenta'); assert.strictEqual((await adm()).filter(c => c.cuenta).filter(c => c.id === x.id).length, 1);
  const B = await nuevaCuenta('Heladeria Sol'), y = await reg('Local Y'), c1 = await codigo(B), c2 = await codigo(B, true);
  const dup = await Promise.all([J('/vincular', { body: { codigo: c1, local: 'Uno' }, headers: aut(y) }), J('/vincular', { body: { codigo: c2, local: 'Dos' }, headers: aut(y) })]);
  assert.deepStrictEqual(dup.map(r => r.s).sort(), [200, 409], 'el mismo comercio unido por dos códigos a la vez: entra una sola vez'); assert.strictEqual((await locales(B)).filter(l => l.id === y.id).length, 1);
  while ((await locales(B)).length < 8) { assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(B), local: 'L' + ipN } })).s, 201); }
  const cods = []; for (let i = 0; i < 4; i++) cods.push(await codigo(B, i > 0));
  const par = await Promise.all(cods.map((k, i) => J('/vincular', { body: { codigo: k, local: 'Carrera ' + i } }))); const ok = par.filter(r => r.s === 201).length;
  assert.strictEqual(ok, 2, 'con 8 locales solo entran 2 más aunque lleguen 4 a la vez: ' + par.map(r => r.s)); assert.strictEqual((await locales(B)).length, 10); assert.strictEqual((await adm()).filter(c => c.cuenta === B.cta.id).length, 10, 'la cuenta y los comercios coinciden');
  assert(par.filter(r => r.s !== 201).every(r => r.s === 409), 'los que no entraron reciben 409');

  }
  if (sec(3)) {
  // 3) la clave de la cuenta se puede cambiar (cierra sus sesiones) y sigue a la del comercio que la originó mientras no tenga una propia
  const C = await nuevaCuenta('Verduleria Carlos'), ck2 = (await entrar(C.base, C.c.clave)).ck;
  const cc = await J(C.base + '/api/clave', { body: { actual: C.c.clave, nueva: 'Cuenta-Nueva-2026' }, headers: { Cookie: C.ck } }); assert.strictEqual(cc.s, 200, cc.t);
  assert.strictEqual((await J(C.base + '/api/datos', { headers: { Cookie: C.ck } })).s, 200, 'la sesión que cambió la clave sigue'); assert.strictEqual((await J(C.base + '/api/datos', { headers: { Cookie: ck2 } })).s, 401, 'las demás se cierran');
  assert.strictEqual((await entrar(C.base, C.c.clave)).s, 401, 'la clave vieja ya no abre la cuenta'); assert.strictEqual((await entrar(C.base, 'Cuenta-Nueva-2026')).s, 200);
  assert.strictEqual((await J(C.base + '/api/clave', { body: { actual: 'mala-mala-123', nueva: 'Otra-Clave-2026' }, headers: { Cookie: C.ck } })).s, 401, 'pide la clave actual'); assert.strictEqual((await J(C.base + '/api/clave', { body: { actual: 'Cuenta-Nueva-2026', nueva: 'corta' }, headers: { Cookie: C.ck } })).s, 400);
  assert.strictEqual((await entrar('/c/' + C.c.sub, C.c.clave)).s, 200, 'la clave del comercio no cambió');
  const D = await nuevaCuenta('Panaderia Dora'), ckD2 = (await entrar(D.base, D.c.clave)).ck, ckDc = (await entrar('/c/' + D.c.sub, D.c.clave)).ck;
  const cd = await J('/c/' + D.c.sub + '/api/clave', { body: { actual: D.c.clave, nueva: 'Panel-Nuevo-2026' }, headers: { Cookie: ckDc } }); assert.strictEqual(cd.s, 200, cd.t);
  assert.strictEqual((await entrar(D.base, D.c.clave)).s, 401, 'si cambia la clave del comercio original, la vieja no sigue abriendo la cuenta'); assert.strictEqual((await J(D.base + '/api/datos', { headers: { Cookie: ckD2 } })).s, 401, 'y se cierran sus sesiones'); assert.strictEqual((await entrar(D.base, 'Panel-Nuevo-2026')).s, 200);
  const via = await J('/clave-instalacion', { body: { nueva: 'Desde-La-PC-2026' }, headers: aut(D.c) }); assert.strictEqual(via.s, 200); assert.strictEqual((await entrar(D.base, 'Panel-Nuevo-2026')).s, 401, 'también si se cambia desde el programa'); assert.strictEqual((await entrar(D.base, 'Desde-La-PC-2026')).s, 200);

  }
  if (sec(4)) {
  // 4) el administrador de la PC del local puede sacarlo de la cuenta (no borra datos y la cuenta recibe un aviso)
  const E = await nuevaCuenta('Ferreteria Eli'), loc = await reg('Ferreteria Norte'); await enviar(loc, 'Norte'); assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(E), local: 'Norte' }, headers: aut(loc) })).s, 200);
  assert.strictEqual((await J('/desvincular-instalacion', { body: {} })).s, 401, 'pide token'); assert.strictEqual((await J('/desvincular-instalacion', { method: 'GET', headers: aut(loc) })).s, 405);
  const sal = await J('/desvincular-instalacion', { body: {}, headers: aut(loc) }); assert.strictEqual(sal.s, 200, sal.t); assert.strictEqual((await J('/desvincular-instalacion', { body: {}, headers: aut(loc) })).s, 409, 'ya no pertenece a ninguna cuenta');
  assert((await locales(E)).every(l => l.id !== loc.id), 'sale de la cuenta'); const av = (await J(E.base + '/api/datos', { headers: { Cookie: E.ck } })).j.cuenta.avisos; assert(av.length === 1 && /Norte/.test(av[0].texto) && /salió/.test(av[0].texto), JSON.stringify(av));
  assert.strictEqual((await entrar('/c/' + loc.sub, loc.clave)).s, 200, 'el local conserva su panel y su clave'); assert.strictEqual((await enviar(loc, 'Norte')).s, 200);
  assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(E), local: 'Norte otra vez' }, headers: aut(loc) })).s, 200, 'y se puede volver a unir');

  }
  if (sec(5)) {
  // 5) si algo falla después de usar el código, no queda nada a medias y el código sigue sirviendo
  const F = await nuevaCuenta('Libreria Fede'), z = await reg('Libreria Sur'), kz = await codigo(F);
  falla = b => /"sp:loc:/.test(b) && /NX/.test(b); const roto = await J('/vincular', { body: { codigo: kz, local: 'Sur' }, headers: aut(z) }); assert(roto.s >= 500 || roto.s === 409, 'falló: ' + roto.s);   // falla justo al marcar la pertenencia, con el lugar ya reservado
  assert(![...SIM.R.entries()].some(([k, v]) => k.startsWith('sp:slot:' + F.cta.id + ':') && /^reservado/.test(v)), 'el lugar reservado se libera si la unión falla');
  assert((await locales(F)).every(l => l.id !== z.id), 'no quedó unido a medias'); assert(!(await adm()).find(c => c.id === z.id).cuenta);
  assert.strictEqual((await J('/vincular', { body: { codigo: kz, local: 'Sur' }, headers: aut(z) })).s, 200, 'el mismo código se puede reintentar');
  const w = await reg('Libreria Este'), kw = await codigo(F); falla = 'cuenta:'; const roto2 = await J('/cuenta-instalacion', { body: {}, headers: aut(w) }); falla = null; assert(roto2.s >= 500 || roto2.s === 409);
  assert.strictEqual((await J('/cuenta-instalacion', { body: {}, headers: aut(w) })).s, 201, 'convertir falló a medias: se puede reintentar sin quedar bloqueado');
  }
  if (sec(6)) {
  // 6) el lugar reservado dura poco (si el proceso muere se libera solo) y una cuenta llena no gasta el cupo de altas de nadie
  const G = await nuevaCuenta('Optica Gaby'), g1 = await reg('Optica Centro'), kg = await codigo(G); reservas.length = 0;
  assert.strictEqual((await J('/vincular', { body: { codigo: kg, local: 'Centro 2' }, headers: aut(g1) })).s, 200);
  assert(reservas.length >= 1 && reservas.every(r => /"PX"/.test(r) && /"NX"/.test(r)), 'toda reserva se escribe con vencimiento: ' + reservas); assert(![...SIM.vence.keys()].some(k => k.startsWith('sp:slot:' + G.cta.id + ':')), 'confirmada la unión, el lugar queda sin vencimiento');
  const lugares = () => [...SIM.R.entries()].filter(([k]) => k.startsWith('sp:slot:' + G.cta.id + ':')).length;
  for (let n = 3; n <= 10; n++) SIM.R.set('sp:slot:' + G.cta.id + ':' + n, 'reservado:' + (reloj - 1));   // reservas de procesos que murieron (en el almacén de archivos no vencen solas)
  const g2 = await reg('Optica Norte'); assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(G), local: 'Norte' }, headers: aut(g2) })).s, 200, 'una reserva vencida se reutiliza'); assert((await locales(G)).length === 3);
  for (let n = 4; n <= 10; n++) SIM.R.set('sp:slot:' + G.cta.id + ':' + n, 'reservado:' + (reloj + 60000));   // reservas todavía vigentes
  const g3 = await reg('Optica Sur'); assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(G, true), local: 'Sur' }, headers: aut(g3) })).s, 409, 'una reserva vigente ocupa el lugar'); assert((await locales(G)).length === 3);
  for (let n = 4; n <= 10; n++) SIM.R.delete('sp:slot:' + G.cta.id + ':' + n);
  const H = await nuevaCuenta('Optica Hugo'), kh = await codigo(H); while ((await locales(H)).length < 10) assert.strictEqual((await J('/vincular', { body: { codigo: await codigo(H, true), local: 'H' + ipN } })).s, 201);
  const fijo = { 'X-Forwarded-For': '9.9.9.9' }; for (let i = 0; i < 5; i++) assert.strictEqual((await J('/vincular', { body: { codigo: kh, local: 'Once' }, headers: fijo })).s, 409, 'cuenta llena');
  for (let i = 0; i < 3; i++) assert.strictEqual((await J('/registro', { body: { nombre: 'Comercio ' + i }, headers: fijo })).s, 201, 'los intentos contra una cuenta llena no gastaron el cupo de altas de esa conexión');
  }
  console.log('nube-cuentas-seguridad OK'); srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
