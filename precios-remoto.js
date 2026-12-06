// Cambios de precio pedidos por el dueño desde el celular. Es un TIPO del buzón de pedidos de la PC (ver buzon-pc.js): el buzón se ocupa de repartir,
// de no aplicar dos veces un pedido y de guardar; acá solo está lo propio del precio. Corre en el PROCESO PRINCIPAL (no en la ventana): la autoridad del cambio es
// la sesión del dueño en el panel (el servidor ya la verificó y nube.js trae el pedido con el token de esta instalación), no el
// usuario que tenga la sesión abierta en la PC. La ventana no decide nada ni puede crear estos pedidos: solo recibe el aviso.
// Dos clases de pedido: cambiar un precio ({pid, precio, visto}) y resolver una baja pendiente de un empleado ({pid, pend, accion:'aprobar'|'rechazar'}).
// Los cambios de precio no vencen: quedan pendientes hasta que la PC los aplica o los rechaza.
// Sin dependencias de Electron: se prueba con Node solo.
'use strict';
const buzon = require('./buzon-pc');
const PRECIO_MAX = 1e7, QUIEN = 'dueño desde el celular', LOG_MAX = 3000;
const plata = n => '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const txtTr = t => (Array.isArray(t) ? t : []).map(x => x.desde + '=' + x.precio).join('; ') || 'sin precios por cantidad';

// Anota en el historial de precios y en los ajustes (Actividad).
function registrar(db, fecha, p, campo, antes, despues, origen, estado) {
  const a = campo === 'tramos' ? txtTr(antes) : antes, d = campo === 'tramos' ? txtTr(despues) : despues;
  db.preciosLog.push({ id: db.ppid++, date: fecha, user: QUIEN, pid: p.id, nombre: p.name, campo, antes: a, despues: d, origen, estado });
  db.ajustes.push({ id: db.ajid++, date: fecha, user: QUIEN, tipo: 'producto.precio', pid: p.id, txt: campo === 'tramos' ? `${p.name}: precios por cantidad ${a} → ${d} (${origen})` : `${p.name}: precio ${plata(a)} → ${plata(d)} (${origen})` });
}

// Decide sin tocar nada; el cambio (si hay) va en hacer(fecha), que el buzón ejecuta al aplicar y que devuelve lo cambiado para avisar a la ventana.
function decidir(db, c) {
  const p = db.prods.find(x => x.id === c.pid);
  if (c.pend !== undefined && c.pend !== null) {
    // Resolver una baja pendiente de un empleado: lo que se aplica es lo que quedó pedido en la PC, no lo que diga el celular.
    const x = db.preciosPend.find(y => y.id === c.pend && y.pid === c.pid && y.estado === 'pendiente');
    if (!x) return { estado: 'rechazado', motivo: 'Ese pedido ya se resolvió en el local' };
    if (c.accion === 'rechazar') return { estado: 'aplicado', motivo: '', hacer(fecha) {
      x.estado = 'rechazado'; x.por = QUIEN; x.resuelto = fecha; x.motivo = 'Rechazado por el dueño desde el celular';
      registrar(db, fecha, p || { id: x.pid, name: x.nombre }, x.campo, x.antes, x.nuevo, 'pedido de ' + x.quien, 'rechazado');
    } };
    if (c.accion === 'aprobar') {
      if (!p) return { estado: 'rechazado', motivo: 'El producto ya no existe en el local', hacer(fecha) { x.estado = 'rechazado'; x.por = QUIEN; x.resuelto = fecha; x.motivo = 'El producto ya no existe'; } };
      if (x.campo === 'price' && (typeof x.nuevo !== 'number' || !(x.nuevo > 0) || x.nuevo > PRECIO_MAX)) return { estado: 'rechazado', motivo: 'Precio inválido' };
      return { estado: 'aplicado', motivo: '', hacer(fecha) {
        const antes = x.campo === 'price' ? p.price : (p.tramos || []);
        if (x.campo === 'price') p.price = x.nuevo; else { p.tramos = JSON.parse(JSON.stringify(x.nuevo)); if (!p.tramos.length) delete p.tramos; }
        x.estado = 'aprobado'; x.por = QUIEN; x.resuelto = fecha;
        registrar(db, fecha, p, x.campo, antes, x.nuevo, 'aprobación del pedido de ' + x.quien + ' (celular)', 'aprobado');
        return { pid: p.id, nombre: p.name, antes: x.campo === 'price' ? antes : undefined, precio: p.price, ...(x.campo === 'tramos' ? { tramos: p.tramos || null } : {}) };
      } };
    }
    return { estado: 'rechazado', motivo: 'Pedido desconocido' };
  }
  if (!p) return { estado: 'rechazado', motivo: 'El producto ya no existe en el local' };
  if (typeof c.precio !== 'number' || !Number.isFinite(c.precio) || !(c.precio > 0) || c.precio > PRECIO_MAX || Math.round(c.precio * 100) / 100 !== c.precio) return { estado: 'rechazado', motivo: 'Precio inválido' };
  if (typeof c.visto !== 'number' || Math.abs((p.price || 0) - c.visto) > 0.004) return { estado: 'rechazado', motivo: 'El precio cambió en el local, revisalo' };   // no se pisa lo que cambió acá
  return { estado: 'aplicado', motivo: '', hacer(fecha) {
    const antes = p.price; p.price = c.precio;
    registrar(db, fecha, p, 'price', antes, c.precio, 'dueño desde el celular', 'aplicado');
    return { pid: p.id, nombre: p.name, antes, precio: c.precio };
  } };
}

