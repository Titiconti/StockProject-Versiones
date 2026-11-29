// Las promos y packs (tipo "promo", sin stock propio) no figuran como stock en el panel del celular: ni en la lista de stock, ni en stock bajo,
// ni en los conteos; si se muestran, van aparte como "Promos" (nombre y precio). Foto real (nube.js) + servidor real (Redis simulado) + panel (jsdom).
const assert = require('assert'), fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const crearPC = require('../nube'), { proyeccion } = crearPC, { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
(async () => {
  const db = { shop: { n: 'Kiosco' }, cfg: {}, sales: [], clients: [], cajas: [], pays: [], cargos: [], desv: [],
    prods: [{ id: 1, name: 'Hamburguesa', price: 5000, min: 2, lots: [{ id: 1, n: 'A', qty: 10, exp: '' }] }, { id: 2, name: 'Gaseosa', price: 2000, min: 2, lots: [{ id: 2, n: 'A', qty: 1, exp: '' }] },
      { id: 3, name: 'Promo burger + gaseosa', price: 6500, cost: 0, min: 0, tipo: 'promo', comp: [{ id: 1, q: 1 }, { id: 2, q: 1 }], lots: [] }, { id: 4, name: 'Pack x6', price: 11000, min: 3, tipo: 'promo', comp: [{ id: 2, q: 6 }], lots: [] }] };
  // 1) la foto: sin promos en el stock, y aparte con nombre y precio
  const f = proyeccion(db, Date.now());
  assert.deepStrictEqual(f.stock.map(s => s.n), ['Hamburguesa', 'Gaseosa'], 'las promos no son stock');
  assert(!f.stock.some(s => s.estado === 'sin' && /Promo|Pack/.test(s.n)), 'ni "sin stock" ni "stock bajo" falsos');
  assert.deepStrictEqual(f.promos, [{ id: 3, n: 'Promo burger + gaseosa', precio: 6500 }, { id: 4, n: 'Pack x6', precio: 11000 }]);
  assert.deepStrictEqual(proyeccion({ prods: [{ id: 1, name: 'X', price: 1, lots: [] }] }, Date.now()).promos, [], 'sin promos: lista vacía');

  // 2) el servidor guarda y devuelve las promos (foto entera y diferencias)
  const SIM = require('./redis-simulado')(), ADMIN = 'a'.repeat(40);
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir: SIM.pedir }), adminToken: ADMIN, frescuraMs: 720000 });
  const base = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  const J = async (u, o = {}) => { const r = await fetch(base + u, o); return { s: r.status, j: await r.json().catch(() => null), r }; };
  const a = (await J('/admin/comercios', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'Kiosco', sub: 'kiosco' }) })).j;
  const ck = (await fetch(base + '/c/kiosco/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: a.clave }) })).headers.get('set-cookie').split(';')[0];
  const datos = async () => (await J('/c/kiosco/api/datos', { headers: { Cookie: ck } })).j;
  let cfg = {}, texto = JSON.stringify(db);
  const PC = crearPC({ leer: () => texto, getCfg: () => cfg, setCfg: p => { cfg = { ...cfg, ...p }; }, programar: () => 1, cancelar: () => {}, esperar: () => 1, noEsperar: () => {} });
  assert(PC.configurar({ url: base, token: a.token }).ok); await PC.sincronizar();
  let d = await datos(); assert.deepStrictEqual(d.foto.promos.map(p => p.n), ['Promo burger + gaseosa', 'Pack x6']); assert.deepStrictEqual(d.foto.stock.map(s => s.n), ['Hamburguesa', 'Gaseosa']);
  db.prods.push({ id: 5, name: 'Combo helado', price: 3000, tipo: 'promo', comp: [], lots: [] }); texto = JSON.stringify(db); await PC.sincronizar(true);   // llega por diferencias
  d = await datos(); assert.strictEqual(d.foto.promos.length, 3, 'una promo nueva llega por diferencias'); assert.strictEqual(d.foto.stock.length, 2);

  // 3) el panel: las promos no cuentan como stock ni salen como "sin stock"; se ven aparte como "Promos"
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'nube', 'panel.html'), 'utf8');
  const resp = (status, cuerpo) => Promise.resolve({ status, ok: status < 400, json: () => Promise.resolve(cuerpo) });
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/c/kiosco/', pretendToBeVisual: true, beforeParse(w) {
    w.scrollTo = () => {}; w.fetch = u => u === '/api/datos' ? resp(200, { ...d, cambios: [], cobros: [], pedidosHorario: [] }) : u === '/api/ver' ? resp(200, { v: d.ver, viejo: false }) : resp(404, {}); } });
  const w = dom.window, tic = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); }; await tic();
  w.document.querySelector('nav button[data-s=stock]').click(); await tic();
  const vista = w.document.getElementById('vista'), t = vista.textContent;
  assert(/2 de 2 productos/.test(t), 'el conteo de productos no suma las promos: ' + t.slice(0, 120));
  assert(t.includes('Promos') && t.includes('Promo burger + gaseosa') && t.includes('Pack x6') && t.includes('Combo helado'), 'las promos van aparte');
  assert.strictEqual((t.match(/Sin stock/g) || []).length, 0, 'ninguna promo figura como "Sin stock"'); assert.strictEqual((t.match(/Stock bajo/g) || []).length, 1, 'solo la gaseosa (1 de mínimo 2)');
  const filas = [...vista.querySelectorAll('.lista .it')].map(x => x.textContent); assert(filas.length === 2 && filas.every(x => !/Promo|Pack|Combo/.test(x)), 'la lista de stock solo tiene productos');
  const chk = vista.querySelector('.marca-chk input'); chk.checked = true; chk.dispatchEvent(new w.Event('change', { bubbles: true })); await tic();
  assert([...vista.querySelectorAll('.lista .it')].length === 1 && !vista.textContent.includes('Pack x6'), 'filtro "solo con problemas": sin promos');
  console.log('panel-promos OK'); w.close(); srv.close && srv.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
