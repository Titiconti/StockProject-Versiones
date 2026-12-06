// Tipos de pedido del buzón del servidor (ver buzon.js y GLOSSARY.md). Cada tipo solo dice cómo se valida, cómo se guarda y cómo se ve; el buzón se encarga de
// los números, la cola, las confirmaciones y el vencimiento. PORTABLE (sin nada propio de Node ni de Vercel). Para sumar un tipo: otra definición acá.
// El lado de la PC de cada tipo está en precios-remoto.js, cobros-remoto.js y horarios-remoto.js.
'use strict';
const { ErrorHttp } = require('./sync');
const DIA_MS = 86400000, OPID_OK = /^[A-Za-z0-9_-]{16,64}$/, FECHA_OK = /^\d{4}-\d{2}-\d{2}$/;
const num = x => typeof x === 'number' && Number.isFinite(x), str = (x, max) => typeof x === 'string' && x.length <= max;
const esObjeto = o => !!o && typeof o === 'object' && !Array.isArray(o);
const QUIEN = 'dueño (celular)';

// ---------- Cambio de precio (o respuesta a una baja pendiente de un empleado). Sin tipo en la cola (la primera versión); no vence nunca. ----------
const PRECIO_MAX = 1e7, CAMBIO_RATIO = 20;
const precio = {
  nombre: 'precio', kind: 'lista', sinTipo: true, legado: true, guardados: 30, maxPendientes: 20, venceDias: null, estados: ['aplicado', 'rechazado'], motivoMax: 120, quien: QUIEN,
  validar(b) { if (!Number.isSafeInteger(b.pid) || b.pid < 0) throw new ErrorHttp(400, 'Falta el producto'); },
  // El producto tiene que existir en la última foto que mandó la PC (se identifica por su id).
  async crear({ c, b, baseDe, pend }) {
    const prod = async () => ((await baseDe(c)).stock || []).find(p => p && p.id === b.pid), resuelve = b.pend !== undefined && b.pend !== null;
    const cupo = () => { if (pend.length >= this.maxPendientes) throw new ErrorHttp(429, 'Hay demasiados cambios pendientes: esperá a que el local los aplique'); };
    // Aprobar o rechazar una baja pendiente de un empleado: la PC aplica lo que quedó pedido en el local (el celular solo dice cuál y qué hacer).
    if (resuelve) {
      if (!Number.isSafeInteger(b.pend) || b.pend < 0) throw new ErrorHttp(400, 'Falta el pedido de precio');
      if (b.accion !== 'aprobar' && b.accion !== 'rechazar') throw new ErrorHttp(400, 'Falta qué hacer con el pedido');
      if (pend.some(x => x.pend === b.pend)) throw new ErrorHttp(409, 'Ese pedido ya tiene una respuesta pendiente');
      cupo(); const p = await prod(); if (!p) throw new ErrorHttp(404, 'Ese producto no está en los datos del local');
      return { pid: b.pid, n: String(p.n || '').slice(0, 80), precio: 0, visto: 0, pend: b.pend, accion: b.accion };
    }
    if (!num(b.precio) || b.precio <= 0) throw new ErrorHttp(400, 'El precio tiene que ser un número mayor que 0');
    if (b.precio > PRECIO_MAX) throw new ErrorHttp(400, 'El precio es demasiado alto');
    if (Math.round(b.precio * 100) / 100 !== b.precio) throw new ErrorHttp(400, 'El precio admite hasta 2 decimales');
    if (!num(b.visto) || b.visto < 0) throw new ErrorHttp(400, 'Falta el precio que ves hoy');
    if (b.precio === b.visto) throw new ErrorHttp(400, 'Es el mismo precio que ya tiene');
    if (b.visto > 0 && (b.precio > b.visto * CAMBIO_RATIO || b.precio * CAMBIO_RATIO < b.visto)) throw new ErrorHttp(400, 'El cambio es demasiado grande: revisá el precio');
    const p = await prod(); if (!p) throw new ErrorHttp(404, 'Ese producto no está en los datos del local');
    if (pend.some(x => x.pid === b.pid)) throw new ErrorHttp(409, 'Ese producto ya tiene un cambio pendiente');
    cupo();
    return { pid: b.pid, n: String(p.n || '').slice(0, 80), precio: b.precio, visto: b.visto };
  },
  publico: it => ({ id: it.id, pid: it.pid, n: it.n, precio: it.precio, visto: it.visto, quien: it.quien, ...(it.accion ? { pend: it.pend, accion: it.accion } : {}) }),
  colaItem: it => ({ id: it.id, pid: it.pid, n: it.n, precio: it.precio, visto: it.visto, quien: it.quien, cuando: it.cuando, ...(it.accion ? { pend: it.pend, accion: it.accion } : {}) })
};

