// Verificación automática de las conexiones con Mercado Pago y ARCA. Corre en el proceso principal, en segundo plano.
// Cada resultado se clasifica en:
//   ok       todo bien.
//   usuario  la causa es del usuario (sin Internet, token vencido o revocado, certificado vencido o por vencer, punto de venta mal):
//            aviso claro en la campana con qué hacer. No se reporta.
//   sistema  falla del servicio o del programa (respuesta inesperada, error de nuestro código, ARCA o Mercado Pago caídos):
//            aviso suave al usuario ("lo estamos revisando") y se reporta el incidente (incidentes.js).
// No se emite ninguna factura ni se cobra nada: solo se consulta (Mercado Pago: /users/me; ARCA: FEDummy, certificado, ticket y punto de venta).
'use strict';

const DIAS_AVISO_CERT = 15;
const NOMBRES = { mp: 'Mercado Pago', arca: 'ARCA' };
const DONDE = { mp: 'Configuración > Cobros (Mercado Pago)', arca: 'Configuración > Facturación (ARCA)' };

const SIN_INTERNET = s => ({ clase: 'usuario', tipo: 'sin_internet', codigo: 'red', aviso: `No pudimos conectar con ${NOMBRES[s]}: parece que esta compu no tiene Internet. Cuando vuelva, se prueba de nuevo al abrir el programa o con «Probar conexión».`, accion: 'Revisá la conexión a Internet.' });
const SERVICIO_CAIDO = (s, codigo) => ({ clase: 'sistema', tipo: 'servicio_caido', codigo: codigo || 'caido', aviso: `${NOMBRES[s]} no está respondiendo como debería. Ya lo estamos revisando: no tenés que hacer nada, podés seguir usando el programa.`, accion: '' });
const INESPERADO = (s, tipo, codigo) => ({ clase: 'sistema', tipo: tipo || 'respuesta_inesperada', codigo: codigo || 'inesperada', aviso: `La conexión con ${NOMBRES[s]} dio una respuesta que no esperábamos. Ya lo estamos revisando: no tenés que hacer nada, podés seguir usando el programa.`, accion: '' });

// internet: true (hay Internet), false (no hay) o null (no se sabe). Sin conexión con el servicio: si hay Internet es problema del servicio; si no, del usuario.
const sinConexion = (s, internet) => internet === true ? SERVICIO_CAIDO(s, 'inaccesible') : SIN_INTERNET(s);

// raw = resultado de mp.probar(): { ok } | { ok:false, red, status, err } (más { error de programa } si se tiró una excepción).
function clasificarMp(raw, internet) {
  raw = raw || {};
  if (raw.ok) return { clase: 'ok', tipo: 'ok', codigo: 'ok', aviso: '', accion: '' };
  if (raw.tipo === 'error_programa') return INESPERADO('mp', 'error_programa', 'programa');
  if (raw.sinToken) return { clase: 'usuario', tipo: 'token_ilegible', codigo: 'sin_token', aviso: 'Mercado Pago no está conectado en esta compu o no se pudo leer el token guardado. Volvé a pegarlo en ' + DONDE.mp + '.', accion: 'Pegá el Access Token de nuevo y guardá.' };
  if (raw.red) return sinConexion('mp', internet);
  if (raw.status === 401 || raw.status === 403) return { clase: 'usuario', tipo: 'token_invalido', codigo: 'http' + raw.status, aviso: 'Mercado Pago no aceptó el token: puede estar vencido o revocado. Pegá uno nuevo en ' + DONDE.mp + '.', accion: 'Generá un Access Token nuevo en tu cuenta de Mercado Pago y guardalo en la configuración.' };
  if (raw.status === 429 || raw.status >= 500) return SERVICIO_CAIDO('mp', 'http' + raw.status);
  return INESPERADO('mp', 'respuesta_inesperada', raw.status ? 'http' + raw.status : 'sin_estado');
}

