// Panel del celular, Stock de heladería: las mismas dos secciones que en Inventario de la computadora (Gustos (baldes) / Productos y envases),
// los productos Granel con el stock de su envase y el historial de baldes con antes → después. Otros rubros no cambian.
const assert = require('assert'), fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
const { proyeccion } = require('../nube');
(async () => {
  const hoy = new Date().toISOString(), iso = o => new Date(Date.now() + o * 864e5).toISOString();
  const db = { shop: { n: 'Heladería Sol' }, cfg: { rubro: 'heladeria', caps: { peso: true, heladeria: true } }, sales: [], clients: [], cajas: [], pays: [], cargos: [], desv: [],
    prods: [{ id: 1, name: 'Chocolate', unidad: 'kg', balde: 1, price: 0, cat: 'Helado', lots: [{ id: 1, n: 'B', qty: 2000, exp: '' }] }, { id: 2, name: 'Limón', unidad: 'kg', balde: 1, price: 0, cat: 'Helado', lots: [{ id: 2, n: 'B', qty: 500, exp: '' }] },
      { id: 3, name: 'Cucurucho (envase)', price: 0, cat: 'Envases', envase: true, min: 5, lots: [{ id: 3, n: 'A', qty: 4, exp: '' }] }, { id: 4, name: 'Cucurucho 1 bocha', price: 3000, cat: 'Granel', env: 3, lots: [] }, { id: 5, name: 'Cucurucho 2 bochas', price: 4500, cat: 'Granel', env: 3, lots: [] },
      { id: 6, name: 'Paleta bombón', price: 1500, cat: 'Varios', lots: [{ id: 4, n: 'A', qty: 20, exp: '' }] }, { id: 7, name: '1 kg', price: 9000, cat: 'Granel', sinStock: true, lots: [] }],
    baldes: [{ id: 1, date: hoy, user: 'Ana', gid: 2, gusto: 'Limón', t: 'ingreso', baldes: 1, g: 1000, antes: 0.5, desp: 1.5 }, { id: 2, date: hoy, user: 'Lu', gid: 2, gusto: 'Limón', t: 'ajuste', baldes: 0.5, g: -1000, antes: 1.5, desp: 0.5 }] };
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'nube', 'panel.html'), 'utf8');
  const abrir = async d => { const resp = (status, cuerpo) => Promise.resolve({ status, ok: status < 400, json: () => Promise.resolve(cuerpo) }), dat = { foto: JSON.parse(JSON.stringify(proyeccion(d, Date.now()))), ver: 1, cambios: [], cobros: [], pedidosHorario: [] };
    const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/c/sol/', pretendToBeVisual: true, beforeParse(w) { w.scrollTo = () => {}; w.fetch = u => u === '/api/datos' ? resp(200, dat) : u === '/api/ver' ? resp(200, { v: 1, viejo: false }) : resp(404, {}); } });
    const w = dom.window, tic = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); }; await tic(); w.document.querySelector('nav button[data-s=stock]').click(); await tic(); return { w, tic, v: () => w.document.getElementById('vista') }; };

  const { w, tic, v } = await abrir(db); const pills = () => [...v().querySelectorAll('.seg button')].map(b => [b.textContent, b.getAttribute('aria-pressed')]);
  assert.deepStrictEqual(pills(), [['Gustos (baldes)', 'true'], ['Productos y envases', 'false']], 'las mismas dos secciones, empieza en Gustos');
  let t = v().textContent; assert(/2 de 2 gustos/.test(t) && /Chocolate/.test(t) && /Limón/.test(t) && !/Paleta|Cucurucho/.test(t), 'Gustos: solo gustos (' + t.slice(0, 160) + ')'); assert(/2 baldes/.test(t) && /0,5 baldes/.test(t) && /Pedir/.test(t), 'en baldes, con Pedir');
  assert(/Últimos movimientos de baldes/.test(t) && /0,5 baldes → 1,5 baldes/.test(t) && /1,5 baldes → 0,5 baldes/.test(t) && /Ana/.test(t) && /Lu/.test(t), 'historial con antes → después: ' + t);
  v().querySelectorAll('.seg button')[1].click(); await tic(); t = v().textContent; assert.deepStrictEqual(pills(), [['Gustos (baldes)', 'false'], ['Productos y envases', 'true']]);
  const filas = [...v().querySelectorAll('.lista .it')].map(x => x.textContent.replace(/\s+/g, ' '));
  assert(/de 5 productos/.test(t) && filas.length === 5 && !/Chocolate|Limón/.test(t) && !/Últimos movimientos/.test(t), 'Productos y envases: sin gustos ni historial de baldes');
  assert(['Cucurucho (envase)', 'Cucurucho 1 bocha', 'Cucurucho 2 bochas', 'Paleta bombón', '1 kg'].every((n, i) => filas[i].startsWith(n)), 'mismo orden que en Inventario: ' + filas.map(x => x.slice(0, 20)));
  assert(/Cucurucho 1 bocha[\s\S]*Usa Cucurucho \(envase\)[\s\S]*4[\s\S]*Stock bajo/.test(filas[1]) && /Usa Cucurucho/.test(filas[2]), 'el Granel muestra el stock de su envase compartido'); assert(/1 kg.*Sin envase.*Sin control/.test(filas[4]), 'sin envase: sin control');
  assert(/Precio \$\s?3\.000/.test(filas[1]), 'con su precio');
  // otro rubro: sin pestañas
  const kio = JSON.parse(JSON.stringify(db)); kio.cfg = { rubro: 'kiosco' }; const k = await abrir(kio); assert.strictEqual(k.v().querySelectorAll('.seg button').length, 0, 'otro rubro: no hay secciones'); assert(!/Cucurucho 1 bocha/.test(k.v().textContent), 'ni productos Granel');
  console.log('PANEL_GRANEL_OK'); w.close(); k.w.close(); setTimeout(() => process.exit(0), 50);
})().catch(e => { console.error(e.stack || e); process.exit(1); });