// ---------- Cobro de una deuda de un cliente. El id (opId) lo genera el celular; si la PC no lo toma en 3 días se muestra "vencido". ----------
const COBRO_MAX = 1e6, MEDIOS_COBRO = ['Efectivo', 'Transferencia', 'Otro'];
const cobro = {
  nombre: 'cobro', kind: 'items', legado: true, claves: { contador: 'cobron', item: 'cobro', opid: 'copid' }, visibles: 40, maxPendientes: 20, venceDias: 3, estados: ['aplicado', 'rechazado', 'revision'], motivoMax: 160, quien: QUIEN,
  cupoMsg: 'Hay demasiados cobros pendientes: esperá a que el local los confirme',
  validar(b) {
    if (typeof b.opId !== 'string' || !OPID_OK.test(b.opId)) throw new ErrorHttp(400, 'Falta el identificador del cobro');
    if (!Number.isSafeInteger(b.cid) || b.cid < 0) throw new ErrorHttp(400, 'Falta el cliente');
    if (!num(b.monto) || b.monto <= 0) throw new ErrorHttp(400, 'El monto tiene que ser mayor que 0');
    if (b.monto > COBRO_MAX) throw new ErrorHttp(400, 'El monto es demasiado alto');
    if (Math.round(b.monto * 100) / 100 !== b.monto) throw new ErrorHttp(400, 'El monto admite hasta 2 decimales');
    if (!MEDIOS_COBRO.includes(b.medio)) throw new ErrorHttp(400, 'Elegí cómo te pagó: efectivo, transferencia u otro');
    if (b.nota !== undefined && b.nota !== null && typeof b.nota !== 'string') throw new ErrorHttp(400, 'La nota tiene que ser un texto');
    if (b.saldoVisto !== undefined && (!num(b.saldoVisto) || b.saldoVisto < 0)) throw new ErrorHttp(400, 'El saldo que ves no es válido');
  },
  async previo({ c, b, baseDe }) {
    const cl = ((await baseDe(c)).clientes || []).find(x => esObjeto(x) && x.id === b.cid);
    if (!cl) throw new ErrorHttp(404, 'Ese cliente no tiene deuda en los datos del local (o el programa del local necesita actualizarse)');
    if (!(cl.saldo > 0.004)) throw new ErrorHttp(409, 'Ese cliente no tiene deuda');
    if (b.monto > cl.saldo + 0.004) throw new ErrorHttp(400, 'El monto es mayor que la deuda');
    return { cl };
  },
  item: (b, { cl }) => ({ cid: b.cid, cn: cl ? String(cl.n || '').slice(0, 80) : '', monto: b.monto, medio: b.medio, nota: (b.nota || '').trim().slice(0, 120), saldoVisto: num(b.saldoVisto) ? b.saldoVisto : (cl ? cl.saldo : 0) }),
  publico: it => ({ opId: it.opId, cid: it.cid, cn: it.cn, monto: it.monto, medio: it.medio, nota: it.nota || '' }),
  colaItem: it => ({ tipo: 'cobro', id: it.opId, opId: it.opId, cid: it.cid, monto: it.monto, medio: it.medio, nota: it.nota, saldoVisto: it.saldoVisto, quien: it.quien, cuando: it.cuando })
};

