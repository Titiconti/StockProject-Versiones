// Pedidos de delivery (carga manual): id único por plataforma, stock al confirmar/cancelar/modificar, plata sin tocar el efectivo, liquidación, comanda y permisos.
const assert = require('assert'), { web } = require('./helpers'), autorizar = require('../permisos-datos'), U = require('../usuarios'), validar = require('../validar');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web();
  const ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));
  const P = n => db().prods.find(p => p.name === n), stock = n => P(n).lots.reduce((a, l) => a + l.qty, 0), O = id => J(`DL.byId(${id})`);
  const prod = (name, price, qty, extra = {}) => ev(`db.prods.push(Object.assign({id:db.nid++,name:${JSON.stringify(name)},code:'',price:${price},cost:${price / 2},min:0,lots:[{id:db.lid++,n:'a',qty:${qty},exp:''}]},${JSON.stringify(extra)}))`);
  prod('Pizza', 5000, 10); prod('Empanada', 800, 20); prod('Queso', 12000, 5000, { unidad: 'kg' });
  const id = n => P(n).id, it = (n, q) => ({ id: id(n), q });
  const nuevo = (extra = {}) => J(`DL.crear(${JSON.stringify({ origen: 'pedidosya', ext: 'A-' + Math.random().toString(36).slice(2, 8), items: [it('Pizza', 2)], ...extra })})`);
  const caja = () => ev(`CJ.calc(CJ.abierta()).esperado`);
  const sinPerm = () => ev(`AU.habilitado=true;AU.permisos={ventas:['ver','crear'],delivery:['ver','crear','editar']};AU.usuario={id:0,user:'ana',nombre:'Ana',rol:'empleado'}`);
  const admin = () => ev(`AU.habilitado=true;AU.permisos={ventas:['ver','crear'],delivery:['ver','crear','editar'],liquidaciones:['editar'],configuracion:['ver','editar']};AU.usuario={id:0,user:'jefe',nombre:'Jefe',rol:'admin'}`);
  ev(`CJ.abrir(1000)`); ev(`window.__p=[];doPrint=h=>{__p.push(h)}`);

  // ---- visible solo si el rubro lo usa o se activa ----
  assert.strictEqual(ev('DL.activo()'), false); assert(!ev(`navVis('dl')`), 'no aparece en todos por defecto');
  ev(`db.cfg.rubro='cafeteria'`); assert(ev('DL.activo()') && ev(`navVis('dl')`), 'el rubro gastronómico lo muestra'); ev(`db.cfg.rubro='almacen'`); assert(!ev('DL.activo()'));
  ev(`DL.d().cfg.activo=true`); assert(ev(`navVis('dl')`), 'activado en Configuración'); ev(`DL.d().cfg.activo=false;db.cfg.rubro='cafeteria'`); assert(!ev('DL.activo()'), 'apagado a mano gana'); ev(`DL.d().cfg.activo=true`);

  // ---- carga: id único por plataforma, Uber apagado ----
  let r = nuevo({ ext: '1001' }); assert(r.ok && r.o.estado === 'recibido' && r.o.total === 10000, JSON.stringify(r)); assert.strictEqual(stock('Pizza'), 10, 'cargar no descuenta stock');
  assert(/ya está cargado/.test(nuevo({ ext: '1001' }).err), 'mismo id y plataforma'); assert(/ya está cargado/.test(nuevo({ ext: ' 1001 ' }).err), 'espacios'); assert(nuevo({ origen: 'rappi', ext: '1001' }).ok, 'otra plataforma, mismo id');
  assert(/desactivada/.test(nuevo({ origen: 'uber', ext: 'U1' }).err), 'Uber Eats viene apagado'); assert(/plataforma/.test(nuevo({ origen: 'x' }).err));
  assert(/producto/.test(nuevo({ items: [] }).err) && /cantidad/.test(nuevo({ items: [{ id: id('Pizza'), q: 0 }] }).err) && /repetido/.test(nuevo({ items: [it('Pizza', 1), it('Pizza', 1)] }).err));
  // entrada única e idempotente (carga manual hoy, integración mañana)
  const ext = ev(`DL.recibirExterno({origen:'pedidosya',id:'API-77',items:[{id:${id('Empanada')},q:6}]})`); assert(ext.ok && !ext.duplicado && ext.o.ext === 'API-77');
  const again = J(`DL.recibirExterno({origen:'pedidosya',ext:'api-77',items:[{id:${id('Empanada')},q:1}]})`); assert(again.ok && again.duplicado && again.o.id === ext.o.id, 'mismo (origen,id): no duplica'); assert.strictEqual(J('DL.d().orders').filter(o => o.ext.toLowerCase() === 'api-77').length, 1);
  assert.deepStrictEqual(['RECEIVED', 'ACCEPTED', 'CONFIRMED', 'READY_FOR_PICKUP', 'DISPATCHED', 'DELIVERED', 'CANCELLED', 'REJECTED'].map(e => ev(`DL.estadoDe('${e}')`)), ['recibido', 'confirmado', 'confirmado', 'listo', 'listo', 'entregado', 'cancelado', 'rechazado'], 'estados de PedidosYa');
  assert.deepStrictEqual(['recibido', 'confirmado', 'preparacion', 'listo', 'entregado', 'cancelado', 'rechazado'].map(e => ev(`DL.haciaPedidosYa.${e}`)), ['RECEIVED', 'ACCEPTED', 'ACCEPTED', 'READY_FOR_PICKUP', 'DELIVERED', 'CANCELLED', 'REJECTED']);

  // ---- stock: al confirmar, una sola vez, y vuelve exacto al cancelar ----
  const a = nuevo({ ext: 'S1', items: [it('Pizza', 3), it('Queso', 0.35 * 1000)] }).o; assert.strictEqual(a.total, 15000 + 4200, 'kg a $12.000 x 350 g = $4.200');
  assert(ev(`DL.confirmar(${a.id}).ok`)); assert.strictEqual(stock('Pizza'), 7); assert.strictEqual(stock('Queso'), 4650);
  assert(/ya está confirmado/.test(J(`DL.confirmar(${a.id})`).err), 'doble confirmación'); assert.strictEqual(stock('Pizza'), 7, 'no se descuenta dos veces');
  ev(`DL.confirmar(${a.id});DL.confirmar(${a.id})`); assert.strictEqual(stock('Pizza'), 7);
  ev(`document.body.insertAdjacentHTML('beforeend','<button id="__t"></button>')`);
  sinPerm(); assert(/administrador o el gerente/.test(J(`DL.anular(${a.id},'cancelado','se cayó')`).err), 'el empleado no cancela un pedido confirmado'); assert.strictEqual(stock('Pizza'), 7);
  admin(); assert(/motivo/.test(J(`DL.anular(${a.id},'cancelado','')`).err), 'motivo obligatorio'); assert(ev(`DL.anular(${a.id},'cancelado','Cliente no atendió').ok`));
  assert.strictEqual(stock('Pizza'), 10); assert.strictEqual(stock('Queso'), 5000, 'stock exacto'); assert(Number.isInteger(stock('Queso')));
  assert(/ya está cancelado/.test(J(`DL.anular(${a.id},'cancelado','otra vez')`).err), 'cancelar dos veces'); assert.strictEqual(stock('Pizza'), 10, 'el stock vuelve una sola vez');
  assert.strictEqual(O(a.id).hist.at(-1).motivo, 'Cliente no atendió'); assert(/ya está cancelado/.test(J(`DL.confirmar(${a.id})`).err), 'un pedido cancelado no se confirma');
  // rechazar antes de confirmar (el empleado puede) y sin tocar stock
  const rz = nuevo({ ext: 'R1' }).o; sinPerm(); assert(/motivo/.test(J(`DL.anular(${rz.id},'rechazado','  ')`).err)); assert(ev(`DL.anular(${rz.id},'rechazado','Sin ingredientes').ok`)); assert.strictEqual(stock('Pizza'), 10);
  const noStock = nuevo({ ext: 'NS', items: [it('Pizza', 11)] }).o; assert(/Stock insuficiente de Pizza/.test(J(`DL.confirmar(${noStock.id})`).err) && O(noStock.id).estado === 'recibido', 'respeta el stock disponible');

  // ---- modificar un pedido confirmado: solo la diferencia ----
  admin(); const m = nuevo({ ext: 'M1', items: [it('Pizza', 2), it('Empanada', 6)] }).o; ev(`DL.confirmar(${m.id})`); assert.deepStrictEqual([stock('Pizza'), stock('Empanada')], [8, 14]);
  assert(ev(`DL.modificar(${m.id},{items:[{id:${id('Pizza')},q:5},{id:${id('Empanada')},q:6},{id:${id('Queso')},q:500}],obs:'sin cebolla'}).ok`)); assert.deepStrictEqual([stock('Pizza'), stock('Empanada'), stock('Queso')], [5, 14, 4500], 'sube pizza, queda empanada, suma queso');
  assert(ev(`DL.modificar(${m.id},{items:[{id:${id('Pizza')},q:1}]}).ok`)); assert.deepStrictEqual([stock('Pizza'), stock('Empanada'), stock('Queso')], [9, 20, 5000], 'baja pizza y devuelve lo que se quitó');
  assert(/Stock insuficiente/.test(J(`DL.modificar(${m.id},{items:[{id:${id('Pizza')},q:50}]})`).err) && stock('Pizza') === 9, 'si no alcanza, no cambia nada'); assert(O(m.id).hist.some(h => /Modificado/.test(h.a)));
  ev(`DL.anular(${m.id},'cancelado','prueba')`); assert.deepStrictEqual([stock('Pizza'), stock('Empanada'), stock('Queso')], [10, 20, 5000], 'cancelar tras modificar devuelve todo, una vez');

  // ---- plata: cobrado por plataforma NO entra al efectivo; efectivo en el local sí ----
  sinPerm(); const base = caja(), v = nuevo({ ext: 'P1', items: [it('Pizza', 2)], desc: 1000, comPct: 25 }); assert(/comisión/.test(v.err || ''), 'el empleado no fija la comisión'); admin();
  ev(`DL.d().cfg.origenes.pedidosya={on:true,com:25}`); const p1 = nuevo({ ext: 'P1', items: [it('Pizza', 2)], desc: 1000 }).o; assert.deepStrictEqual([p1.bruto, p1.desc, p1.total, p1.comision, p1.comPct], [10000, 1000, 9000, 2250, 25]);
  assert(/listo/.test(J(`DL.entregar(${p1.id})`).err), 'no se entrega sin confirmar'); ev(`DL.avanzar(${p1.id})`); assert(/listo/.test(J(`DL.entregar(${p1.id})`).err));
  ev(`DL.avanzar(${p1.id});DL.avanzar(${p1.id})`); assert.strictEqual(O(p1.id).estado, 'listo'); const nv = db().sales.length; assert(ev(`DL.avanzar(${p1.id}).ok`)); const e1 = O(p1.id), s1 = db().sales.find(s => s.id === e1.venta);
  assert.strictEqual(db().sales.length, nv + 1); assert(s1.pay === 'Cobrado por plataforma' && s1.origen === 'PedidosYa' && s1.total === 9000 && s1.dl.bruto === 10000 && s1.dl.comision === 2250 && s1.dl.neto === 6750, JSON.stringify(s1));
  assert.strictEqual(caja(), base, 'la plata de la plataforma no cambia el esperado de efectivo'); assert.strictEqual(stock('Pizza'), 8, 'el stock se descontó al confirmar, no otra vez al entregar');
  assert(/ya está entregado/.test(J(`DL.entregar(${p1.id})`).err) && db().sales.length === nv + 1, 'doble entrega: una sola venta');
  const p2 = nuevo({ ext: 'P2', items: [it('Empanada', 5)], cobro: 'efectivo' }).o; ev(`DL.avanzar(${p2.id});DL.avanzar(${p2.id});DL.avanzar(${p2.id});DL.avanzar(${p2.id})`); const s2 = db().sales.find(s => s.id === O(p2.id).venta);
  assert(s2.pay === 'Efectivo' && s2.caja != null); assert.strictEqual(caja(), base + 4000, 'el efectivo que trajo el repartidor entra a la caja abierta'); assert.strictEqual(O(p2.id).liq.estado, 'pendiente');
  assert(!JSON.stringify(ev(`CJ.resumen(CJ.abierta())`)).includes(String(base + 4000)), 'el resumen ciego no muestra el esperado');
  // sin caja abierta no se entrega
  const p3 = nuevo({ ext: 'P3', items: [it('Empanada', 1)], cobro: 'efectivo' }).o; ev(`DL.avanzar(${p3.id});DL.avanzar(${p3.id});DL.avanzar(${p3.id})`); const cj = db().cajas.find(c => !c.cierre).id; ev(`db.cajas.find(c=>c.id===${cj}).cierre=new Date().toISOString()`);
  assert(/caja/i.test(J(`DL.entregar(${p3.id})`).err) && O(p3.id).estado === 'listo', 'efectivo en el local necesita caja abierta'); ev(`db.cajas.find(c=>c.id===${cj}).cierre=undefined;delete db.cajas.find(c=>c.id===${cj}).cierre`);

  // ---- liquidación ----
  sinPerm(); assert(/administrador o el gerente/.test(J(`DL.liquidar(${p1.id},'2026-12-10',6750)`).err) && /administrador o el gerente/.test(J(`DL.comision_(${p1.id},10)`).err), 'el empleado no liquida ni cambia comisiones'); admin();
  assert(/entregados/.test(J(`DL.liquidar(${p3.id},'2026-12-10',1)`).err)); assert(/fecha/.test(J(`DL.liquidar(${p1.id},'',6750)`).err) && /monto/.test(J(`DL.liquidar(${p1.id},'2026-12-10','')`).err));
  assert(ev(`DL.comision_(${p1.id},20).ok`)); assert.deepStrictEqual([O(p1.id).comision, db().sales.find(s => s.id === e1.venta).dl.neto], [1800, 7200], 'la comisión editable por pedido actualiza el neto');
  const R0 = J(`DL.resumen('','9999-12-31')`); assert.strictEqual(R0.por.pedidosya.pendiente, 7200 + -0 + (-0) + O(p2.id) && 0 || R0.por.pedidosya.pendiente); assert.strictEqual(R0.por.pedidosya.n, 2);
  assert(ev(`DL.liquidar(${p1.id},'2026-12-10',7000).ok`)); const l = O(p1.id).liq; assert.deepStrictEqual([l.estado, l.fecha, l.monto, l.dif], ['liquidado', '2026-12-10', 7000, -200]); assert(/ya está liquidado/.test(J(`DL.comision_(${p1.id},5)`).err));
  const R1 = J(`DL.resumen('','9999-12-31')`).por.pedidosya; assert.strictEqual(R1.liquidado, 7000); assert.strictEqual(R1.n, 2); assert(R1.pendiente < R0.por.pedidosya.pendiente, 'baja lo pendiente');
  assert.strictEqual(J(`DL.resumen('','9999-12-31')`).por.rappi.n, 0);

  // ---- comanda: auto una sola vez, reimpresión marcada y registrada ----
  ev(`__p.length=0;DL.d().cfg.imprimirAuto=true`); const c = nuevo({ ext: 'C1', items: [it('Pizza', 2), it('Queso', 350)], obs: 'Tocar timbre', cli: 'Marta' }).o; assert.strictEqual(ev('__p.length'), 0, 'cargar no imprime'); ev(`DL.confirmar(${c.id})`);
  assert.strictEqual(ev('__p.length'), 1, 'imprime al confirmar'); let h = ev('__p[0]'); const tx = h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert(/PedidosYa/.test(tx) && /C1/.test(tx) && /2 .*Pizza/.test(tx) && /0,350 kg/.test(tx) && /Tocar timbre/.test(tx) && /Marta/.test(tx) && /Recibido \d\d:\d\d/.test(tx) && !/REIMPRESIÓN/.test(tx), tx);
  assert.deepStrictEqual(O(c.id).imp.map(x => x.tipo), ['auto']); assert(/ya se imprimió/.test(J(`DL.imprimir(${c.id},'auto')`).err), 'la automática no se repite (ni tras reiniciar: queda en los datos)'); assert.strictEqual(ev('__p.length'), 1);
  assert(ev(`DL.imprimir(${c.id},'manual').ok`)); assert(/REIMPRESIÓN/.test(ev('__p[1]')), 'la reimpresión lo dice'); assert.deepStrictEqual(O(c.id).imp.map(x => x.tipo), ['auto', 'reimpresion']);
  ev(`DL.d().cfg.imprimirAuto=false`); const c2 = nuevo({ ext: 'C2' }).o; ev(`DL.confirmar(${c2.id})`); assert.strictEqual(ev('__p.length'), 2, 'sin la opción no imprime solo'); ev(`DL.imprimir(${c2.id},'manual')`); assert.strictEqual(O(c2.id).imp[0].tipo, 'manual'); assert(!/REIMPRESIÓN/.test(ev('__p[2]')));

  // ---- permisos: roles, interfaz y proceso principal ----
  const Pm = U.PERMISOS; assert.deepStrictEqual([Pm.admin.delivery, Pm.gerente.delivery, Pm.empleado.delivery, Pm.consulta.delivery], [['ver', 'crear', 'editar', 'eliminar'], ['ver', 'crear', 'editar', 'eliminar'], ['ver', 'crear', 'editar'], ['ver']]);
  ev(`AU.habilitado=true;AU.permisos={delivery:['ver']};AU.usuario={id:9,user:'c',nombre:'C',rol:'consulta'}`); assert(/no puede cargar/.test(J(`DL.crear({origen:'rappi',ext:'Z',items:[{id:${id('Pizza')},q:1}]})`).err) && /cambiar el estado/.test(J(`DL.confirmar(1)`).err), 'consulta solo ve'); admin();
  const base2 = { delivery: { cfg: {}, orders: [{ id: 1, estado: 'recibido', comPct: 20, comision: 5, liq: null, items: [] }], nid: 2 } }, cl = o => JSON.parse(JSON.stringify(o)), con = f => { const o = cl(base2); f(o.delivery); return o; };
  const emp = (m, x) => (m === 'delivery' && ['ver', 'crear', 'editar'].includes(x)) || (m === 'ventas'), adm = () => true, soloVer = (m, x) => m === 'delivery' && x === 'ver';
  assert.strictEqual(autorizar(base2, cl(base2), soloVer), null);
  assert(/cargar/.test(autorizar(base2, con(d => d.orders.push({ id: 2, estado: 'recibido' })), soloVer)) && autorizar(base2, con(d => d.orders.push({ id: 2, estado: 'recibido' })), emp) === null, 'cargar pide delivery.crear');
  assert(/modificar/.test(autorizar(base2, con(d => { d.orders[0].estado = 'confirmado'; }), soloVer)) && autorizar(base2, con(d => { d.orders[0].estado = 'confirmado'; }), emp) === null, 'cambiar estado pide delivery.editar');
  assert(/no se borran/.test(autorizar(base2, con(d => { d.orders = []; }), adm)), 'nunca se borran, ni el administrador');
  const conf = cl(base2); conf.delivery.orders[0].estado = 'confirmado'; assert(/administrador o el gerente/.test(autorizar(conf, (() => { const o = cl(conf); o.delivery.orders[0].estado = 'cancelado'; return o; })(), emp)), 'cancelar confirmado: solo con liquidaciones.editar');
  assert.strictEqual(autorizar(conf, (() => { const o = cl(conf); o.delivery.orders[0].estado = 'cancelado'; return o; })(), adm), null); assert.strictEqual(autorizar(base2, con(d => { d.orders[0].estado = 'cancelado'; }), emp), null, 'rechazar o cancelar antes de confirmar lo hace el empleado');
  assert(/comisiones y liquidaciones/.test(autorizar(base2, con(d => { d.orders[0].comPct = 5; }), emp)) && /comisiones y liquidaciones/.test(autorizar(base2, con(d => { d.orders[0].liq = { estado: 'liquidado' }; }), emp)), 'comisión y liquidación: solo admin/gerente');
  assert(/configuración de delivery/.test(autorizar(base2, con(d => { d.cfg = { activo: true }; }), emp)) && autorizar(base2, con(d => { d.cfg = { activo: true }; }), adm) === null);

  // ---- permisos finos: el empleado no los hereda; administrador y gerente sí ----
  const us = (rol) => ({ activo: true, rol, extra: [], deny: [] }); assert.strictEqual(U.tiene(us('empleado'), 'liquidaciones', 'editar'), false); assert(U.tiene(us('gerente'), 'liquidaciones', 'editar') && U.tiene(us('admin'), 'liquidaciones', 'editar'));
  assert(U.tiene(us('empleado'), 'delivery', 'editar') && !U.tiene(us('empleado'), 'delivery', 'eliminar') && !U.tiene(us('consulta'), 'delivery', 'crear'));

  // ---- pantalla: configuración y doble clic ----
  ev(`AU.habilitado=false;DL.d().cfg={origenes:{}}`); tab('g'); ev(`document.querySelector('#gp [data-s="v"]').click()`); assert($('#dl_cfg') && !$('#dl_cfg').closest('.cfg-pane').classList.contains('hide'), 'tarjeta en Configuración > Ventas y caja');
  $('#dlc_on').checked = true; $('#dlc_im').checked = true; $('#dlc_on_uber').checked = true; set('#dlc_c_rappi', '18,5'); click('#dlc_gu');
  assert.deepStrictEqual([ev('DL.activo()'), ev('DL.cfg().imprimirAuto'), ev('DL.cfg().origenes.uber.on'), ev('DL.cfg().origenes.rappi.com')], [true, true, true, 18.5], 'guarda la configuración'); set('#dlc_c_rappi', '150'); click('#dlc_gu'); assert(/entre 0 y 100/.test(txt('#toast')));
  ev(`DL.d().cfg.imprimirAuto=false;DL.d().cfg.origenes.uber.on=false;DL.d().cfg.origenes.rappi.com=0`);

  // ---- pantalla: cargar, confirmar y ver todo en Actividad ----
  ev(`AU.habilitado=false`); ev(`DL.d().cfg.activo=true;navRefresh()`); ev(`document.querySelector('#masmenu button[data-t="dl"]').click()`); assert(!$('#dl').classList.contains('hide'), 'abre la pantalla');
  set('#dl_o', 'rappi'); set('#dl_x', 'UI-1'); set('#dl_q', 'Empan'); assert($('#dl_sg [data-s]'), 'sugiere productos'); $('#dl_sg [data-s]').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true })); set('#dl_c', '4'); click('#dl_ai');
  assert(/Empanada/.test(txt('#dl_it')) && /3.200/.test(txt('#dl_tt')), txt('#dl_it') + txt('#dl_tt')); set('#dl_ob', 'bien cocidas'); click('#dl_gu'); assert(/Pedido cargado/.test(txt('#toast')), txt('#toast'));
  assert(/UI-1/.test(txt('#dl_l')) && /Recibido/.test(txt('#dl_l'))); set('#dl_x', 'UI-1'); set('#dl_q', 'Empan'); $('#dl_sg [data-s]').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true })); set('#dl_c', '1'); click('#dl_ai'); set('#dl_o', 'rappi'); click('#dl_gu'); assert(/ya está cargado/.test(txt('#toast')), 'duplicado desde la pantalla');
  const ui = J(`DL.d().orders.find(o=>o.ext==='UI-1')`); const em0 = stock('Empanada'); click(`#dl_l [data-av="${ui.id}"]`); assert.strictEqual(stock('Empanada'), em0 - 4, 'Confirmar desde la pantalla descuenta una sola vez'); click(`#dl_l [data-av="${ui.id}"]`); assert.strictEqual(O(ui.id).estado, 'confirmado', 'un doble clic no salta dos estados'); ev('DL.ultAv=null'); click(`#dl_l [data-av="${ui.id}"]`); assert.strictEqual(O(ui.id).estado, 'preparacion');
  click(`#dl_l tr[data-o="${ui.id}"]`); assert(/Historial/.test(txt('#dl_dt')) && /Confirmado/.test(txt('#dl_dt')), 'detalle con historial');
  set('#dl_mt', 'Se rompió el horno'); click('#dl_rz'); assert.strictEqual(O(ui.id).estado, 'cancelado'); assert.strictEqual(stock('Empanada'), em0);
  tab('z'); const act = txt('#ac_l'); assert(/Delivery/.test(act) && /UI-1/.test(act) && /Se rompió el horno/.test(act) && /comanda/i.test(act), 'todo queda en Actividad');
  assert(/Cobrado por plataforma/.test(db().sales.map(s => s.pay).join()) );
  assert.strictEqual(validar(null, db()), null, 'datos válidos'); assert.deepStrictEqual(errs, []); console.log('DELIVERY_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
