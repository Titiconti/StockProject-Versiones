// Verificación automática de Mercado Pago y ARCA + incidentes. Todo simulado: nunca se llama a Mercado Pago ni a ARCA reales, ni a ningún servidor de verdad (el servidor es local, en 127.0.0.1).
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), forge = require('node-forge');
const crearArca = require('../arca'), CX = require('../conexiones'), INC = require('../incidentes'), servidor = require('../nube/servidor');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-cx-'));
const KEY = crypto.randomBytes(32);
const proteger = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv), ct = Buffer.concat([c.update(t, 'utf8'), c.final()]); return 'T:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); };
const desproteger = t => { const b = Buffer.from(String(t).slice(2), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---- ARCA simulada (solo lo que usa la verificación: login, FEDummy, puntos de venta) ----
const sim = { red: false, dummy: 'OK', dummyRaw: null, status: 200, faultLogin: null, ptos: [3], logins: 0, pedidos: [] };
async function post(url, { soapAction, body }) {
  sim.pedidos.push(soapAction || 'login');
  if (sim.red) throw new TypeError('fetch failed');
  if (/LoginCms/.test(url)) {
    if (sim.faultLogin) return { status: 500, text: '<soapenv:Fault><faultstring>' + sim.faultLogin + '</faultstring></soapenv:Fault>' };
    sim.logins++;
    const ta = '<loginTicketResponse><header/><credentials><token>TOKEN' + sim.logins + '</token><sign>SIGN</sign></credentials></loginTicketResponse>';
    return { status: 200, text: '<soapenv:Envelope><soapenv:Body><loginCmsResponse><loginCmsReturn>' + esc(ta) + '</loginCmsReturn></loginCmsResponse></soapenv:Body></soapenv:Envelope>' };
  }
  const op = soapAction.split('/').pop(), R = x => ({ status: sim.status, text: '<soap:Envelope><soap:Body>' + x + '</soap:Body></soap:Envelope>' });
  if (op === 'FEDummy') return sim.dummyRaw != null ? { status: sim.status, text: sim.dummyRaw } : R(`<FEDummyResponse><FEDummyResult><AppServer>${sim.dummy}</AppServer><DbServer>${sim.dummy}</DbServer><AuthServer>${sim.dummy}</AuthServer></FEDummyResult></FEDummyResponse>`);
  if (op === 'FEParamGetPtosVenta') return R('<FEParamGetPtosVentaResponse><FEParamGetPtosVentaResult><ResultGet>' + sim.ptos.map(n => `<PtoVenta><Nro>${n}</Nro><EmisionTipo>RECE</EmisionTipo><Bloqueado>N</Bloqueado><FchBaja>NULL</FchBaja></PtoVenta>`).join('') + '</ResultGet></FEParamGetPtosVentaResult></FEParamGetPtosVentaResponse>');
  throw new Error('operación que la verificación no debe usar: ' + op);   // jamás emite ni consulta comprobantes
}
function certDesdeCsr(csrPem, dias) {
  const csr = forge.pki.certificationRequestFromPem(csrPem), ca = forge.pki.rsa.generateKeyPair(1024), c = forge.pki.createCertificate();
  c.publicKey = csr.publicKey; c.serialNumber = '01'; c.validity.notBefore = new Date(Date.now() - 864e5); c.validity.notAfter = new Date(Date.now() + dias * 864e5);
  c.setSubject([{ name: 'commonName', value: 'stockproject' }, { name: 'serialNumber', value: 'CUIT 20111111112' }]); c.setIssuer([{ name: 'commonName', value: 'AC de prueba' }]); c.sign(ca.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(c);
}

(async () => {
  // =============== sanitización ===============
  const SECRETOS = ['APP_USR-1234567890123456-112233-abcdef0123456789abcdef0123456789-123456789', 'spn_' + 'a1'.repeat(24), 'Bearer abc.def-ghi_jkl123456', '20-11111111-2', '20111111112', 'dueño@gmail.com', '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA\n-----END CERTIFICATE-----', 'C:\\Users\\Ana\\AppData\\Roaming\\StockProject\\arca.json', 'TG-bot-123456:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo='];
  for (const s of SECRETOS) {
    const r = INC.sanitizar('error con ' + s + ' al conectar');
    assert(!r.includes(s.slice(0, 14)) && !/\d{8,}/.test(r) && !/BEGIN|@gmail|Ana/.test(r), 'no queda rastro de: ' + s.slice(0, 20) + ' -> ' + r);
    assert(/^error con .* al conectar$/.test(r), 'el resto del texto queda: ' + r);
  }
  assert(INC.sanitizar('x'.repeat(500)).length <= 200 && INC.sanitizar(null) === '' && INC.sanitizar('ARCA respondió 500: el servicio no está disponible') === 'ARCA respondió 500: el servicio no está disponible', 'texto técnico normal queda igual');

  // =============== clasificación ===============
  const mp = (raw, net) => CX.clasificarMp(raw, net);
  assert.strictEqual(mp({ ok: true }).clase, 'ok');
  assert.deepStrictEqual([mp({ ok: false, red: true }, false).clase, mp({ ok: false, red: true }, false).tipo], ['usuario', 'sin_internet']);
  assert.deepStrictEqual([mp({ ok: false, red: true }, null).clase, mp({ ok: false, red: true }, null).tipo], ['usuario', 'sin_internet'], 'sin saber: se asume del usuario');
  assert.deepStrictEqual([mp({ ok: false, red: true }, true).clase, mp({ ok: false, red: true }, true).tipo], ['sistema', 'servicio_caido'], 'hay Internet pero no llega a Mercado Pago');
  for (const st of [401, 403]) assert.deepStrictEqual([mp({ ok: false, status: st }).clase, mp({ ok: false, status: st }).tipo], ['usuario', 'token_invalido']);
  for (const st of [500, 502, 503, 429]) assert.deepStrictEqual([mp({ ok: false, status: st }).clase, mp({ ok: false, status: st }).tipo], ['sistema', 'servicio_caido']);
  for (const st of [400, 404, 418]) assert.deepStrictEqual([mp({ ok: false, status: st }).clase, mp({ ok: false, status: st }).tipo], ['sistema', 'respuesta_inesperada']);
  assert.strictEqual(mp({ ok: false, tipo: 'error_programa' }).tipo, 'error_programa');
  assert.deepStrictEqual([mp({ ok: false, sinToken: true }).clase, mp({ ok: false, sinToken: true }).tipo], ['usuario', 'token_ilegible'], 'sin token o token que Windows no puede leer: es del usuario');
  const ar = (tipo, extra, net) => CX.clasificarArca({ ok: tipo === 'ok', tipo, ...extra }, net);
  assert.strictEqual(ar('ok').clase, 'ok');
  for (const t of ['cert_vencido', 'cert_no_asociado', 'pto_venta', 'clave_ilegible']) assert.strictEqual(ar(t).clase, 'usuario', t);
  assert(/vence en 7 días/.test(ar('cert_por_vencer', { dias: 7 }).aviso) && ar('cert_por_vencer', { dias: 7 }).clase === 'usuario');
  assert.strictEqual(ar('sin_conexion', {}, false).tipo, 'sin_internet'); assert.strictEqual(ar('sin_conexion', {}, true).clase, 'sistema');
  for (const t of ['servicio_caido', 'respuesta_inesperada', 'error_programa', 'algo_raro']) assert.strictEqual(ar(t).clase, 'sistema', t);
  assert(/lo estamos revisando|Ya lo estamos revisando/.test(ar('servicio_caido').aviso) && ar('servicio_caido').accion === '', 'aviso suave, sin tareas para el usuario');
  assert(!/estamos revisando/.test(ar('cert_vencido').aviso) && /Configuración/.test(ar('cert_vencido').aviso), 'las del usuario dicen qué hacer');

  // =============== ARCA: verificar() sin emitir nada ===============
  const hoy = Date.now();
  let desfase = 0; const nuevaArca = (dias, ahora = () => Date.now() + desfase) => {
    const archivo = path.join(tmp, 'ar-' + crypto.randomBytes(4).toString('hex') + '.json'), A = crearArca({ archivo, proteger, desproteger, post, ahora });
    assert(A.guardarConfig({ cuit: '20111111112', razon: 'Kiosco Ana', condIva: 'monotributo', ptoVta: 3 }).ok);
    const csr = A.generarCsr(); assert(csr.ok); assert(A.cargarCertificado(certDesdeCsr(csr.csr, dias)).ok); return A;
  };
  Object.assign(sim, { red: false, dummy: 'OK', dummyRaw: null, status: 200, faultLogin: null, ptos: [3], pedidos: [] });
  const sinConfig = crearArca({ archivo: path.join(tmp, 'vacio.json'), proteger, desproteger, post });
  assert.strictEqual((await sinConfig.verificar()).omitido, true, 'ARCA sin conectar: no se verifica nada');
  assert.strictEqual(sim.pedidos.length, 0);
  let A = nuevaArca(300), r = await A.verificar();
  assert(r.ok && r.tipo === 'ok' && r.dias >= 299, JSON.stringify(r));
  assert(sim.pedidos.every(p => /FEDummy|FEParamGetPtosVenta|login/.test(p)), 'solo FEDummy, login y puntos de venta: ' + sim.pedidos); assert(!sim.pedidos.some(p => /FECAESolicitar|FECompConsultar|UltimoAutorizado/.test(p)));
  sim.pedidos = []; r = await A.verificar(); assert(r.ok); assert.strictEqual(sim.logins, 1, 'el ticket de acceso vigente se reutiliza');
  r = await nuevaArca(10).verificar(); assert(r.ok && r.tipo === 'cert_por_vencer' && r.dias <= 10 && r.dias >= 9, 'avisa cuando vence en 15 días o menos: ' + JSON.stringify(r));
  r = await nuevaArca(17).verificar(); assert.strictEqual(r.tipo, 'ok', 'a los 17 días todavía no avisa');
  r = await nuevaArca(15).verificar(); assert.strictEqual(r.tipo, 'cert_por_vencer', 'a los 15 ya avisa');
  A = nuevaArca(5); desfase = 10 * 864e5; r = await A.verificar(); desfase = 0; assert(!r.ok && r.tipo === 'cert_vencido', 'certificado vencido (sin llamar a ARCA)');
  Object.assign(sim, { dummy: 'NO' }); r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'servicio_caido' && /sin responder/.test(r.err), JSON.stringify(r)); sim.dummy = 'OK';
  sim.red = true; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'sin_conexion', JSON.stringify(r)); sim.red = false;
  sim.status = 503; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'servicio_caido' && r.http === 503, JSON.stringify(r)); sim.status = 200;
  sim.dummyRaw = '<html>mantenimiento</html>'; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'respuesta_inesperada', JSON.stringify(r)); sim.dummyRaw = null;
  sim.faultLogin = 'El CEE no esta autorizado a acceder al servicio'; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'cert_no_asociado', JSON.stringify(r));
  sim.faultLogin = 'certificado expirado'; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'cert_vencido', JSON.stringify(r));
  sim.faultLogin = 'Error interno raro 8841'; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'respuesta_inesperada', JSON.stringify(r)); sim.faultLogin = null;
  sim.ptos = [9]; r = await nuevaArca(300).verificar(); assert(!r.ok && r.tipo === 'pto_venta' && /no existe/.test(r.err), JSON.stringify(r)); sim.ptos = [3];
  let rompe = false; const archivoR = path.join(tmp, 'rota.json'), rota = crearArca({ archivo: archivoR, proteger, desproteger: t => { if (rompe) throw new TypeError('desproteger is not a function'); return desproteger(t); }, post });
  assert(rota.guardarConfig({ cuit: '20111111112', razon: 'K', condIva: 'monotributo', ptoVta: 3 }).ok); assert(rota.cargarCertificado(certDesdeCsr(rota.generarCsr().csr, 300)).ok);
  rompe = true; r = await rota.verificar(); assert(!r.ok && r.tipo === 'error_programa' && /desproteger/.test(r.err), 'un error de nuestro código se distingue: ' + JSON.stringify(r));
  const ilegible = crearArca({ archivo: archivoR, proteger, desproteger: () => { throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.'); }, post }); r = await ilegible.verificar(); assert(!r.ok && r.tipo === 'clave_ilegible', 'Windows no puede abrir la clave: es del equipo del usuario, no se reporta: ' + JSON.stringify(r));
  // =============== controlador: clasifica, avisa y reporta solo lo que corresponde ===============
  const reportes = [], cambios = [];
  const incid = { registrar: async d => { reportes.push(d); }, reintentar: async () => { reportes.push('reintento'); } };
  let probarMp = async () => ({ ok: true, cuenta: 'tienda' }), arcaRes = { omitido: true, tipo: 'no_configurado' }, internet = null, mpConfig = true;
  const ctl = CX.crear({ mp: { probar: () => probarMp(), estado: () => ({ configurado: mpConfig }) }, arca: () => ({ verificar: async () => arcaRes }), internet: async () => internet, incidentes: incid, alCambiar: e => cambios.push(e) });
  let v = await ctl.verificar('mp'); assert(v.ok && v.clase === 'ok' && reportes.length === 0);
  probarMp = async () => ({ ok: false, status: 401, err: 'Mercado Pago no aceptó el token', j: { secreto: 'APP_USR-123' } }); v = await ctl.verificar('mp');
  assert(v.clase === 'usuario' && v.tipo === 'token_invalido' && !('j' in v) && reportes.length === 0, 'el problema del usuario NO se reporta');
  probarMp = async () => ({ ok: false, red: true, err: 'No hay conexión' }); internet = false; v = await ctl.verificar('mp'); assert(v.tipo === 'sin_internet' && reportes.length === 0);
  internet = true; v = await ctl.verificar('mp'); assert(v.clase === 'sistema' && reportes.length === 1 && reportes[0].servicio === 'mp' && reportes[0].tipo === 'servicio_caido', 'hay Internet pero no llega a MP: se reporta');
  probarMp = async () => ({ ok: false, status: 502, err: 'Bad gateway con token APP_USR-1234567890123456-112233-abcdef0123456789abcdef0123456789-1' }); v = await ctl.verificar('mp'); assert(v.clase === 'sistema' && reportes.length === 2);
  probarMp = async () => { throw new Error('boom en nuestro código'); }; v = await ctl.verificar('mp'); assert(v.clase === 'sistema' && v.tipo === 'error_programa' && reportes.length === 3 && /boom/.test(reportes[2].msg));
  assert(ctl.estado().mp.clase === 'sistema' && cambios.length >= 5, 'la ventana se entera de cada cambio');
  arcaRes = { ok: false, tipo: 'cert_por_vencer', dias: 3 }; arcaRes.ok = true; v = await ctl.verificar('arca'); assert(v.clase === 'usuario' && v.tipo === 'cert_por_vencer' && reportes.length === 3);
  arcaRes = { omitido: true }; v = await ctl.verificar('arca'); assert(v.omitido && ctl.estado().arca === null);
  assert.strictEqual((await ctl.verificar('otro')).ok, false);
  // al abrir: solo lo que el usuario ya conectó
  let llamadas = []; probarMp = async () => { llamadas.push('mp'); return { ok: true }; }; arcaRes = { ok: true, tipo: 'ok' };
  mpConfig = false; reportes.length = 0; await ctl.verificarTodo(); assert.deepStrictEqual(llamadas, [], 'sin Mercado Pago conectado no se prueba');
  mpConfig = true; await ctl.verificarTodo(); assert.deepStrictEqual(llamadas, ['mp']); assert(reportes.includes('reintento'), 'al abrir también se reintentan los avisos pendientes');
  // el arranque no espera: aunque la verificación se cuelgue, llamarla devuelve enseguida y main la dispara en segundo plano
  probarMp = () => new Promise(() => {}); const t0 = Date.now(), colgada = ctl.verificarTodo(); assert(colgada instanceof Promise && Date.now() - t0 < 50, 'verificarTodo no bloquea al llamador');
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert(/setTimeout\(\(\) => \{ conexiones\.verificarTodo\(\)\.catch/.test(main) && !/await conexiones\.verificarTodo/.test(main), 'main.js la dispara con setTimeout, sin await');
  assert(/permite\('usuarios', 'editar'\) \? conexiones\.verificar/.test(main), 'probar a mano: solo administrador');

  // =============== cola local: sin Internet, sin duplicar ===============
  const archivoCola = path.join(tmp, 'cola.json'); let modo = 'reintentar'; const enviados = [];
  const cola = INC.crearCola({ archivo: archivoCola, enviar: async inc => { if (modo === 'ok') enviados.push(inc.id); return modo; } });
  const inc1 = INC.crearIncidente({ servicio: 'arca', tipo: 'servicio_caido', codigo: 'caido', msg: 'ARCA 503 con CUIT 20111111112 y token APP_USR-1234567890123456-1', version: '5.8.0', ahora: Date.UTC(2026, 10, 28, 12) });
  assert(!/20111111112|APP_USR/.test(JSON.stringify(inc1)), 'el incidente nace sanitizado');
  assert.strictEqual(inc1.id, INC.crearIncidente({ servicio: 'arca', tipo: 'servicio_caido', codigo: 'caido', msg: 'otro texto', version: '5.8.1', ahora: Date.UTC(2026, 10, 28, 23) }).id, 'mismo problema el mismo día: mismo id');
  assert.notStrictEqual(inc1.id, INC.crearIncidente({ servicio: 'arca', tipo: 'servicio_caido', codigo: 'caido', ahora: Date.UTC(2026, 10, 29, 1) }).id, 'otro día: otro id');
  assert(cola.agregar(inc1) && !cola.agregar(inc1), 'no se encola dos veces'); assert(!cola.agregar({ id: 'x', servicio: 'a', tipo: 'b' }), 'un registro mal formado no entra');
  let s = await cola.vaciar(); assert.deepStrictEqual([s.enviados, s.pendientes], [0, 1], 'sin Internet queda en la cola'); assert.strictEqual(JSON.parse(fs.readFileSync(archivoCola, 'utf8')).pend.length, 1, 'y en disco (sobrevive al cierre del programa)');
  modo = 'ok'; s = await cola.vaciar(); assert.deepStrictEqual([s.enviados, s.pendientes], [1, 0]); assert.deepStrictEqual(enviados, [inc1.id]);
  assert(!cola.agregar(inc1), 'ya enviado: no se vuelve a encolar'); await cola.vaciar(); assert.strictEqual(enviados.length, 1, 'no se envía dos veces');
  const inc2 = INC.crearIncidente({ servicio: 'mp', tipo: 'respuesta_inesperada', codigo: 'http404', ahora: hoy }); cola.agregar(inc2); modo = 'descartar'; s = await cola.vaciar(); assert.strictEqual(s.pendientes, 0, 'si el servidor lo rechaza por forma, no se reintenta para siempre');
  modo = 'reintentar'; for (let i = 0; i < 60; i++) cola.agregar(INC.crearIncidente({ servicio: 'mp', tipo: 't' + i, codigo: 'c', ahora: hoy })); assert(cola.pendientes() <= INC.MAX_COLA, 'la cola tiene tope');
  const enviadorSinPanel = INC.enviadorHttp({ cred: () => null }); assert.strictEqual(await enviadorSinPanel(inc1), 'reintentar', 'sin panel configurado queda en cola');

  // =============== servidor real (local, 127.0.0.1, almacén en carpeta temporal) ===============
  const ADMIN = 'x'.repeat(40), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-cx-srv-')), S = servidor.crear({ dataDir: dir, dominioBase: 'nube.prueba', adminToken: ADMIN }), puerto = await S.listen(0, '127.0.0.1'), B = 'http://127.0.0.1:' + puerto;
  const J = async (u, o = {}) => { const rr = await fetch(B + u, o); let j = null, t = ''; try { t = await rr.text(); j = JSON.parse(t); } catch (e) {} return { s: rr.status, j, t }; };
  const alta = async (nombre, sub) => (await J('/admin/comercios', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, sub }) })).j;
  const ana = await alta('Kiosco Ana', 'ana'), beto = await alta('Almacén Beto', 'beto'); assert(ana.token && beto.token);
  const enviar = (tok, cuerpo, extra = {}) => J('/api/incidente', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', ...extra }, body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) });
  const valido = (o = {}) => ({ id: crypto.randomBytes(12).toString('hex'), v: '5.8.0', servicio: 'arca', tipo: 'servicio_caido', codigo: 'caido', msg: 'ARCA no respondió', fecha: new Date().toISOString(), ...o });
  const i1 = valido(); let rs = await enviar(ana.token, i1); assert.strictEqual(rs.s, 200); assert(rs.j.ok && !rs.j.repetido);
  rs = await enviar(ana.token, i1); assert(rs.s === 200 && rs.j.repetido, 'el mismo id no se duplica');
  assert.strictEqual((await enviar(beto.token, i1)).j.repetido, undefined, 'otro comercio con el mismo id es otro incidente');
  assert.strictEqual((await enviar('spn_' + '0'.repeat(48), valido())).s, 401, 'sin token válido, no'); assert.strictEqual((await J('/api/incidente', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).s, 401);
  assert.strictEqual((await J('/api/incidente', { headers: { Authorization: 'Bearer ' + ana.token } })).s, 405, 'solo POST');
  assert.strictEqual((await enviar(ana.token, valido({ id: 'corto' }))).s, 400); assert.strictEqual((await enviar(ana.token, valido({ servicio: 'a b;c' }))).s, 400); assert.strictEqual((await enviar(ana.token, '{no json')).s, 400);
  assert.strictEqual((await enviar(ana.token, valido({ msg: 'x'.repeat(9000) }))).s, 413, 'tamaño chico');
  assert.strictEqual((await enviar(ana.token, valido(), { 'Content-Type': 'text/plain' })).s, 415);
  // aunque una versión vieja mande datos sensibles, el servidor no los guarda
  const sucio = valido({ msg: 'falló con ' + SECRETOS.join(' y '), extra: ana.token, clientes: [{ nombre: 'Luis', tel: '1155555555' }], token: ana.token }); assert.strictEqual((await enviar(ana.token, sucio)).s, 200);
  const lista = await J('/api/incidentes?limite=100', { headers: { Authorization: 'Bearer ' + ADMIN } }); assert.strictEqual(lista.s, 200); assert(lista.j.length === 3, 'dos de Ana + uno de Beto: ' + lista.j.length);
  assert(!lista.t.includes(ana.token) && !lista.t.includes(beto.token) && !lista.t.includes('Luis') && !lista.t.includes('1155555555') && !/APP_USR|20111111112|-----BEGIN|gmail|AppData/.test(lista.t), 'el listado no tiene secretos: ' + lista.t.slice(0, 400));
  assert(lista.j[0].nombre === 'Kiosco Ana' && lista.j[0].servicio && lista.j[0].tipo && lista.j[0].v && lista.j[0].fecha && lista.j[0].recibido && lista.j[0].comercio, 'trae comercio, versión, servicio, tipo y fecha'); assert(lista.j.every(x => !('extra' in x) && !('token' in x) && !('clientes' in x)));
  assert.strictEqual((await J('/api/incidentes')).s, 401, 'el listado pide ADMIN_TOKEN'); assert.strictEqual((await J('/api/incidentes', { headers: { Authorization: 'Bearer ' + ana.token } })).s, 401, 'ni con el token de un comercio');
  assert.strictEqual((await J('/api/incidentes', { headers: { Authorization: 'Bearer ' + ADMIN, 'X-Comercio': 'ana' } })).s, 404, 'nunca desde el subdominio de un comercio');
  assert.strictEqual((await J('/api/incidentes', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: '{}' })).s, 405);
  // límite por hora
  let ultimo = 0; for (let i = 0; i < 40; i++) ultimo = (await enviar(beto.token, valido())).s; assert.strictEqual(ultimo, 429, 'limitado por tasa');
  // de punta a punta: el enviador real del programa contra el servidor local, sin Internet primero y con el servidor después
  const credPanel = { url: B, token: ana.token }; let hayServidor = false; const real = INC.enviadorHttp({ cred: () => credPanel, http: (u, o) => hayServidor ? fetch(u, o) : Promise.reject(new TypeError('fetch failed')) });
  const cola2 = INC.crearCola({ archivo: path.join(tmp, 'cola2.json'), enviar: real }), inc3 = INC.crearIncidente({ servicio: 'mp', tipo: 'servicio_caido', codigo: 'http503', msg: 'MP 503', version: '5.8.0' }); cola2.agregar(inc3);
  assert.strictEqual((await cola2.vaciar()).pendientes, 1, 'sin conexión queda en cola'); hayServidor = true; assert.strictEqual((await cola2.vaciar()).pendientes, 0, 'vuelve Internet: se manda');
  const dupl = await J('/api/incidentes?limite=200', { headers: { Authorization: 'Bearer ' + ADMIN } }); assert.strictEqual(dupl.j.filter(x => x.id === inc3.id).length, 1);
  await real(inc3); assert.strictEqual((await J('/api/incidentes?limite=200', { headers: { Authorization: 'Bearer ' + ADMIN } })).j.filter(x => x.id === inc3.id).length, 1, 'reenviar el mismo incidente no lo duplica');
  assert.strictEqual(await INC.enviadorHttp({ cred: () => ({ url: B, token: 'spn_' + '9'.repeat(48) }) })(valido()), 'reintentar', 'token revocado: queda en cola (no se pierde)');
  await S.close(); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('OK conexiones'); process.exit(0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