// raw = resultado de arca.verificar(): { ok, tipo, ... } (ver arca.js).
function clasificarArca(raw, internet) {
  raw = raw || {};
  const u = (tipo, aviso, accion) => ({ clase: 'usuario', tipo, codigo: tipo, aviso, accion });
  switch (raw.tipo) {
    case 'ok': return { clase: 'ok', tipo: 'ok', codigo: 'ok', aviso: '', accion: '' };
    case 'sin_conexion': return sinConexion('arca', internet);
    case 'clave_ilegible': return u('clave_ilegible', 'No se pudo leer la clave de ARCA guardada en esta compu (suele pasar si cambió el usuario de Windows). Volvé a generar el certificado en ' + DONDE.arca + '.', 'Generá un certificado nuevo y subilo a ARCA.');
    case 'cert_vencido': return u('cert_vencido', 'El certificado de ARCA está vencido: no se puede facturar. Generá uno nuevo en ' + DONDE.arca + '.', 'Generá un certificado nuevo y subilo a ARCA.');
    case 'cert_por_vencer': return u('cert_por_vencer', `El certificado de ARCA vence en ${raw.dias} ${raw.dias === 1 ? 'día' : 'días'}. Renovalo antes para no quedarte sin facturar (${DONDE.arca}).`, 'Generá un certificado nuevo antes de que venza.');
    case 'cert_no_asociado': return u('cert_no_asociado', 'El certificado no está asociado al servicio de factura electrónica de tu CUIT. Revisá el paso «Asociar el certificado» en ' + DONDE.arca + '.', 'Asociá el certificado al servicio WSFE en ARCA.');
    case 'pto_venta': return u('pto_venta', 'El punto de venta de ARCA no está bien configurado: ' + (raw.err || 'revisalo') + ' (' + DONDE.arca + ').', 'Revisá que el punto de venta sea de tipo «Factura electrónica - Web Services» y esté habilitado.');
    case 'servicio_caido': return SERVICIO_CAIDO('arca', 'caido');
    case 'error_programa': return INESPERADO('arca', 'error_programa', 'programa');
    default: return INESPERADO('arca', 'respuesta_inesperada', raw.tipo || 'sin_tipo');
  }
}
const clasificar = (servicio, raw, internet) => (servicio === 'mp' ? clasificarMp : clasificarArca)(raw, internet);

// mp / arca(): los módulos del proceso principal · internet(): async -> true|false|null · incidentes: { registrar({servicio,tipo,codigo,msg}) } · alCambiar(estado): aviso a la ventana.
function crear({ mp, arca, internet = async () => null, incidentes = null, ahora = () => Date.now(), alCambiar = () => {} }) {
  const est = { mp: null, arca: null };
  const publico = () => ({ mp: est.mp, arca: est.arca });

  async function verificar(servicio) {
    if (servicio !== 'mp' && servicio !== 'arca') return { ok: false, err: 'Servicio desconocido' };
    let raw;
    try { raw = servicio === 'mp' ? await mp.probar() : await arca().verificar(); }
    catch (e) { raw = { ok: false, tipo: 'error_programa', err: String((e && e.message) || e) }; }
    raw = raw || { ok: false, tipo: 'error_programa', err: 'Sin respuesta' };
    const { j: _respuesta, ...limpio } = raw;   // la respuesta cruda del servicio no sale de este módulo
    if (raw.omitido) { est[servicio] = null; alCambiar(publico()); return { ...limpio, servicio, omitido: true }; }
    const net = raw.red || raw.tipo === 'sin_conexion' ? await Promise.resolve().then(internet).catch(() => null) : null;
    const c = clasificar(servicio, raw, net);
    est[servicio] = { clase: c.clase, tipo: c.tipo, aviso: c.aviso, accion: c.accion, ts: ahora() };
    if (c.clase === 'sistema' && incidentes) { try { await incidentes.registrar({ servicio, tipo: c.tipo, codigo: c.codigo, msg: raw.err || '' }); } catch (e) { /* reportar nunca rompe nada */ } }
    alCambiar(publico());
    return { ...limpio, servicio, clase: c.clase, tipo: c.tipo, aviso: c.aviso, accion: c.accion };
  }
  // Solo los servicios que el usuario ya conectó. Se llama en segundo plano al abrir el programa: nunca hay que esperarlo.
  async function verificarTodo() {
    const hechos = [];
    let mpListo = false; try { mpListo = !!(mp && mp.estado().configurado); } catch (e) {}
    if (mpListo) hechos.push(verificar('mp'));
    hechos.push(verificar('arca'));   // arca().verificar() devuelve {omitido} si no está conectado
    await Promise.allSettled(hechos);
    if (incidentes && incidentes.reintentar) { try { await incidentes.reintentar(); } catch (e) {} }
    return publico();
  }
  return { verificar, verificarTodo, estado: publico, clasificar };
}
module.exports = { crear, clasificar, clasificarMp, clasificarArca, DIAS_AVISO_CERT };
