// ARCA por medio de pago (escritorio simulado, solo con ARCA simulado: nunca producción):
// al cobrar, al cierre (lote), a mano con vencimiento, lote sin duplicar con corte a la mitad, reintento tras error, permisos y pantalla Comprobantes.
const assert = require('assert'), { JSDOM, HTML, until, api } = require('./helpers.js');
(async () => {
  const log = []; let est, resp, n = 0, lento = 0;
  const fe = (id, k) => ({ estado: 'ok', amb: 'homologacion', tipo: 11, letra: 'C', ptoVta: 3, nro: k, fecha: '2026-11-21', cae: '7' + String(k).padStart(13, '0'), vto: '2026-12-01', receptor: { docTipo: 99, docNro: '0', condIva: 5 }, obs: [], iva: 0, neto: 100,
    emisor: { cuit: '20111111112', razon: 'Kiosco Ana', condIva: 'monotributo', domicilio: 'Calle 1', inicio: '01/01/2020' }, qr: 'https://www.afip.gob.ar/fe/qr/?p=eyJ2ZXIiOjF9' });
  est = { cfg: { ambiente: 'homologacion', modo: 'manual', alicuota: 21, cuit: '20111111112', razon: 'Kiosco Ana', condIva: 'monotributo', ptoVta: 3 }, configurado: true, tieneClave: true, tieneCert: true, certs: { homologacion: true, produccion: false }, vence: Date.now() + 300 * 864e5, listo: true, admin: true };
  resp = async id => ({ ok: true, fe: fe(id, ++n) });
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, beforeParse(w) {
    w.sp = { conexiones: { verificar: async () => ({ ok: true, tipo: 'ok', aviso: '' }), estado: async () => ({ mp: null, arca: null }), alCambiar: () => {} }, load: () => '', save: async () => ({ ok: true, rev: 1 }), version: () => 0, defaults: () => ({}), info: async () => ({ dir: 'x', last: null, warn: '' }), now: async () => ({}), choose: async () => ({}), restore: async () => true, print: async () => ({ ok: true }),
      auth: { estado: () => ({ habilitado: false }), call: async () => [], ir: async () => true, login: async () => ({}), logout: async () => ({}) }, seg: { estado: async () => ({ disponible: true, activo: false }) },
      arca: { estado: async () => JSON.parse(JSON.stringify(est)), config: async p => { Object.assign(est.cfg, p); return { ok: true }; }, csr: async () => ({ ok: true, csr: 'x' }), cert: async () => ({ ok: true }), probar: async () => ({ ok: true }),
        facturar: async (id, r) => { log.push(['facturar', id]); if (lento) await new Promise(x => setTimeout(x, lento)); return resp(id, r); }, qr: async () => '<svg></svg>', anular: async () => ({ ok: true, fe: fe(1, 1) }) } };
  } });
  const A = { ...api(dom.window), w: dom.window }, ev = A.w.eval.bind(A.w), $ = A.$, jv = x => JSON.parse(ev('JSON.stringify(' + x + ')'));
  ev('toast=m=>{window.__t=m}'); A.w.confirm = () => true;
  const hoy = ev('UT.hoy()'), ayer = ev('UT.add(UT.hoy(),-1)');
  const venta = (id, extra = {}) => ev(`db.sales.push(${JSON.stringify({ id, date: new Date().toISOString(), items: [{ id: 1, name: 'Yerba', qty: 1, price: 100 }], total: 100, pay: 'Efectivo', ...extra })});db.sid=Math.max(db.sid,${id + 1});save();draw()`);
  const cobrar = id => ev(`FA.alCobrar(db.sales.find(s=>s.id===${id}))`);
  const intentos = id => log.filter(l => l[1] === id).length, venta$ = id => jv(`db.sales.find(s=>s.id===${id})`);
  const pasos = ms => new Promise(r => setTimeout(r, ms));
  await until(() => ev('FA.e') && ev('FA.e.listo'));

  // ---- migración: sin config nueva se respeta el modo anterior ----
  est.cfg.modo = 'siempre'; await ev('FA.cargar()'); assert.strictEqual(jv("FA.cfgMedios()['Efectivo']").cuando, 'al_cobrar', 'siempre = al cobrar');
  est.cfg.modo = 'manual'; await ev('FA.cargar()'); assert.strictEqual(jv("FA.cfgMedios()['Efectivo']").cuando, 'manual', 'a pedido = a mano'); assert(!('nunca' in jv('FA.CUANDO')), 'no existe la opción nunca');

  // ---- pantalla de configuración: tabla por medio de pago, permisos e historial ----
  A.tab('g'); A.click('#gp [data-s=f]'); assert(await until(() => $('#fa_med .fm_c')), 'tabla'); const filas = [...A.d.querySelectorAll('#fa_med tbody tr')].map(r => r.cells[0].textContent);
  for (const m of ['Efectivo', 'Transferencia', 'Tarjeta de débito', 'Tarjeta de crédito', 'Cuenta corriente']) assert(filas.includes(m), 'fila ' + m);
  assert(/no depende del medio de pago/.test(A.txt('#fa_med')), 'explica que A/B/C no depende del medio');
  ev("AU.habilitado=true;AU.permisos={ventas:['ver','crear']}"); ev('FA.pintarMedios()'); assert($('#fa_med .fm_c').disabled && $('#fm_g').disabled, 'solo admin: deshabilitada');
  assert.strictEqual(jv("FA.guardarMedios({Efectivo:{cuando:'al_cierre'}})").ok, false, 'sin permiso no guarda'); assert.strictEqual(ev('db.cfg.arcaMedios'), undefined);
  ev("AU.permisos={configuracion:['ver','editar'],ventas:['ver','crear']};AU.usuario={user:'ana',nombre:'Ana'}"); ev('FA.pintarMedios()');
  const sel = m => [...A.d.querySelectorAll('#fa_med tbody tr')].find(r => r.cells[0].textContent === m);
  const poner = (m, c, p) => { const s = sel(m).querySelector('.fm_c'); s.value = c; s.dispatchEvent(new A.w.Event('change', { bubbles: true })); if (p != null) sel(m).querySelector('.fm_p').value = String(p); };
  poner('Efectivo', 'al_cierre'); poner('Tarjeta de débito', 'manual', 2); poner('Transferencia', 'al_cobrar'); poner('Tarjeta de crédito', 'manual', 0); poner('Cuenta corriente', 'al_cobrar');
  assert(sel('Efectivo').querySelector('.fm_p').disabled === true, 'el plazo solo se elige en "a mano"'); assert(!sel('Tarjeta de débito').querySelector('.fm_p').disabled);
  A.click('#fm_g'); const c = jv('db.cfg.arcaMedios.medios'); assert.deepStrictEqual([c['Efectivo'], c['Tarjeta de débito'], c['Transferencia']], [{ cuando: 'al_cierre', plazo: 0 }, { cuando: 'manual', plazo: 2 }, { cuando: 'al_cobrar', plazo: 0 }]);
  const aj = jv("db.ajustes.filter(a=>a.tipo==='arca.medios')"); assert(aj.some(a => a.user === 'Ana' && /Efectivo: .* → Al cierre del día/.test(a.txt) && a.date), 'queda quién, qué y cuándo'); assert(jv('AC.lista()').some(x => x.acc === 'Facturación por medio de pago' && x.user === 'Ana'), 'se ve en Actividad');
  assert.strictEqual(ev("FA.CUANDO['nunca']"), undefined); assert.strictEqual(jv("FA.guardarMedios({Efectivo:{cuando:'nunca'}})").ok, true); assert.strictEqual(jv('db.cfg.arcaMedios.medios.Efectivo.cuando'), 'al_cobrar', 'un valor inválido no deja medios sin facturar');
  ev("FA.guardarMedios(" + JSON.stringify(c) + ")"); ev('AU.habilitado=false');

  // ---- al cobrar: sale en el acto ----
  venta(701, { pay: 'Transferencia' }); cobrar(701); assert(await until(() => ev('!!db.sales.find(s=>s.id===701).fe&&!!db.sales.find(s=>s.id===701).fe.cae')), 'al cobrar: factura al instante'); assert.strictEqual(intentos(701), 1);
  // cliente marcado "facturarle siempre": al cobrar aunque el medio sea a mano
  ev("db.clients.push({id:90,name:'Ferretería',doc:'30500010912',iva:1,facturar:true})"); venta(702, { pay: 'Tarjeta de débito', cid: 90 }); cobrar(702); assert(await until(() => intentos(702) === 1), 'cliente marcado: al cobrar');

  // ---- al cierre: queda pendiente y el lote lo emite en orden ----
  [711, 712, 713].forEach(id => { venta(id, { pay: 'Efectivo' }); cobrar(id); });
  assert([711, 712, 713].every(id => venta$(id).fp && venta$(id).fp.cuando === 'al_cierre' && !venta$(id).fe), 'quedan pendientes de facturar, sin llamar a ARCA'); assert.strictEqual(intentos(711), 0);
  assert.strictEqual(ev('FA.marcarPendiente(db.sales.find(s=>s.id===711),"manual")'), false, 'marcar dos veces no hace nada');
  // corte a la mitad: la 1.ª sale, la 2.ª pierde la conexión, la 3.ª ni se intenta
  let k = 0; resp = async id => (++k === 2 ? { ok: false, pendiente: true, err: 'No hay conexión con ARCA' } : { ok: true, fe: fe(id, ++n) });
  let r = await ev(`FA.lote('${hoy}')`);
  assert.deepStrictEqual([r.ok, r.pendientes, r.cortado], [1, 1, true], 'lote cortado'); assert(venta$(711).fe.cae && venta$(712).fe.estado === 'pendiente' && !venta$(713).fe, '1 emitida, 1 pendiente, 1 sin intentar'); assert.strictEqual(intentos(713), 0, 'después del corte no se sigue');
  // retomar: sin duplicar
  resp = async id => ({ ok: true, fe: fe(id, ++n) }); r = await ev(`FA.lote('${hoy}')`); assert.deepStrictEqual([r.ok, r.error], [2, 0], 'retoma con las que faltaban');
  assert.deepStrictEqual([711, 712, 713].map(intentos), [1, 2, 1], 'la ya emitida no se pide de nuevo'); const antes = log.length; r = await ev(`FA.lote('${hoy}')`); assert.strictEqual(log.length, antes, 'un lote más no repite nada'); assert.strictEqual(r.ok, 0);
  const caes = jv("db.sales.filter(s=>s.fe&&s.fe.cae).map(s=>s.fe.cae)"); assert.strictEqual(new Set(caes).size, caes.length, 'ningún comprobante repetido');
  // el mismo comprobante no se emite dos veces ni en simultáneo (lote + botón a mano)
  venta(721, { pay: 'Efectivo' }); cobrar(721); lento = 120; const [x1, x2] = await Promise.all([ev('FA.emitir(721,FA.receptorDe(null),true)'), ev('FA.emitir(721,FA.receptorDe(null),true)')]); lento = 0; assert.strictEqual(intentos(721), 1, 'cerrojo por venta'); assert(!(x1 && x2), 'una de las dos se descarta');
  venta(722, { pay: 'Efectivo' }); cobrar(722); lento = 120; const p1 = ev(`FA.lote('${hoy}')`), p2 = ev(`FA.lote('${hoy}')`); const [l1, l2] = await Promise.all([p1, p2]); lento = 0; assert(l2.ocupado || l1.ocupado, 'dos lotes a la vez: uno espera'); assert.strictEqual(intentos(722), 1);

  // ---- error de negocio: no se reintenta solo; reintento seguro desde Comprobantes ----
  venta(731, { pay: 'Efectivo' }); cobrar(731); resp = async () => ({ ok: false, rechazo: true, err: 'ARCA rechazó: condición IVA del receptor' }); r = await ev(`FA.lote('${hoy}')`); assert.strictEqual(r.error, 1);
  assert.strictEqual(venta$(731).fe.estado, 'error'); await ev(`FA.lote('${hoy}')`); await ev('FA.retomar()'); assert.strictEqual(intentos(731), 1, 'un error de negocio no se reintenta solo');
  A.click('#masmenu button[data-t="cpb"]'); assert(await until(() => !$('#cpb').classList.contains('hide')), 'pantalla Comprobantes'); A.set('#fc_e', 'error');
  assert(/N\.º 000731/.test(A.txt('#fc_l')) && /condición IVA del receptor/.test(A.txt('#fc_l')) && !/N\.º 000711/.test(A.txt('#fc_l')), 'con error: muestra el motivo');
  resp = async id => ({ ok: true, fe: fe(id, ++n) }); A.click('#fc_l [data-fcr="731"]'); assert(await until(() => venta$(731).fe.cae), 'Reintentar'); assert.strictEqual(intentos(731), 2);
  A.set('#fc_e', 'emitida'); assert(/N\.º 000731/.test(A.txt('#fc_l')) && /CAE/.test(A.txt('#fc_l')), 'emitidos'); A.set('#fc_e', ''); A.set('#fc_m', 'Transferencia'); assert(/N\.º 000701/.test(A.txt('#fc_l')) && !/N\.º 000731/.test(A.txt('#fc_l')), 'filtro por medio'); A.set('#fc_m', '');
  A.set('#fc_d', hoy); A.set('#fc_h', ayer); assert(/No hay comprobantes/.test(A.txt('#fc_l')), 'filtro por fecha'); A.set('#fc_d', ''); A.set('#fc_h', '');

  // ---- a mano con recordatorio y vencimiento ----
  venta(741, { pay: 'Tarjeta de débito' }); cobrar(741); const fp = venta$(741).fp; assert.strictEqual(fp.cuando, 'manual'); assert.strictEqual(fp.limite, ev('FA.finDia(UT.hoy(),2)'), 'plazo de 2 días (sin pasar del fin de mes)');
  venta(742, { pay: 'Tarjeta de crédito' }); cobrar(742); assert.strictEqual(intentos(742), 0, 'a mano: no factura sola');
  assert(jv('FA.avisosLista()').some(a => /esperan su factura/.test(a.txt) && a.cls === 'low'), 'aviso en la campana'); ev('AV.draw()'); A.click('#avb'); assert(/esperan su factura/.test(A.txt('#avp')), 'se ve en la campana');
  venta(743, { pay: 'Tarjeta de crédito', date: new Date(Date.now() - 2 * 864e5).toISOString() }); cobrar(743); assert(ev('FA.vencida(db.sales.find(s=>s.id===743))'), 'vencida: el plazo era el mismo día');
  const av = jv('FA.avisosLista()'); assert(av.some(a => /pasó el plazo|pasaron el plazo/.test(a.txt) && a.cls === 'out'), 'aviso rojo por vencimiento');
  assert.strictEqual(ev("new Date(FA.finDia('2026-11-29',5)).getDate()"), 30, 'el plazo nunca pasa del último día del mes'); assert.strictEqual(ev("new Date(FA.finDia('2026-11-15',2)).getDate()"), 17);
  // no se puede no facturar: anular una venta pendiente la saca de la lista, y ninguna venta pendiente pierde su marca
  ev("db.sales.find(s=>s.id===743).void=true"); assert(!jv('FA.pendientes()').some(s => s.id === 743), 'anulada: ya no es pendiente');

  A.click('#avp [data-avir="cpb"]'); assert(await until(() => !$('#cpb').classList.contains('hide')), 'la campana lleva a Comprobantes');
  // ---- devolución de una venta ya facturada: queda marcada "requiere nota de crédito" ----
  ev("db.sales.find(s=>s.id===701).devs=[{id:1,date:new Date().toISOString(),monto:50,items:[],motivo:'x'}]"); assert(ev('FA.requiereNC(db.sales.find(s=>s.id===701))'), 'factura con devolución'); assert(jv('FA.avisosLista()').some(a => /nota de crédito/.test(a.txt)), 'aviso');
  A.click('#masmenu button[data-t="cpb"]'); A.set('#fc_e', 'nc'); assert(/N\.º 000701/.test(A.txt('#fc_l')) && /Requiere nota de crédito/.test(A.txt('#fc_l')), 'Comprobantes la marca'); A.set('#fc_e', '');  // ---- cierre de caja: enganche mínimo ----
  { const abrio = ev("CJ.abrir('0','Caja 1','').ok"); ev("window.__cc=0;window.__f0=FA.alCerrarCaja;FA.alCerrarCaja=()=>{window.__cc++}"); ev("CJ.cerrar('0')"); const veces = ev('window.__cc'); ev('FA.alCerrarCaja=window.__f0'); assert(abrio && veces === 1, 'cerrar la caja dispara FA.alCerrarCaja una sola vez'); } ev('db.sales.find(s=>s.id===743).void=false'); const antesC = log.length; venta(751, { pay: 'Efectivo' }); cobrar(751);
  await ev('FA.alCerrarCaja()'); assert.strictEqual(intentos(741), 0, 'el cierre de caja no factura lo que es a mano'); assert(intentos(751) === 1 && /Quedan \d+/.test(ev('window.__t')) && log.length > antesC, 'al cerrar la caja se factura el lote del día');
  assert.deepStrictEqual(A.errs, []); console.log('arca-medios: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
