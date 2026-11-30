// Cajas ajenas y arqueo fuera del alcance de un empleado (sin caja.ver): solo recibe SUS cajas, sin esperado, totales en plata, traspaso ni correcciones.
// `ocultar` se aplica a lo que el proceso principal entrega a la interfaz al cargar; `restaurar` a lo que guarda: la interfaz solo vio lo suyo,
// así que lo oculto vuelve intacto desde el disco. Lo único que puede cambiar en una caja ya cerrada es agregar una observación.
'use strict';
const r2 = n => Math.round((+n || 0) * 100) / 100;
const lista = v => (Array.isArray(v) ? v : []);
const OCULTOS = ['traspaso', 'arqueo', 'correcciones', 'queda'];   // `queda` = esperado − retiro: revelaría el esperado
const suyo = (c, u) => !!c && u && c.uid === u.id;

function ocultar(db, u) {
  if (!db || typeof db !== 'object' || !Array.isArray(db.cajas)) return db;
  const cajas = db.cajas.filter(c => suyo(c, u)).map(c => {
    const o = { ...c }; OCULTOS.forEach(k => delete o[k]);
    if (c.tot) o.tot = { ventas: c.tot.ventas };   // solo la cantidad de ventas (nada de plata)
    return o;
  });
  return { ...db, cajas };
}

function restaurar(previo, nuevo, u) {
  if (!nuevo || typeof nuevo !== 'object') return nuevo;
  const ant = lista(previo && previo.cajas), nue = new Map(lista(nuevo.cajas).map(c => [c.id, c]));
  const cajas = ant.map(p => {
    const n = nue.get(p.id);
    if (!suyo(p, u) || !n) return p;                                   // ajena (o borrada: eso lo frena permisos-datos): queda como estaba
    if (p.cierre) return { ...p, observaciones: n.observaciones };     // cerrada: solo se agregan observaciones
    return { ...n, ...(p.traspaso ? { traspaso: p.traspaso } : {}) };   // abierta (si la cierra, valen los totales que calculó); el traspaso nunca cambia
  });
  const ultima = ant.filter(c => c.cierre && c.queda != null).sort((a, b) => (a.cierre < b.cierre ? 1 : -1))[0];
  for (const n of nue.values()) {
    if (ant.some(p => p.id === n.id) || !suyo(n, u)) continue;          // un empleado solo abre cajas a su nombre
    const o = { ...n }; OCULTOS.forEach(k => delete o[k]);
    if (ultima) o.traspaso = { de: ultima.id, deUser: ultima.cerro || ultima.user, debia: ultima.queda, dif: r2(n.ini - ultima.queda) };   // igual que CJ.abrir, con las cajas reales
    cajas.push(o);
  }
  return { ...nuevo, cajas };
}
module.exports = { ocultar, restaurar };
