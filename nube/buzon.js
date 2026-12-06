// Buzón de pedidos del servidor. PORTABLE (como sync.js): no usa nada propio de Node ni de Vercel; lo específico entra por parámetros. Ver GLOSSARY.md y
// Planes/Diseño - Buzón de pedidos. Lo que el dueño pide desde el celular (precio, cobro de una deuda, horario...) es un PEDIDO con un número (opId).
// El buzón se encarga de todo lo común: guardarlo sin duplicar (repetir el mismo opId devuelve el mismo pedido, aunque lleguen dos a la vez), cupo de
// pendientes, la cola que la PC tiene que aplicar, las confirmaciones, el vencimiento y el contador de novedades (cmdv). Cada TIPO (nube/pedidos.js)
// solo dice cómo se valida, cómo se guarda y cómo se ve. El transporte (el cartero: HTTP hoy, tiempo real mañana) queda afuera, en servidor.js.
//
// Definición de un tipo:
//   nombre · kind: 'items' (un pedido por clave: contador + pedido + opId→n, para tipos nuevos) | 'lista' (los últimos N en una sola lista, el formato de los precios)
//   legado: true si todos los programas ya instalados lo saben aplicar · sinTipo: true si en la cola viaja sin campo "tipo" (la primera versión)
//   quien, maxPendientes, venceDias (null = no vence), estados (los que la PC puede confirmar), motivoMax
//   validar(b): la forma del pedido (lanza ErrorHttp) · publico(pedido) -> lo que ve el panel · colaItem(pedido) -> lo que recibe la PC
//   items: claves {contador, item, opid} (nombres en K), visibles, cupoMsg, previo({c,b,baseDe,pend}) -> extra (chequeos contra la última foto), exclusion(pend,b,extra), item(b,extra)
//   lista: guardados, crear({c,b,baseDe,pend}) -> campos del pedido (valida, chequea exclusiones y cupo)
'use strict';
const DIA_MS = 86400000, OPID_OK = /^[A-Za-z0-9_-]{16,64}$/;
const esObjeto = o => !!o && typeof o === 'object' && !Array.isArray(o);

