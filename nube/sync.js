// Reglas de datos de la sincronización por diferencias. PORTABLE: no usa nada propio de Node ni de Vercel (solo Map, JSON y
// Date), así que sirve igual dentro de un Worker de Cloudflare. Lo específico de cada plataforma entra por parámetros:
//   almacen (leerVarios / escribirVarios, ver almacen.js) · comprimir / descomprimir (texto <-> "gz:..."; en Node zlib,
//   en Workers CompressionStream) · ahora() · claves K.
// Datos por comercio: base:<id> (negocio, stock, cajas, clientes, bajas, vencimientos) + vd:<id>:<día> (ventas de ese día).
'use strict';
const DIAS_VENTANA = 91, VIDA_DIA_MS = 100 * 24 * 3600 * 1000, DIA_MS = 86400000;
const FECHA_DIA = /^\d{4}-\d{2}-\d{2}$/, INST_OK = /^[A-Za-z0-9_-]{8,64}$/;
const PRECIO_MAX = 1e7, CAMBIO_RATIO = 20, CAMBIOS_GUARDADOS = 30, CAMBIOS_PENDIENTES_MAX = 20;
// Cobros de deudas pedidos desde el celular: el id lo genera el celular (opId) y repetirlo nunca crea otro cobro. Si la PC no lo toma en 3 días se muestra "vencido".
const COBRO_MAX = 1e6, COBROS_PENDIENTES_MAX = 20, COBROS_VISIBLES = 40, COBRO_VENCE_DIAS = 3, MEDIOS_COBRO = ['Efectivo', 'Transferencia', 'Otro'], OPID_OK = /^[A-Za-z0-9_-]{16,64}$/;
const OTROS = ['negocio', 'cajas', 'clientes', 'bajas', 'vencimientos', 'baldes', 'horarios', 'promos', 'preciosPend', 'cambiosPrecio'], OBJETOS = ['negocio', 'horarios'];   // los demás son listas

class ErrorHttp extends Error { constructor(estado, mensaje) { super(mensaje); this.estado = estado; } }

// Estado que cambia en cada envío (estado:<id>): seq (fotos), inst + ultOp (diferencias), ver (cambia con cada dato nuevo) y
// modo ('foto' = documento único de las versiones viejas; 'dif' = base + ventas por día).
const CAMPOS_ESTADO = ['seq', 'ultimaSync', 'inst', 'ultOp', 'ver', 'modo', 'cmdv'];
const estadoDe = c => ({ seq: c.seq, ultimaSync: c.ultimaSync, inst: c.inst || null, ultOp: c.ultOp || 0, ver: c.ver || 0, modo: c.modo || 'foto' });
const conEstado = (c, e, cv) => ({ ...c, cmdv: Number(cv) || 0, seq: e.seq || 0, ultimaSync: e.ultimaSync || null, inst: e.inst || null, ultOp: e.ultOp || 0, ver: e.ver || 0, modo: e.modo || 'foto' });

const diaDe = f => String(f || '').slice(0, 10);
const esObjeto = o => !!o && typeof o === 'object' && !Array.isArray(o);
// Cada producto lleva "k" (código|nombre, con #n si se repite): clave para actualizarlo sin reenviar todo el stock.
const claveStock = (p, vistos) => { const k = String(p.cod || '') + '|' + String(p.n || ''), v = vistos.get(k) || 0; vistos.set(k, v + 1); return v ? k + '#' + v : k; };
const upsert = (existentes, nuevos) => { const m = new Map(existentes.map(v => [String(v.id), v])); nuevos.forEach((v, id) => m.set(id, v)); return [...m.values()]; };
function ventasPorDia(ventas) {
  const m = new Map();
  for (const v of ventas) {
    if (!esObjeto(v) || !(typeof v.id === 'number' || (typeof v.id === 'string' && v.id.length <= 64)) || !FECHA_DIA.test(diaDe(v.fecha))) throw new ErrorHttp(400, 'Cada venta necesita "id" y "fecha"');
    const d = diaDe(v.fecha); if (!m.has(d)) m.set(d, new Map()); m.get(d).set(String(v.id), v);
  }
  return m;
}
function lista(b, k, max) { const x = b[k]; if (x === undefined) return []; if (!Array.isArray(x) || x.length > max) throw new ErrorHttp(400, `"${k}" debe ser una lista de hasta ${max}`); return x; }

