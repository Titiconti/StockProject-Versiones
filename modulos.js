// Registro de módulos del programa (paso 1 de la modularización por rubro): qué módulos existen, de cuáles depende cada uno y qué aporta
// (capacidades, pantallas, permisos y ganchos). Compartido entre el proceso principal (require) y la interfaz (global MODULOS).
// En este paso es SOLO un registro: no oculta ni cambia ninguna pantalla. Sirve para:
//   - validarModulos(cfg): rechazar una lista `cfg.modulos` que active un módulo sin sus dependencias (y decir cuál falta);
//   - modulosDesdeCaps(caps, rubro): derivar la lista que hoy ya ve cada comercio, sin cambiar nada de lo que ve;
//   - verificarRegistro(): comprobar que el propio registro no tiene dependencias rotas ni ciclos (lo usa una prueba).
// Plan de los pasos siguientes: ver la descripción de la PR y "Planes\Propuesta - Modularización por rubro.md".
'use strict';
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.MODULOS = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  // Capacidades de arranque cuando el negocio todavía no hizo la encuesta (igual que PX.BASE en productos2.js).
  const CAPS_BASE = { peso: true, vencimientos: true, series: false, garantias: false, variantes: false, tramos: false, minimos: false };
  // pantallas = ids de pestaña (data-t) · permisos = módulos de usuarios.js y permisos finos · ganchos = funciones del programa que lo usan
  // existe:false = módulo previsto que todavía no está en el programa (no se deriva nunca).
  const REGISTRO = [
    { id: 'nucleo', nombre: 'Núcleo', depende: [], obligatorio: true, caps: [], pantallas: ['h', 'p', 'g', 'u', 'z'], permisos: ['productos', 'configuracion', 'respaldo', 'usuarios', 'acceso_remoto'], ganchos: ['save', 'validar', 'autorizar'], existe: true },
    { id: 'caja', nombre: 'Caja', depende: ['nucleo'], caps: [], pantallas: ['k'], permisos: ['caja'], ganchos: ['CJ.tag', 'CJ.puedeVender'], existe: true },
    { id: 'ventas', nombre: 'Ventas', depende: ['nucleo', 'caja'], caps: ['tramos', 'minimos'], pantallas: ['v'], permisos: ['ventas', 'descuentos', 'anulacion', 'devoluciones'], ganchos: ['cobrar', 'printTicket'], existe: true },
    { id: 'stock', nombre: 'Inventario y vencimientos', depende: ['nucleo'], caps: ['vencimientos', 'series', 'garantias', 'variantes'], pantallas: ['i', 'e'], permisos: ['inventario', 'escuela', 'costos', 'margenes'], ganchos: ['sell', 'restore'], existe: true },
    { id: 'clientes', nombre: 'Clientes y cuentas corrientes', depende: ['ventas'], caps: [], pantallas: ['c'], permisos: ['clientes'], ganchos: ['cl$', 'debtOf'], existe: true },
    { id: 'proveedores', nombre: 'Mercadería y proveedores', depende: ['stock'], caps: [], pantallas: ['o'], permisos: ['pedidos', 'proveedores'], ganchos: ['ME.recibir', 'RP.calc'], existe: true },
    { id: 'reportes', nombre: 'Reportes y finanzas', depende: ['ventas'], caps: [], pantallas: ['r', 'a', 'f', 'w'], permisos: ['reporte', 'finanzas', 'rentabilidad'], ganchos: ['drawRep', 'AN.calc'], existe: true },
    { id: 'peso', nombre: 'Venta por peso y balanza', depende: ['stock'], caps: ['peso'], pantallas: [], permisos: [], ganchos: ['PX.elegir', 'BZ.escaneo'], existe: true },
    { id: 'promos', nombre: 'Promos y packs', depende: ['ventas', 'stock'], caps: [], pantallas: [], permisos: [], ganchos: ['promoDisp', 'sell'], existe: true },
    { id: 'heladeria', nombre: 'Heladería', depende: ['stock', 'peso', 'caja'], caps: ['heladeria'], pantallas: ['hl'], permisos: [], ganchos: ['HL.antes', 'HL.fuera'], existe: true },
    { id: 'delivery', nombre: 'Pedidos de delivery', depende: ['ventas', 'stock', 'caja'], caps: [], pantallas: ['dl'], permisos: ['delivery', 'liquidaciones'], ganchos: ['DL.recibirExterno'], existe: false },
    { id: 'arca', nombre: 'Facturación electrónica (ARCA)', depende: ['ventas'], caps: [], pantallas: ['cpb'], permisos: [], ganchos: ['FA.alCobrar'], existe: true },
    { id: 'mercadopago', nombre: 'Mercado Pago', depende: ['ventas', 'caja'], caps: [], pantallas: [], permisos: [], ganchos: ['MP.paso', 'MP.marcar'], existe: true },
    { id: 'panel', nombre: 'Panel del celular', depende: ['ventas', 'stock'], caps: [], pantallas: [], permisos: ['acceso_remoto'], ganchos: ['nube.proyeccion'], existe: true },
    { id: 'horarios', nombre: 'Horarios de empleados', depende: ['nucleo'], caps: [], pantallas: ['hz'], permisos: ['horarios'], ganchos: [], existe: true },
    { id: 'multiempresa', nombre: 'Varias empresas', depende: ['nucleo', 'reportes'], caps: [], pantallas: [], permisos: [], ganchos: ['EM.actual'], existe: true }
  ];
  const IDS = REGISTRO.map(m => m.id), POR_ID = Object.fromEntries(REGISTRO.map(m => [m.id, m]));
  // Rubros que hoy muestran Pedidos de delivery solos (lo prevé el módulo de delivery; todavía no está en el programa).
  const RUBROS_DELIVERY = ['cafeteria', 'heladeria', 'panaderia', 'pizzeria', 'rotiseria'];

  // Orden en que hay que activar los módulos: cada uno después de sus dependencias. Lanza si hay un ciclo o una dependencia desconocida.
  function ordenar(ids = IDS) {
    const orden = [], estado = {};
    const ir = (id, camino) => {
      if (estado[id] === 2) return;
      if (estado[id] === 1) throw new Error('Dependencia circular: ' + [...camino, id].join(' > '));
      if (!POR_ID[id]) throw new Error('Módulo desconocido: ' + id);
      estado[id] = 1; POR_ID[id].depende.forEach(d => ir(d, [...camino, id])); estado[id] = 2; orden.push(id);
    };
    ids.forEach(id => ir(id, []));
    return orden;
  }
  // Comprobación del propio registro: ids únicos, dependencias que existen, sin ciclos y el núcleo no depende de nada.
  function verificarRegistro() {
    const errores = [];
    if (new Set(IDS).size !== IDS.length) errores.push('Hay módulos con el mismo id');
    REGISTRO.forEach(m => m.depende.forEach(d => { if (!POR_ID[d]) errores.push(m.id + ' depende de un módulo que no existe: ' + d); }));
    if (POR_ID.nucleo.depende.length) errores.push('El núcleo no puede depender de nada');
    try { ordenar(); } catch (e) { errores.push(e.message); }
    return errores;
  }
  // Todos los que dependen (directa o indirectamente) de un módulo.
  function dependientes(id) {
    const out = new Set(), buscar = x => REGISTRO.forEach(m => { if (m.depende.includes(x) && !out.has(m.id)) { out.add(m.id); buscar(m.id); } });
    buscar(id); return [...out];
  }
  // cfg puede ser la configuración entera (cfg.modulos) o directamente la lista. Devuelve {ok, faltan:{modulo:[dependencias]}, desconocidos:[], sinNucleo, mensaje}.
  function validarModulos(cfg) {
    const lista = Array.isArray(cfg) ? cfg : cfg && cfg.modulos;
    if (!Array.isArray(lista)) return { ok: false, faltan: {}, desconocidos: [], sinNucleo: false, mensaje: 'La lista de módulos no es válida' };
    const act = new Set(lista), desconocidos = [...act].filter(id => typeof id !== 'string' || !POR_ID[id]), faltan = {};
    [...act].filter(id => POR_ID[id]).forEach(id => { const f = POR_ID[id].depende.filter(d => !act.has(d)); if (f.length) faltan[id] = f; });
    const sinNucleo = !act.has('nucleo'), nom = id => (POR_ID[id] || {}).nombre || id;
    const msgs = [];
    if (desconocidos.length) msgs.push('Módulo desconocido: ' + desconocidos.map(String).join(', '));
    if (sinNucleo) msgs.push('El núcleo no se puede apagar');
    Object.entries(faltan).forEach(([id, f]) => msgs.push(nom(id) + ' necesita ' + f.map(nom).join(' y ')));
    return { ok: !msgs.length, faltan, desconocidos, sinNucleo, mensaje: msgs.join('. ') };
  }
  // Qué módulos quedan sin sentido si se apaga `id` de la lista (los que dependen de él y siguen activos).
  function alApagar(lista, id) {
    const act = new Set(lista), dep = dependientes(id).filter(d => act.has(d));
    return { permitido: id !== 'nucleo' && !dep.length, dependientes: dep, mensaje: id === 'nucleo' ? 'El núcleo no se puede apagar' : dep.length ? 'No se puede apagar ' + POR_ID[id].nombre + ': lo usan ' + dep.map(d => POR_ID[d].nombre).join(', ') : '' };
  }
  // Lista de módulos que HOY tiene un comercio, derivada de sus capacidades (db.cfg.caps) y su rubro. No cambia nada de lo que se ve:
  //  - todos los comercios tienen núcleo, caja, ventas, inventario, clientes, mercadería, reportes, promos, horarios, panel del celular, varias empresas,
  //    ARCA y Mercado Pago (se configuran aparte, pero la pantalla está disponible en todos);
  //  - "peso" solo si la capacidad de peso está encendida (PX.on('peso')) y "heladeria" solo si la de heladería (HL.on());
  //  - "delivery" no existe todavía en el programa, así que no se deriva nunca.
  // Sin capacidades guardadas (negocio sin encuesta) se usan las de arranque.
  function modulosDesdeCaps(caps, rubro) {
    const c = caps && typeof caps === 'object' ? caps : CAPS_BASE, act = new Set(IDS.filter(id => POR_ID[id].existe));
    if (!c.peso) act.delete('peso');
    if (!c.heladeria) act.delete('heladeria');
    // por si una capacidad apagada deja huérfano a otro módulo: nunca queda uno activo sin sus dependencias
    for (const id of ordenar([...act])) if (POR_ID[id].depende.some(d => !act.has(d))) act.delete(id);
    return ordenar([...act]);
  }
  return { REGISTRO, IDS, CAPS_BASE, RUBROS_DELIVERY, ordenar, verificarRegistro, dependientes, validarModulos, alApagar, modulosDesdeCaps, porId: id => POR_ID[id] || null };
});
