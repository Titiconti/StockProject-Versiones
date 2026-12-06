// Buzón de pedidos de la PC (proceso principal, sin Electron: se prueba con Node solo). Ver GLOSSARY.md y Planes/Diseño - Buzón de pedidos.
// Lo que el dueño pide desde el celular (precio, cobro de una deuda, horario...) llega como PEDIDOS con un número (opId). El buzón se encarga de todo lo
// que es igual en cualquier tipo: leer los datos una sola vez, no aplicar dos veces un pedido ya resuelto (aunque lleguen repetidos o se pierda la
// confirmación), anotar lo resuelto en el registro del tipo (recortado), guardar con control de versión y devolver null si hay que reintentar
// (nada queda aplicado). Cada TIPO solo dice qué hacer con un pedido (definición, abajo). Quién trae los pedidos (el cartero) está en nube.js.
//
// Definición de un tipo:
//   nombre, canal (IPC a la ventana), auditoria (nombre en la auditoría), quien (usuario de la auditoría)
//   registro ('cobrosCel'...), maxRegistro, claveRegistro ('opId' por defecto; 'id' en precios), conTipo (los resultados llevan "tipo")
//   dbValida(db) -> bool, preparar(db) (deja listos los arrays y contadores)
//   yaAplicado(db, pedido) -> true si el pedido ya está aplicado aunque falte su registro (opcional)
//   decidir(db, pedido) -> { estado: 'aplicado'|'rechazado'|'revision', motivo, hacer? }   (no modifica nada)
//   aplicar(db, pedido, decision, fechaIso) -> info del cambio hecho (solo si estado === 'aplicado'), o bien decidir devuelve hacer(fechaIso) con el cambio
//   entrada(pedido, decision, fechaIso, db) -> lo que se anota en el registro
//   recortar(db) (opcional: topes propios además del registro) · vacio(resultados) · salida(db, aplicados, guardado)
//   evento(r) -> carga para la ventana o null · textoAuditoria(resultado)
'use strict';

function crearAplicador(def, { leer, guardar, rev, ahora = () => Date.now() }) {
  const clave = def.claveRegistro || 'opId';
  return function aplicar(lista) {
    if (!Array.isArray(lista)) return null;
    let db; try { db = JSON.parse(leer() || 'null'); } catch (e) { return null; }
    if (!db || (def.dbValida && !def.dbValida(db))) return null;
    db[def.registro] = Array.isArray(db[def.registro]) ? db[def.registro] : []; def.preparar(db);
    const reg = db[def.registro], resultados = [], aplicados = [], res = (id, estado, motivo) => ({ id, ...(def.conTipo ? { tipo: def.nombre } : {}), estado, motivo });
    let hubo = false;
    for (const c of lista) {
      if (!c || typeof c.id !== 'string' || (def.conTipo && c.tipo !== def.nombre)) continue;
      const ya = reg.find(x => x[clave] === c.id);   // idempotencia: un pedido ya resuelto nunca se vuelve a aplicar
      if (ya) { resultados.push(res(c.id, ya.estado, ya.motivo)); continue; }
      if (def.yaAplicado && def.yaAplicado(db, c)) { resultados.push(res(c.id, 'aplicado', '')); continue; }
      const fecha = new Date(ahora()).toISOString(), r = def.decidir(db, c);
      // El cambio lo hace r.hacer(fecha) (si la decisión lo trae, aun cuando el pedido se rechace, por ejemplo una baja pendiente que se cierra) o def.aplicar.
      const info = r.hacer ? r.hacer(fecha) : r.estado === 'aplicado' && def.aplicar ? def.aplicar(db, c, r, fecha) : undefined;
      if (r.estado === 'aplicado' && info !== undefined) aplicados.push(info);
      reg.push(def.entrada(c, r, fecha, db)); resultados.push(res(c.id, r.estado, r.motivo || '')); hubo = true;
    }
    if (!hubo) return def.vacio(resultados);
    if (reg.length > def.maxRegistro) reg.splice(0, reg.length - def.maxRegistro);
    if (def.recortar) def.recortar(db);
    const g = guardar(JSON.stringify(db), rev());
    if (!g || !g.ok) return null;   // otro cambio se coló o no se pudo escribir: nada se aplicó, quedan pendientes y se reintenta
    return { resultados, ...def.salida(db, aplicados, g) };
  };
}

// El buzón completo: reparte la lista de pedidos entre los tipos registrados, audita y avisa a la ventana. Un pedido de un tipo que este programa no
// conoce NO se confirma: queda pendiente (si el programa se actualiza lo aplica; si no, vence en el servidor).
// aplicar(lista) -> lista de resultados para confirmar, o null si no se pudo guardar nada. nombres: los tipos que este programa sabe aplicar.
function crearBuzon({ tipos, leer, guardar, rev, ahora, auditar = () => {}, avisar = () => {} }) {
  const aplicadores = tipos.map(def => ({ def, aplicar: crearAplicador(def, { leer, guardar, rev, ahora }) })), nombres = tipos.map(t => t.nombre);
  // Un pedido sin "tipo" es de la primera versión (cambio de precio).
  const tipoDe = x => (x && x.tipo) || 'precio';
  function aplicar(lista) {
    if (!Array.isArray(lista)) return null;
    const salida = [];
    for (const { def, aplicar: f } of aplicadores) {
      const mios = lista.filter(x => tipoDe(x) === def.nombre); if (!mios.length) continue;
      let r; try { r = f(mios); } catch (e) { r = null; }
      if (!r) continue;
      r.resultados.forEach(x => auditar({ id: null, user: def.quien }, def.auditoria, def.textoAuditoria(x)));
      const ev = def.evento(r); if (ev) avisar(def.canal, ev);
      salida.push(...r.resultados);
    }
    return salida.length ? salida : null;
  }
  return { aplicar, nombres };
}
module.exports = crearBuzon; module.exports.crearAplicador = crearAplicador;
