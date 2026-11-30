// El panel del celular muestra el registro de cambios de precio: quién, qué producto, a cuánto (y antes), cuándo, origen y estado,
// los 100 más nuevos primero. Foto real (nube.js) + panel (jsdom).
const assert = require('assert'), fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const { proyeccion } = require('../nube');
(async () => {
  const log = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, date: new Date(Date.UTC(2026, 10, 1, 12, i)).toISOString(), user: i % 2 ? 'luis' : 'ana', pid: 1, nombre: 'Yerba ' + (i + 1), campo: 'price', antes: 1000 + i, despues: 1100 + i, origen: i % 3 ? 'programa' : 'masivo', estado: i === 129 ? 'pendiente' : 'aplicado' }));
  const db = { shop: { n: 'Kiosco' }, cfg: {}, sales: [], clients: [], cajas: [], pays: [], cargos: [], desv: [], prods: [{ id: 1, name: 'Yerba', price: 1100, min: 0, lots: [{ id: 1, n: 'A', qty: 10, exp: '' }] }], preciosLog: log };
  const f = proyeccion(db, Date.now());
  assert.strictEqual(f.cambiosPrecio.length, 100, 'la foto manda los 100 últimos');
  assert.deepStrictEqual(f.cambiosPrecio.slice(-1)[0], { id: 130, fecha: log[129].date, usuario: 'luis', n: 'Yerba 130', campo: 'price', antes: 1129, despues: 1229, origen: 'masivo', estado: 'pendiente' });
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'nube', 'panel.html'), 'utf8');
  const resp = (status, cuerpo) => Promise.resolve({ status, ok: status < 400, json: () => Promise.resolve(cuerpo) });
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/c/kiosco/', pretendToBeVisual: true, beforeParse(w) {
    w.scrollTo = () => {}; w.fetch = u => u === '/api/datos' ? resp(200, { negocio: { nombre: 'Kiosco' }, foto: f, ultimaSync: new Date().toISOString(), ahora: new Date().toISOString(), desactualizado: false, ver: 1, cambios: [], cobros: [], pedidosHorario: [] }) : u === '/api/ver' ? resp(200, { v: 1, viejo: false }) : resp(404, {}); } });
  const w = dom.window, tic = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); }; await tic();
  w.document.querySelector('nav button[data-s=stock]').click(); await tic();
  const t = w.document.getElementById('vista').textContent.replace(/\s+/g, ' ');
  assert(/Cambios de precio \(100 más recientes\)/.test(t));
  assert(/Yerba 130 ?luis cambió el precio a \$ ?1\.229,00 \(antes \$ ?1\.129,00\)/.test(t) && /masivo/.test(t) && /Pendiente/.test(t), 'usuario, producto, precio nuevo y anterior, origen y estado: ' + t.slice(t.indexOf('Cambios de precio'), t.indexOf('Cambios de precio') + 300));
  assert(t.indexOf('Yerba 130') < t.indexOf('Yerba 129') && t.includes('Yerba 31') && !t.includes('Yerba 30 '), 'más nuevos primero, solo los últimos 100');
  console.log('panel-precios-log OK'); w.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e); process.exit(1); });
