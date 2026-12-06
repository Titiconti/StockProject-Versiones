// Permisos por colección al guardar (auditoría 16/11/2026, E2).
// La interfaz ya esconde lo que cada rol no puede hacer, pero el proceso principal no confía en lo que manda la interfaz:
// compara los datos guardados con los nuevos y, por cada colección que cambió, exige el permiso del módulo dueño.
// `tiene(modulo, accion)` dice si el usuario de la sesión tiene ese permiso. Devuelve null si está todo bien o un mensaje.
'use strict';
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const { correccionCaja, observacionCaja } = require('./validar');
const lista = v => (Array.isArray(v) ? v : []);

// Altas, cambios y bajas de una lista de registros con `id`. Si algún registro no tiene id, se compara la lista entera.
function diferencias(antes, ahora, mira = x => x) {
  const A = lista(antes), B = lista(ahora);
  if ([...A, ...B].some(x => !x || x.id == null)) return { altas: [], cambios: igual(A, B) ? [] : [{}], bajas: [] };
  const viejos = new Map(A.map(x => [x.id, x])), nuevos = new Set(B.map(x => x.id));
  return {
    altas: B.filter(x => !viejos.has(x.id)),
    cambios: B.filter(x => viejos.has(x.id) && !igual(mira(viejos.get(x.id)), mira(x))),
    bajas: A.filter(x => !nuevos.has(x.id))
  };
}
const alguno = (tiene, ...p) => p.some(([m, a]) => tiene(m, a));

// Claves de configuración que la interfaz guarda sola mientras se usa (número de comprobante, avisos vistos, pestañas,
// borradores): cualquier usuario que puede escribir las puede cambiar. Todo lo demás de `cfg` es configuración del negocio.
const CFG_LIBRE = new Set(['nroComp', 'avisoDia', 'avisos', 'tourVisto', 'tipsOff', 'tipPreg', 'widgets', 'tabs', 'orden',
  'ultimaImport', 'mapeos', 'entrevistaBorrador', 'entrevista', 'encuesta', 'reposCobertura', 'reposDias']);
// Campos de un producto que hacen a su precio o costo.
// Cada campo exige su permiso: costo (costos.editar), margen (margenes.editar) y precio de venta (precios.editar).
const esCosto = k => /^cost/i.test(k);
const esMargen = k => /margen/i.test(k);
const esPrecio = k => /^(price|tramos|minimo)$/.test(k) || /precio/i.test(k);
const FIN_LISTAS = ['mov', 'pagar', 'emp', 'banco'];

// Precio efectivo de un producto para una cantidad (precio base y precios por cantidad; por peso no hay tramos).
const efectivo = (p, q) => { let b = Number(p.price) || 0; if (p.unidad !== 'kg') [...lista(p.tramos)].sort((x, y) => x.desde - y.desde).forEach(t => { if (q >= t.desde) b = Number(t.precio) || 0; }); return b; };
// ¿El producto nuevo quedó más barato que el anterior, en alguna cantidad, más que el margen permitido (en %)?
function bajaPrecio(v, p, margen) {
  const qs = new Set([1, ...lista(v.tramos).map(t => t.desde), ...lista(p.tramos).map(t => t.desde)]);
  for (const q of qs) { const antes = efectivo(v, q), ahora = efectivo(p, q); if (ahora < antes && (antes - ahora) / antes * 100 > margen + 1e-9) return true; }
  return false;
}

