// Aviso por Telegram de los incidentes nuevos: solo con las dos variables, agrupado por comercio+servicio+tipo (30 min) con tope por hora, sin
// romper el guardado si Telegram falla y sin token en mensajes ni logs. Telegram simulado (fetch falso): nunca se llama a ningún servidor real.
const assert = require('assert'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), { crear } = require('../nube/servidor');
(async () => {
  const TOKEN = '123456:ABC-DEF_secretoDelBot', CHAT = '-100777', MIN = 60000; let reloj = Date.parse('2026-11-30T15:00:00Z'); const llamadas = []; let modo = 'ok'; const logs = [];
  for (const m of ['log', 'warn', 'error']) { const o = console[m]; console[m] = (...a) => { logs.push(a.join(' ')); if (!/^\[(admin|registro|incidente|telegram)\]/.test(String(a[0]))) o(...a); }; }
  const fetchFalso = async (url, o) => { llamadas.push({ url, body: JSON.parse(o.body) }); if (modo === 'cae') throw new TypeError('fetch failed'); return { ok: modo === 'ok', status: modo === 'ok' ? 200 : 500 }; };
  const ADMIN = 'x'.repeat(40), mk = opts => crear({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'sp-tg-')), dominioBase: 'nube.prueba', adminToken: ADMIN, ahora: () => reloj, ...opts });
  const probar = async (S, fn) => { const puerto = await S.listen(0, '127.0.0.1'), B = 'http://127.0.0.1:' + puerto;
    const J = async (u, o = {}) => { const r = await fetch(B + u, o); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; };
    const alta = async (nombre, sub) => (await J('/admin/comercios', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, sub }) })).j;
    const inc = (c, o = {}) => J('/api/incidente', { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: crypto.randomBytes(12).toString('hex'), v: '5.9.0', servicio: 'arca', tipo: 'servicio_caido', codigo: 'caido', msg: 'ARCA no respondió', fecha: new Date(reloj).toISOString(), ...o }) });
    try { await fn({ J, alta, inc, B, ADMIN }); } finally { await S.close(); } };

  // 1) sin variables no hace nada (y el incidente se guarda igual)
  delete process.env.TELEGRAM_BOT_TOKEN; delete process.env.TELEGRAM_CHAT_ID;
  await probar(mk({ telegram: { fetch: fetchFalso } }), async ({ alta, inc }) => { const a = await alta('Kiosco Ana', 'ana'); assert.strictEqual((await inc(a)).s, 200); assert.strictEqual(llamadas.length, 0, 'sin token ni chat no se llama a Telegram'); });
  // con solo una de las dos tampoco
  await probar(mk({ telegram: { fetch: fetchFalso, token: TOKEN } }), async ({ alta, inc }) => { const a = await alta('Kiosco Ana', 'ana'); await inc(a); assert.strictEqual(llamadas.length, 0); });

  // 2) con las dos (desde el entorno): un incidente nuevo manda un mensaje corto y sin datos sensibles
  process.env.TELEGRAM_BOT_TOKEN = TOKEN; process.env.TELEGRAM_CHAT_ID = CHAT;
  await probar(mk({ telegram: { fetch: fetchFalso, porHora: 3 } }), async ({ J, alta, inc, ADMIN }) => {
    const a = await alta('Kiosco Ana ana@correo.com', 'ana'), b = await alta('Almacén Beto', 'beto');
    const r1 = await inc(a, { msg: 'Falló con Bearer APP_USR-123456789012-abcdef y 20111111112' }); assert.strictEqual(r1.s, 200); assert.strictEqual(llamadas.length, 1);
    const L = llamadas[0]; assert.strictEqual(L.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`); assert.strictEqual(L.body.chat_id, CHAT);
    const t = L.body.text; assert(/Comercio: Kiosco Ana \[email\] \(ana\)/.test(t) && /Versión: 5\.9\.0/.test(t) && /Servicio: arca · Tipo: servicio_caido · Código: caido/.test(t) && /Hora: /.test(t) && /Mensaje: /.test(t), t);
    assert(!/APP_USR|20111111112|ana@correo/.test(t) && !t.includes(TOKEN), 'mensaje sanitizado y sin token'); assert(t.length < 500, 'corto');
    // repetido (mismo id) no vuelve a avisar
    const id = crypto.randomBytes(12).toString('hex'); await inc(b, { id }); assert.strictEqual(llamadas.length, 2); assert.strictEqual((await inc(b, { id })).j.repetido, true); assert.strictEqual(llamadas.length, 2, 'el repetido no avisa');
    // mismo comercio+servicio+tipo dentro de 30 min: no avisa, se agrupa
    reloj += 5 * MIN; await inc(a); await inc(a); assert.strictEqual(llamadas.length, 2, 'agrupado');
    reloj += 20 * MIN; await inc(a, { tipo: 'otro_error' }); assert.strictEqual(llamadas.length, 3, 'otro tipo del mismo comercio sí avisa');
    // pasados los 30 min: avisa de nuevo y cuenta los agrupados
    reloj += 10 * MIN; const antes = llamadas.length; await inc(a); assert.strictEqual(llamadas.length, antes, 'tope global por hora (3): ya no avisa más');
    reloj += 61 * MIN; await inc(a); assert.strictEqual(llamadas.length, antes + 1); assert(/\(y 2 más iguales desde el último aviso\)/.test(llamadas[antes].body.text), llamadas[antes].body.text);
    assert((await J('/api/incidentes?limite=100', { headers: { Authorization: 'Bearer ' + ADMIN } })).j.length === 7, 'todos los incidentes se guardaron, avisados o no');
  });

  // 3) si Telegram falla (error de red o respuesta de error), el incidente se guarda y nada del token llega a los logs
  llamadas.length = 0; logs.length = 0;
  await probar(mk({ telegram: { fetch: fetchFalso } }), async ({ J, alta, inc, ADMIN }) => {
    const a = await alta('Kiosco Ana', 'ana'); modo = 'cae'; assert.strictEqual((await inc(a)).s, 200, 'error de red: se guarda igual'); modo = 'error'; reloj += 40 * MIN; assert.strictEqual((await inc(a)).s, 200, 'respuesta 500: se guarda igual');
    assert.strictEqual((await J('/api/incidentes?limite=100', { headers: { Authorization: 'Bearer ' + ADMIN } })).j.length, 2); assert.strictEqual(llamadas.length, 2);
  });
  assert(logs.some(l => /\[telegram\]/.test(l)), 'se deja constancia sin detalles'); assert(!logs.some(l => l.includes(TOKEN) || l.includes('api.telegram.org')), 'ni el token ni la dirección de la API en los logs');
  console.log('telegram-incidentes OK'); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
