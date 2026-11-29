// Cambiar la dirección (slug) del panel: validada como el alta, única y atómica; el id, el token, la clave y los datos no cambian; la dirección
// vieja queda 90 días como alias que redirige (308) y que nadie más puede tomar; un cambio cada 30 días. Servidor real sobre Redis simulado.
const assert = require('assert'), { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
const DIA = 864e5;
(async () => {
  let reloj = Date.parse('2026-11-29T12:00:00Z'); const SIM = require('./redis-simulado')({ reloj: () => reloj }), ADMIN = 'a'.repeat(40);
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir: SIM.pedir, ahora: () => reloj }), adminToken: ADMIN, ahora: () => reloj, frescuraMs: 720000 });
  const base = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  const J = async (u, o = {}) => { const r = await fetch(base + u, { redirect: 'manual', ...o }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { s: r.status, j, loc: r.headers.get('location'), r }; };
  const post = (u, b, h = {}, ip = '9.9.9.9') => J(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...h }, body: JSON.stringify(b) });
  const reg = async (nombre, ip) => (await post('/registro', { nombre }, {}, ip)).j;
  const ana = await reg('Ana', '1.1.1.1'), beto = await reg('Beto', '1.1.1.2'); assert.strictEqual(ana.sub, 'ana');
  const dir = (c, nueva) => post('/direccion-instalacion', { nueva }, { Authorization: 'Bearer ' + c.token });
  const entrar = async (sub, clave) => (await fetch(base + '/c/' + sub + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave }) })).headers.get('set-cookie').split(';')[0];
  const foto = n => ({ v: 1, negocio: { nombre: n }, ventas: [], stock: [{ id: 1, n: 'Café', precio: 100, disp: 4, estado: 'ok' }] });
  const enviar = (c, seq, n) => post('/ingesta', { seq, foto: foto(n) }, { Authorization: 'Bearer ' + c.token });
  const sub = async id => (await J('/admin/comercios', { headers: { Authorization: 'Bearer ' + ADMIN } })).j.find(c => c.id === id).sub;
  assert.strictEqual((await enviar(ana, 1, 'Kiosco de Ana')).s, 200); const ck0 = await entrar('ana', ana.clave);
  assert.strictEqual((await J('/c/ana/api/datos', { headers: { Cookie: ck0 } })).j.foto.stock[0].n, 'Café');

  // 1) requisitos: token, formato y reservados (como el alta)
  assert.strictEqual((await post('/direccion-instalacion', { nueva: 'kiosco-ana' })).s, 401, 'sin token no se puede');
  assert.strictEqual((await post('/direccion-instalacion', { nueva: 'kiosco-ana' }, { Authorization: 'Bearer spn_' + '0'.repeat(48) })).s, 401);
  for (const [v, txt] of [['ab', 'inválida'], ['a'.repeat(33), 'inválida'], ['ab--cd', 'inválida'], ['xn--abc', 'inválida'], ['-abc', 'inválida'], ['abc-', 'inválida'], ['con espacio', 'inválida'], ['ñandú', 'inválida'], ['', 'inválida'],
    ['soporte', 'reservada'], ['afip', 'reservada'], ['admin', 'reservada'], ['www', 'reservada'], ['stockproject', 'reservada'], ['ana', 'ya es la dirección']]) {
    if (v === 'soporte') reloj += 3700000;   // pasa la hora del freno de intentos (10 por hora)
    const r = await dir(ana, v); assert.strictEqual(r.s, 400, v + ' → ' + r.s); assert(new RegExp(txt, 'i').test(r.j.error), r.j.error + ' ~ ' + txt);
  }
  assert.strictEqual(await sub(ana.id), 'ana', 'los intentos fallidos no cambian nada');

  // 2) dirección tomada por otro comercio
  const tomada = await dir(beto, 'ana'); assert.strictEqual(tomada.s, 409); assert(/en uso/.test(tomada.j.error));

  // 3) cambio correcto (mayúsculas se normalizan): id, token, clave y datos siguen siendo los mismos
  const t0 = reloj, c1 = await dir(ana, ' Kiosco-Ana '); assert.strictEqual(c1.s, 200, JSON.stringify(c1.j)); assert.deepStrictEqual([c1.j.id, c1.j.sub, c1.j.anterior], [ana.id, 'kiosco-ana', 'ana']); assert(c1.j.panel.endsWith('/c/kiosco-ana'));
  assert.strictEqual(new Date(c1.j.aliasHasta).getTime(), t0 + 90 * DIA, 'el alias dura 90 días'); assert.strictEqual(await sub(ana.id), 'kiosco-ana');
  assert.strictEqual((await enviar(ana, 2, 'Otro nombre visible')).s, 200, 'el token de la instalación sigue siendo el mismo'); assert.strictEqual(await sub(ana.id), 'kiosco-ana', 'cambiar el nombre visible no toca la dirección');
  const ck1 = await entrar('kiosco-ana', ana.clave); assert.strictEqual((await J('/c/kiosco-ana/api/datos', { headers: { Cookie: ck1 } })).j.foto.stock[0].n, 'Café', 'la clave y los datos son los mismos');
  assert.strictEqual((await J('/c/kiosco-ana/api/datos', { headers: { Cookie: ck0 } })).s, 200, 'la sesión (del mismo comercio) sigue valiendo');
  assert.strictEqual((await J('/c/ana/api/datos', { headers: { Cookie: ck1 } })).s, 308, 'la vieja ya no sirve datos: redirige');

  // 4) la vieja redirige (308) conservando camino, parámetros y método
  let r = await J('/c/ana'); assert.strictEqual(r.s, 308); assert.strictEqual(r.loc, '/c/kiosco-ana');
  r = await J('/c/ana/api/datos?x=1'); assert.strictEqual(r.s, 308); assert.strictEqual(r.loc, '/c/kiosco-ana/api/datos?x=1');
  r = await post('/c/ana/api/login', { clave: ana.clave }); assert.strictEqual(r.s, 308); assert.strictEqual(r.loc, '/c/kiosco-ana/api/login', 'un POST también se redirige (308 conserva el método)');
  assert.strictEqual((await J('/c/kiosco-ana')).s, 200, 'la nueva carga el panel');

  // 5) el alias no se puede reutilizar: ni por otro comercio, ni por un alta nueva
  assert.strictEqual((await dir(beto, 'ana')).s, 409, 'otro comercio no puede tomar el alias');
  const otra = await reg('Ana', '1.1.1.3'); assert.notStrictEqual(otra.sub, 'ana', 'un alta nueva llamada Ana no toma la dirección vieja: ' + otra.sub);
  assert.strictEqual((await J('/c/ana')).loc, '/c/kiosco-ana', 'y la vieja sigue apuntando al dueño de siempre');

  // 6) límite: un cambio cada 30 días
  reloj += 10 * DIA; let lim = await dir(ana, 'ana-nueva'); assert.strictEqual(lim.s, 429); assert(/volver a cambiarla/.test(lim.j.error)); assert.strictEqual(lim.j.proximo, new Date(t0 + 30 * DIA).toISOString()); assert.strictEqual(await sub(ana.id), 'kiosco-ana');
  reloj = t0 + 31 * DIA; const c2 = await dir(ana, 'ana-nueva'); assert.strictEqual(c2.s, 200); assert.strictEqual(c2.j.anterior, 'kiosco-ana');
  assert.strictEqual((await J('/c/ana')).loc, '/c/ana-nueva', 'los alias viejos apuntan siempre a la dirección actual'); assert.strictEqual((await J('/c/kiosco-ana')).loc, '/c/ana-nueva');
  assert.strictEqual((await enviar(ana, 3, 'x')).s, 200);

  // 7) volver a una dirección propia que todavía es alias
  reloj = t0 + 62 * DIA; const c3 = await dir(ana, 'kiosco-ana'); assert.strictEqual(c3.s, 200, JSON.stringify(c3.j)); assert.strictEqual((await J('/c/kiosco-ana')).s, 200, 'volvió a ser la dirección activa'); assert.strictEqual((await J('/c/ana-nueva')).loc, '/c/kiosco-ana');

  // 8) el alias vence a los 90 días: la dirección se libera y otro comercio la puede tomar
  reloj = t0 + 91 * DIA; assert.strictEqual((await J('/c/ana')).s, 404, 'vencido el alias, la vieja ya no redirige');
  const beto2 = await dir(beto, 'ana'); assert.strictEqual(beto2.s, 200, JSON.stringify(beto2.j)); assert.strictEqual(beto2.j.sub, 'ana'); assert.strictEqual((await J('/c/ana')).s, 200, 'ahora es de Beto');
  assert.strictEqual((await J('/c/ana-nueva')).loc, '/c/kiosco-ana', 'el alias más nuevo (vigente) sigue redirigiendo');
  assert.strictEqual(await sub(ana.id), 'kiosco-ana'); assert.strictEqual((await enviar(ana, 4, 'x')).s, 200, 'el token de Ana sigue igual después de todo');
  console.log('nube-direccion OK'); srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
