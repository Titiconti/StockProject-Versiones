// Batería común de las reglas "qué datos ve cada usuario" (costos, horarios, cajas). Todo lo que se agregue al portero tiene que cumplirla:
// ida y vuelta sin pérdida, no mutar, canarios, manipulación, idempotencia, composición en cualquier orden, claves disjuntas,
// entradas hostiles, quien tiene el permiso no se ve afectado y un recorrido completo por perfil de usuario.
const assert = require('assert');
const { crearPortero, reglas } = require('../portero');
// Las reglas reales del portero; los casos de abajo las llaman con (db, usuario) y acá se pasan a la forma (db, ctx).
const REGLAS = reglas.map(r => ({ ...r, ocultar: (db, u) => r.ocultar(db, { usuario: u }), restaurar: (p, n, u) => r.restaurar(p, n, { usuario: u }) }));const U = { id: 2, user: 'luis' };   // el empleado: dueño de la caja 1 y de su fila de horarios
const copia = o => JSON.parse(JSON.stringify(o));
const congelar = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(congelar); } return o; };
const db = () => ({
  prods: [{ id: 1, name: 'A', price: 100, cost: 7777, unidad: 'u', lots: [] }, { id: 2, name: 'K', price: 50, cost: 25.555, unidad: 'kg', lots: [] }],
  sales: [{ id: 1, user: 'luis', items: [{ id: 1, qty: 1, price: 100, cost: 7777 }], total: 100 }],
  desv: [{ id: 1, items: [{ id: 1, qty: 1, cost: 7777 }] }], orders: [{ id: 1, items: [{ pid: 1, qty: 2, cost: 7777 }], receipts: [] }],
  recepciones: [{ id: 1, items: [{ id: 1, q: 1, c: 7777 }] }],
  ajustes: [{ id: 1, tipo: 'producto.precio', txt: 'A: precio 1 → 2 · costo 7777 → 8000' }, { id: 2, tipo: 'stock.ingreso', txt: 'A: +5' }],
  cajas: [{ id: 1, uid: 2, user: 'luis', ini: 0, movs: [] },
    { id: 2, uid: 9, user: 'ana', ini: 100, movs: [], cierre: '2026-12-01T20:00:00Z', contado: 8888, dif: 0, queda: 8888, retiro: 0, arqueo: { qr: { dec: 8888, reg: 8888, dif: 0 } }, traspaso: { de: 1, deUser: 'x', debia: 8888, dif: 0 }, correcciones: [{ x: 8888 }], tot: { ventas: 3, esperado: 8888 } }],
  horarios: { emp: [{ id: 1, nombre: 'Luis', user: 'luis', uid: 2 }, { id: 2, nombre: 'AJENO', user: 'ana', uid: 9 }], plan: { 1: { '2026-12-01': { t: [['09:00', '17:00']] } }, 2: { '2026-12-01': { t: [['21:00', '23:00']], nota: 'AJENO' } } }, hist: [{ id: 1, txt: 'AJENO' }], nid: 5 }
});
// Lo que no puede aparecer en lo que recibe la interfaz y un intento de manipulación (desde la vista oculta) que no debe poder escribir nada.
const CASOS = {
  costos: { canarios: ['7777', '25.555'], ataque: v => { v.prods[0].cost = 1; v.sales[0].items[0].cost = 1; v.recepciones[0].items[0].c = 1; return v; }, verifica: r => assert.deepStrictEqual([r.prods[0].cost, r.sales[0].items[0].cost, r.recepciones[0].items[0].c], [7777, 7777, 7777]) },
  horarios: { canarios: ['AJENO'], ataque: v => { v.horarios = { emp: [], plan: {}, hist: [], nid: 1 }; return v; }, verifica: r => assert.deepStrictEqual(r.horarios, db().horarios) },
  cajas: { canarios: ['8888'], ataque: v => { v.cajas = v.cajas.filter(c => c.id === 1); v.cajas.push({ id: 2, uid: 2, user: 'luis', ini: 1, movs: [], cierre: 'x', contado: 1 }); return v; }, verifica: r => assert.deepStrictEqual(r.cajas.find(c => c.id === 2), db().cajas[1]) }
};
const aplicar = (reglas, d) => reglas.reduce((x, r) => r.ocultar(x, U), d);
const devolver = (reglas, previo, vista) => reglas.slice().reverse().reduce((x, r) => r.restaurar(previo, x, U), vista);
const permutaciones = a => (a.length < 2 ? [a] : a.flatMap((x, i) => permutaciones([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])));

