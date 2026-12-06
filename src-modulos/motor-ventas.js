// ===== Motor de ventas (v5.9.x): vender() sin pantalla =====
// Hace lo que hacía #cobrar.onclick, en el mismo orden: validar → (esperar un pago externo) → descontar stock → armar la venta → guardar → avisar.
// No toca el DOM: la pantalla lee el formulario, llama al motor y muestra el resultado. Se prueba en Node con un `env` de mentira (tests/motor-ventas.test.js).
// Eventos (en el orden en que se registran):
//   'antes-de-cobrar'(carrito,pago,ctx)  puerta: devuelve null o { err, codigo?, accion? } (frena; `accion` la corre la pantalla solo al cobrar de verdad)
//   'pago-externo'(carrito,pago,ctx,total)  puerta: devuelve { espera:true } si el cobro sigue en otro lado (Mercado Pago); vuelve a llamar a vender() al aprobarse
//   'armando-venta'(venta,ctx,pago)      anotación previa a guardar: puede completar campos de la venta (marca de Mercado Pago)
//   'venta-guardada'(venta)              después de guardar: facturar, etc. Un error acá nunca deshace la venta
//   'caja-cerrada'(caja)                 después de cerrar una caja
// carrito: [{ id, q, imp?, series?, ov? }] (q en unidad de stock: gramos si es por peso) · pago: { medio, recibido? } · ctx: { cliente?, usuario, caja?, guardar() }
//   'devolucion-hecha'(venta,dev)       después de registrar una devolución en efectivo (nota de crédito), antes de guardar como siempre
//   'venta-anulada'(venta,ctx)           después de anular (o sacar para corregir) una venta y devolver su stock
// Stock (puro, `db` y `hoy` por parámetro; index.html deja sell/restore/avail/promoDisp/envaseDe como alias con el mismo nombre):
//   lotes vencidos no se venden; promo = sus componentes; un tamaño con envase (p.env) descuenta el envase; p.sinStock = sin control.
const MV = {
  envaseDe: (db, p) => p && p.env != null ? db.prods.find(x => x.id === p.env && x.envase) || null : null,
  avail(db, hoy, p) { if (p.tipo === 'promo') return MV.promoDisp(db, hoy, p); const e = MV.envaseDe(db, p); return e ? MV.avail(db, hoy, e) : p.sinStock ? 9999 : p.lots.filter(l => !l.exp || l.exp >= hoy).reduce((a, l) => a + l.qty, 0); },
  promoDisp(db, hoy, p) { const d = (p.comp || []).map(x => { const c = db.prods.find(y => y.id === x.id); return c && x.q > 0 ? Math.floor(MV.avail(db, hoy, c) / x.q) : 0; }); return d.length ? Math.min(...d) : 0; },
  sell(db, hoy, p, n) {
    if (p.tipo === 'promo') return (p.comp || []).map(x => { const c = db.prods.find(y => y.id === x.id); return c ? { pid: c.id, q: x.q * n, lots: MV.sell(db, hoy, c, x.q * n) } : null; }).filter(Boolean);
    const e = MV.envaseDe(db, p); if (e) return MV.sell(db, hoy, e, n); if (p.sinStock) return [];
    const used = []; p.lots.filter(l => !l.exp || l.exp >= hoy).sort((a, b) => (a.exp || '9') > (b.exp || '9') ? 1 : -1).forEach(l => { const u = Math.min(l.qty, n); l.qty -= u; n -= u; if (u > 0) used.push({ n: l.n, exp: l.exp, qty: u }); });
    p.lots = p.lots.filter(l => l.qty > 0); return used;
  },
  restore(db, p, used, qty) {
    if (p.tipo === 'promo') { (used || []).forEach(u => { const c = db.prods.find(y => y.id === u.pid); if (c) MV.restore(db, c, u.lots, u.q); }); return; }
    const e = MV.envaseDe(db, p); if (e) { if (used && used.length) MV.restore(db, e, used, qty); return; } if (p.sinStock) return;
    (used || [{ n: 'Anulación', exp: '', qty }]).forEach(u => { const l = p.lots.find(x => x.n === u.n && x.exp === u.exp); if (l) l.qty += u.qty; else p.lots.push({ id: db.lid++, n: u.n, qty: u.qty, exp: u.exp }); });
  },
  // Parte de los lotes que se usaron al vender, para devolver r de N (CJ.partes).
  partes(used, r, N) {
    const r2 = n => Math.round((+n || 0) * 100) / 100;
    if (!used || !used.length) return null; if (used[0].pid !== undefined) return used.map(u => { const q = r2(u.q * r / N); return { pid: u.pid, q, lots: MV.partes(u.lots, q, u.q) }; });
    let falta = r; const out = []; for (const u of used) { const t = Math.min(u.qty, falta); if (t > 0) { out.push({ n: u.n, exp: u.exp, qty: t }); falta = r2(falta - t); } } return out;
  },
  crear(env) {
    const gan = {}, on = (e, f) => { (gan[e] = gan[e] || []).push(f); return () => { gan[e] = gan[e].filter(x => x !== f); }; };
    const correr = (e, ...a) => { for (const f of gan[e] || []) { const r = f(...a); if (r) return r; } return null; };
    const emit = (e, ...a) => { for (const f of gan[e] || []) { try { f(...a); } catch (x) { /* una anotación que falla no pierde la venta */ } } };
    const no = (codigo, err, accion) => ({ ok: false, codigo, err, ...(accion ? { accion } : {}) });
    function revisar(carrito, pago, ctx) {
      const g = correr('antes-de-cobrar', carrito, pago, ctx); if (g) return no(g.codigo || 'PUERTA', g.err, g.accion);
      if (pago.medio === 'Cuenta corriente' && !env.cliente(ctx.cliente)) return no('CLIENTE', 'Elegí un cliente para vender en cuenta corriente');
      const t = env.total();
      if (pago.medio === 'Efectivo' && t > 0) { const r = pago.recibido; if (r > 0 && r < t - 0.005) return no('RECIBIDO_CORTO', 'El recibido es menor que el total: faltan ' + env.fmt(t - r) + '.'); }   // el recibido es opcional (vacío = sin vuelto); si se escribe, tiene que alcanzar
      for (const l of carrito) {
        const p = env.prod(l.id);
        if (env.sinPrecio(p)) return no('PRECIO', env.avisoSinPrecio(p.name));
        if (p && p.minimo && !env.esPeso(p) && l.q < p.minimo) return no('MINIMO', p.name + ': la compra mínima es de ' + p.minimo + ' unidades');
        if (p && env.esSerie(p) && !env.serieOk(p, l.series, l.q)) return no('SERIE', p.name + ': revisá los números de serie elegidos');
      }
      for (const l of carrito) { const p = env.prod(l.id); if (!p || !(l.q > 0) || l.q > env.avail(p)) return no('STOCK', 'Cambió el stock vendible de ' + (p ? p.name : 'un producto') + ' (sin stock o lote vencido): revisá la venta antes de cobrar'); }   // nunca se registra una venta con un descuento de stock incompleto
      return { ok: true };
    }
    function vender(carrito, pago, ctx) {
      const r = revisar(carrito, pago, ctx); if (!r.ok) return r;
      if (correr('pago-externo', carrito, pago, ctx, env.total())) return { ok: false, codigo: 'ESPERA', espera: true };
      const db = env.db(), c = env.cliente(ctx.cliente), dsc = env.descuento(), total = env.total();
      const items = carrito.map(l => {
        const p = env.prod(l.id), q = l.q, lots = env.esSerie(p) ? env.sellSerie(p, l.series) : env.sell(p, q), esP = env.esPeso(p);
        const it = { id: p.id, name: p.name, qty: esP ? q / 1000 : q, price: env.precio(p, q), lp: p.price, cost: esP ? Math.round((p.cost || 0) * 100) / 100 : (p.cost || 0), lots, tot: env.linea(p, q) };
        if (esP) { it.g = q; it.u = 'kg'; if (l.imp && l.imp.g === q) it.porImporte = true; }
        if (env.esSerie(p)) { it.series = lots.map(x => x.n); if (p.garantia) it.garantiaHasta = env.garantiaHasta(p.garantia); }
        if (p.cat) it.cat = p.cat;
        if (l.ov) { it.ov = true; it.motivo = l.ov.motivo; it.pl = env.precioLista(p, q); }
        return it;
      });
      const venta = { id: db.sid++, date: env.ahora(), items, total, pay: pago.medio };
      if (c) { venta.cid = c.id; venta.cname = c.name; venta.disc = dsc; }
      if (ctx.caja != null) venta.caja = ctx.caja;
      venta.user = ctx.usuario;
      emit('armando-venta', venta, ctx, pago);
      if (pago.medio === 'Efectivo' && pago.recibido > 0) venta.rec = pago.recibido;
      db.sales.push(venta); ctx.guardar();   // guardar ANTES de avisar a nadie (facturar, imprimir): nunca se factura una venta que no está en disco
      emit('venta-guardada', venta);
      return { ok: true, venta, cliente: c, total };
    }
    // Devolución en efectivo ya validada por la caja (CJ.calcDev, permisos, egreso): devuelve el stock proporcional y deja el registro en la venta.
    // d: { items:[{i,q,m}], monto } · ctx: { usuario, uid, caja, motivo }. Quien llama guarda.
    function devolver(s, d, ctx) {
      d.items.forEach(x => { const i = s.items[x.i], p = env.prod(i.id); if (p) env.restore(p, MV.partes(i.lots, x.q, env.cantStock(i)) || undefined, x.q); });
      const db = env.db(); db.devsN = (db.devsN || 0) + 1;   // contador barato para invalidar los totales por cliente
      (s.devs = s.devs || []).push({ id: s.devs.length + 1, date: env.ahora(), user: ctx.usuario, uid: ctx.uid, caja: ctx.caja, items: d.items, monto: d.monto, motivo: ctx.motivo.slice(0, 120) });
      const dev = s.devs[s.devs.length - 1]; emit('devolucion-hecha', s, dev); return { ok: true, monto: d.monto, items: d.items, dev };
    }
    const puedeAnular = s => (s && (s.devs || []).length ? 'Esa venta tiene devoluciones en efectivo: ya no se puede anular ni corregir' : '');
    // Anular (o sacar para corregir, ctx.corregir): devuelve todo el stock; al anular la marca, nunca la borra. ctx: { usuario, corregir? }. Quien llama guarda.
    function anular(s, ctx) {
      const e = !s ? 'La venta no existe' : puedeAnular(s); if (e) return { ok: false, err: e };
      s.items.forEach(i => { const p = env.prod(i.id); if (p) env.restore(p, i.lots, env.cantStock(i)); });
      if (!ctx.corregir) { s.void = true; s.voidAt = env.ahora(); s.voidBy = ctx.usuario; }
      emit('venta-anulada', s, ctx); return { ok: true };
    }
    return { revisar, vender, devolver, anular, puedeAnular, on, emit };
  }
};
if (typeof module !== 'undefined') module.exports = MV;
if (typeof document !== 'undefined') {
  var Motor = MV.crear({
    db: () => db, prod: id => db.prods.find(x => x.id == id), cliente: id => cl$(id), total: () => cartTotal(), fmt: n => fmt(n), descuento: () => cdisc(), ahora: () => new Date().toISOString(),
    // todo con flechas: este archivo se carga antes que el núcleo (ver construir-modulos.js), así que nada del núcleo se toca hasta usarlo
    sinPrecio: p => sinPrecio(p), avisoSinPrecio: n => AVISO_SIN_PRECIO(n), esPeso: p => esPeso(p), esSerie: p => esSerie(p), serieOk: (p, s, q) => PX.serieOk(p, s, q), avail: p => avail(p), sell: (p, n) => sell(p, n), sellSerie: (p, s) => PX.sellSerie(p, s),
    precio: (p, q) => precioUnit(p, q), linea: (p, q) => lineaTotal(p, q), precioLista: (p, q) => precioLista(p, q), garantiaHasta: m => { const d = new Date(); d.setMonth(d.getMonth() + m); return ld(d); },
    restore: (p, u, q) => restore(p, u, q), cantStock: i => (UT.esKg(i) ? UT.gDe(i) : i.qty)
  });
}