function ventas(a, o, tiene) {
  // Solo importa si una venta se anuló o se quitó; el resto de una venta registrada ya lo bloquea validar.js.
  const d = diferencias(a.sales, o.sales, s => ({ void: !!s.void }));
  if (d.altas.length && !tiene('ventas', 'crear')) return 'Tu usuario no puede registrar ventas';
  // Devolución (queda anotada en la venta, que sigue siendo la misma): pide el permiso de devoluciones.
  const viejas = new Map(lista(a.sales).map(s => [s.id, s]));
  if (lista(o.sales).some(s => viejas.has(s.id) && lista(s.devs).length > lista(viejas.get(s.id).devs).length) && !tiene('devoluciones', 'crear')) return 'Tu usuario no puede hacer devoluciones';
  if (d.altas.some(s => Number(s.disc) > 0) && !tiene('descuentos', 'crear')) return 'Tu usuario no puede aplicar descuentos';
  // Precio cambiado en el carrito = descuento: pide descuentos.crear y un motivo. Sin ese permiso tampoco se puede vender por debajo del precio de lista.
  const conPrecioCambiado = d.altas.filter(s => lista(s.items).some(i => i && i.ov));
  if (conPrecioCambiado.length && !tiene('descuentos', 'crear')) return 'Tu usuario no puede cambiar el precio en una venta (es un descuento)';
  if (conPrecioCambiado.some(s => lista(s.items).some(i => i && i.ov && !String(i.motivo || '').trim()))) return 'El cambio de precio en una venta necesita un motivo';
  if (!tiene('descuentos', 'crear')) {
    const prods = new Map(lista(o.prods).map(p => [p.id, p]));
    for (const s of d.altas) for (const i of lista(s.items)) {
      const p = i && !i.porImporte && prods.get(i.id); if (!p) continue;
      const lista0 = efectivo(p, Number(i.qty) || 1), esperado = Math.round(Math.round(lista0 * 100) * (100 - (Number(s.disc) || 0)) / 100) / 100;
      if (Number(i.price) < esperado - 0.011) return 'Tu usuario no puede vender por debajo del precio de lista';
    }
  }
  const viejos = new Map(lista(a.sales).map(s => [s.id, s]));
  const anuladas = d.cambios.filter(s => !(viejos.get(s.id) || {}).void && s.void).length;
  if (anuladas && !tiene('anulacion', 'crear')) return 'Tu usuario no puede anular ventas ya registradas';
  if (d.cambios.length - anuladas + d.bajas.length > 0 && !tiene('anulacion', 'editar')) return 'Tu usuario no puede corregir ventas ya registradas';
  return null;
}
function productos(a, o, tiene) {
  const d = diferencias(a.prods, o.prods);
  if (d.altas.length && !tiene('productos', 'crear')) return 'Tu usuario no puede crear productos';
  if (d.bajas.some(p => p && p.unidad === 'kg' && p.balde > 0) && !tiene('gustos', 'eliminar')) return 'Solo el administrador puede eliminar gustos';
  if (d.bajas.length && !tiene('productos', 'eliminar')) return 'Tu usuario no puede eliminar productos';
  const viejos = new Map(lista(a.prods).map(p => [p.id, p]));
  // El costo de una promo se calcula solo con el de sus componentes: no cuenta como cambio de costo hecho a mano.
  const toca = (es, solo = () => true) => d.cambios.filter(solo).some(p => { const v = viejos.get(p.id) || {}; return [...new Set([...Object.keys(v), ...Object.keys(p)])].some(k => es(k) && !igual(v[k], p[k])); });
  const costoManual = toca(esCosto, p => p.tipo !== 'promo');
  if ((toca(esPrecio) || costoManual || toca(esMargen)) && !tiene('productos', 'editar')) return 'Tu usuario no puede cambiar precios ni costos';
  if (toca(esPrecio) && !tiene('precios', 'editar')) return 'Tu usuario no puede cambiar precios de venta';
  if (costoManual && !tiene('costos', 'editar')) return 'Tu usuario no puede cambiar costos';
  if (toca(esMargen) && !tiene('margenes', 'editar')) return 'Tu usuario no puede cambiar márgenes';
  // Las SUBAS de precio son libres; las BAJAS (más allá del margen que fijó el dueño) solo las hace quien aprueba precios: el resto las pide (db.preciosPend).
  if (!tiene('precios', 'aprobar')) {
    const margen = Number((a.cfg || {}).precioMargen) || 0;
    if (d.cambios.some(p => viejos.has(p.id) && bajaPrecio(viejos.get(p.id), p, margen))) return 'Bajar un precio necesita aprobación: queda pendiente hasta que lo apruebe el dueño';
  }
  // Un producto nuevo no puede traer costo si no podés cargar costos (las promos y variantes lo calculan solas).
  if (d.altas.some(p => Number(p.cost) > 0 && p.tipo !== 'promo' && p.padre == null) && !tiene('costos', 'editar')) return 'Tu usuario no puede cargar costos';
  return null;
}
function clientes(a, o, tiene) {
  const d = diferencias(a.clients, o.clients);
  if (d.altas.length && !alguno(tiene, ['clientes', 'crear'], ['ventas', 'crear'])) return 'Tu usuario no puede crear clientes';
  if (d.cambios.length && !tiene('clientes', 'editar')) return 'Tu usuario no puede modificar clientes';
  if (d.bajas.length && !tiene('clientes', 'eliminar')) return 'Tu usuario no puede eliminar clientes';
  return null;
}
// Pagos y cargos de cuenta corriente: se crean al cobrar o vender fiado; cambiarlos o borrarlos es tarea de clientes o finanzas.
function cuentas(a, o, tiene) {
  for (const k of ['pays', 'cargos']) {
    const d = diferencias(a[k], o[k]);
    if (d.altas.length && !alguno(tiene, ['ventas', 'crear'], ['clientes', 'crear'], ['clientes', 'editar'], ['finanzas', 'crear'])) return 'Tu usuario no puede registrar cobros ni cargos';
    if (d.cambios.length && !alguno(tiene, ['clientes', 'editar'], ['finanzas', 'editar'])) return 'Tu usuario no puede modificar cobros ni cargos';
    if (d.bajas.length && !alguno(tiene, ['clientes', 'eliminar'], ['finanzas', 'eliminar'])) return 'Tu usuario no puede borrar cobros ni cargos';
  }
  return null;
}
// Cajas: quien vende las abre, carga movimientos y las cierra. Borrar una caja es otra cosa; una caja cerrada no cambia más.
function cajas(a, o, tiene) {
  const d = diferencias(a.cajas, o.cajas);
  const cerrada = c => (lista(a.cajas).find(x => x.id === c.id) || {}).cierre;
  if (d.bajas.some(cerrada)) return 'Un cierre de caja confirmado no se puede modificar';
  const tocadas = d.cambios.filter(cerrada);
  if (tocadas.length) {   // un cierre solo cambia con una corrección registrada (con historial) y con el permiso de corregir
    const par = c => [lista(a.cajas).find(x => x.id === c.id), lista(o.cajas).find(x => x.id === c.id)];
    if (!tocadas.every(c => correccionCaja(...par(c)) || observacionCaja(...par(c)))) return 'Un cierre de caja confirmado no se puede modificar';
    if (tocadas.some(c => correccionCaja(...par(c))) && !tiene('caja', 'editar')) return 'Tu usuario no puede corregir cierres de caja';   // dejar una observación solo pide poder operar la caja (más abajo)
  }
  if ((d.altas.length || d.cambios.length) && !tiene('caja', 'crear')) return 'Tu usuario no puede usar la caja';
  if (d.bajas.length && !tiene('ventas', 'eliminar')) return 'Tu usuario no puede borrar cajas';
  // Devoluciones en efectivo: un movimiento nuevo de ese tipo pide el permiso de devoluciones.
  const hayDev = lista(o.cajas).some(c => { const v = lista(a.cajas).find(x => x.id === c.id); return lista(c.movs).slice(v ? lista(v.movs).length : 0).some(m => m.tipo === 'devolucion'); });
  if (hayDev && !tiene('devoluciones', 'crear')) return 'Tu usuario no puede hacer devoluciones';
  return null;
}
function pedidos(a, o, tiene) {
  for (const k of ['orders', 'recepciones']) {
    const d = diferencias(a[k], o[k]);
    if ((d.altas.length || d.cambios.length) && !alguno(tiene, ['pedidos', 'crear'], ['pedidos', 'editar'])) return 'Tu usuario no puede cargar pedidos';
    if (d.bajas.length && !tiene('pedidos', 'eliminar')) return 'Tu usuario no puede borrar pedidos';
    // Anotar el proveedor de un pedido o de una recepción es tarea de quien puede editar proveedores.
    if (d.altas.some(x => x && (x.supplier || x.prov)) && !tiene('proveedores', 'editar')) return 'Tu usuario no puede cargar proveedores';
  }
  return null;
}
function finanzas(a, o, tiene) {
  const fa = a.fin || {}, fo = o.fin || {};
  for (const k of FIN_LISTAS) {
    const d = diferencias(fa[k], fo[k]);
    // Al recibir mercadería a pagar, pedidos agrega la deuda con el proveedor (lleva `rec` u `ord`).
    const deMercaderia = x => k === 'pagar' && (x.rec != null || x.ord != null);
    if (d.altas.some(x => !deMercaderia(x)) && !tiene('finanzas', 'crear')) return 'Tu usuario no puede cargar movimientos de finanzas';
    if (d.altas.some(deMercaderia) && !alguno(tiene, ['finanzas', 'crear'], ['pedidos', 'crear'], ['pedidos', 'editar'])) return 'Tu usuario no puede cargar deudas con proveedores';
    if (d.cambios.length && !tiene('finanzas', 'editar')) return 'Tu usuario no puede modificar las finanzas';
    if (d.bajas.length && !tiene('finanzas', 'eliminar')) return 'Tu usuario no puede borrar movimientos de finanzas';
  }
  const resto = f => Object.fromEntries(Object.entries(f).filter(([k]) => !FIN_LISTAS.includes(k) && k !== 'id'));   // `id` es solo el contador
  if (!igual(resto(fa), resto(fo)) && !tiene('finanzas', 'editar')) return 'Tu usuario no puede modificar las finanzas';
  return null;
}
const cambiadas = (x, y) => [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])].filter(k => !igual((x || {})[k], (y || {})[k]));
function configuracion(a, o, tiene) {
  const c = cambiadas(a.cfg, o.cfg).filter(k => !CFG_LIBRE.has(k));
  // El programa de puntos (fidel) también lo maneja quien edita clientes (así lo permite la pantalla de Clientes).
  if (c.includes('fidel') && !alguno(tiene, ['configuracion', 'editar'], ['clientes', 'editar'])) return 'Tu usuario no puede cambiar el programa de puntos';
  if (c.includes('precioMargen') && !tiene('precios', 'aprobar')) return 'Solo quien aprueba precios puede cambiar el margen de bajas sin aprobación';
  if (c.some(k => k !== 'fidel') && !tiene('configuracion', 'editar')) return 'Tu usuario no puede cambiar la configuración';
  // Datos del negocio (nombre, ticket): configuración. El ancho de impresión (`w`) se elige al imprimir.
  if (cambiadas(a.shop, o.shop).some(k => k !== 'w') && !tiene('configuracion', 'editar')) return 'Tu usuario no puede cambiar los datos del negocio';
  if (!igual(a.rules || {}, o.rules || {}) && !alguno(tiene, ['configuracion', 'editar'], ['clientes', 'editar'])) return 'Tu usuario no puede cambiar los recordatorios';
  return null;
}
// Planes de pago en cuotas e interacciones con clientes: módulo clientes.
function planesClientes(a, o, tiene) {
  const p = diferencias(a.planes, o.planes);
  if (p.altas.length && !alguno(tiene, ['clientes', 'crear'], ['clientes', 'editar'], ['ventas', 'crear'])) return 'Tu usuario no puede crear planes de pago';
  if (p.cambios.length && !alguno(tiene, ['clientes', 'editar'], ['ventas', 'crear'])) return 'Tu usuario no puede modificar planes de pago';
  if (p.bajas.length && !tiene('clientes', 'eliminar')) return 'Tu usuario no puede borrar planes de pago';
  const i = diferencias(a.inter, o.inter);
  if ((i.altas.length || i.cambios.length || i.bajas.length) && !alguno(tiene, ['clientes', 'crear'], ['clientes', 'editar'])) return 'Tu usuario no puede modificar el historial de clientes';
  return null;
}
function bajasMercaderia(a, o, tiene) {
  const d = diferencias(a.desv, o.desv);
  if ((d.altas.length || d.cambios.length) && !alguno(tiene, ['productos', 'editar'], ['inventario', 'editar'], ['inventario', 'crear'])) return 'Tu usuario no puede registrar bajas de mercadería';
  if (d.bajas.length && !alguno(tiene, ['productos', 'eliminar'], ['inventario', 'eliminar'])) return 'Tu usuario no puede borrar bajas de mercadería';
  // El registro de ajustes es un historial: se agrega, no se cambia ni se borra sin permiso.
  const j = diferencias(a.ajustes, o.ajustes);
  if ((j.cambios.length || j.bajas.length) && !alguno(tiene, ['inventario', 'eliminar'], ['configuracion', 'editar'])) return 'Tu usuario no puede borrar el historial de ajustes';
  return null;
}

