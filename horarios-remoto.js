// Horarios (turnos y francos) pedidos por el dueño desde el celular. Corre en el PROCESO PRINCIPAL (como precios-remoto.js y cobros-remoto.js):
// la autoridad es la sesión del dueño en el panel (el servidor ya la verificó y nube.js trae el pedido con el token de esta instalación).
// Mismas reglas que el módulo Horarios del programa (src-modulos/horarios.js): hasta 3 turnos por día, sin pisarse, franco, nota.
// No se pisa lo que cambió en la PC: cada pedido trae la "huella" de la semana que el celular vio y, si ya no coincide, se rechaza (conflicto).
// Sin dependencias de Electron: se prueba con Node solo.
'use strict';
const NOM = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'], QUIEN = 'dueño desde el celular', HIST_MAX = 2000, REGISTRO_MAX = 300;
const dn = f => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(f)); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : NaN; };
const fd = n => new Date(n * 864e5).toISOString().slice(0, 10);
const mas = (f, n) => fd(dn(f) + n);
const lunesDe = f => { const n = dn(f); return fd(n - (new Date(n * 864e5).getUTCDay() + 6) % 7); };
const corto = f => +f.slice(8) + '/' + +f.slice(5, 7);
const dia = f => NOM[(dn(f) + 3) % 7] + ' ' + corto(f);
const min = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s == null ? '' : s).trim()); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : NaN; };
const hh = s => { const m = min(s); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const iv = t => { const s = min(t[0]); let e = min(t[1]); if (e <= s) e += 1440; return [s, e]; };
const cruza = t => min(t[1]) <= min(t[0]);
const celTxt = c => !c ? '' : c.f ? 'Franco' : (c.t || []).map(t => t[0] + '–' + t[1] + (cruza(t) ? ' (+1)' : '')).join(' · ');
// Una celda: {t:[['09:00','17:00']]} o {f:1}, con o sin nota. Devuelve la celda, null (sin horario) o {err}.
const armar = ({ t, f, nota }) => {
  nota = String(nota || '').trim().slice(0, 120); if (f) return { f: 1, ...(nota ? { nota } : {}) };
  const T = (Array.isArray(t) ? t : []).filter(x => Array.isArray(x) && (String(x[0]).trim() || String(x[1]).trim())); if (T.length > 3) return { err: 'Como máximo 3 turnos por día' };
  if (T.some(x => isNaN(min(x[0])) || isNaN(min(x[1])) || min(x[0]) === min(x[1]))) return { err: 'Horario inválido: usá el formato 09:00 y que entrada y salida sean distintas' };
  const I = T.map(iv).sort((a, b) => a[0] - b[0]); if (I.some((x, k) => k && x[0] < I[k - 1][1])) return { err: 'Los turnos del día se pisan' };
  return T.length || nota ? { ...(T.length ? { t: T.map(x => [hh(x[0]), hh(x[1])]) } : {}), ...(nota ? { nota } : {}) } : null;
};
const celda = c => !c ? null : { ...(c.t ? { t: c.t.map(x => [x[0], x[1]]) } : {}), ...(c.f ? { f: 1 } : {}), ...(c.nota ? { nota: c.nota } : {}) };
const semana = (H, lunes) => H.emp.map(x => [x.id, [0, 1, 2, 3, 4, 5, 6].map(i => celda(((H.plan || {})[x.id] || {})[mas(lunes, i)]))]);
// Huella corta de una semana (empleados y celdas): cambia si cambia cualquier cosa de esa semana.
const huella = (H, lunes) => { const s = JSON.stringify(semana(H, lunes)); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

// Lo que ve el panel: empleados con nombre (nada más: sin usuario ni id de usuario) y las dos semanas (la actual y la siguiente) con su huella.
function proyeccion(H, hoy) {
  if (!H || !Array.isArray(H.emp) || !H.emp.length || isNaN(dn(hoy))) return null;
  const l0 = lunesDe(hoy), dias = l => [0, 1, 2, 3, 4, 5, 6].map(i => mas(l, i));
  const plan = l => Object.fromEntries(H.emp.map(x => [x.id, Object.fromEntries(dias(l).map(f => [f, celda(((H.plan || {})[x.id] || {})[f])]).filter(([, c]) => c))]));
  return { emp: H.emp.map(x => ({ id: x.id, nombre: String(x.nombre || '').slice(0, 60) })), semanas: [l0, mas(l0, 7)].map(l => ({ lunes: l, h: huella(H, l), plan: plan(l) })) };
}

// leer(): texto JSON de los datos · guardar(texto, revBase): store.put · rev(): versión actual.
// aplicar(lista): [{id (= opId), op:'celda'|'copiar', ...}] -> null si no se pudo guardar (quedan pendientes) o
//   { resultados:[{id, tipo:'horario', estado:'aplicado'|'rechazado', motivo}], rev, horarios, horariosCel, aplicados }
function crearAplicador({ leer, guardar, rev, ahora = () => Date.now() }) {
  const conflicto = 'Conflicto: la semana cambió en la computadora del local. No se pisó nada: actualizá y volvé a cargarlo';
  function decidir(db, c) {
    const H = db.horarios; H.nid = H.nid || 1;
    const hist = txt => { H.hist = Array.isArray(H.hist) ? H.hist : []; H.hist.push({ id: H.nid++, t: new Date(ahora()).toISOString(), quien: QUIEN, txt, canal: 'celular' }); if (H.hist.length > HIST_MAX) H.hist.splice(0, H.hist.length - HIST_MAX); };
    if (c.op === 'celda') {
      const e = H.emp.find(x => x.id === c.e), f = c.f;
      if (!e) return { estado: 'rechazado', motivo: 'El empleado ya no está en la grilla' };
      if (isNaN(dn(f)) || typeof c.lunes !== 'string' || lunesDe(f) !== c.lunes) return { estado: 'rechazado', motivo: 'Fecha inválida' };
      const x = armar({ t: c.t, f: c.fr, nota: c.nota }); if (x && x.err) return { estado: 'rechazado', motivo: x.err };
      if (huella(H, c.lunes) !== c.vs) return { estado: 'rechazado', motivo: conflicto };
      H.plan = H.plan || {}; const antes = (H.plan[e.id] || {})[f] || null; H.plan[e.id] = H.plan[e.id] || {};
      if (x) H.plan[e.id][f] = x; else delete H.plan[e.id][f];
      hist(`${e.nombre}, ${dia(f)}: ${celTxt(antes) || 'sin horario'} → ${celTxt(x) || 'sin horario'}`);
      return { estado: 'aplicado' };
    }
    if (c.op === 'copiar') {
      if (typeof c.lunes !== 'string' || isNaN(dn(c.lunes)) || lunesDe(c.lunes) !== c.lunes) return { estado: 'rechazado', motivo: 'Fecha inválida' };
      const sig = mas(c.lunes, 7); H.plan = H.plan || {};
      if (huella(H, c.lunes) !== c.vs || huella(H, sig) !== c.vd) return { estado: 'rechazado', motivo: conflicto };
      let n = 0, hay = false; H.emp.forEach(({ id }) => { for (let i = 0; i < 7; i++) { if ((H.plan[id] || {})[mas(sig, i)]) hay = true; if ((H.plan[id] || {})[mas(c.lunes, i)]) n++; } });
      if (!n) return { estado: 'rechazado', motivo: 'Esta semana no tiene horarios cargados' };
      if (hay && c.reemplazar !== true) return { estado: 'rechazado', motivo: 'La semana siguiente ya tiene horarios (en el local se cargaron mientras tanto)' };
      H.emp.forEach(({ id }) => { H.plan[id] = H.plan[id] || {}; for (let i = 0; i < 7; i++) { const o = H.plan[id][mas(c.lunes, i)], d = mas(sig, i); if (o) { const { nota, ...r } = o; H.plan[id][d] = JSON.parse(JSON.stringify(r)); } else delete H.plan[id][d]; } });
      hist('Semana del ' + corto(c.lunes) + ' copiada a la del ' + corto(sig));
      return { estado: 'aplicado' };
    }
    return { estado: 'rechazado', motivo: 'Pedido desconocido' };
  }
  return function aplicar(lista) {
    if (!Array.isArray(lista)) return null;
    let db; try { db = JSON.parse(leer() || 'null'); } catch (e) { return null; }
    if (!db) return null;
    db.horariosCel = Array.isArray(db.horariosCel) ? db.horariosCel : [];
    const resultados = []; let hubo = false, aplicados = 0;
    for (const c of lista) {
      if (!c || typeof c.id !== 'string' || c.tipo !== 'horario') continue;
      const ya = db.horariosCel.find(x => x.opId === c.id);   // idempotencia: un opId ya resuelto nunca se vuelve a aplicar
      if (ya) { resultados.push({ id: c.id, tipo: 'horario', estado: ya.estado, motivo: ya.motivo }); continue; }
      const H = db.horarios, r = H && Array.isArray(H.emp) ? decidir(db, c) : { estado: 'rechazado', motivo: 'El local no usa Horarios' };
      db.horariosCel.push({ opId: c.id, estado: r.estado, motivo: r.motivo || '', date: new Date(ahora()).toISOString() });
      resultados.push({ id: c.id, tipo: 'horario', estado: r.estado, motivo: r.motivo || '' }); hubo = true; if (r.estado === 'aplicado') aplicados++;
    }
    if (!hubo) return { resultados, aplicados: 0 };
    if (db.horariosCel.length > REGISTRO_MAX) db.horariosCel.splice(0, db.horariosCel.length - REGISTRO_MAX);
    const g = guardar(JSON.stringify(db), rev());
    if (!g || !g.ok) return null;   // otro cambio se coló o no se pudo escribir: nada se aplicó, quedan pendientes y se reintenta
    return { resultados, aplicados, rev: g.rev, horarios: db.horarios, horariosCel: db.horariosCel };
  };
}
module.exports = crearAplicador; module.exports.proyeccion = proyeccion; module.exports.huella = huella; module.exports.lunesDe = lunesDe; module.exports.armar = armar;