// Pedido: { id, pid, precio, visto } (sin "tipo": es el pedido más viejo y viaja así). Registro en db.preciosCel (últimos 300).
const tipo = {
  nombre: 'precio', canal: 'precios:cambiados', auditoria: 'precio.celular', quien: QUIEN, registro: 'preciosCel', maxRegistro: 300, claveRegistro: 'id', conTipo: false,
  dbValida: db => Array.isArray(db.prods),
  preparar: db => { for (const k of ['ajustes', 'preciosPend', 'preciosLog']) db[k] = Array.isArray(db[k]) ? db[k] : []; db.ajid = db.ajid || 1; db.ppid = db.ppid || 1; },
  decidir,
  entrada: (c, r, fecha) => ({ id: c.id, pid: c.pid, estado: r.estado, motivo: r.motivo, date: fecha }),
  recortar: db => { if (db.ajustes.length > 5000) db.ajustes.splice(0, db.ajustes.length - 5000); if (db.preciosLog.length > LOG_MAX) db.preciosLog.splice(0, db.preciosLog.length - LOG_MAX); },
  vacio: resultados => ({ resultados, cambios: [] }),
  salida: (db, cambios, g) => ({ cambios, rev: g.rev, ajustes: db.ajustes, ajid: db.ajid, preciosCel: db.preciosCel, preciosPend: db.preciosPend, preciosLog: db.preciosLog, ppid: db.ppid }),
  evento: r => r.resultados.length && r.rev !== undefined ? { cambios: r.cambios, rev: r.rev, ajustes: r.ajustes, ajid: r.ajid, preciosCel: r.preciosCel, preciosPend: r.preciosPend, preciosLog: r.preciosLog, ppid: r.ppid } : null,
  textoAuditoria: x => x.id + ': ' + x.estado + (x.motivo ? ' (' + x.motivo + ')' : '')
};

// leer(): texto JSON de los datos · guardar(texto, revBase): store.put (rechaza si otro cambio se coló) · rev(): versión actual.
// aplicar(lista): [{id, pid, precio, visto, pend?, accion?}] -> null si no se pudo guardar (quedan pendientes) o
//   { resultados:[{id, estado:'aplicado'|'rechazado', motivo}], cambios:[{pid, nombre, antes, precio, tramos?}], rev, ajustes, ajid, preciosCel, preciosPend, preciosLog, ppid }
module.exports = deps => buzon.crearAplicador(tipo, deps);
module.exports.tipo = tipo;
