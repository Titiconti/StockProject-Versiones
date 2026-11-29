// Cobros de deudas de clientes pedidos por el dueño desde el celular. Corre en el PROCESO PRINCIPAL (igual que precios-remoto.js): la
// autoridad es la sesión del dueño en el panel (el servidor ya la verificó y nube.js trae el pedido con el token de esta instalación).
// El cobro NO entra a ninguna caja: solo baja la deuda del cliente (queda como pago con origen "celular" y el opId) y no se emite comprobante.
// Sin dependencias de Electron: se prueba con Node solo.
'use strict';
const MONTO_MAX = 1e6, MEDIOS = ['Efectivo', 'Transferencia', 'Otro'], GUARDADOS = 500, TOL = 0.004;
const r2 = n => Math.round(n * 100) / 100;
const plata = n => '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Mismo cálculo que el saldo que se manda al panel (nube.js) y que el reporte consolidado (empresas.js).
const saldoDe = (db, cid) => r2((db.sales || []).filter(s => s.cid === cid && !s.void && s.pay === 'Cuenta corriente').reduce((a, s) => a + s.total, 0)
  + (db.cargos || []).filter(x => x.cid === cid).reduce((a, x) => a + x.amount, 0) - (db.pays || []).filter(p => p.cid === cid).reduce((a, p) => a + p.amount, 0));

// leer(): texto JSON de los datos · guardar(texto, revBase): store.put (rechaza si otro cambio se coló) · rev(): versión actual.
// aplicar(lista): [{id (= opId), cid, monto, medio, nota, saldoVisto}] -> null si no se pudo guardar (quedan pendientes) o
//   { resultados:[{id, tipo:'cobro', estado:'aplicado'|'rechazado'|'revision', motivo}], aplicados:[{cid, cliente, monto}], rev, pays, payid, cobrosCel }
module.exports = function crearAplicador({ leer, guardar, rev, ahora = () => Date.now() }) {
  function decidir(db, c) {
    const cl = (db.clients || []).find(x => x.id === c.cid);
    if (!cl) return { estado: 'rechazado', motivo: 'El cliente ya no existe en el local' };
    if (typeof c.monto !== 'number' || !Number.isFinite(c.monto) || !(c.monto > 0) || c.monto > MONTO_MAX || r2(c.monto) !== c.monto) return { estado: 'rechazado', motivo: 'Monto inválido' };
    if (!MEDIOS.includes(c.medio)) return { estado: 'rechazado', motivo: 'Medio de pago inválido' };
    const saldo = saldoDe(db, c.cid);
    if (saldo <= TOL) return { estado: 'rechazado', motivo: 'El cliente ya no tiene deuda en el local', cl };
    if (c.monto > saldo + TOL) {
      // La deuda bajó desde que el dueño la vio (alguien cobró en el local): puede que ese cobro ya sea este. No se aplica solo.
      if (typeof c.saldoVisto === 'number' && saldo < c.saldoVisto - TOL) return { estado: 'revision', motivo: `La deuda cambió en el local (ahora ${plata(saldo)}): revisalo antes de cobrar`, cl };
      return { estado: 'rechazado', motivo: `El monto es mayor que la deuda (${plata(saldo)})`, cl };
    }
    return { estado: 'aplicado', motivo: '', cl };
  }
  return function aplicar(lista) {
    if (!Array.isArray(lista)) return null;
    let db; try { db = JSON.parse(leer() || 'null'); } catch (e) { return null; }
    if (!db || !Array.isArray(db.clients)) return null;
    db.pays = Array.isArray(db.pays) ? db.pays : []; db.cobrosCel = Array.isArray(db.cobrosCel) ? db.cobrosCel : [];
    db.payid = db.payid || db.pays.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0) + 1;
    const resultados = [], aplicados = []; let hubo = false;
    for (const c of lista) {
      if (!c || typeof c.id !== 'string' || c.tipo !== 'cobro') continue;
      const ya = db.cobrosCel.find(x => x.opId === c.id);   // idempotencia: un opId ya resuelto nunca se vuelve a aplicar
      if (ya) { resultados.push({ id: c.id, tipo: 'cobro', estado: ya.estado, motivo: ya.motivo }); continue; }
      if (db.pays.some(p => p.opId === c.id)) { resultados.push({ id: c.id, tipo: 'cobro', estado: 'aplicado', motivo: '' }); continue; }   // el pago está pero falta el registro
      const r = decidir(db, c), ahoraIso = new Date(ahora()).toISOString();
      if (r.estado === 'aplicado') {
        db.pays.push({ id: db.payid++, date: ahoraIso, cid: c.cid, amount: c.monto, method: c.medio, note: String(c.nota || '').slice(0, 120), user: 'dueño desde el celular', origen: 'celular', opId: c.id });
        aplicados.push({ cid: c.cid, cliente: r.cl.name, monto: c.monto });
      }
      db.cobrosCel.push({ opId: c.id, cid: c.cid, cliente: r.cl ? r.cl.name : '', monto: c.monto, medio: c.medio, estado: r.estado, motivo: r.motivo, date: ahoraIso });
      resultados.push({ id: c.id, tipo: 'cobro', estado: r.estado, motivo: r.motivo }); hubo = true;
    }
    if (!hubo) return { resultados, aplicados: [] };
    if (db.cobrosCel.length > GUARDADOS) db.cobrosCel.splice(0, db.cobrosCel.length - GUARDADOS);
    const g = guardar(JSON.stringify(db), rev());
    if (!g || !g.ok) return null;   // otro cambio se coló o no se pudo escribir: nada se aplicó, quedan pendientes y se reintenta
    return { resultados, aplicados, rev: g.rev, pays: db.pays, payid: db.payid, cobrosCel: db.cobrosCel };
  };
};
module.exports.saldoDe = saldoDe;
