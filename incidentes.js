// Incidentes del programa: cuando una conexión (Mercado Pago, ARCA) falla por algo que NO es del usuario, se arma un registro chico
// y se manda al servidor del panel para que se pueda revisar enseguida. Corre en el proceso principal; no depende de Electron.
// Reglas de privacidad: el registro lleva solo servicio, tipo y código de error, un mensaje técnico recortado y sin datos sensibles,
// la versión del programa y la fecha. NUNCA tokens, certificados, claves, CUIT, mails ni datos de clientes.
// Sin Internet el incidente queda en una cola local y se manda después. Cada incidente tiene un id que se repite para el mismo problema
// el mismo día: si el envío se repite, el servidor lo reconoce y no lo duplica.
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');

const MAX_MSG = 200, MAX_COLA = 50, MAX_INTENTOS = 12, ENVIADOS_GUARDADOS = 100;
const ID_OK = /^[a-f0-9]{24}$/, CORTO_OK = /^[\w.\-]{1,40}$/;

// Saca de un texto todo lo que podría ser sensible. Misma regla que aplica el servidor al recibirlo (nube/servidor.js).
function sanitizar(s, max = MAX_MSG) {
  return String(s == null ? '' : s)
    .replace(/-----BEGIN[\s\S]*?(?:-----END[^-]*-----|$)/g, '[certificado]')
    .replace(/Bearer\s+[\w.~+\/=\-]+/gi, 'Bearer [token]')
    .replace(/\b(?:APP_USR|TEST|TG|spn)[-_][\w\-]{6,}/gi, '[token]')
    .replace(/[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)+/g, '[email]')
    .replace(/\b\d{2}-?\d{8}-?\d\b/g, '[cuit]')
    .replace(/[A-Za-z]:\\[^\s'"]*/g, '[ruta]')
    .replace(/(?:^|\s)\/(?:home|Users|var|tmp|etc)\/[^\s'"]*/g, ' [ruta]')
    .replace(/\b[A-Za-z0-9_+\/=\-]{24,}\b/g, '[dato]')
    .replace(/\b\d{7,}\b/g, '#')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
const corto = (s, def) => { const t = String(s == null ? '' : s).replace(/[^\w.\-]/g, '_').slice(0, 40); return t || def; };
const dia = t => new Date(t).toISOString().slice(0, 10);

// Arma el incidente. El id depende de servicio, tipo, código y día: el mismo problema el mismo día es UN incidente.
function crearIncidente({ servicio, tipo, codigo, msg, version, ahora = Date.now() }) {
  const s = corto(servicio, 'desconocido'), t = corto(tipo, 'desconocido'), c = corto(codigo, '-');
  return {
    id: crypto.createHash('sha256').update([s, t, c, dia(ahora)].join('|')).digest('hex').slice(0, 24),
    v: corto(version, '?'), servicio: s, tipo: t, codigo: c, msg: sanitizar(msg), fecha: new Date(ahora).toISOString()
  };
}

// archivo: JSON local con { pend:[incidentes con 'n' intentos], env:[ids ya enviados] }. enviar(inc) -> 'ok' | 'reintentar' | 'descartar'.
function crearCola({ archivo, enviar, ahora = () => Date.now() }) {
  let ocupada = null;
  const leer = () => { try { const d = JSON.parse(fs.readFileSync(archivo, 'utf8')); return { pend: Array.isArray(d.pend) ? d.pend : [], env: Array.isArray(d.env) ? d.env : [] }; } catch (e) { return { pend: [], env: [] }; } };
  const escribir = d => { try { fs.mkdirSync(path.dirname(archivo), { recursive: true }); const t = archivo + '.tmp'; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, archivo); } catch (e) { /* sin disco: se pierde la cola, no se rompe nada */ } };
  const valido = i => !!i && ID_OK.test(i.id) && CORTO_OK.test(i.servicio) && CORTO_OK.test(i.tipo);

  function agregar(inc) {
    if (!valido(inc)) return false;
    const d = leer();
    if (d.env.includes(inc.id) || d.pend.some(p => p.id === inc.id)) return false;   // ya enviado o ya en cola
    d.pend.push({ ...inc, n: 0 }); d.pend = d.pend.slice(-MAX_COLA); escribir(d); return true;
  }
  // Manda de a uno, del más viejo al más nuevo; se frena al primer "reintentar" (si no hay conexión, no tiene sentido seguir).
  function vaciar() {
    if (ocupada) return ocupada;
    ocupada = (async () => {
      let enviados = 0;
      for (;;) {
        const d = leer(), inc = d.pend[0]; if (!inc) break;
        let r; try { r = await enviar({ id: inc.id, v: inc.v, servicio: inc.servicio, tipo: inc.tipo, codigo: inc.codigo, msg: inc.msg, fecha: inc.fecha }); } catch (e) { r = 'reintentar'; }
        const n = leer(); const i = n.pend.findIndex(p => p.id === inc.id);
        if (r === 'ok') { if (i >= 0) n.pend.splice(i, 1); n.env = [...n.env, inc.id].slice(-ENVIADOS_GUARDADOS); escribir(n); enviados++; continue; }
        if (r === 'descartar' || (i >= 0 && n.pend[i].n + 1 >= MAX_INTENTOS)) { if (i >= 0) n.pend.splice(i, 1); escribir(n); continue; }
        if (i >= 0) { n.pend[i].n++; escribir(n); }
        break;
      }
      return { enviados, pendientes: leer().pend.length };
    })().finally(() => { ocupada = null; });
    return ocupada;
  }
  return { agregar, vaciar, pendientes: () => leer().pend.length, lista: () => leer().pend.map(p => ({ ...p })) };
}

// Envío real al servidor del panel con el token del comercio: POST {url}/api/incidente. cred() -> { url, token } | null.
function enviadorHttp({ cred, http = (u, o) => fetch(u, o), espera = 10000 }) {
  return async inc => {
    const c = cred(); if (!c || !c.url || !c.token) return 'reintentar';   // sin panel configurado todavía: queda en la cola
    let r;
    try { r = await http(String(c.url).replace(/\/+$/, '') + '/api/incidente', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.token }, body: JSON.stringify(inc), signal: AbortSignal.timeout(espera) }); }
    catch (e) { return 'reintentar'; }
    if (r.status >= 200 && r.status < 300) return 'ok';
    if (r.status === 400 || r.status === 413 || r.status === 415) return 'descartar';   // el servidor lo rechazó por forma: reenviar no sirve
    return 'reintentar';   // 401 (clave de instalación revocada), 429, 5xx
  };
}

module.exports = { sanitizar, crearIncidente, crearCola, enviadorHttp, MAX_MSG, MAX_COLA };
