// Multi-local, fase 1: cuenta del dueño, vinculación de locales por código y selector de local. Servidor real sobre Redis simulado.
// Los comercios que no usan cuentas no cambian (login, ingesta, cola); una cuenta nunca ve ni toca un local ajeno.
const assert = require('assert'), { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
console.log = (log => (...a) => { if (!/^\[(admin|registro|cuenta|vincular)\]/.test(String(a[0]))) log(...a); })(console.log);
(async () => {
  let reloj = Date.parse('2026-11-30T12:00:00Z'); const SIM = require('./redis-simulado')({ reloj: () => reloj }), ADMIN = 'a'.repeat(40);
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir: SIM.pedir, ahora: () => reloj }), adminToken: ADMIN, ahora: () => reloj, confiarProxy: true, frescuraMs: 720000 });
  const base = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  let ipN = 0; const ip = () => '10.0.' + Math.floor(++ipN / 250) + '.' + (ipN % 250 + 1);
  const J = async (u, { body, headers = {}, method, redirect } = {}) => { const r = await fetch(base + u, { method: method || (body !== undefined ? 'POST' : 'GET'), redirect, headers: { 'X-Forwarded-For': ip(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, t, r }; };
  const reg = async nombre => (await J('/registro', { body: { nombre } })).j, aut = c => ({ Authorization: 'Bearer ' + c.token });
  const entrar = async (ruta, clave) => { const r = await J(ruta + '/api/login', { body: { clave } }); return { s: r.s, ck: (r.r.headers.get('set-cookie') || '').split(';')[0] }; };
  const foto = (n, stock) => ({ v: 1, negocio: { nombre: n }, ventas: [], stock: [{ id: 1, n: stock, precio: 100, disp: 4, estado: 'ok' }] });
  const enviar = (c, seq, n, stock) => J('/ingesta', { body: { seq, foto: foto(n, stock) }, headers: aut(c) });
  const ana = await reg('Kiosco Ana'), beto = await reg('Almacen Beto'), carlos = await reg('Verduleria Carlos');
  for (const [c, n, s] of [[ana, 'Kiosco Ana', 'Café Ana'], [beto, 'Almacen Beto', 'Yerba Beto'], [carlos, 'Verduleria Carlos', 'Papa Carlos']]) assert.strictEqual((await enviar(c, 1, n, s)).s, 200);
  const regresion = async (c, sub, stock) => {   // lo que usa un comercio de siempre: panel, login, datos, ingesta y cola
    const l = await entrar('/c/' + sub, c.clave); assert.strictEqual(l.s, 200, 'login de ' + sub); const d = await J('/c/' + sub + '/api/datos', { headers: { Cookie: l.ck } });
    assert.strictEqual(d.s, 200); assert.strictEqual(d.j.foto.stock[0].n, stock); assert(!('cuenta' in d.j), 'un comercio no ve nada de cuentas'); assert.strictEqual((await J('/c/' + sub)).s, 200);
    assert.strictEqual((await J('/ingesta/pendientes', { headers: aut(c) })).s, 200, 'la cola sigue'); assert.strictEqual((await enviar(c, Date.now(), sub, stock)).s, 200, 'la ingesta sigue'); return l.ck;
  };
  const ckBeto0 = await regresion(beto, beto.sub, 'Yerba Beto');

  // 1) convertir en cuenta
  assert.strictEqual((await J('/cuenta-instalacion', { body: {} })).s, 401, 'sin token no se puede'); assert.strictEqual((await J('/cuenta-instalacion', { body: {}, headers: { Authorization: 'Bearer spn_' + '0'.repeat(48) } })).s, 401);
  assert.strictEqual((await J('/cuenta-instalacion', { method: 'GET', headers: aut(ana) })).s, 405);
  const c1 = await J('/cuenta-instalacion', { body: { local: 'Centro' }, headers: aut(ana) }); assert.strictEqual(c1.s, 201, c1.t); const cta = c1.j.cuenta; assert(/^cta_\d+$/.test(cta.id)); assert(cta.panel.endsWith('/cuenta/' + cta.sub));
  assert.strictEqual((await J('/cuenta-instalacion', { body: {}, headers: aut(ana) })).s, 409, 'no se convierte dos veces');
  const adm = async () => (await J('/admin/comercios', { headers: { Authorization: 'Bearer ' + ADMIN } })).j; assert.strictEqual((await adm()).find(c => c.id === ana.id).cuenta, cta.id); assert.strictEqual((await adm()).find(c => c.id === beto.id).cuenta, null);
  const ckAna = await regresion(ana, ana.sub, 'Café Ana');   // la conversión no cambia el comercio: sigue entrando por su dirección y su clave
  const nuevoCom = await reg(cta.sub); assert.notStrictEqual(nuevoCom.sub, cta.sub, 'ningún comercio nuevo toma la dirección de una cuenta');
  assert.strictEqual((await J('/c/' + cta.sub)).s, 404, 'una dirección de cuenta no abre un comercio');

  // 2) el dueño entra a la cuenta con la clave del panel de ese local
  const base1 = '/cuenta/' + cta.sub; assert.strictEqual((await J(base1)).s, 200); const pag = (await J(base1)).t; assert(pag.includes(base1 + '/api/datos') && !pag.includes("'/api/datos'"), 'el panel apunta a la cuenta'); assert.strictEqual((await J('/cuenta/no-existe')).s, 404);
  assert.strictEqual((await entrar(base1, 'clave-mala-123')).s, 401); assert.strictEqual((await J('/cuenta/no-existe/api/login', { body: { clave: ana.clave } })).s, 404);
  const own = await entrar(base1, ana.clave); assert.strictEqual(own.s, 200, 'clave del panel de Ana'); const ckO = own.ck;
  let d = await J(base1 + '/api/datos', { headers: { Cookie: ckO } }); assert.strictEqual(d.s, 200); assert.strictEqual(d.j.foto.stock[0].n, 'Café Ana'); assert.deepStrictEqual(d.j.cuenta.locales, [{ id: ana.id, nombre: 'Centro', activo: true }]); assert.strictEqual(d.j.cuenta.actual, ana.id); assert.strictEqual(d.j.cuenta.max, 10);
  assert.strictEqual((await J(base1 + '/api/datos')).s, 401, 'sin sesión no'); assert.strictEqual((await J(base1 + '/api/ver', { headers: { Cookie: ckO } })).r.headers.get('cache-control'), 'no-store', 'la CDN no puede mezclar locales de una cuenta');
  assert(/s-maxage/.test((await J('/c/' + ana.sub + '/api/ver', { headers: { Cookie: ckAna } })).r.headers.get('cache-control')), 'un comercio conserva su caché de siempre');
  assert.strictEqual((await J(base1 + '/api/clave', { body: { actual: 'x', nueva: 'y' }, headers: { Cookie: ckO } })).s, 404, 'la clave del dueño no se cambia desde acá (fase 3)');
  // las sesiones no se cruzan entre un comercio y una cuenta
  assert.strictEqual((await J(base1 + '/api/datos', { headers: { Cookie: ckAna } })).s, 401, 'la sesión de un comercio no abre la cuenta'); assert.strictEqual((await J('/c/' + ana.sub + '/api/datos', { headers: { Cookie: ckO } })).s, 401, 'ni la de la cuenta un comercio');

  // 3) código de vinculación: solo con sesión, un solo uso, vence a los 15 min
  assert.strictEqual((await J(base1 + '/api/vincular', { body: {} })).s, 401); const k1 = await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } }); assert.strictEqual(k1.s, 201); assert(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(k1.j.codigo), k1.j.codigo);
  assert.strictEqual((await J('/vincular', { body: { codigo: 'ZZZZ-ZZZZ', local: 'X' }, headers: aut(beto) })).s, 400, 'código que no existe'); assert.strictEqual((await J('/vincular', { body: { codigo: 'abc', local: 'X' }, headers: aut(beto) })).s, 400);
  assert.strictEqual((await J('/vincular', { body: { codigo: k1.j.codigo, local: 'Norte' } , headers: { Authorization: 'Bearer spn_' + '0'.repeat(48) } })).s, 401, 'con un token falso no');
  assert.strictEqual((await J('/vincular', { body: { codigo: k1.j.codigo } })).s, 400, 'un local nuevo necesita nombre (y el código no se gasta)');
  const v1 = await J('/vincular', { body: { codigo: k1.j.codigo.toLowerCase().replace('-', ' '), local: 'Pichincha' }, headers: aut(beto) }); assert.strictEqual(v1.s, 200, v1.t); assert.strictEqual(v1.j.cuenta.id, cta.id); assert.strictEqual(v1.j.local, beto.id);
  const usado = await J('/vincular', { body: { codigo: k1.j.codigo, local: 'Otro' }, headers: aut(carlos) }); assert.strictEqual(usado.s, 400, 'un código se usa una sola vez'); assert.strictEqual(usado.j.error, (await J('/vincular', { body: { codigo: 'ZZZZ-ZZZZ', local: 'X' }, headers: aut(carlos) })).j.error, 'mismo mensaje: no se filtra nada');
  assert.strictEqual((await J('/vincular', { body: { codigo: (await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } })).j.codigo, local: 'Doble' }, headers: aut(beto) })).s, 409, 'un local de una cuenta no se une a otra');
  const kv = await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } }); reloj += 16 * 60000; assert.strictEqual((await J('/vincular', { body: { codigo: kv.j.codigo, local: 'Tarde' }, headers: aut(carlos) })).s, 400, 'vencido a los 15 minutos'); reloj += 1;
  assert.strictEqual((await adm()).find(c => c.id === beto.id).cuenta, cta.id);
  // Beto sigue siendo el mismo comercio: su clave, su dirección, su token y su cola
  const ckBeto1 = await regresion(beto, beto.sub, 'Yerba Beto'); assert(ckBeto1 && ckBeto0);

  // 4) un local nuevo se une sin token previo: se crea el comercio (con su token y clave) y queda en la cuenta
  const k2 = await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } }); const v2 = await J('/vincular', { body: { codigo: k2.j.codigo, local: 'Norte' } }); assert.strictEqual(v2.s, 201, v2.t);
  const norte = { id: v2.j.id, sub: v2.j.sub, token: v2.j.token, clave: v2.j.clave }; assert(norte.token.startsWith('spn_') && norte.clave && v2.j.panel.endsWith('/c/' + norte.sub)); assert.strictEqual((await enviar(norte, 1, 'Norte', 'Pan Norte')).s, 200);
  d = await J(base1 + '/api/datos', { headers: { Cookie: ckO } }); assert.deepStrictEqual(d.j.cuenta.locales.map(l => l.nombre), ['Centro', 'Pichincha', 'Norte']);

  // 5) selector: el dueño mira un local por vez, solo de su cuenta
  assert.strictEqual((await J(base1 + '/api/local', { body: { local: beto.id }, headers: { Cookie: ckO } })).s, 200); d = await J(base1 + '/api/datos', { headers: { Cookie: ckO } }); assert.strictEqual(d.j.foto.stock[0].n, 'Yerba Beto'); assert.strictEqual(d.j.cuenta.actual, beto.id);
  for (const malo of [carlos.id, 'store_999', 'x', '', 5, null]) assert.strictEqual((await J(base1 + '/api/local', { body: { local: malo }, headers: { Cookie: ckO } })).s, 404, 'local ajeno o inválido: ' + malo);
  assert.strictEqual((await J(base1 + '/api/datos', { headers: { Cookie: ckO } })).j.cuenta.actual, beto.id, 'los intentos fallidos no cambian el local');
  // los pedidos van al local elegido y a ningún otro
  const pb = await J(base1 + '/api/precio', { body: { pid: 1, precio: 120, visto: 100 }, headers: { Cookie: ckO } }); assert.strictEqual(pb.s, 201, pb.t);
  assert.strictEqual((await J('/ingesta/pendientes', { headers: aut(beto) })).j.pendientes.length, 1, 'el cambio de precio llegó a Beto'); assert.strictEqual((await J('/ingesta/pendientes', { headers: aut(ana) })).j.pendientes.length, 0); assert.strictEqual((await J('/ingesta/pendientes', { headers: aut(norte) })).j.pendientes.length, 0);
  // otra cuenta (Carlos) no ve ni elige locales de la primera, y su sesión no sirve en la de Ana
  const cc = (await J('/cuenta-instalacion', { body: {}, headers: aut(carlos) })).j.cuenta, ckC = (await entrar('/cuenta/' + cc.sub, carlos.clave)).ck;
  assert.strictEqual((await J('/cuenta/' + cc.sub + '/api/local', { body: { local: ana.id }, headers: { Cookie: ckC } })).s, 404, 'Carlos no elige un local de Ana'); assert.strictEqual((await J(base1 + '/api/datos', { headers: { Cookie: ckC } })).s, 401, 'sesión de otra cuenta');
  assert.deepStrictEqual((await J('/cuenta/' + cc.sub + '/api/datos', { headers: { Cookie: ckC } })).j.cuenta.locales.map(l => l.id), [carlos.id]);
  assert.strictEqual((await J('/cuenta/' + cc.sub + '/api/desvincular', { body: { local: beto.id }, headers: { Cookie: ckC } })).s, 404, 'tampoco desvincula locales ajenos');

  // 6) desvincular: el local sale de la cuenta y no pierde nada
  const antes = (await J('/c/' + beto.sub + '/api/datos', { headers: { Cookie: ckBeto1 } })).j; assert.strictEqual((await J(base1 + '/api/desvincular', { body: { local: beto.id }, headers: { Cookie: ckO } })).s, 200);
  const desp = (await J('/c/' + beto.sub + '/api/datos', { headers: { Cookie: ckBeto1 } })).j; assert.deepStrictEqual(desp.foto, antes.foto, 'los datos siguen intactos'); assert.strictEqual(desp.cambios.length, antes.cambios.length, 'y su cola también');
  assert.strictEqual((await adm()).find(c => c.id === beto.id).cuenta, null); assert.strictEqual((await entrar('/c/' + beto.sub, beto.clave)).s, 200); assert.strictEqual((await enviar(beto, Date.now(), 'Beto', 'Yerba Beto')).s, 200);
  d = await J(base1 + '/api/datos', { headers: { Cookie: ckO } }); assert.deepStrictEqual(d.j.cuenta.locales.map(l => l.id), [ana.id, norte.id]); assert.strictEqual(d.j.cuenta.actual, ana.id, 'si el local elegido salió, se vuelve al primero');
  assert.strictEqual((await J(base1 + '/api/desvincular', { body: { local: beto.id }, headers: { Cookie: ckO } })).s, 404);

  // 7) tope de 10 locales
  const llenar = async () => { for (let i = 0; i < 20; i++) { const cur = (await J(base1 + '/api/datos', { headers: { Cookie: ckO } })).j.cuenta.locales.length; if (cur >= 10) return; reloj += 61 * 60000; const k = await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } }); assert.strictEqual(k.s, 201); assert.strictEqual((await J('/vincular', { body: { codigo: k.j.codigo, local: 'Local ' + i } })).s, 201); } };
  const kTope = await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } }); await llenar();
  d = await J(base1 + '/api/datos', { headers: { Cookie: ckO } }); assert.strictEqual(d.j.cuenta.locales.length, 10);
  reloj += 61 * 60000; assert.strictEqual((await J(base1 + '/api/vincular', { body: {}, headers: { Cookie: ckO } })).s, 409, 'no genera más códigos con 10 locales');
  const tope = await J('/vincular', { body: { codigo: kTope.j.codigo, local: 'Once' } }); assert.strictEqual(tope.s, 400, 'el código viejo ya venció'); reloj -= 0;
  console.log('nube-cuentas OK'); srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
