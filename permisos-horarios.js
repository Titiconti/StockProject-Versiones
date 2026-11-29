// Horarios ajenos fuera del alcance de un empleado (sin horarios.editar): solo recibe su propia fila.
// `ocultar` se aplica a lo que el proceso principal le entrega a la interfaz al cargar: quedan su empleado y su planificación
// (sin los nombres, turnos ni historial de los demás). `restaurar` se aplica a lo que guarda: la interfaz solo vio su fila,
// así que lo que hay en disco vuelve intacto (quien no edita no puede cambiar los horarios; lo vuelve a controlar permisos-datos.js).
'use strict';
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

function ocultar(db, usuario) {
  if (!db || typeof db !== 'object' || !db.horarios || typeof db.horarios !== 'object') return db;
  const h = db.horarios, u = usuario || {};
  const mio = (Array.isArray(h.emp) ? h.emp : []).filter(e => e && ((e.uid != null && e.uid === u.id) || (e.user && norm(e.user) === norm(u.user))));
  const plan = {};
  for (const e of mio) if (h.plan && h.plan[e.id]) plan[e.id] = h.plan[e.id];
  return { ...db, horarios: { ...h, emp: mio, plan, hist: [] } };
}

function restaurar(previo, nuevo) {
  if (!nuevo || typeof nuevo !== 'object') return nuevo;
  const o = { ...nuevo };
  if (previo && previo.horarios !== undefined) o.horarios = previo.horarios; else delete o.horarios;
  return o;
}
module.exports = { ocultar, restaurar };