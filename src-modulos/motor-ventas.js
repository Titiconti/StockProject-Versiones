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
const MV = {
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
    return { revisar, vender, on, emit };
  }
};
if (typeof module !== 'undefined') module.exports = MV;
if (typeof document !== 'undefined') {
  var Motor = MV.crear({
    db: () => db, prod: id => db.prods.find(x => x.id == id), cliente: id => cl$(id), total: () => cartTotal(), fmt: n => fmt(n), descuento: () => cdisc(), ahora: () => new Date().toISOString(),
    sinPrecio, avisoSinPrecio: n => AVISO_SIN_PRECIO(n), esPeso, esSerie, serieOk: (p, s, q) => PX.serieOk(p, s, q), avail, sell, sellSerie: (p, s) => PX.sellSerie(p, s),
    precio: (p, q) => precioUnit(p, q), linea: (p, q) => lineaTotal(p, q), precioLista: (p, q) => precioLista(p, q), garantiaHasta: m => { const d = new Date(); d.setMonth(d.getMonth() + m); return ld(d); }
  });
}