for (const r of REGLAS) {
  const c = CASOS[r.id];
  // 1. ida y vuelta sin pérdida (con datos y con colecciones vacías; la db real siempre trae `cajas`: cajas.restaurar agrega `cajas: []` si falta, comportamiento de hoy)
  for (const d of [db(), { ...db(), prods: [], sales: [], cajas: [], horarios: { emp: [], plan: {}, hist: [] } }, { prods: [], cajas: [] }]) assert.deepStrictEqual(r.restaurar(d, r.ocultar(d, U), U), d, r.id + ': ida y vuelta');
  // 2. pureza: no muta lo que recibe (entrada congelada: si muta, tira)
  const d = congelar(db()), v = r.ocultar(d, U); r.restaurar(d, congelar(copia(v)), U); assert.deepStrictEqual(d, db(), r.id + ': no muta');
  // 3. canarios: nada sensible en lo que recibe la interfaz (y sí estaba en el original)
  const txt = JSON.stringify(r.ocultar(db(), U)); c.canarios.forEach(k => { assert(JSON.stringify(db()).includes(k), r.id + ': el canario existe'); assert(!txt.includes(k), r.id + ': fuga de ' + k); });
  // 4. manipulación: lo que se cambia en la vista oculta no llega al disco
  c.verifica(r.restaurar(db(), c.ataque(copia(r.ocultar(db(), U))), U));
  // 5. idempotencia
  assert.deepStrictEqual(r.ocultar(r.ocultar(db(), U), U), r.ocultar(db(), U), r.id + ': idempotente');
  // 7. claves disjuntas: solo cambia lo que declara en `toca`
  const o = r.ocultar(db(), U); Object.keys(db()).forEach(k => { if (JSON.stringify(o[k]) !== JSON.stringify(db()[k])) assert(r.toca.includes(k), r.id + ': tocó ' + k + ' sin declararlo'); });
  // 8. entradas hostiles: con datos raros la regla o falla (main.js lo atrapa y cierra: '' al cargar, "datos inválidos" al guardar) o no deja pasar nada
  const sucias = [null, undefined, [], 5, 'x', {}, { prods: 'x', sales: {}, cajas: 'x', horarios: 'x', ajustes: [null, 1, 'a'], desv: [null], orders: [{ items: null }], recepciones: [{ id: 1, items: [null] }] }, { prods: [null, { id: 1 }, { id: 1 }], cajas: [null, { id: 1 }, { id: 1 }] }, { ...db(), prods: [null, ...db().prods], sales: [null, ...db().sales], cajas: [null, ...db().cajas], horarios: { ...db().horarios, emp: [null, ...db().horarios.emp] }, ajustes: [null, ...db().ajustes] }];
  const sinFuga = f => { let t = null; try { t = JSON.stringify(f()); } catch (e) { /* cerrado */ } if (t) c.canarios.forEach(k => assert(!t.includes(k), r.id + ': con datos sucios no deja pasar ' + k)); };
  for (const h of sucias) sinFuga(() => r.ocultar(h, U));
  sinFuga(() => r.ocultar(db(), null));   // sin usuario también cierra o no filtra
  for (const h of sucias) for (const f of [() => r.restaurar(h, h, U), () => r.restaurar(db(), h, U), () => r.restaurar(h, db(), U), () => r.restaurar(db(), db(), null)]) { try { f(); } catch (e) { /* cerrado */ } }
}
// 7 (cont.). dos reglas no declaran la misma clave
const claves = REGLAS.flatMap(r => r.toca); assert.strictEqual(new Set(claves).size, claves.length, 'las reglas tocan claves distintas');
// 6. composición: ida y vuelta con todas juntas, canarios de todas, y el orden no cambia el resultado (si cambia hay acoplamiento oculto)
const todo = JSON.stringify(aplicar(REGLAS, db())); Object.values(CASOS).forEach(c => c.canarios.forEach(k => assert(!todo.includes(k), 'composición: fuga de ' + k)));
assert.deepStrictEqual(devolver(REGLAS, db(), aplicar(REGLAS, db())), db(), 'composición: ida y vuelta');
for (const p of permutaciones(REGLAS)) { assert.strictEqual(JSON.stringify(aplicar(p, db())), todo, 'el orden de ocultar no importa'); assert.deepStrictEqual(devolver(p, db(), aplicar(REGLAS, db())), db(), 'el orden de restaurar no importa'); }
for (const r of REGLAS) { const c = CASOS[r.id]; c.verifica(devolver(REGLAS, db(), c.ataque(copia(aplicar(REGLAS, db()))))); }   // los ataques siguen frenados con todas las reglas

