// Precios seguros: un empleado sube precios al instante pero sus bajas esperan aprobación; el dueño las resuelve en la PC o desde el panel
// (servidor real en 127.0.0.1 sobre Redis simulado); precio cambiado en el carrito = descuento; reporte y registro de cambios.
for (const k of Object.keys(process.env)) if (/^onedrive/i.test(k)) delete process.env[k];   // nunca el OneDrive real
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const U = require('../usuarios.js'), autorizar = require('../permisos-datos.js'), proyeccion = require('../nube').proyeccion;
const { JSDOM, HTML, until, api } = require('./helpers.js'), crearPC = require('../nube'), { crear } = require('../nube/servidor'), { redis } = require('../nube/almacen');
const usr = (rol, extra = [], deny = []) => ({ activo: true, rol, extra, deny });
const T = u => (m, a) => U.tiene(u, m, a), copia = o => JSON.parse(JSON.stringify(o)), con = (b, f) => { const o = copia(b); f(o); return o; };

// ---- 1. Permiso nuevo y reglas del proceso principal ----
assert(U.tiene(usr('admin'), 'precios', 'aprobar') && !U.tiene(usr('empleado'), 'precios', 'aprobar') && U.tiene(usr('empleado'), 'precios', 'editar'));
assert(!U.tiene(usr('admin', [], ['precios.aprobar']), 'precios', 'aprobar'), 'se puede negar por usuario');
const emp = T(usr('empleado')), adm = T(usr('admin'));
const base = { prods: [{ id: 1, name: 'Yerba', price: 100, lots: [], tramos: [{ desde: 10, precio: 90 }] }], sales: [], cfg: {}, preciosPend: [], preciosLog: [] };
const baja = con(base, o => { o.prods[0].price = 80; });
assert(autorizar(base, baja, emp), 'el empleado no baja un precio directo (aunque manipule la interfaz)');
assert.strictEqual(autorizar(base, baja, adm), null, 'el dueño sí');
assert.strictEqual(autorizar(base, con(base, o => { o.prods[0].price = 120; }), emp), null, 'las subas son libres');
assert(autorizar(base, con(base, o => { o.prods[0].tramos = [{ desde: 5, precio: 90 }]; }), emp), 'un precio por cantidad más barato es una baja');
assert(autorizar(base, con(base, o => { o.prods[0].tramos = [{ desde: 10, precio: 80 }]; }), emp), 'bajar un tramo también');
assert.strictEqual(autorizar(base, con(base, o => { o.prods[0].tramos = [{ desde: 10, precio: 95 }]; }), emp), null, 'subir un tramo no pide aprobación');
const conMargen = con(base, o => { o.cfg.precioMargen = 5; });
assert.strictEqual(autorizar(conMargen, con(conMargen, o => { o.prods[0].price = 96; }), emp), null, 'una baja dentro del margen se aplica sola');
assert(autorizar(conMargen, con(conMargen, o => { o.prods[0].price = 94; }), emp), 'fuera del margen pide aprobación');
assert(autorizar(base, con(base, o => { o.cfg.precioMargen = 50; }), emp), 'el empleado no cambia el margen');
// El empleado pide, pero no se aprueba solo ni toca el registro.
const pedido = { id: 1, pid: 1, campo: 'price', antes: 100, nuevo: 80, quien: 'luis', estado: 'pendiente' };
const conPedido = con(base, o => { o.preciosPend.push(pedido); o.preciosLog.push({ id: 2, estado: 'pendiente' }); });
assert.strictEqual(autorizar(base, conPedido, emp), null, 'pedir una baja está permitido');
assert(autorizar(base, con(base, o => { o.preciosPend.push({ ...pedido, estado: 'aprobado' }); }), emp), 'no nace aprobado');
assert(autorizar(conPedido, con(conPedido, o => { o.preciosPend[0].estado = 'aprobado'; }), emp), 'el empleado no aprueba');
assert.strictEqual(autorizar(conPedido, con(conPedido, o => { o.preciosPend[0].estado = 'aprobado'; o.prods[0].price = 80; }), adm), null, 'el dueño sí');
assert(autorizar(conPedido, con(conPedido, o => { o.preciosLog = []; }), emp), 'el registro no se borra');
// Precio cambiado en el carrito = descuento: permiso + motivo; sin el permiso tampoco se vende bajo la lista.
const venta = (item, extra = {}) => con(base, o => { o.sales.push({ id: 1, items: [{ id: 1, qty: 1, price: 100, ...item }], total: 100, pay: 'Efectivo', ...extra }); });
assert(autorizar(base, venta({ price: 70, ov: true, motivo: 'golpeado', pl: 100 }), T(usr('empleado', [], ['descuentos.crear']))), 'sin descuentos.crear no cambia el precio');
assert(autorizar(base, venta({ price: 70, ov: true, pl: 100 }), emp), 'sin motivo no');
assert.strictEqual(autorizar(base, venta({ price: 70, ov: true, motivo: 'golpeado', pl: 100 }), emp), null, 'con permiso y motivo sí');
assert(autorizar(base, venta({ price: 70 }), T(usr('empleado', [], ['descuentos.crear']))), 'sin permiso no vende por debajo de la lista aunque no lo marque');
assert.strictEqual(autorizar(base, venta({ price: 100 }), T(usr('empleado', [], ['descuentos.crear']))), null);

