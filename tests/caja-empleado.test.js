// Cada empleado entra a Caja y ve SOLO sus cajas (sin esperado, totales en plata, traspaso ni correcciones); el proceso principal ni le entrega las ajenas.
const assert = require('assert'), fs = require('fs'), path = require('path'), PC = require('../permisos-cajas'), validar = require('../validar'), autorizar = require('../permisos-datos'), { web } = require('./helpers');
(async () => {
  const cerrada = (id, uid, user, extra = {}) => ({ id, uid, user, caja: 'Caja 1', abre: '2026-11-01T10:00:00.000Z', ini: 100, movs: [{ t: 'egreso', tipo: 'retiro', monto: 5, motivo: 'x', date: 'd', user }], cierre: '2026-11-0' + id + 'T20:00:00.000Z', contado: 900, dif: -50, notaCierre: '', cerro: user, retiro: 10, queda: 940,
    quedaDecl: 890, tot: { esperado: 950, vendido: 7777, ventas: 4, porMedio: { Efectivo: 800 } }, traspaso: { de: 0, deUser: 'Zoe', debia: 120, dif: -20 }, arqueo: { deb: { dec: 1, reg: 2, dif: -1 } }, correcciones: [{ date: 'd', user: 'Dueña', motivo: 'm', antes: {}, despues: {} }], ...extra });
  const base = { prods: [], sales: [], cjid: 9, cajas: [cerrada(1, 2, 'Eli'), cerrada(2, 3, 'Beto'), { id: 3, uid: 2, user: 'Eli', caja: 'Caja 1', abre: '2026-11-03T10:00:00.000Z', ini: 50, movs: [], traspaso: { de: 2, deUser: 'Beto', debia: 940, dif: -890 } }] };
  const eli = { id: 2, user: 'eli' };

  // ---- lo que recibe la interfaz ----
  const vis = PC.ocultar(base, eli), txt = JSON.stringify(vis);
  assert.deepStrictEqual(vis.cajas.map(c => c.id), [1, 3], 'solo las cajas de Eli (abierta y cerrada)'); assert(!/Beto/.test(txt), 'nada de las cajas de otros');
  const c1 = vis.cajas[0]; assert.deepStrictEqual([c1.dif, c1.contado, c1.retiro, c1.quedaDecl, c1.tot], [-50, 900, 10, 890, { ventas: 4 }], 've lo que declaró, su resultado y la cantidad de ventas');
  ['traspaso', 'arqueo', 'correcciones', 'queda'].forEach(k => assert(!(k in c1) && !(k in vis.cajas[1]), 'oculto: ' + k)); assert(!/esperado|7777|porMedio/.test(txt), 'ni esperado ni plata vendida');
  assert.deepStrictEqual(PC.ocultar({ a: 1 }, eli), { a: 1 }); assert.strictEqual(base.cajas.length, 3, 'no toca el original');

  // ---- lo que guarda: solo puede agregar una observación en un cierre; nada ajeno ni oculto cambia ----
  const obs = { id: 1, date: '2026-11-04T00:00:00.000Z', user: 'Eli', uid: 2, txt: 'me equivoqué al contar' };
  const g1 = JSON.parse(JSON.stringify(vis)); g1.cajas[0].observaciones = [obs]; g1.cajas[0].contado = 1; g1.cajas[0].dif = 0;   // además intenta cambiar el importe
  let r = PC.restaurar(base, g1, eli); assert.deepStrictEqual(r.cajas.map(c => c.id), [1, 2, 3]);
  assert.deepStrictEqual(r.cajas[0], { ...base.cajas[0], observaciones: [obs] }, 'queda todo igual salvo la observación (el importe nuevo se ignora)'); assert.deepStrictEqual(r.cajas[1], base.cajas[1], 'la ajena vuelve intacta'); assert.deepStrictEqual(r.cajas[2], base.cajas[2], 'el traspaso de su caja abierta se conserva');
  assert.strictEqual(validar(base, r), null, 'lo que queda es una observación válida'); assert.strictEqual(autorizar(base, r, (m, a) => m === 'caja' && a === 'crear'), null);
  // abre una caja nueva: el traspaso lo calcula el proceso principal con la última caja cerrada de CUALQUIERA
  const g2 = JSON.parse(JSON.stringify(vis)); g2.cajas.push({ id: 4, uid: 2, user: 'Eli', caja: 'Caja 1', abre: '2026-11-05T10:00:00.000Z', ini: 900, movs: [], traspaso: { debia: 1, dif: 0 } }, { id: 5, uid: 3, user: 'Beto', caja: 'x', ini: 0, movs: [] });
  r = PC.restaurar(base, g2, eli); const n4 = r.cajas.find(c => c.id === 4); assert.deepStrictEqual(n4.traspaso, { de: 2, deUser: 'Beto', debia: 940, dif: -40 }, 'traspaso real (la última cerrada fue la de Beto)'); assert(!r.cajas.some(c => c.id === 5), 'no abre cajas a nombre de otro');
  // cierra su caja abierta: valen los totales que calculó al cerrar
  const g3 = JSON.parse(JSON.stringify(vis)); Object.assign(g3.cajas[1], { cierre: '2026-11-06T00:00:00.000Z', contado: 40, dif: -10, tot: { esperado: 50, ventas: 0, vendido: 0, porMedio: {} }, queda: 50, retiro: 0, quedaDecl: 40 });
  r = PC.restaurar(base, g3, eli); assert.deepStrictEqual([r.cajas[2].tot.esperado, r.cajas[2].queda, r.cajas[2].traspaso.debia], [50, 50, 940], 'cierre guardado completo y con su traspaso original');

  // ---- cableado en el proceso principal y en la pantalla ----
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const portero = fs.readFileSync(path.join(__dirname, '..', 'portero.js'), 'utf8');   // el cableado ahora está en el portero: main.js lo usa al cargar y al guardar, y la regla de cajas exige caja.ver
  assert(/portero\.entregar\(q, s\)/.test(main) && /portero\.aceptar\(q, s,/.test(main), 'al cargar y al guardar'); assert(/permiso: \['caja', 'ver'\]/.test(portero) && /cajas\.ocultar\(db, ctx\.usuario\)/.test(portero) && /cajas\.restaurar\(previo, nuevo, ctx\.usuario\)/.test(portero), 'la regla de cajas');
  assert(/permisos-cajas\.js/.test(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')), 'va en el instalador');
  const { w, $, txt: t, errs } = web(), ev = w.eval.bind(w), nb = s => s.replace(/[\s ]+/g, ' ');
  ev(`AU.habilitado=true;AU.usuario={id:2,nombre:'Eli'};AU.permisos={ventas:['ver','crear'],caja:['crear']}`); assert(ev("navVis('k')"), 'el empleado ve la pantalla Caja (antes pedía Reportes)');
  ev(`db.cajas=${JSON.stringify(vis.cajas)};CJ.fix();document.querySelector('#k').classList.remove('hide');CJ.drawHist()`); const h = nb(t('#kh_l'));
  assert(/Tu caja cerró con un faltante de \$ 50,00/.test(h) && /Dejar observación/.test(h) && /Abierta/.test(h), 'su historial: resultado, botón de observación y la caja abierta: ' + h);
  assert(!/Esperado|Traspaso|Corregido|Diferencia/.test(nb(t('#k'))) && !h.includes('7.777'), 'sin esperado, traspaso, correcciones ni totales en plata');
  assert.deepStrictEqual(errs, [], 'sin errores');
  console.log('OK caja-empleado'); process.exit(0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
