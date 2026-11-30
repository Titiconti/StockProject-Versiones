// Cambios de precio pedidos por el dueño desde el celular. Corre en el PROCESO PRINCIPAL (no en la ventana): la autoridad del cambio es
// la sesión del dueño en el panel (el servidor ya la verificó y nube.js trae el pedido con el token de esta instalación), no el
// usuario que tenga la sesión abierta en la PC. La ventana no decide nada ni puede crear estos pedidos: solo recibe el aviso.
// Dos clases de pedido: cambiar un precio ({pid, precio, visto}) y resolver una baja pendiente de un empleado ({pid, pend, accion:'aprobar'|'rechazar'}).
// Sin dependencias de Electron: se prueba con Node solo.
'use strict';
const PRECIO_MAX = 1e7, QUIEN = 'dueño desde el celular', LOG_MAX = 3000;
const plata = n => '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const txtTr = t => (Array.isArray(t) ? t : []).map(x => x.desde + '=' + x.precio).join('; ') || 'sin precios por cantidad';

// leer(): texto JSON de los datos · guardar(texto, revBase): store.put (rechaza si otro cambio se coló) · rev(): versión actual.
// aplicar(lista): [{id, pid, precio, visto, pend?, accion?}] -> null si no se pudo guardar (quedan pendientes) o
//   { resultados:[{id, estado:'aplicado'|'rechazado', motivo}], cambios:[{pid, nombre, antes, precio, tramos?}], rev, ajustes, ajid, preciosCel, preciosPend, preciosLog, ppid }
module.exports = function crearAplicador({ leer, guardar, rev, ahora = () => Date.now() }) {
  return function aplicar(lista) {
    if (!Array.isArray(lista)) return null;
    let db; try { db = JSON.parse(leer() || 'null'); } catch (e) { return null; }
    if (!db || !Array.isArray(db.prods)) return null;
    for (const k of ['preciosCel', 'ajustes', 'preciosPend', 'preciosLog']) db[k] = Array.isArray(db[k]) ? db[k] : [];
    db.ajid = db.ajid || 1; db.ppid = db.ppid || 1;
    const iso = () => new Date(ahora()).toISOString();
    const reg = (p, campo, antes, despues, origen, estado) => {
      const a = campo === 'tramos' ? txtTr(antes) : antes, d = campo === 'tramos' ? txtTr(despues) : despues;
      db.preciosLog.push({ id: db.ppid++, date: iso(), user: QUIEN, pid: p.id, nombre: p.name, campo, antes: a, despues: d, origen, estado });
      db.ajustes.push({ id: db.ajid++, date: iso(), user: QUIEN, tipo: 'producto.precio', pid: p.id, txt: campo === 'tramos' ? `${p.name}: precios por cantidad ${a} → ${d} (${origen})` : `${p.name}: precio ${plata(a)} → ${plata(d)} (${origen})` });
    };
    const resultados = [], cambios = []; let hubo = false;
    for (const c of lista) {
      if (!c || typeof c.id !== 'string') continue;
      const ya = db.preciosCel.find(x => x.id === c.id);   // idempotencia: lo ya resuelto no se vuelve a aplicar
      if (ya) { resultados.push({ id: c.id, estado: ya.estado, motivo: ya.motivo }); continue; }
      const p = db.prods.find(x => x.id === c.pid); let r;
      if (c.pend !== undefined && c.pend !== null) {
        // Resolver una baja pendiente de un empleado: lo que se aplica es lo que quedó pedido en la PC, no lo que diga el celular.
        const x = db.preciosPend.find(y => y.id === c.pend && y.pid === c.pid && y.estado === 'pendiente');
        if (!x) r = { estado: 'rechazado', motivo: 'Ese pedido ya se resolvió en el local' };
        else if (c.accion === 'rechazar') {
          x.estado = 'rechazado'; x.por = QUIEN; x.resuelto = iso(); x.motivo = 'Rechazado por el dueño desde el celular';
          reg(p || { id: x.pid, name: x.nombre }, x.campo, x.antes, x.nuevo, 'pedido de ' + x.quien, 'rechazado'); r = { estado: 'aplicado', motivo: '' };
        } else if (c.accion === 'aprobar') {
          if (!p) { x.estado = 'rechazado'; x.por = QUIEN; x.resuelto = iso(); x.motivo = 'El producto ya no existe'; r = { estado: 'rechazado', motivo: 'El producto ya no existe en el local' }; }
          else if (x.campo === 'price' && (typeof x.nuevo !== 'number' || !(x.nuevo > 0) || x.nuevo > PRECIO_MAX)) r = { estado: 'rechazado', motivo: 'Precio inválido' };
          else {
            const antes = x.campo === 'price' ? p.price : (p.tramos || []);
            if (x.campo === 'price') p.price = x.nuevo; else { p.tramos = JSON.parse(JSON.stringify(x.nuevo)); if (!p.tramos.length) delete p.tramos; }
            x.estado = 'aprobado'; x.por = QUIEN; x.resuelto = iso();
            reg(p, x.campo, antes, x.nuevo, 'aprobación del pedido de ' + x.quien + ' (celular)', 'aprobado');
            cambios.push({ pid: p.id, nombre: p.name, antes: x.campo === 'price' ? antes : undefined, precio: p.price, ...(x.campo === 'tramos' ? { tramos: p.tramos || null } : {}) }); r = { estado: 'aplicado', motivo: '' };
          }
        } else r = { estado: 'rechazado', motivo: 'Pedido desconocido' };
      }
      else if (!p) r = { estado: 'rechazado', motivo: 'El producto ya no existe en el local' };
      else if (typeof c.precio !== 'number' || !Number.isFinite(c.precio) || !(c.precio > 0) || c.precio > PRECIO_MAX || Math.round(c.precio * 100) / 100 !== c.precio) r = { estado: 'rechazado', motivo: 'Precio inválido' };
      else if (typeof c.visto !== 'number' || Math.abs((p.price || 0) - c.visto) > 0.004) r = { estado: 'rechazado', motivo: 'El precio cambió en el local, revisalo' };   // no se pisa lo que cambió acá
      else {
        const antes = p.price; p.price = c.precio;
        reg(p, 'price', antes, c.precio, 'dueño desde el celular', 'aplicado');
        cambios.push({ pid: p.id, nombre: p.name, antes, precio: c.precio }); r = { estado: 'aplicado', motivo: '' };
      }
      db.preciosCel.push({ id: c.id, pid: c.pid, estado: r.estado, motivo: r.motivo, date: iso() }); resultados.push({ id: c.id, ...r }); hubo = true;
    }
    if (!hubo) return { resultados, cambios: [] };
    if (db.preciosCel.length > 300) db.preciosCel.splice(0, db.preciosCel.length - 300);
    if (db.ajustes.length > 5000) db.ajustes.splice(0, db.ajustes.length - 5000);
    if (db.preciosLog.length > LOG_MAX) db.preciosLog.splice(0, db.preciosLog.length - LOG_MAX);
    const g = guardar(JSON.stringify(db), rev());
    if (!g || !g.ok) return null;   // otro cambio se coló o los datos no se pueden escribir: quedan pendientes y se reintenta
    return { resultados, cambios, rev: g.rev, ajustes: db.ajustes, ajid: db.ajid, preciosCel: db.preciosCel, preciosPend: db.preciosPend, preciosLog: db.preciosLog, ppid: db.ppid };
  };
};