// ---- 2. Pantallas: empleado y dueño ----
const estado = (rol, extra = [], deny = []) => { const u = usr(rol, extra, deny); return { habilitado: true, usuario: { id: 2, user: rol, nombre: rol, rol, prefs: {} }, permisos: U.matriz(u), roles: U.ROLES, modulos: U.MODULOS, acciones: U.ACCIONES, finos: U.FINOS, permisosRol: Object.fromEntries(Object.keys(U.PERMISOS).map(k => [k, U.matriz(usr(k))])) }; };
const pantalla = auth => { const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, beforeParse(w) {
  w.SP_BOOT = { rev: 0, data: null, defaults: {}, auth };
  w.fetch = async u => { const j = /misSesiones|listar|auditoria/.test(u) ? [] : /rev/.test(u) ? { rev: 0 } : { ok: true }; return { status: 200, ok: true, json: async () => j, text: async () => JSON.stringify(j) }; }; } }); const a = api(dom.window); a.w.eval("db.cfg.cajaObligatoria=false;if(!db.prods.length)db.prods.push({id:db.nid++,name:'Coca',code:'1',price:2800,cost:0,min:0,lots:[{id:db.lid++,n:'',qty:50,exp:''}]})"); return a; };
const precio = a => a.db().prods[0].price, editar = (a, v) => { a.w.eval(`pick(db.prods[0])`); a.set('#fp', String(v)); a.click('#fg'); };
(async () => {
  const e = pantalla(estado('empleado')), p0 = precio(e);
  editar(e, p0 + 100); assert.strictEqual(precio(e), p0 + 100, 'la suba se aplica al instante');
  editar(e, p0 - 500); let d = e.db();
  assert.strictEqual(precio(e), p0 + 100, 'la baja NO cambia el precio: se sigue vendiendo al anterior');
  assert.strictEqual(d.preciosPend.length, 1); assert.deepStrictEqual([d.preciosPend[0].antes, d.preciosPend[0].nuevo, d.preciosPend[0].estado], [p0 + 100, p0 - 500, 'pendiente']);
  assert(/pendiente de aprobación/.test(e.txt('#toast')), 'avisa al empleado');
  assert.deepStrictEqual(d.preciosLog.map(x => x.estado), ['aplicado', 'pendiente']); assert(d.preciosLog.every(x => x.user !== undefined && x.origen === 'programa' && x.nombre && x.date), 'queda quién, cuándo, antes, después y origen');
  e.tab('j'); assert(/pendiente/i.test(e.txt('#ps_pl')) && !e.$('#ps_pl button'), 'el empleado ve su pedido pero no puede aprobarlo');
  assert(e.$('#cfg_pm').disabled, 'ni cambiar el margen');
  // Precio en el carrito: descuento con motivo, marcado en la venta y en el reporte.
  e.w.eval('cart[db.prods[0].id]=1;drawCart()'); e.click('[data-a="pv"]'); e.set('#ps_p', '1000'); e.click('#ps_ok'); assert(/motivo/.test(e.txt('#ps_e')), 'pide el motivo'); e.set('#ps_m', 'producto golpeado'); e.click('#ps_ok');
  assert.strictEqual(e.w.eval('cartTotal()'), 1000); e.click('#cobrar');
  const s = e.db().sales.slice(-1)[0], it = s.items[0]; assert.deepStrictEqual([it.ov, it.motivo, it.price, it.pl], [true, 'producto golpeado', 1000, p0 + 100], 'queda lista vs cobrado');
  e.tab('r'); assert(/Descuentos y precios cambiados/.test(e.txt('#rp_desc')) && /\$\s?\d/.test(e.txt('#rp_desc')) && e.txt('#hist').includes('Precio cambiado'), 'indicador en reportes y venta señalada');
  assert.strictEqual(e.errs.length, 0, e.errs.join('\n'));

  // El dueño ve el pedido, la campana avisa, aprueba y se aplica; el rechazo queda registrado.
  const o = pantalla(estado('admin')); o.w.eval(`db.preciosPend=${JSON.stringify([{ id: 1, pid: o.db().prods[0].id, nombre: 'Coca', campo: 'price', antes: 2800, nuevo: 2000, quien: 'luis', date: new Date().toISOString(), origen: 'programa', estado: 'pendiente' }, { id: 2, pid: o.db().prods[0].id, nombre: 'Coca', campo: 'price', antes: 2800, nuevo: 1000, quien: 'luis', date: new Date().toISOString(), origen: 'masivo', estado: 'pendiente' }])};db.ppid=3;AV.draw()`);
  assert(o.w.eval('AV.lista()').some(x => x.t === 'precios' && /luis pidió bajar/.test(x.txt)), 'aviso en la campana del dueño');
  o.tab('j'); o.$('[data-psa="1"]').dispatchEvent(new o.w.MouseEvent('click', { bubbles: true }));
  assert.strictEqual(precio(o), 2000, 'al aprobar se aplica'); assert.strictEqual(o.db().preciosPend[0].estado, 'aprobado');
  o.set('[data-psm="2"]', 'muy barato'); o.$('[data-psr="2"]').dispatchEvent(new o.w.MouseEvent('click', { bubbles: true }));
  assert.strictEqual(precio(o), 2000); assert.deepStrictEqual(o.db().preciosPend.map(x => x.estado), ['aprobado', 'rechazado']); assert.strictEqual(o.db().preciosPend[1].motivo, 'muy barato');
  assert(o.db().preciosLog.some(x => x.estado === 'rechazado') && /rechazado/.test(o.txt('#ps_ll')), 'el rechazo queda en el registro');
  o.set('#cfg_pm', '10'); assert.strictEqual(o.db().cfg.precioMargen, 10, 'el dueño fija el margen');
  editar(o, 1900); assert.strictEqual(precio(o), 1900, 'una baja del dueño se aplica directo');
  assert.strictEqual(o.errs.length, 0, o.errs.join('\n'));

  // Cada camino de baja de quien no aprueba (gerente sin precios.aprobar): masivos, importación, precios por cantidad y promos.
  const g = pantalla(estado('gerente', [], ['precios.aprobar'])); g.w.eval("db.prods.push({id:db.nid++,name:'Leche',code:'2',price:1000,cost:0,min:0,lots:[{id:db.lid++,n:'',qty:9,exp:''}]})");
  const id1 = g.db().prods[1].id, pr1 = () => g.db().prods.find(x => x.id === id1);
  let r = g.w.eval("PM.aplicar(-10,'todos','')"); assert.strictEqual(r.pend, 2, 'precios masivos: las dos bajas quedan pendientes'); assert.strictEqual(pr1().price, 1000);
  r = g.w.eval("PM.aplicar(10,'todos','')"); assert.strictEqual(r.pend, 0); assert.strictEqual(pr1().price, 1100, 'las subas masivas se aplican');
  g.w.eval(`MG.aplicar('productos',[{err:[],ref:${id1},v:{name:'Leche',code:'2',price:500,cost:0,min:0,stock:0}}],{modo:'actualizar'})`);
  assert.strictEqual(pr1().price, 1100, 'importación: la baja no se aplica'); assert(g.db().preciosPend.some(x => x.pid === id1 && x.nuevo === 500 && x.origen === 'importación'));
  g.w.eval(`pick(db.prods.find(p=>p.id===${id1}))`); g.set('#px_tr', '5=900'); g.click('#fg');
  assert(!pr1().tramos, 'precio por cantidad más barato: queda pendiente'); assert(g.db().preciosPend.some(x => x.campo === 'tramos' && x.pid === id1));
  g.w.eval(`PRM.guardar({name:'Pack',price:300,comps:[{id:${id1},q:1}]})`); const pk = g.db().prods.find(x => x.name === 'Pack');
  g.w.eval(`PRM.guardar({id:${pk.id},name:'Pack',price:200,comps:[{id:${id1},q:1}]})`); assert.strictEqual(g.db().prods.find(x => x.id === pk.id).price, 300, 'promo: la baja queda pendiente');
  assert.strictEqual(g.errs.length, 0, g.errs.join('\n'));

  // ---- 3. Celular: foto, aprobación y rechazo desde el panel (servidor real en 127.0.0.1) ----
  let reloj = Date.now(); const SIM = require('./redis-simulado')({ reloj: () => reloj }), ADMIN = 'a'.repeat(40);
  const srv = crear({ almacen: redis({ url: 'https://redis.prueba', token: 'tok', pedir: SIM.pedir, ahora: () => reloj }), adminToken: ADMIN, ahora: () => reloj, frescuraMs: 720000 });
  const bas = 'http://127.0.0.1:' + await srv.listen(0, '127.0.0.1');
  const J = async (u, o2 = {}) => { const r = await fetch(bas + u, o2); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (x) {} return { s: r.status, j }; };
  const ana = (await J('/admin/comercios', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'Kiosco Ana', sub: 'ana' }) })).j;
  const ck = (await fetch(bas + '/c/ana/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: ana.clave }) })).headers.get('set-cookie').split(';')[0];
  const pedir = b => J('/c/ana/api/precio', { method: 'POST', headers: { Cookie: ck, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-pseg-')), dataFile = path.join(dir, 'datos.json');
  const seed = { prods: [10, 20].map((n, i) => ({ id: 7000 + i, name: 'Prod ' + i, code: '', price: 1000, cost: 0, min: 0, cat: '', lots: [{ id: 1 + i, n: 'A', qty: 5, exp: '' }] })), sales: [], cfg: {}, clients: [], shop: {}, ajustes: [], preciosLog: [{ id: 1, date: new Date().toISOString(), user: 'luis', pid: 7000, nombre: 'Prod 0', campo: 'price', antes: 900, despues: 1000, origen: 'programa', estado: 'aplicado' }],
    preciosPend: [7000, 7001].map((pid, i) => ({ id: 10 + i, pid, nombre: 'Prod ' + i, campo: 'price', antes: 1000, nuevo: 700, quien: 'luis', date: new Date().toISOString(), origen: 'programa', estado: 'pendiente' })), ppid: 12 };
  fs.writeFileSync(dataFile, JSON.stringify(seed));
  const st = require('../store')({ dataFile, configFile: path.join(dir, 'config.json'), docsDir: dir, home: dir }); st.load();
  const apl = require('../precios-remoto')({ leer: () => st.snapshot(), guardar: (s, b2) => st.put(s, b2), rev: () => st.rev(), ahora: () => reloj });
  let cfg = {}; const PC = crearPC({ leer: () => st.snapshot(), getCfg: () => cfg, setCfg: q => { cfg = { ...cfg, ...q }; }, enviar: (u, o2) => fetch(u, o2), ahora: () => reloj, programar: () => 1, cancelar: () => {}, esperar: () => 1, noEsperar: () => {}, aplicar: async l => { const r = apl(l); return r ? r.resultados : null; } });
  assert(PC.configurar({ url: bas, token: ana.token }).ok); await PC.sincronizar();
  const f = (await J('/c/ana/api/datos', { headers: { Cookie: ck } })).j.foto;
  assert.deepStrictEqual(f.preciosPend.map(x => [x.id, x.quien, x.antes, x.nuevo]), [[10, 'luis', 1000, 700], [11, 'luis', 1000, 700]], 'el panel recibe los pedidos pendientes');
  assert.strictEqual(f.cambiosPrecio[0].usuario, 'luis', 'y el registro de cambios');
  assert.strictEqual((await pedir({ pid: 7000, pend: 10, accion: 'quizas' })).s, 400); assert.strictEqual((await pedir({ pid: 7000, pend: -1, accion: 'aprobar' })).s, 400);
  assert.strictEqual((await pedir({ pid: 7000, pend: 10, accion: 'aprobar' })).s, 201); assert.strictEqual((await pedir({ pid: 7001, pend: 11, accion: 'rechazar' })).s, 201);
  await PC.consultar(); await PC.consultar();
  const db2 = JSON.parse(st.snapshot());
  assert.strictEqual(db2.prods[0].price, 700, 'aprobar desde el celular aplica el precio pedido'); assert.strictEqual(db2.prods[1].price, 1000, 'rechazar no cambia nada');
  assert.deepStrictEqual(db2.preciosPend.map(x => x.estado), ['aprobado', 'rechazado']);
  assert(db2.preciosLog.some(x => x.estado === 'aprobado' && /celular/.test(x.origen)) && db2.preciosLog.some(x => x.estado === 'rechazado'), 'ambos quedan registrados');
  const d2 = (await J('/c/ana/api/datos', { headers: { Cookie: ck } })).j; assert(d2.cambios.filter(x => x.accion).every(x => x.estado === 'aplicado'), 'el panel ve resuelto lo enviado');
  assert.strictEqual((await pedir({ pid: 7000, pend: 10, accion: 'aprobar' })).s, 201, 'repetir llega a la cola'); await PC.consultar();
  assert.strictEqual(JSON.parse(st.snapshot()).prods[0].price, 700, 'un pedido ya resuelto no se vuelve a aplicar');
  console.log('precios-seguros: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