function crearBuzon({ almacen, K, ahora, ErrorHttp, baseDe, nuevoId, tipos }) {
  const T = new Map(tipos.map(d => [d.nombre, d])), SIN_TIPO = (tipos.find(d => d.sinTipo) || {}).nombre, LEGADOS = tipos.filter(d => d.legado).map(d => d.nombre);
  const iso = () => new Date(ahora()).toISOString(), parse = t => { try { return t ? JSON.parse(t) : null; } catch (e) { return null; } };
  const vencido = (d, it) => !!d.venceDias && it.estado === 'pendiente' && ahora() - Date.parse(it.cuando) > d.venceDias * DIA_MS;
  const tipoDe = x => (x && x.tipo) || SIN_TIPO;
  const publico = (d, it) => ({ ...d.publico(it), cuando: it.cuando, estado: vencido(d, it) ? 'vencido' : it.estado, motivo: it.motivo || '', resuelto: it.resuelto || null });
  const def = nombre => { const d = T.get(nombre); if (!d) throw new ErrorHttp(404, 'Pedido desconocido'); return d; };

  // ---- almacenamiento ----
  // items: contador atómico + un pedido por clave + opId -> número (crearSiNo). Los más nuevos primero, solo las últimas "visibles".
  async function recientes(c, d) {
    const n = Number(await almacen.leer(K[d.claves.contador](c.id))) || 0; if (!n) return [];
    const t = await almacen.leerVarios(Array.from({ length: Math.min(n, d.visibles) }, (_, i) => K[d.claves.item](c.id, n - i)));
    return t.map(parse).filter(Boolean);
  }
  const leerLista = async (c, d) => parse(await almacen.leer(K.cmds(c.id))) || [];
  const recortar = (lista, max) => { while (lista.length > max) { const i = lista.findIndex(x => x.estado !== 'pendiente'); if (i < 0) break; lista.splice(i, 1); } return lista; };
  // shortcut: la cola y la lista de la PC se reescriben enteras (sin bloqueo); dos pedidos en el mismo instante podrían pisarse: el que quede afuera sigue
  // pendiente (y vence si el tipo vence), nunca se aplica dos veces. Con tiempo real (un objeto por comercio que serializa) desaparece.
  async function reescribirCola(c, cache = {}) {
    const partes = [];
    for (const d of tipos) {
      const crudos = cache[d.nombre] || (d.kind === 'lista' ? await leerLista(c, d) : (await recientes(c, d)).reverse());   // de más viejo a más nuevo
      partes.push(...crudos.filter(x => x.estado === 'pendiente' && !vencido(d, x)).map(x => d.colaItem(x)));
    }
    await almacen.escribir(K.cola(c.tokenHash), JSON.stringify(partes));
  }
  const avisar = c => almacen.sumar(K.cmdv(c.id));

  // ---- recibir un pedido del panel ----
  async function recibirItems(c, d, b) {
    const guarda = K[d.claves.opid](c.id, b.opId), clave = n => K[d.claves.item](c.id, n); let n = Number(await almacen.leer(guarda)) || 0;
    if (n) { const x = parse(await almacen.leer(clave(n))); if (x) return { pedido: publico(d, x), repetido: true }; }
    let extra = {};
    if (!n) {   // las validaciones contra los datos del local solo se hacen la primera vez: un reintento con el mismo opId devuelve lo que ya existe
      const pend = (await recientes(c, d)).filter(x => x.estado === 'pendiente' && !vencido(d, x));
      extra = (d.previo && await d.previo({ c, b, baseDe, pend })) || {};
      if (d.exclusion) d.exclusion(pend, b, extra);
      if (pend.length >= d.maxPendientes) throw new ErrorHttp(429, d.cupoMsg);
      n = Number(await almacen.sumar(K[d.claves.contador](c.id)));
      if (!(await almacen.crearSiNo(guarda, String(n)))) { n = Number(await almacen.leer(guarda)); const x = parse(await almacen.leer(clave(n))); if (x) return { pedido: publico(d, x), repetido: true }; }
    }
    const it = { ...d.item(b, extra), opId: b.opId, quien: d.quien, cuando: iso(), estado: 'pendiente', motivo: '' };
    await almacen.escribir(clave(n), JSON.stringify(it)); await reescribirCola(c); await avisar(c);
    return { pedido: publico(d, it), repetido: false };
  }
  async function recibirLista(c, d, b) {
    const id = OPID_OK.test(String(b.opId || '')) ? b.opId : nuevoId(), lista = await leerLista(c, d), ya = lista.find(x => x.id === id);   // con opId del celular, repetirlo no crea otro
    if (ya) return { pedido: publico(d, ya), repetido: true };
    const campos = await d.crear({ c, b, baseDe, pend: lista.filter(x => x.estado === 'pendiente') });
    const it = { id, ...campos, quien: d.quien, cuando: iso(), estado: 'pendiente' };
    lista.push(it); recortar(lista, d.guardados);
    await almacen.escribir(K.cmds(c.id), JSON.stringify(lista)); await reescribirCola(c, { [d.nombre]: lista }); await avisar(c);
    return { pedido: publico(d, it), repetido: false };
  }
  async function recibir(c, nombre, b) { const d = def(nombre); d.validar(b); return d.kind === 'lista' ? recibirLista(c, d, b) : recibirItems(c, d, b); }

  // ---- confirmaciones de la PC (idempotentes: lo que ya no está pendiente no se toca) ----
  async function confirmarItems(c, d, resultados) {
    let cambiados = 0;
    for (const r of resultados) {
      const n = Number(await almacen.leer(K[d.claves.opid](c.id, r.id))) || 0, it = n ? parse(await almacen.leer(K[d.claves.item](c.id, n))) : null; if (!it || it.estado !== 'pendiente') continue;
      it.estado = r.estado; it.motivo = typeof r.motivo === 'string' ? r.motivo.slice(0, d.motivoMax) : ''; it.resuelto = iso();
      await almacen.escribir(K[d.claves.item](c.id, n), JSON.stringify(it)); cambiados++;
    }
    return cambiados;
  }
  async function confirmarLista(c, d, resultados, cache) {
    const lista = await leerLista(c, d); let cambiados = 0;
    for (const r of resultados) {
      const it = lista.find(x => x.id === r.id && x.estado === 'pendiente'); if (!it) continue;
      it.estado = r.estado; it.motivo = typeof r.motivo === 'string' ? r.motivo.slice(0, d.motivoMax) : ''; it.resuelto = iso(); cambiados++;
    }
    if (cambiados) { recortar(lista, d.guardados); await almacen.escribir(K.cmds(c.id), JSON.stringify(lista)); cache[d.nombre] = lista; }
    return cambiados;
  }
  async function confirmar(c, resultados) {
    if (!Array.isArray(resultados) || resultados.length > 50) throw new ErrorHttp(400, '"resultados" debe ser una lista de hasta 50');
    for (const r of resultados) if (!esObjeto(r) || typeof r.id !== 'string' || typeof r.estado !== 'string') throw new ErrorHttp(400, 'Resultado inválido');
    const grupos = tipos.map(d => ({ d, r: resultados.filter(x => (x.tipo || SIN_TIPO) === d.nombre) }));   // un tipo que el servidor no conoce se ignora
    for (const { d, r } of grupos) if (r.some(x => !d.estados.includes(x.estado))) throw new ErrorHttp(400, 'Resultado inválido');
    let cambiados = 0; const cache = {};
    for (const { d, r } of grupos) if (r.length) cambiados += d.kind === 'lista' ? await confirmarLista(c, d, r, cache) : await confirmarItems(c, d, r);
    if (cambiados) { await reescribirCola(c, cache); await avisar(c); }
    return cambiados;
  }

  // ---- lo que ve el panel y lo que trae la PC ----
  async function listar(c, nombre) { const d = def(nombre); return (d.kind === 'lista' ? await leerLista(c, d) : await recientes(c, d)).map(x => publico(d, x)); }
  // Cola de la PC: null = todavía no hay cola (comercio anterior a esta función). Solo los tipos que esa PC dice saber aplicar (sin la lista, los de siempre),
  // y sin los vencidos (la cola solo se reescribe cuando hay novedades, así que se filtra al leer).
  async function cola(hash, soportados) {
    const t = await almacen.leer(K.cola(hash)); if (t === null) return null;
    const l = parse(t), sop = soportados && soportados.length ? soportados : LEGADOS;
    return (Array.isArray(l) ? l : []).filter(x => { const d = T.get(tipoDe(x)); return d && sop.includes(d.nombre) && !vencido(d, { ...x, estado: 'pendiente' }); });
  }
  const iniciarCola = c => almacen.crearSiNo(K.cola(c.tokenHash), '[]');
  return { recibir, confirmar, listar, cola, iniciarCola, tipos: tipos.map(d => d.nombre) };
}
module.exports = { crearBuzon, OPID_OK };