function crear({ almacen, K, comprimir, descomprimir, ahora }) {
  const iso = () => new Date(ahora()).toISOString();
  const gz = o => comprimir(JSON.stringify(o)), desgz = t => JSON.parse(descomprimir(t));
  const ventanaDias = () => Array.from({ length: DIAS_VENTANA + 2 }, (_, i) => new Date(ahora() + (1 - i) * DIA_MS).toISOString().slice(0, 10));

  // Foto entera de una versión nueva (con inst): se reparte en base + días y solo se escribe lo que cambió respecto de lo guardado.
  async function guardarFoto(c, foto, b) {
    const vistos = new Map(), stock = (Array.isArray(foto.stock) ? foto.stock : []).filter(esObjeto).map(p => ({ ...p, k: claveStock(p, vistos) }));
    const base = { generado: foto.generado, negocio: foto.negocio, stock }; OTROS.filter(k => k !== 'negocio').forEach(k => { base[k] = OBJETOS.includes(k) ? (esObjeto(foto[k]) ? foto[k] : {}) : Array.isArray(foto[k]) ? foto[k] : []; });
    const dias = ventasPorDia(foto.ventas || []), claves = [...new Set([...ventanaDias(), ...dias.keys()])];
    const viejos = await almacen.leerVarios([K.base(c.id), ...claves.map(d => K.vd(c.id, d))]), ops = [];
    const nuevaBase = gz(base); if (nuevaBase !== viejos[0]) ops.push([K.base(c.id), nuevaBase]);
    claves.forEach((d, i) => { const q = dias.has(d) ? gz([...dias.get(d).values()]) : null; if (q !== (viejos[i + 1] || null)) ops.push([K.vd(c.id, d), q, q ? VIDA_DIA_MS : undefined]); });
    if (c.modo !== 'dif') ops.push([K.foto(c.id), null]);   // el documento único de antes ya no hace falta
    c.seq = b.seq; c.inst = b.inst; c.ultOp = b.n; c.modo = 'dif'; c.ver = (c.ver || 0) + 1; c.ultimaSync = iso();
    await almacen.escribirVarios([...ops, [K.est(c.id), JSON.stringify(estadoDe(c))]]);
  }

  // Texto JSON de la foto del comercio, igual para versiones viejas (documento único) y nuevas (base + días); 'null' si no hay.
  async function leerFoto(c) {
    if (c.modo !== 'dif') { const t = descomprimir(await almacen.leer(K.foto(c.id))); if (t) { JSON.parse(t); return t; } return 'null'; }
    const dias = ventanaDias().reverse(), v = await almacen.leerVarios([K.base(c.id), ...dias.map(d => K.vd(c.id, d))]);
    if (!v[0]) return 'null';
    const base = desgz(v[0]), ventas = []; v.slice(1).forEach(t => { if (t) ventas.push(...desgz(t)); });
    return JSON.stringify({ v: 1, generado: base.generado, negocio: base.negocio, ventas, stock: base.stock.map(({ k, ...p }) => p), cajas: base.cajas, clientes: base.clientes, bajas: base.bajas, vencimientos: base.vencimientos, baldes: base.baldes, ...(base.horarios ? { horarios: base.horarios } : {}), ...(base.promos ? { promos: base.promos } : {}), ...(base.preciosPend ? { preciosPend: base.preciosPend } : {}), ...(base.cambiosPrecio ? { cambiosPrecio: base.cambiosPrecio } : {}) });
  }

  // { inst, n, generado, ventas[], stock[], stDel[], otros{} }: cambios desde el último envío confirmado. n es consecutivo por
  // instalación (inst): repetido = ya aplicado (se confirma sin repetir); saltado o inst distinta = pide la foto entera.
  // Devuelve { estado, cuerpo } para responder.
  async function aplicarOps(c, b) {
    if (typeof b.inst !== 'string' || !INST_OK.test(b.inst) || !Number.isSafeInteger(b.n) || b.n < 1) throw new ErrorHttp(400, '"inst" y "n" no son válidos');
    if (c.modo !== 'dif' || c.inst !== b.inst || b.n > c.ultOp + 1) return { estado: 409, cuerpo: { pedirFoto: true, ultOp: c.ultOp } };
    if (b.n <= c.ultOp) return { estado: 200, cuerpo: { ok: true, ultOp: c.ultOp, repetido: true } };
    const ventas = ventasPorDia(lista(b, 'ventas', 3000)), stock = lista(b, 'stock', 5000), stDel = lista(b, 'stDel', 5000), otros = b.otros === undefined ? {} : b.otros;
    if (!esObjeto(otros) || !stock.every(p => esObjeto(p) && typeof p.k === 'string' && p.k.length <= 300) || !stDel.every(k => typeof k === 'string')) throw new ErrorHttp(400, 'Cambios inválidos');
    if (Object.keys(otros).some(k => !OTROS.includes(k) || (OBJETOS.includes(k) ? !esObjeto(otros[k]) : !Array.isArray(otros[k])))) throw new ErrorHttp(400, '"otros" inválido');
    const hayBase = stock.length || stDel.length || Object.keys(otros).length, dias = [...ventas.keys()], claves = [...(hayBase ? [K.base(c.id)] : []), ...dias.map(d => K.vd(c.id, d))];
    const leidos = claves.length ? await almacen.leerVarios(claves) : [], escribir = [];
    if (hayBase) {
      if (!leidos[0]) return { estado: 409, cuerpo: { pedirFoto: true, ultOp: c.ultOp } };
      const base = desgz(leidos[0]), m = new Map(base.stock.map(p => [p.k, p])); stDel.forEach(k => m.delete(k)); stock.forEach(p => m.set(p.k, p));
      base.stock = [...m.values()]; Object.assign(base, otros); if (typeof b.generado === 'string') base.generado = b.generado;
      escribir.push([K.base(c.id), gz(base)]);
    }
    dias.forEach((d, i) => { const ya = leidos[(hayBase ? 1 : 0) + i]; escribir.push([K.vd(c.id, d), gz(upsert(ya ? desgz(ya) : [], ventas.get(d))), VIDA_DIA_MS]); });
    c.ultOp = b.n; c.ultimaSync = iso(); if (escribir.length) c.ver = (c.ver || 0) + 1;
    await almacen.escribirVarios([...escribir, [K.est(c.id), JSON.stringify(estadoDe(c))]]);   // una sola llamada; el estado va último
    return { estado: 200, cuerpo: { ok: true, ultOp: c.ultOp } };
  }

  // ---------- Cambios de precio pedidos desde el celular (comandos pendientes por comercio) ----------
  // cmds:<id> = últimos 30 pedidos con su estado (pendiente → aplicado | rechazado); cola:<hash del token> = solo los pendientes que
  // la PC tiene que aplicar (una sola lectura); cmdv:<id> = contador que sube con cada alta o confirmación (avisa al panel y a la PC).
  // shortcut: lista y cola se reescriben enteras (sin bloqueo): dos pedidos en el mismo milisegundo podrían pisarse; es una acción humana poco frecuente.
  const leerLista = async id => { const t = await almacen.leer(K.cmds(id)); try { return t ? JSON.parse(t) : []; } catch (e) { return []; } };
  const publicos = l => l.map(({ id, pid, n, precio, visto, quien, cuando, estado, motivo, resuelto, pend, accion }) => ({ id, pid, n, precio, visto, quien, cuando, estado, motivo: motivo || '', resuelto: resuelto || null, ...(accion ? { pend, accion } : {}) }));
  // La cola de la PC junta los dos tipos de pedido: cambios de precio (sin "tipo") y cobros (tipo 'cobro', con id = opId).
  const pendPrecios = lista => lista.filter(x => x.estado === 'pendiente').map(({ id, pid, n, precio, visto, quien, cuando, pend, accion }) => ({ id, pid, n, precio, visto, quien, cuando, ...(accion ? { pend, accion } : {}) }));
  async function reescribirCola(c, precios) {
    const cobros = (await cobrosRecientes(c)).filter(x => x.estado === 'pendiente' && !vencido(x)).reverse()
      .map(x => ({ tipo: 'cobro', id: x.opId, opId: x.opId, cid: x.cid, monto: x.monto, medio: x.medio, nota: x.nota, saldoVisto: x.saldoVisto, quien: x.quien, cuando: x.cuando }));
    const horarios = (await horariosRecientes(c)).filter(x => x.estado === 'pendiente' && !vencido(x)).reverse().map(({ opId, op, e, f, t, fr, nota, lunes, vs, vd, reemplazar, quien, cuando }) => ({ tipo: 'horario', id: opId, op, e, f, t, fr, nota, lunes, vs, vd, reemplazar, quien, cuando }));
    await almacen.escribir(K.cola(c.tokenHash), JSON.stringify([...pendPrecios(precios || await leerLista(c.id)), ...cobros, ...horarios]));
  }
  async function guardarLista(c, lista) {
    while (lista.length > CAMBIOS_GUARDADOS) { const i = lista.findIndex(x => x.estado !== 'pendiente'); if (i < 0) break; lista.splice(i, 1); }
    await almacen.escribir(K.cmds(c.id), JSON.stringify(lista)); await reescribirCola(c, lista);
    await almacen.sumar(K.cmdv(c.id));
  }
  // ---------- Cobros de deudas desde el celular ----------
  // cobron:<id> = contador atómico; cobro:<id>:<n> = un pedido (nunca se reescribe una lista entera); copid:<id>:<opId> = n del pedido
  // (se crea con crearSiNo: es lo que hace que repetir el mismo opId no cree otro cobro, aunque lleguen dos pedidos a la vez).
  // shortcut: la cola se reescribe entera tras cada alta; dos altas simultáneas podrían dejar un pedido fuera de la cola (queda pendiente y vence a los 3 días, nunca se aplica dos veces).
  const vencido = it => it.estado === 'pendiente' && ahora() - Date.parse(it.cuando) > COBRO_VENCE_DIAS * DIA_MS;
  const publicoCobro = it => ({ opId: it.opId, cid: it.cid, cn: it.cn, monto: it.monto, medio: it.medio, nota: it.nota || '', cuando: it.cuando, estado: vencido(it) ? 'vencido' : it.estado, motivo: it.motivo || '', resuelto: it.resuelto || null });
  async function cobrosRecientes(c) {
    const n = Number(await almacen.leer(K.cobron(c.id))) || 0; if (!n) return [];
    const t = await almacen.leerVarios(Array.from({ length: Math.min(n, COBROS_VISIBLES) }, (_, i) => K.cobro(c.id, n - i)));
    return t.map(x => { try { return x ? JSON.parse(x) : null; } catch (e) { return null; } }).filter(Boolean);   // los más nuevos primero
  }
  const leerCobros = async c => (await cobrosRecientes(c)).map(publicoCobro);
  async function clientesDe(c) {
    if (c.modo === 'dif') { const t = await almacen.leer(K.base(c.id)); return t ? desgz(t).clientes || [] : []; }
    const t = descomprimir(await almacen.leer(K.foto(c.id))); try { return t ? JSON.parse(t).clientes || [] : []; } catch (e) { return []; }
  }
  // Devuelve { cobro, repetido }. Las validaciones de saldo se hacen solo la primera vez: un reintento con el mismo opId devuelve lo que ya existe.
  async function crearCobro(c, b) {
    const num = x => typeof x === 'number' && Number.isFinite(x);
    if (typeof b.opId !== 'string' || !OPID_OK.test(b.opId)) throw new ErrorHttp(400, 'Falta el identificador del cobro');
    if (!Number.isSafeInteger(b.cid) || b.cid < 0) throw new ErrorHttp(400, 'Falta el cliente');
    if (!num(b.monto) || b.monto <= 0) throw new ErrorHttp(400, 'El monto tiene que ser mayor que 0');
    if (b.monto > COBRO_MAX) throw new ErrorHttp(400, 'El monto es demasiado alto');
    if (Math.round(b.monto * 100) / 100 !== b.monto) throw new ErrorHttp(400, 'El monto admite hasta 2 decimales');
    if (!MEDIOS_COBRO.includes(b.medio)) throw new ErrorHttp(400, 'Elegí cómo te pagó: efectivo, transferencia u otro');
    if (b.nota !== undefined && b.nota !== null && typeof b.nota !== 'string') throw new ErrorHttp(400, 'La nota tiene que ser un texto');
    if (b.saldoVisto !== undefined && (!num(b.saldoVisto) || b.saldoVisto < 0)) throw new ErrorHttp(400, 'El saldo que ves no es válido');
    const guarda = K.copid(c.id, b.opId); let n = Number(await almacen.leer(guarda)) || 0;
    if (n) { const x = await almacen.leer(K.cobro(c.id, n)); if (x) return { cobro: publicoCobro(JSON.parse(x)), repetido: true }; }
    let cl = null;
    if (!n) {
      cl = (await clientesDe(c)).find(x => esObjeto(x) && x.id === b.cid);
      if (!cl) throw new ErrorHttp(404, 'Ese cliente no tiene deuda en los datos del local (o el programa del local necesita actualizarse)');
      if (!(cl.saldo > 0.004)) throw new ErrorHttp(409, 'Ese cliente no tiene deuda');
      if (b.monto > cl.saldo + 0.004) throw new ErrorHttp(400, 'El monto es mayor que la deuda');
      const rec = await cobrosRecientes(c); if (rec.filter(x => x.estado === 'pendiente' && !vencido(x)).length >= COBROS_PENDIENTES_MAX) throw new ErrorHttp(429, 'Hay demasiados cobros pendientes: esperá a que el local los confirme');
      n = Number(await almacen.sumar(K.cobron(c.id)));
      if (!(await almacen.crearSiNo(guarda, String(n)))) { n = Number(await almacen.leer(guarda)); const x = await almacen.leer(K.cobro(c.id, n)); if (x) return { cobro: publicoCobro(JSON.parse(x)), repetido: true }; }
    }
    const it = { opId: b.opId, cid: b.cid, cn: cl ? String(cl.n || '').slice(0, 80) : '', monto: b.monto, medio: b.medio, nota: (b.nota || '').trim().slice(0, 120), saldoVisto: num(b.saldoVisto) ? b.saldoVisto : (cl ? cl.saldo : 0), quien: 'dueño (celular)', cuando: iso(), estado: 'pendiente', motivo: '' };
    await almacen.escribir(K.cobro(c.id, n), JSON.stringify(it)); await reescribirCola(c); await almacen.sumar(K.cmdv(c.id));
    return { cobro: publicoCobro(it), repetido: false };
  }
  // ---------- Horarios desde el celular ----------
  // Igual que los cobros: un pedido por clave (horn:<id> contador, hor:<id>:<n> pedido, hopid:<id>:<opId> = n), el opId lo genera el celular.
  // La PC es la autoridad (valida igual que el programa y rechaza si la semana cambió en el local); acá solo se revisa que el pedido tenga sentido
  // con la última foto (empleado y semana existentes, misma huella de la semana) para avisar enseguida.
  const HORARIOS_PENDIENTES_MAX = 20, FECHA_OK = /^\d{4}-\d{2}-\d{2}$/;
  async function horariosRecientes(c) {
    const n = Number(await almacen.leer(K.hon(c.id))) || 0; if (!n) return [];
    const t = await almacen.leerVarios(Array.from({ length: Math.min(n, COBROS_VISIBLES) }, (_, i) => K.hor(c.id, n - i)));
    return t.map(x => { try { return x ? JSON.parse(x) : null; } catch (e) { return null; } }).filter(Boolean);
  }
  const publicoHorario = it => ({ opId: it.opId, op: it.op, resumen: it.resumen, lunes: it.lunes, cuando: it.cuando, estado: vencido(it) ? 'vencido' : it.estado, motivo: it.motivo || '', resuelto: it.resuelto || null });
  const leerHorarios = async c => (await horariosRecientes(c)).map(publicoHorario);
  async function horariosFoto(c) {
    if (c.modo === 'dif') { const t = await almacen.leer(K.base(c.id)); return t ? desgz(t).horarios || {} : {}; }
    return {};
  }
  async function crearHorario(c, b) {
    const str = (x, max) => typeof x === 'string' && x.length <= max;
    if (typeof b.opId !== 'string' || !OPID_OK.test(b.opId)) throw new ErrorHttp(400, 'Falta el identificador del pedido');
    if (!['celda', 'copiar'].includes(b.op)) throw new ErrorHttp(400, 'Pedido desconocido');
    if (!str(b.lunes, 10) || !FECHA_OK.test(b.lunes) || !str(b.vs, 16) || !b.vs) throw new ErrorHttp(400, 'Falta la semana');
    if (!str(b.resumen, 160)) throw new ErrorHttp(400, 'Falta el resumen');
    if (b.op === 'celda') {
      if (!Number.isSafeInteger(b.e) || !str(b.f, 10) || !FECHA_OK.test(b.f)) throw new ErrorHttp(400, 'Falta el empleado o el día');
      if (b.t !== undefined && (!Array.isArray(b.t) || b.t.length > 3 || !b.t.every(x => Array.isArray(x) && x.length === 2 && str(x[0], 5) && str(x[1], 5)))) throw new ErrorHttp(400, 'Los turnos no son válidos');
      if (b.nota !== undefined && !str(b.nota, 120)) throw new ErrorHttp(400, 'La nota es demasiado larga');
    } else if (!str(b.vd, 16) || !b.vd) throw new ErrorHttp(400, 'Falta la semana siguiente');
    const guarda = K.hopid(c.id, b.opId); let n = Number(await almacen.leer(guarda)) || 0;
    if (n) { const x = await almacen.leer(K.hor(c.id, n)); if (x) return { pedido: publicoHorario(JSON.parse(x)), repetido: true }; }
    if (!n) {
      const F = await horariosFoto(c), sem = (F.semanas || []).find(s => s.lunes === b.lunes);
      if (!sem) throw new ErrorHttp(404, 'Esa semana no está en los datos del local (o el programa del local necesita actualizarse)');
      if (sem.h !== b.vs) throw new ErrorHttp(409, 'La semana cambió en el local: actualizá y volvé a cargarlo');
      let semanas = [b.lunes];
      if (b.op === 'celda') {
        if (!(F.emp || []).some(x => x.id === b.e)) throw new ErrorHttp(404, 'Ese empleado no está en la grilla del local');
        const d = (Date.parse(b.f + 'T00:00:00Z') - Date.parse(b.lunes + 'T00:00:00Z')) / DIA_MS; if (!(d >= 0 && d <= 6)) throw new ErrorHttp(400, 'Ese día no es de esa semana');
      } else {
        const s2 = (F.semanas || [])[1]; if (!s2 || F.semanas[0].lunes !== b.lunes) throw new ErrorHttp(400, 'Solo se puede copiar la semana actual a la siguiente');
        if (s2.h !== b.vd) throw new ErrorHttp(409, 'La semana siguiente cambió en el local: actualizá y volvé a cargarlo');
        semanas = [b.lunes, s2.lunes];
      }
      const rec = (await horariosRecientes(c)).filter(x => x.estado === 'pendiente' && !vencido(x));
      if (rec.some(x => (x.semanas || []).some(l => semanas.includes(l)))) throw new ErrorHttp(409, 'Ya hay un cambio de esa semana esperando al local: esperá a que lo aplique');
      if (rec.length >= HORARIOS_PENDIENTES_MAX) throw new ErrorHttp(429, 'Hay demasiados cambios pendientes: esperá a que el local los aplique');
      n = Number(await almacen.sumar(K.hon(c.id)));
      if (!(await almacen.crearSiNo(guarda, String(n)))) { n = Number(await almacen.leer(guarda)); const x = await almacen.leer(K.hor(c.id, n)); if (x) return { pedido: publicoHorario(JSON.parse(x)), repetido: true }; }
      b = { ...b, semanas };
    }
    const it = { opId: b.opId, op: b.op, e: b.e, f: b.f, t: b.t, fr: b.fr === true, nota: b.nota || '', lunes: b.lunes, vs: b.vs, vd: b.vd, reemplazar: b.reemplazar === true, resumen: b.resumen, semanas: b.semanas || [b.lunes], quien: 'dueño (celular)', cuando: iso(), estado: 'pendiente', motivo: '' };
    await almacen.escribir(K.hor(c.id, n), JSON.stringify(it)); await reescribirCola(c); await almacen.sumar(K.cmdv(c.id));
    return { pedido: publicoHorario(it), repetido: false };
  }
  async function ackHorarios(c, resultados) {
    let cambiados = 0;
    for (const r of resultados) {
      if (!['aplicado', 'rechazado'].includes(r.estado)) throw new ErrorHttp(400, 'Resultado inválido');
      const n = Number(await almacen.leer(K.hopid(c.id, r.id))) || 0, txt = n ? await almacen.leer(K.hor(c.id, n)) : null; if (!txt) continue;
      const it = JSON.parse(txt); if (it.estado !== 'pendiente') continue;
      it.estado = r.estado; it.motivo = typeof r.motivo === 'string' ? r.motivo.slice(0, 160) : ''; it.resuelto = iso();
      await almacen.escribir(K.hor(c.id, n), JSON.stringify(it)); cambiados++;
    }
    if (cambiados) { await reescribirCola(c); await almacen.sumar(K.cmdv(c.id)); }
    return cambiados;
  }
  // La PC confirma: 'aplicado' (ya guardó el pago), 'rechazado' (con motivo) o 'revision' (hay que mirarlo en el local). Idempotente.
  async function ackCobros(c, resultados) {
    let cambiados = 0;
    for (const r of resultados) {
      if (!['aplicado', 'rechazado', 'revision'].includes(r.estado)) throw new ErrorHttp(400, 'Resultado inválido');
      const n = Number(await almacen.leer(K.copid(c.id, r.id))) || 0, txt = n ? await almacen.leer(K.cobro(c.id, n)) : null; if (!txt) continue;
      const it = JSON.parse(txt); if (it.estado !== 'pendiente') continue;
      it.estado = r.estado; it.motivo = typeof r.motivo === 'string' ? r.motivo.slice(0, 160) : ''; it.resuelto = iso();
      await almacen.escribir(K.cobro(c.id, n), JSON.stringify(it)); cambiados++;
    }
    if (cambiados) { await reescribirCola(c); await almacen.sumar(K.cmdv(c.id)); }
    return cambiados;
  }
  async function stockDe(c) {
    if (c.modo === 'dif') { const t = await almacen.leer(K.base(c.id)); return t ? desgz(t).stock || [] : []; }
    const t = descomprimir(await almacen.leer(K.foto(c.id))); try { return t ? JSON.parse(t).stock || [] : []; } catch (e) { return []; }
  }
  // Valida el pedido del dueño. El producto tiene que existir en la última foto que mandó la PC (se identifica por su id).
  async function crearCambio(c, b, nuevoId) {
    const num = x => typeof x === 'number' && Number.isFinite(x);
    if (!Number.isSafeInteger(b.pid) || b.pid < 0) throw new ErrorHttp(400, 'Falta el producto');
    // Aprobar o rechazar una baja pendiente de un empleado: la PC aplica lo que quedó pedido en el local (el celular solo dice cuál y qué hacer).
    const resuelve = b.pend !== undefined && b.pend !== null;
    if (resuelve) {
      if (!Number.isSafeInteger(b.pend) || b.pend < 0) throw new ErrorHttp(400, 'Falta el pedido de precio');
      if (b.accion !== 'aprobar' && b.accion !== 'rechazar') throw new ErrorHttp(400, 'Falta qué hacer con el pedido');
      const pend0 = (await leerLista(c.id)).filter(x => x.estado === 'pendiente');
      if (pend0.some(x => x.pend === b.pend)) throw new ErrorHttp(409, 'Ese pedido ya tiene una respuesta pendiente');
      if (pend0.length >= CAMBIOS_PENDIENTES_MAX) throw new ErrorHttp(429, 'Hay demasiados cambios pendientes: esperá a que el local los aplique');
      const prod0 = (await stockDe(c)).find(p => p && p.id === b.pid); if (!prod0) throw new ErrorHttp(404, 'Ese producto no está en los datos del local');
      const it0 = { id: nuevoId(), pid: b.pid, n: String(prod0.n || '').slice(0, 80), precio: 0, visto: 0, pend: b.pend, accion: b.accion, quien: 'dueño (celular)', cuando: iso(), estado: 'pendiente' };
      const l0 = await leerLista(c.id); l0.push(it0); await guardarLista(c, l0); return publicos([it0])[0];
    }
    if (!num(b.precio) || b.precio <= 0) throw new ErrorHttp(400, 'El precio tiene que ser un número mayor que 0');
    if (b.precio > PRECIO_MAX) throw new ErrorHttp(400, 'El precio es demasiado alto');
    if (Math.round(b.precio * 100) / 100 !== b.precio) throw new ErrorHttp(400, 'El precio admite hasta 2 decimales');
    if (!num(b.visto) || b.visto < 0) throw new ErrorHttp(400, 'Falta el precio que ves hoy');
    if (b.precio === b.visto) throw new ErrorHttp(400, 'Es el mismo precio que ya tiene');
    if (b.visto > 0 && (b.precio > b.visto * CAMBIO_RATIO || b.precio * CAMBIO_RATIO < b.visto)) throw new ErrorHttp(400, 'El cambio es demasiado grande: revisá el precio');
    const prod = (await stockDe(c)).find(p => p && p.id === b.pid);
    if (!prod) throw new ErrorHttp(404, 'Ese producto no está en los datos del local');
    const lista = await leerLista(c.id), pend = lista.filter(x => x.estado === 'pendiente');
    if (pend.some(x => x.pid === b.pid)) throw new ErrorHttp(409, 'Ese producto ya tiene un cambio pendiente');
    if (pend.length >= CAMBIOS_PENDIENTES_MAX) throw new ErrorHttp(429, 'Hay demasiados cambios pendientes: esperá a que el local los aplique');
    const it = { id: nuevoId(), pid: b.pid, n: String(prod.n || '').slice(0, 80), precio: b.precio, visto: b.visto, quien: 'dueño (celular)', cuando: iso(), estado: 'pendiente' };
    lista.push(it); await guardarLista(c, lista);
    return publicos([it])[0];
  }
  const leerCambios = async c => publicos(await leerLista(c.id));
  // Cola de la PC: null = no hay cola todavía (comercio anterior a esta función).
  // Un cobro que la PC no tomó en 3 días ya no se le ofrece (la cola solo se reescribe cuando hay novedades, así que se filtra al leer).
  const pendientes = async hash => { const t = await almacen.leer(K.cola(hash)); try { return t === null ? null : JSON.parse(t).filter(x => (x.tipo !== 'cobro' && x.tipo !== 'horario') || ahora() - Date.parse(x.cuando) <= COBRO_VENCE_DIAS * DIA_MS); } catch (e) { return []; } };
  const iniciarCola = c => almacen.crearSiNo(K.cola(c.tokenHash), '[]');
  // La PC confirma lo que aplicó o rechazó. Idempotente: lo que ya no está pendiente no se toca.
  async function ackCambios(c, resultados) {
    if (!Array.isArray(resultados) || resultados.length > 50) throw new ErrorHttp(400, '"resultados" debe ser una lista de hasta 50');
    const lista = await leerLista(c.id); let cambiados = 0;
    for (const r of resultados) if (!esObjeto(r) || typeof r.id !== 'string' || typeof r.estado !== 'string') throw new ErrorHttp(400, 'Resultado inválido');
    cambiados += await ackCobros(c, resultados.filter(r => r.tipo === 'cobro'));
    cambiados += await ackHorarios(c, resultados.filter(r => r.tipo === 'horario'));
    for (const r of resultados.filter(r => r.tipo !== 'cobro' && r.tipo !== 'horario')) {
      if (!['aplicado', 'rechazado'].includes(r.estado)) throw new ErrorHttp(400, 'Resultado inválido');
      const it = lista.find(x => x.id === r.id && x.estado === 'pendiente'); if (!it) continue;
      it.estado = r.estado; it.motivo = typeof r.motivo === 'string' ? r.motivo.slice(0, 120) : ''; it.resuelto = iso(); cambiados++;
    }
    if (cambiados) await guardarLista(c, lista);
    return { ok: true, cambiados };
  }
  return { guardarFoto, leerFoto, aplicarOps, crearCambio, crearCobro, leerCobros, crearHorario, leerHorarios, leerCambios, pendientes, iniciarCola, ackCambios };
}
module.exports = { crear, ErrorHttp, CAMPOS_ESTADO, estadoDe, conEstado, ventasPorDia, esObjeto };