// 9 y 10. perfiles: a quien tiene el permiso no se le aplica la regla; recorrido completo por perfil
const PERFILES = { dueño: [], 'gerente sin costos': ['costos'], 'empleado con costos': ['horarios', 'cajas'], empleado: ['costos', 'horarios', 'cajas'] };
for (const [nombre, ids] of Object.entries(PERFILES)) {
  const reglas = REGLAS.filter(r => ids.includes(r.id)), vista = aplicar(reglas, db());
  if (!ids.length) assert.deepStrictEqual(vista, db(), nombre + ': el dueño recibe todo tal cual');
  REGLAS.forEach(r => CASOS[r.id].canarios.forEach(k => assert.strictEqual(JSON.stringify(vista).includes(k), !ids.includes(r.id), nombre + ': ' + r.id + ' / ' + k)));
  assert.deepStrictEqual(devolver(reglas, db(), vista), db(), nombre + ': guardar lo que se vio no pierde nada');
}
// El portero mismo: quién queda alcanzado por cada regla, el orden (restaurar al revés) y los errores cerrados.
const PERMISOS = { dueño: ['costos.ver', 'horarios.editar', 'caja.ver'], 'gerente sin costos': ['horarios.editar', 'caja.ver'], 'empleado con costos': ['margenes.ver'], empleado: [] };
const usr = { habilitado: () => true, tiene: (q, m, a) => q.permisos.includes(m + '.' + a) };
const quien = nombre => ({ ...U, permisos: PERMISOS[nombre] });
const P = crearPortero({ usr }), texto = JSON.stringify(db());
assert.strictEqual(P.entregar(quien('dueño'), texto), texto, 'el dueño recibe el texto tal cual');
assert.strictEqual(crearPortero({ usr: { ...usr, habilitado: () => false } }).entregar(quien('empleado'), texto), texto, 'sin usuarios activados no se toca nada');
for (const [nombre, ids] of Object.entries({ 'gerente sin costos': ['costos'], 'empleado con costos': ['horarios', 'cajas'], empleado: ['costos', 'horarios', 'cajas'] })) {
  const q = quien(nombre), vista = P.entregar(q, texto);
  assert.deepStrictEqual(JSON.parse(vista), aplicar(REGLAS.filter(r => ids.includes(r.id)), db()), nombre + ': entregar = reglas que le tocan');
  const ok = P.aceptar(q, vista, () => texto); assert(ok.ok); assert.deepStrictEqual(JSON.parse(ok.texto), db(), nombre + ': aceptar devuelve lo que no vio');
}
assert.deepStrictEqual(P.aceptar(quien('dueño'), 'tal cual', () => assert.fail('no lee el disco si no hace falta')), { ok: true, texto: 'tal cual' });
assert.strictEqual(P.entregar(quien('empleado'), '{roto'), '', 'cargar con datos rotos: cerrado');
assert.deepStrictEqual(P.aceptar(quien('empleado'), '{roto', texto), { ok: false, err: 'datos inválidos' }, 'guardar con datos rotos: se rechaza');
const orden = []; const espia = id => ({ id, permiso: ['x', 'y'], toca: [id], ocultar: d => { orden.push('o' + id); return d; }, restaurar: (p, n) => { orden.push('r' + id); return n; } });
const P3 = crearPortero({ usr, reglas: [espia('a'), espia('b'), espia('c')] }); P3.entregar(quien('empleado'), '{}'); P3.aceptar(quien('empleado'), '{}', '{}');
assert.deepStrictEqual(orden, ['oa', 'ob', 'oc', 'rc', 'rb', 'ra'], 'ocultar en orden, restaurar al revés');
assert.deepStrictEqual(crearPortero({ usr, reglas: [{ ...espia('f'), permiso: tiene => tiene('caja', 'ver') }] }).aceptar(quien('dueño'), '{"a":1}', '{}'), { ok: true, texto: '{"a":1}' }, 'permiso como función');
// Salidas con los datos completos: la copia pide costos, márgenes o rentabilidad (igual que veCostos); el consolidado pide rentabilidad.
const con = p => ({ ...U, permisos: p });
assert(P.puedeSalir(con(['costos.ver']), 'respaldo') && P.puedeSalir(con(['margenes.ver']), 'respaldo') && P.puedeSalir(con(['rentabilidad.ver']), 'respaldo') && !P.puedeSalir(con(['caja.ver']), 'respaldo'), 'respaldo');
assert(P.puedeSalir(con(['rentabilidad.ver']), 'consolidado') && !P.puedeSalir(con(['costos.ver']), 'consolidado') && !P.puedeSalir(con([]), 'salida inexistente'), 'consolidado');
assert(crearPortero({ usr: { ...usr, habilitado: () => false } }).puedeSalir(con([]), 'respaldo'), 'sin usuarios activados siempre puede');
console.log('portero-reglas: ok'); process.exit(0);
