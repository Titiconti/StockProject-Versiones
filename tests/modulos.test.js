// Registro de módulos (paso 1): dependencias válidas, validación que dice qué falta y derivación que da, para cada rubro, lo mismo que se ve hoy.
const assert = require('assert'), fs = require('fs'), path = require('path'), { web } = require('./helpers'), M = require('../modulos'), validar = require('../validar'), U = require('../usuarios');
(async () => {
  const { w, $, errs } = web(); const ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));

  // ---- el registro en sí ----
  assert.deepStrictEqual(M.verificarRegistro(), [], 'ids únicos, dependencias que existen, sin ciclos');
  assert.strictEqual(M.porId('nucleo').obligatorio, true); assert.deepStrictEqual(M.porId('nucleo').depende, []);
  assert.deepStrictEqual(['nucleo', 'caja', 'ventas', 'stock', 'clientes', 'proveedores', 'reportes', 'heladeria', 'peso', 'promos', 'delivery', 'arca', 'mercadopago', 'panel', 'horarios', 'multiempresa'].filter(x => !M.IDS.includes(x)), [], 'están todos los módulos pedidos');
  const ord = M.ordenar(); M.REGISTRO.forEach(m => m.depende.forEach(d => assert(ord.indexOf(d) < ord.indexOf(m.id), m.id + ' va después de ' + d)));
  assert.throws(() => M.ordenar(['no-existe']), /desconocido/);
  // lo que cada módulo dice aportar existe de verdad
  const capsTodas = Object.keys(J('RB.CAPS')); M.REGISTRO.forEach(m => m.caps.forEach(c => assert(capsTodas.includes(c), m.id + ': la capacidad ' + c + ' existe')));
  const permisosOk = new Set([...U.MODULOS, ...Object.keys(U.FINOS), 'delivery', 'liquidaciones']); M.REGISTRO.forEach(m => m.permisos.forEach(p => assert(permisosOk.has(p), m.id + ': el permiso ' + p + ' existe')));
  const tabs = new Set([...w.document.querySelectorAll('nav button, #masmenu button')].map(b => b.dataset.t)); M.REGISTRO.filter(m => m.existe).forEach(m => m.pantallas.filter(p => p !== 'cpb').forEach(p => assert(tabs.has(p) || w.document.getElementById(p), m.id + ': la pantalla ' + p + ' existe')));
  assert.strictEqual(M.porId('delivery').existe, false, 'delivery todavía no está en el programa');
  // cada capacidad la aporta un solo módulo
  const dueños = {}; M.REGISTRO.forEach(m => m.caps.forEach(c => { assert(!dueños[c], c + ' repetida'); dueños[c] = m.id; })); assert.deepStrictEqual(Object.keys(dueños).sort(), capsTodas.slice().sort(), 'todas las capacidades tienen módulo');
  // el empaquetado incluye el archivo (main y validar lo necesitan)
  assert(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).build.files.includes('modulos.js'), 'modulos.js va en el instalador');

  // ---- validarModulos: dice cuál falta ----
  const ok = M.validarModulos(['nucleo', 'caja', 'ventas']); assert(ok.ok && ok.mensaje === '' && !Object.keys(ok.faltan).length);
  let r = M.validarModulos(['nucleo', 'ventas']); assert(!r.ok && JSON.stringify(r.faltan) === '{"ventas":["caja"]}' && /Ventas necesita Caja/.test(r.mensaje), r.mensaje);
  r = M.validarModulos({ modulos: ['nucleo', 'stock', 'heladeria'] }); assert(!r.ok && r.faltan.heladeria.join() === 'peso,caja' && /Heladería necesita/.test(r.mensaje), 'acepta la config entera: ' + r.mensaje);
  r = M.validarModulos(['ventas', 'caja']); assert(!r.ok && r.sinNucleo && /núcleo/.test(r.mensaje)); r = M.validarModulos(['nucleo', 'inventado']); assert(!r.ok && r.desconocidos[0] === 'inventado'); assert(!M.validarModulos('x').ok && !M.validarModulos({}).ok);
  assert(M.validarModulos(['nucleo', 'caja', 'ventas', 'stock', 'peso', 'heladeria']).ok, 'una lista completa pasa');
  // apagar: no se puede si otro depende
  let a = M.alApagar(['nucleo', 'caja', 'ventas', 'stock', 'peso', 'heladeria'], 'peso'); assert(!a.permitido && a.dependientes.join() === 'heladeria' && /Heladería/.test(a.mensaje)); assert(M.alApagar(['nucleo', 'caja', 'ventas'], 'ventas').permitido); assert(!M.alApagar(['nucleo'], 'nucleo').permitido);
  assert.deepStrictEqual(M.dependientes('caja').sort(), ['arca', 'clientes', 'delivery', 'heladeria', 'mercadopago', 'multiempresa', 'panel', 'promos', 'reportes', 'ventas'].sort());

  // ---- cada rubro actual da exactamente los mismos módulos que hoy ----
  const UNIVERSALES = ['nucleo', 'caja', 'ventas', 'stock', 'clientes', 'proveedores', 'reportes', 'promos', 'arca', 'mercadopago', 'panel', 'horarios', 'multiempresa'];
  const rubros = Object.keys(J('RB.PERFILES')); assert(rubros.length >= 17, 'todos los rubros actuales: ' + rubros.length);
  const esperado = (peso, hel) => [...UNIVERSALES, ...(peso ? ['peso'] : []), ...(hel ? ['heladeria'] : [])].sort();
  const mismos = (rubro, extra) => {
    assert(ev(`RB.aplicar({rubro:${JSON.stringify(rubro)},r:{},extra:${JSON.stringify(extra || [])}}).ok`), rubro);
    const caps = J('db.cfg.caps'), peso = ev(`PX.on('peso')`), hel = ev('HL.on()'), der = M.modulosDesdeCaps(caps, rubro);
    assert.deepStrictEqual(der.slice().sort(), esperado(peso, hel), rubro + ': mismos módulos que se ven hoy (peso ' + peso + ', heladería ' + hel + ')');
    assert(M.validarModulos(der).ok, rubro + ': la lista derivada es válida'); assert.deepStrictEqual(der, M.modulosDesdeCaps(caps, rubro), 'estable'); assert(!der.includes('delivery'));
    // las pantallas del rubro siguen siendo las de hoy: heladería solo en heladería
    assert.strictEqual(ev(`navVis('hl')`), hel, rubro + ': pantalla Heladería'); return der;
  };
  const porRubro = {}; rubros.forEach(r => { porRubro[r] = mismos(r); });
  assert(porRubro.heladeria.includes('heladeria') && porRubro.heladeria.includes('peso'), 'heladería: módulo y peso'); assert(!porRubro.almacen.includes('heladeria') && porRubro.almacen.includes('peso'), 'almacén: peso sin heladería');
  assert(!porRubro.ropa.includes('peso') && !porRubro.ropa.includes('heladeria'), 'ropa: sin peso'); assert(!porRubro.electronica.includes('peso'), 'electrónica: sin peso');
  mismos('almacen', ['heladeria']);   // rubro con la capacidad de heladería agregada a mano
  // sin encuesta (capacidades de arranque): lo mismo que PX.on('peso') y sin heladería
  const nuevo = web(); assert.deepStrictEqual(M.modulosDesdeCaps(undefined).sort(), esperado(nuevo.w.eval(`PX.on('peso')`), nuevo.w.eval('HL.on()')), 'sin encuesta'); assert.deepStrictEqual(M.modulosDesdeCaps(null, 'x').sort(), esperado(true, false));

  // ---- guardado: el proceso principal rechaza dependencias rotas (validar.js lo usa store.put) ----
  const base = { prods: [], sales: [], cfg: {} }, conM = (lista, extra) => ({ ...base, cfg: { modulos: lista, ...(extra || {}) } });
  assert.strictEqual(validar(null, base), null, 'sin cfg.modulos todo sigue igual'); assert.strictEqual(validar(null, conM(porRubro.heladeria)), null, 'la lista derivada se guarda');
  assert(/Ventas necesita Caja/.test(validar(null, conM(['nucleo', 'ventas']))), 'rechaza activar sin dependencias y dice cuál falta'); assert(/núcleo/.test(validar(base, conM(['caja']))));
  assert(/Heladería necesita/.test(validar(conM(porRubro.almacen), conM([...porRubro.almacen.filter(m => m !== 'peso'), 'heladeria']))), 'apagar peso con heladería activa');
  const rota = conM(['nucleo', 'ventas']); assert.strictEqual(validar(rota, { ...rota, prods: [] }), null, 'una lista que no cambió no frena guardados que no tocan los módulos');
  assert.deepStrictEqual(errs, []); console.log('MODULOS_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