// Bajas de precio pendientes de aprobación (db.preciosPend) y el registro de cambios de precio (db.preciosLog).
// Cualquiera con precios.editar puede PEDIR (alta o corregir un pedido que sigue pendiente); aprobar o rechazar, borrar pedidos y tocar el registro son de precios.aprobar.
function preciosSeg(a, o, tiene) {
  const aprueba = tiene('precios', 'aprobar'), p = diferencias(a.preciosPend, o.preciosPend), viejos = new Map(lista(a.preciosPend).map(x => [x && x.id, x]));
  if ((p.altas.length || p.cambios.length) && !tiene('precios', 'editar')) return 'Tu usuario no puede pedir cambios de precio';
  if (!aprueba) {
    if (p.altas.some(x => x && x.estado !== 'pendiente')) return 'Solo quien aprueba precios puede aprobar o rechazar';
    if (p.cambios.some(x => x && ((viejos.get(x.id) || {}).estado !== 'pendiente' || x.estado !== 'pendiente'))) return 'Solo quien aprueba precios puede aprobar o rechazar';
    if (p.bajas.length) return 'Solo quien aprueba precios puede borrar pedidos de precio';
    const l = diferencias(a.preciosLog, o.preciosLog);
    if (l.altas.length && !tiene('precios', 'editar')) return 'Tu usuario no puede registrar cambios de precio';
    if (l.cambios.length || l.bajas.length) return 'El registro de cambios de precio no se modifica';
  }
  return null;
}
// Horarios (turnos y francos): la grilla, los empleados y el historial solo los cambia quien tiene horarios.editar.
function horarios(a, o, tiene) {
  return igual(a.horarios || {}, o.horarios || {}) || tiene('horarios', 'editar') ? null : 'Tu usuario no puede modificar los horarios';
}
// Historial de baldes de la heladería (db.baldes): solo se agrega (cargar baldes o agregar un gusto pide productos.crear o editar); lo anterior no se cambia ni se borra,
// salvo que al pasar los 5.000 movimientos se descartan los más viejos. Eliminar un gusto es eliminar un producto: lo controla productos().
function baldes(a, o, tiene) {
  const A = lista(a.baldes), B = lista(o.baldes);
  if (igual(A, B)) return null;
  const viejos = new Map(A.map(x => [x && x.id, x])), quedan = new Set(B.map(x => x && x.id));
  if (B.some(x => viejos.has(x && x.id) && !igual(viejos.get(x.id), x))) return 'El historial de baldes no se puede modificar';
  if (A.some(x => !quedan.has(x && x.id)) && B.length < 5000) return 'El historial de baldes no se puede borrar';
  if (B.some(x => !viejos.has(x && x.id)) && !alguno(tiene, ['productos', 'crear'], ['productos', 'editar'])) return 'Tu usuario no puede cargar baldes';
  return null;
}
module.exports = function autorizar(anterior, nuevo, tiene) {
  if (!anterior || !nuevo) return null;   // sin datos previos (primer guardado) no hay nada que comparar
  for (const f of [ventas, productos, clientes, cuentas, cajas, pedidos, finanzas, configuracion, planesClientes, bajasMercaderia, baldes, preciosSeg, horarios]) {
    const e = f(anterior, nuevo, tiene); if (e) return e;
  }
  return null;
};
module.exports.CFG_LIBRE = CFG_LIBRE;