// ---------- Horario: cambiar un turno o copiar la semana. La PC es la autoridad (rechaza si la semana cambió en el local); acá solo se revisa que tenga sentido
// con la última foto (empleado y semana existentes, misma huella de la semana). Vence a los 3 días. ----------
const horario = {
  nombre: 'horario', kind: 'items', legado: true, claves: { contador: 'hon', item: 'hor', opid: 'hopid' }, visibles: 40, maxPendientes: 20, venceDias: 3, estados: ['aplicado', 'rechazado'], motivoMax: 160, quien: QUIEN,
  cupoMsg: 'Hay demasiados cambios pendientes: esperá a que el local los aplique',
  validar(b) {
    if (typeof b.opId !== 'string' || !OPID_OK.test(b.opId)) throw new ErrorHttp(400, 'Falta el identificador del pedido');
    if (!['celda', 'copiar'].includes(b.op)) throw new ErrorHttp(400, 'Pedido desconocido');
    if (!str(b.lunes, 10) || !FECHA_OK.test(b.lunes) || !str(b.vs, 16) || !b.vs) throw new ErrorHttp(400, 'Falta la semana');
    if (!str(b.resumen, 160)) throw new ErrorHttp(400, 'Falta el resumen');
    if (b.op === 'celda') {
      if (!Number.isSafeInteger(b.e) || !str(b.f, 10) || !FECHA_OK.test(b.f)) throw new ErrorHttp(400, 'Falta el empleado o el día');
      if (b.t !== undefined && (!Array.isArray(b.t) || b.t.length > 3 || !b.t.every(x => Array.isArray(x) && x.length === 2 && str(x[0], 5) && str(x[1], 5)))) throw new ErrorHttp(400, 'Los turnos no son válidos');
      if (b.nota !== undefined && !str(b.nota, 120)) throw new ErrorHttp(400, 'La nota es demasiado larga');
    } else if (!str(b.vd, 16) || !b.vd) throw new ErrorHttp(400, 'Falta la semana siguiente');
  },
  async previo({ c, b, baseDe }) {
    const F = (await baseDe(c)).horarios || {}, sem = (F.semanas || []).find(s => s.lunes === b.lunes);
    if (!sem) throw new ErrorHttp(404, 'Esa semana no está en los datos del local (o el programa del local necesita actualizarse)');
    if (sem.h !== b.vs) throw new ErrorHttp(409, 'La semana cambió en el local: actualizá y volvé a cargarlo');
    if (b.op === 'celda') {
      if (!(F.emp || []).some(x => x.id === b.e)) throw new ErrorHttp(404, 'Ese empleado no está en la grilla del local');
      const d = (Date.parse(b.f + 'T00:00:00Z') - Date.parse(b.lunes + 'T00:00:00Z')) / DIA_MS; if (!(d >= 0 && d <= 6)) throw new ErrorHttp(400, 'Ese día no es de esa semana');
      return { semanas: [b.lunes] };
    }
    const s2 = (F.semanas || [])[1]; if (!s2 || F.semanas[0].lunes !== b.lunes) throw new ErrorHttp(400, 'Solo se puede copiar la semana actual a la siguiente');
    if (s2.h !== b.vd) throw new ErrorHttp(409, 'La semana siguiente cambió en el local: actualizá y volvé a cargarlo');
    return { semanas: [b.lunes, s2.lunes] };
  },
  exclusion(pend, b, { semanas }) { if (pend.some(x => (x.semanas || []).some(l => semanas.includes(l)))) throw new ErrorHttp(409, 'Ya hay un cambio de esa semana esperando al local: esperá a que lo aplique'); },
  item: (b, { semanas }) => ({ op: b.op, e: b.e, f: b.f, t: b.t, fr: b.fr === true, nota: b.nota || '', lunes: b.lunes, vs: b.vs, vd: b.vd, reemplazar: b.reemplazar === true, resumen: b.resumen, semanas: semanas || [b.lunes] }),
  publico: it => ({ opId: it.opId, op: it.op, resumen: it.resumen, lunes: it.lunes }),
  colaItem: it => ({ tipo: 'horario', id: it.opId, op: it.op, e: it.e, f: it.f, t: it.t, fr: it.fr, nota: it.nota, lunes: it.lunes, vs: it.vs, vd: it.vd, reemplazar: it.reemplazar, quien: it.quien, cuando: it.cuando })
};

module.exports = { precio, cobro, horario, TIPOS: [precio, cobro, horario] };
