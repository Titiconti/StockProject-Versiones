// Seguimiento de caja: resultado del cierre para quien lo hizo, observaciones al jefe, traspaso en el panel y devoluciones en efectivo.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { web } = require('./helpers'), validar = require('../validar'), autorizar = require('../permisos-datos'), nube = require('../nube');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web(), ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')')), nb = s => s.replace(/[\s ]+/g, ' ');
  // Reloj fijo a las 23:30 locales (en UTC ya es el día siguiente): la prueba no depende de la hora en que se corre.
  const FIJO = (() => { const d = new Date(); d.setHours(23, 30, 0, 0); return d.getTime(); })();
  const congelar = G => { const R = G.Date; class F extends R { constructor(...a) { if (a.length) super(...a); else super(FIJO); } static now() { return FIJO; } } G.Date = F; };
  congelar(global); congelar(w);
  const EMP = (id = 2, nombre = 'Eli', extra = '') => `AU.habilitado=true;AU.usuario={id:${id},nombre:'${nombre}'};AU.permisos={ventas:['ver','crear'],caja:['crear'],devoluciones:['crear'],reporte:['ver']${extra}}`;
  const DUE = "AU.habilitado=true;AU.usuario={id:1,nombre:'Dueña'};AU.permisos={ventas:['ver','crear','eliminar'],caja:['ver','crear','editar'],devoluciones:['crear'],reporte:['ver'],anulacion:['crear','editar']}";
  ev(`db.prods.length=0;db.sales.length=0;db.cajas=[];draw()`);
  const nuevoKg = (nombre, precio, stock) => { tab('p'); click('#fx'); set('#fn', nombre); set('#fp', String(precio)); $('#px_u').value = 'kg'; $('#px_u').dispatchEvent(new w.Event('change', { bubbles: true })); set('#fs', stock); click('#fg'); };
  nuevoKg('Queso', 12000, '5');
  ev(`const pan={id:db.nid++,name:'Pan',code:'',price:1000,cost:0,min:0,lots:[]};db.prods.push(pan);addLot(pan,'L1',2,'');addLot(pan,'L2',20,'');draw()`);
  const P = n => db().prods.find(p => p.name === n), stock = n => P(n).lots.reduce((a, l) => a + l.qty, 0);
  ev(`db.prods.push({id:db.nid++,name:'Combo',code:'',price:2500,cost:0,min:0,tipo:'promo',cat:'Promos',comp:[{id:${P('Pan').id},q:2},{id:${P('Queso').id},q:100}],lots:[]});draw()`);
  const vender = (carro, pay = 'Efectivo') => { ev(`cart=${JSON.stringify(carro)}`); w.__sinAutoRec = false; ev(`$('#pay').value=${JSON.stringify(pay)}`); click('#cobrar'); return db().sales.at(-1); };

  // ================= 1) resultado del cierre: solo DESPUÉS de guardarlo, solo a quien lo hizo =================
  ev(EMP(2, 'Eli')); assert(ev("CJ.abrir('1000','Caja 1','').ok"));
  vender({ [P('Pan').id]: 3 });
  ev('draw()'); tab('v'); let abierta = nb(txt('#cjbar')); ev('CJ.formResumen()'); abierta += nb(txt('#cjov')); click('[data-cjx]'); ev('CJ.formCerrar()'); set('#cj_ct', '3500'); abierta += nb(txt('#cjov'));
  assert(!/faltante|sobrante|cerró bien|cerró con/i.test(abierta), 'en una caja abierta, o mientras cuenta, no ve ningún resultado: ' + abierta);
  click('#cj_cok'); const t1 = nb($('#toast').textContent);   // esperado 4000 (1000 + 3 x 1000), contó 3500: faltante de 500
  assert(/Cierre registrado · Tu caja cerró con un faltante de \$ 500,00/.test(t1) && !t1.includes('4.000'), t1);
  assert.strictEqual(db().cajas[0].contado, 3500); assert.strictEqual(db().cajas[0].dif, -500);
  ev("$('#masmenu button[data-t=\"k\"]').click()"); let h = nb(txt('#kh_l')); assert(/Tu caja cerró con un faltante de \$ 500,00/.test(h) && !h.includes('4.000'), 'su historial: ' + h);
  assert(ev("CJ.abrir('0','Caja 1','').ok")); vender({ [P('Pan').id]: 1 }); assert(ev("CJ.cerrar('1000').ok")); ev('CJ.drawHist()'); assert(/Tu caja cerró bien/.test(nb(txt('#kh_l'))), 'equilibrada: cerró bien');
  assert(ev("CJ.abrir('0','Caja 1','').ok")); vender({ [P('Pan').id]: 1 }); assert(ev("CJ.cerrar('1500').ok")); ev('CJ.drawHist()'); assert(/sobrante de \$ 500,00/.test(nb(txt('#kh_l'))));
  ev(EMP(3, 'Beto')); ev('CJ.drawHist()'); assert(!/Tu caja cerró/.test(nb(txt('#kh_l'))), 'otro empleado no ve el resultado de los cierres de Eli');
  assert(ev("AV.lista().every(a=>!/faltante|sobrante/i.test(a.txt))") && !/faltante|sobrante/i.test(ev('JSON.stringify(AC.lista().filter(x=>/Cierre/.test(x.acc)))')), 'ni en avisos ni en Actividad');

  // ================= 2) observación: no cambia ningún importe, queda para el dueño =================
  ev(EMP(2, 'Eli')); const c0 = JSON.stringify(Object.assign({}, db().cajas[0], { observaciones: undefined }));
  assert(ev("CJ.observar(db.cajas[0].id,'').err"), 'texto obligatorio'); assert(ev("CJ.observar(db.cajas[0].id,'Me equivoqué al contar los billetes de mil').ok"));
  assert.strictEqual(JSON.stringify(Object.assign({}, db().cajas[0], { observaciones: undefined })), c0, 'no cambió ningún importe ni dato del cierre');
  assert.strictEqual(db().cajas[0].observaciones.length, 1); assert.deepStrictEqual([db().cajas[0].observaciones[0].user, !!db().cajas[0].observaciones[0].date], ['Eli', true]);
  ev(EMP(3, 'Beto')); assert(ev("CJ.observar(db.cajas[0].id,'hola').err"), 'otro empleado no puede opinar en cierres ajenos');
  ev(EMP(2, 'Eli')); assert(ev("CJ.observar(db.cajas[0].id,'Segunda nota').ok")); assert.strictEqual(db().cajas[0].observaciones.length, 2, 'se agrega, nunca se pisa');
  ev('CJ.drawHist()'); assert(/Dejar observación/.test(txt('#kh_l')) && /Me equivoqué/.test(txt('#kh_l')), 'el empleado ve sus notas');
  ev(DUE); ev('CJ.drawHist()'); h = nb(txt('#kh_l')); assert(/Observación/.test(h) && /Me equivoqué al contar/.test(h) && /Segunda nota/.test(h), 'el dueño la ve en el historial');
  assert(ev("AV.lista().some(a=>/Eli dejó una observación sobre su cierre/.test(a.txt)&&/Segunda nota/.test(a.txt))"), 'y en los avisos'); assert(ev("AC.lista().some(x=>/Observación sobre un cierre/.test(x.acc))"), 'y en Actividad');
  // el panel del celular
  const foto = nube.proyeccion(JSON.parse(JSON.stringify(db())), Date.now()), cf = foto.cajas.find(c => c.obs && c.obs.length);
  assert(cf && cf.obs.length === 2 && cf.obs[1].t === 'Segunda nota' && cf.obs[1].u === 'Eli', 'el panel recibe las observaciones');
  // validación al guardar: solo UNA nota nueva al final y nada más cambia
  const antes = db(), cj = i => JSON.parse(JSON.stringify(antes)); const base = cj(); base.cajas[0].observaciones = base.cajas[0].observaciones.slice(0, 1);
  assert.strictEqual(validar(base, cj()), null, 'una nota nueva se acepta');
  const dos = cj(); dos.cajas[0].observaciones.push({ id: 3, date: 'd', user: 'Eli', txt: 'otra' }); assert(validar(base, dos), 'dos notas de golpe no');
  const pisa = cj(); pisa.cajas[0].observaciones[0].txt = 'cambiada'; assert(validar(base, pisa), 'no se reescribe una nota');
  const importe = cj(); importe.cajas[0].contado = 1; assert(validar(base, importe), 'no se toca el importe junto con la nota');
  const vacia = cj(); vacia.cajas[0].observaciones[1].txt = ' '; assert(validar(base, vacia), 'sin texto no');
  const tiene = p => (m, a) => (p[m] || []).includes(a);
  assert.strictEqual(autorizar(base, cj(), tiene({ caja: ['crear'] })), null, 'dejar una nota solo pide operar la caja'); assert(autorizar(base, cj(), tiene({ ventas: ['ver'] })), 'sin permisos de caja no');
  // el esperado sigue siendo del dueño: la empleada nunca lo ve, ni siquiera después
  ev(EMP(2, 'Eli')); ev('CJ.drawHist()'); assert(!nb(txt('#kh_l')).includes('4.000') && !/Esperado/.test(txt('#k')));

  // ================= 3) panel: el desfasaje entre el cierre anterior y la apertura =================
  ev(DUE); ev("db.cajas=[]"); assert(ev("CJ.abrir('100','Caja 1','').ok")); assert(ev("CJ.cerrar('100',undefined,undefined,{retiro:'30'}).ok"));   // debía quedar 70
  assert(ev("CJ.abrir('60','Caja 1','').ok"));
  const f2 = nube.proyeccion(JSON.parse(JSON.stringify(db())), Date.now()), ab = f2.cajas.at(-1);
  assert.deepStrictEqual([ab.traspasoDebia, ab.ini, ab.traspasoDif, ab.cierre], [70, 60, -10, null], 'debía quedar 70, abrió con 60, diferencia -10 (en una caja abierta)');
  const html = fs.readFileSync(path.join(__dirname, '..', 'nube', 'panel.html'), 'utf8'); assert(/Debía quedar/.test(html) && /abrió con/.test(html) && /diferencia/.test(html) && /medios\(c\), extras\(c\)/.test(html), 'el panel lo muestra en cajas abiertas y cerradas');
  ev("CJ.cerrar('60')");

  // ================= 4) devoluciones en efectivo =================
  ev(DUE); ev("db.cajas=[];db.sales.length=0"); ev(EMP(2, 'Eli'));
  const v350 = (ev("CJ.abrir('0','Caja 1','').ok"), vender({ [P('Queso').id]: 350 }));
  assert.strictEqual(v350.total, 4200); assert.strictEqual(stock('Queso'), 4650);
  ev("CJ.cerrar('4200')"); assert(ev("CJ.devolver(db.sales[0].id,{0:100},'x').err").includes('caja abierta'), 'sin caja abierta no se devuelve');
  assert(ev("CJ.abrir('0','Caja 2','').ok"));
  ev("AU.permisos={ventas:['ver','crear'],caja:['crear']}"); assert(/no puede hacer devoluciones/.test(ev("CJ.devolver(db.sales[0].id,{0:100},'x').err")), 'el dueño puede sacar el permiso'); ev(EMP(2, 'Eli'));
  assert(ev("CJ.devolver(db.sales[0].id,{0:100},'').err"), 'motivo obligatorio');
  assert(/más de lo vendido/.test(ev("CJ.devolver(db.sales[0].id,{0:351},'x').err")), 'más de lo vendido no');
  let r = J("CJ.devolver(db.sales[0].id,{0:100},'No le gustó')"); assert(r.ok && r.monto === 1200, JSON.stringify(r)); assert.strictEqual(stock('Queso'), 4750, 'vuelven exactamente 100 g');
  const mov = db().cajas[1].movs[0]; assert.deepStrictEqual([mov.t, mov.tipo, mov.monto, mov.venta, mov.user], ['egreso', 'devolucion', 1200, v350.id, 'Eli']); assert(/No le gustó/.test(mov.motivo) && mov.date);
  assert.strictEqual(J('CJ.calc(CJ.abierta())').esperado, -1200, 'sale de la caja abierta');
  r = J("CJ.devolver(db.sales[0].id,{0:250},'Resto')"); assert(r.ok && r.monto === 3000, 'lo que falta devolver suma exacto: ' + JSON.stringify(r)); assert.strictEqual(stock('Queso'), 5000);
  assert(/quedan/.test(ev("CJ.devolver(db.sales[0].id,{0:1},'x').err")), 'ya está todo devuelto');
  assert.strictEqual(db().sales[0].devs.reduce((a, d) => a + d.monto, 0), 4200, 'nunca más que el total de la venta');
  // unidades con lotes: vuelven a los lotes de donde salieron
  const lotes = () => J("db.prods.find(p=>p.name==='Pan').lots.map(l=>[l.n,l.qty])"), lotes0 = lotes(), pan0 = stock('Pan'); const vp = vender({ [P('Pan').id]: 5 }); assert.strictEqual(stock('Pan'), pan0 - 5);
  r = J(`CJ.devolver(${vp.id},{0:3},'Fallado')`); assert(r.ok && r.monto === 3000); assert.strictEqual(stock('Pan'), pan0 - 2, '3 unidades de vuelta'); assert(ev(`CJ.devolver(${vp.id},{0:3},'x').err`).includes('más de lo vendido'));
  assert(ev(`CJ.devolver(${vp.id},{0:2},'Las otras dos').ok`)); assert.deepStrictEqual(lotes(), lotes0, 'devueltas las 5: cada lote queda como estaba');
  // promo: vuelve cada componente
  const sB = stock('Pan'), sQ = stock('Queso'); const vc = vender({ [P('Combo').id]: 2 }); assert(stock('Pan') === sB - 4 && stock('Queso') === sQ - 200);
  r = J(`CJ.devolver(${vc.id},{0:1},'Combo roto')`); assert(r.ok && r.monto === 2500 && stock('Pan') === sB - 2 && stock('Queso') === sQ - 100, 'devuelve uno de los dos combos: ' + stock('Pan') + '/' + stock('Queso'));
  r = J(`CJ.devolver(${vc.id},{0:1},'El otro')`); assert(r.ok && stock('Pan') === sB && stock('Queso') === sQ, 'devueltos los dos: el stock queda como antes');
  // no se devuelve: venta anulada o en cuenta corriente (la facturada sí: devuelve y genera su nota de crédito)
  const vz = vender({ [P('Pan').id]: 1 }); ev(`db.sales.find(s=>s.id===${vz.id}).void=true`); assert(ev(`CJ.devolver(${vz.id},{0:1},'x').err`)); ev(`db.sales.find(s=>s.id===${vz.id}).void=false;db.sales.find(s=>s.id===${vz.id}).pay='Cuenta corriente'`); assert(/cuenta corriente/.test(ev(`CJ.devolver(${vz.id},{0:1},'x').err`)));
  ev(`db.sales.find(s=>s.id===${vz.id}).pay='Efectivo';db.sales.find(s=>s.id===${vz.id}).fe={cae:'123'}`); assert(!ev(`CJ.calcDev(db.sales.find(s=>s.id===${vz.id}),{0:1}).err`), 'una venta facturada sí se puede devolver: genera su nota de crédito'); ev(`delete db.sales.find(s=>s.id===${vz.id}).fe`);
  // Actividad y pantalla
  assert(ev("AC.lista().some(x=>/Devolución en efectivo/.test(x.acc))"), 'queda en Actividad'); assert(ev("AC.lista().some(x=>x.acc==='Devolución en efectivo (stock devuelto)'&&/venta N/.test(x.txt))"));
  const vu = vender({ [P('Pan').id]: 4 }); assert(ev(`CJ.devolver(${vu.id},{0:1},'Primera').ok`)); const stockU = stock('Pan');
  ev('draw()'); tab('v'); click('#cj_dv'); assert(/Devolver una venta/.test(txt('#cjov')) && $('#cjov [data-cjv]'), 'botón y lista de ventas'); click(`#cjov [data-cjv="${vu.id}"]`); assert(/Vendido 4/.test(nb(txt('#cjov'))) && /ya devuelto 1/.test(nb(txt('#cjov'))), nb(txt('#cjov')));
  set('#cj_dq0', '1'); set('#cj_dm', 'Cambió de idea'); assert(/1\.000,00/.test(nb(txt('#cj_dt'))), 'muestra cuánto devolver'); click('#cj_dok'); assert(/Devolución registrada/.test($('#toast').textContent) && stock('Pan') === stockU + 1, $('#toast').textContent);
  assert.strictEqual(db().sales.find(s => s.id === vu.id).devs.length, 2);
  // una venta con devoluciones ya no se anula ni se corrige (no se devolvería dos veces el stock)
  ev(DUE); tab('r'); ev('drawRep()'); const sid = vu.id; click(`#hist [data-v="${sid}"]`); click(`#hist [data-v="${sid}"]`); assert(!db().sales.find(s => s.id === sid).void && /devoluciones/.test($('#toast').textContent), 'no se anula: ' + $('#toast').textContent);
  // validación al guardar y permisos por defecto
  const a0 = db(), sd = JSON.parse(JSON.stringify(a0)), nuevaV = JSON.parse(JSON.stringify(a0)); nuevaV.sales.find(s => s.id === sid).devs.push({ id: 9, items: [], monto: 1 });
  assert(autorizar(sd, nuevaV, tiene({ ventas: ['crear'] })), 'sin permiso de devoluciones no se guarda'); assert.strictEqual(autorizar(sd, nuevaV, tiene({ devoluciones: ['crear'] })), null);
  const conMov = JSON.parse(JSON.stringify(a0)), sinMov = JSON.parse(JSON.stringify(a0)); conMov.cajas.at(-1).movs.push({ t: 'egreso', tipo: 'devolucion', monto: 1, motivo: 'x', date: 'd', user: 'u' });
  assert(autorizar(sinMov, conMov, tiene({ caja: ['crear'] })), 'un movimiento de devolución sin el permiso no'); assert.strictEqual(autorizar(sinMov, conMov, tiene({ caja: ['crear'], devoluciones: ['crear'] })), null);
  const U = require('../usuarios')({ usersFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sp-dev-')), 'u.json'), auditFile: path.join(os.tmpdir(), 'sp-dev-a.jsonl') });
  assert(U.tiene({ rol: 'empleado', activo: true }, 'devoluciones', 'crear'), 'los empleados lo tienen por defecto'); assert(!U.tiene({ rol: 'empleado', activo: true, deny: ['devoluciones.crear'] }, 'devoluciones', 'crear'), 'y el dueño se lo puede sacar'); assert(!U.tiene({ rol: 'consulta', activo: true }, 'devoluciones', 'crear'));
  // ================= 5) los reportes descuentan las devoluciones (una venta por peso y su devolución parcial) =================
  ev(DUE); ev("db.cajas.forEach(c=>{if(!c.cierre)CJ.cerrar('0',undefined,c)})"); assert(ev("CJ.abrir('0','Caja 9','').ok")); ev(`db.prods.find(p=>p.name==='Queso').cost=7000`);
  const hoy = ev('UT.hoy()'), neto = () => ({ total: ev(`UT.suma(UT.ventas('${hoy}','${hoy}'))`), n: ev(`UT.ventas('${hoy}','${hoy}').filter(s=>!s.dev).length`), gan: ev(`UT.ganancia(UT.ventas('${hoy}','${hoy}'))`), g: ev(`UT.sepCant(UT.ventas('${hoy}','${hoy}').flatMap(s=>s.items)).g`), ef: ev(`UT.ventas('${hoy}','${hoy}').filter(s=>s.pay==='Efectivo').reduce((a,s)=>a+s.total,0)`) });
  const n0 = neto(), vq = vender({ [P('Queso').id]: 350 }); let n1 = neto();
  assert.deepStrictEqual([n1.total - n0.total, n1.n - n0.n, n1.g - n0.g, Math.round((n1.gan - n0.gan) * 100) / 100], [4200, 1, 350, 1750], 'la venta de 350 g a 12.000/kg con costo 7.000');
  r = J(`CJ.devolver(${vq.id},{0:100},'Devolución parcial')`); assert(r.ok && r.monto === 1200); const n2 = neto();
  assert.deepStrictEqual([n2.total - n0.total, n2.n - n0.n, n2.g - n0.g, Math.round((n2.gan - n0.gan) * 100) / 100, n2.ef - n0.ef], [3000, 1, 250, 1250, 3000], 'neto: 3.000 vendidos, 1 venta, 250 g, ganancia 1.250 y el efectivo también baja');
  ev("$('nav button[data-t=\"r\"]').click()"); ev("$('#per').value='0';drawRep()"); const kp = nb(txt('#kpis'));
  const dvHoy = ev(`-UT.devs('${hoy}','${hoy}').reduce((a,s)=>a+s.total,0)`); assert(dvHoy >= 1200 && kp.includes('Devoluciones (ya descontadas)' + nb(ev(`fmt(${dvHoy})`))), 'Reportes: línea de devoluciones con el total de hoy: ' + kp);
  assert(kp.includes('Ventas totales' + nb(ev(`fmt(${n2.total})`))) && new RegExp('Cantidad de ventas' + ev(`UT.ventas('${hoy}','${hoy}').filter(s=>!s.dev).length`)).test(kp), 'Reportes: ventas totales y cantidad netas: ' + kp);
  const pdf = nb(ev('buildReport()').replace(/<[^>]+>/g, ' ')); assert(/Devoluciones en efectivo del período/.test(pdf) && pdf.includes(nb(ev(`fmt(${n2.total})`))), 'PDF de reportes: neto y nota de devoluciones');
  assert(/devoluciones/.test(nb(ev("CF.W.ventas()").replace(/<[^>]+>/g, ' '))), 'Inicio: ventas de hoy con la línea de devoluciones');
  const pl = J('PL.calc()'); assert(pl.devoluciones > 0, 'Resumen financiero: devoluciones'); assert.strictEqual(pl.ent.Efectivo, ev(`UT.ventas('${hoy}','${hoy}').filter(s=>s.pay==='Efectivo').reduce((a,s)=>a+s.total,0)`), 'la devolución resta del efectivo que entró');
  const an = J(`AN.kpis(AN.lineas('${hoy}','${hoy}'))`); assert(an.devoluciones === dvHoy && an.ventas === n2.total && an.n === n2.n, 'Analítica: neto de devoluciones');
  assert(J(`FN.libro('${hoy}','${hoy}')`).some(x => x.cat === 'Ventas' && x.monto === -1200), 'Finanzas: la devolución baja la caja del libro');
  const fo = nube.proyeccion(JSON.parse(JSON.stringify(db())), Date.now()), dp = fo.ventas.find(v => v.dev && v.total === -1200);
  assert(dp && dp.pago === 'Efectivo' && dp.items[0].q === -0.1 && dp.items[0].n === 'Queso' && !JSON.stringify(dp).includes('7000'), 'panel: la devolución viaja negativa, sin costos'); assert.strictEqual(fo.ventas.filter(v => !v.anulada && ev(`UT.dk(${JSON.stringify(v.fecha)})`) === hoy).reduce((a, v) => a + v.total, 0), n2.total, 'el panel suma lo mismo que los reportes');
  assert.deepStrictEqual(errs, [], 'sin errores');
  console.log('OK caja-seguimiento'); process.exit(0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
