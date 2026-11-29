// v5.8: Horarios — grilla de turnos y francos (también de noche), solo lectura para empleados, copiar semana, historial y WhatsApp.
const assert = require('assert'), { web } = require('./helpers'), autorizar = require('../permisos-datos'), U = require('../usuarios'), validar = require('../validar');
(async () => {
  const { w, $, click, db, errs } = web();
  const ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));
  const LUN = '2026-11-30', D = i => ev(`HR.mas('${LUN}',${i})`), D9 = ['09:00', '17:00'];
  const H = () => J('db.horarios'), cel = (e, f) => (H().plan[e] || {})[f];
  const emp = (n, uid) => ev(`HR.agregar('${n}',${uid == null ? 'null' : uid}),HR.d().emp.find(e=>e.nombre==='${n}').id`);
  const poner = (e, i, d) => ev(`HR.poner(${e},'${D(i)}',${JSON.stringify(d)})`);

  // ---- fechas y turnos que cruzan la medianoche ----
  assert.strictEqual(ev(`HR.lunes('2026-12-06')`), LUN, 'la semana empieza el lunes'); assert.strictEqual(ev(`HR.dia('2026-12-01')`), 'Mar 1/12');
  const ana = emp('Ana', 7), caro = emp('Caro'), beto = emp('Beto');
  assert(poner(caro, 0, { t: [['22:00', '06:00']] }).ok); assert.deepStrictEqual(J(`HR.iv(['22:00','06:00'])`), [1320, 1800], 'el turno 22-06 termina al día siguiente');
  assert.strictEqual(ev(`HR.celTxt(HR.d().plan[${caro}]['${D(0)}'])`), '22:00–06:00 (termina al día siguiente)'); assert.strictEqual(ev(`HR.celTxt({t:[['09:00','17:00']]})`), '09:00–17:00');
  // empleados con turnos distintos, turno cortado, franco, nota excepcional y errores
  assert(poner(ana, 0, { t: [['09:00', '13:00'], ['17:00', '21:00']] }).ok && cel(ana, D(0)).t.length === 2, 'turno cortado');
  assert(poner(ana, 1, { f: 1 }).ok); assert.deepStrictEqual(cel(ana, D(1)), { f: 1 }); assert(poner(beto, 0, { t: [D9], nota: 'cambio puntual' }).ok); assert.strictEqual(cel(beto, D(0)).nota, 'cambio puntual');
  assert(poner(beto, 3, { t: [['9:00', '17:00']] }).ok && cel(beto, D(3)).t[0][0] === '09:00', 'normaliza la hora');
  assert(poner(caro, 3, { t: [['09:00', '09:00']] }).err && poner(caro, 3, { t: [['9', 'x']] }).err && poner(caro, 3, { t: [['09:00', '13:00'], ['12:00', '18:00']] }).err, 'horarios inválidos o que se pisan');
  assert(ev(`HR.poner(999,'${D(0)}',{f:1}).err`), 'empleado inexistente');
  assert(poner(beto, 3, { t: [] }).ok && !cel(beto, D(3)), 'dejar sin horario');
  // historial: quién, qué, cuándo, canal
  assert(H().hist.some(h => /Caro, Lun 30\/11: sin horario → 22:00–06:00 \(termina al día siguiente\)/.test(h.txt) && h.canal === 'programa' && h.quien === 'Sin usuario' && h.t), 'queda en el historial');

  // ---- copiar semana ----
  assert(ev(`HR.copiar('${LUN}').ok`)); assert.deepStrictEqual(cel(caro, D(7)), { t: [['22:00', '06:00']] }); assert.deepStrictEqual(cel(ana, D(8)), { f: 1 }); assert(!cel(beto, D(7)).nota, 'la nota excepcional no se copia');
  assert(ev(`HR.copiar('${LUN}').existe`), 'avisa si la siguiente ya tiene datos'); assert(ev(`HR.copiar('${LUN}',true).ok`)); assert(ev(`HR.copiar('${D(21)}').err`), 'semana vacía no se copia');

  // ---- WhatsApp: texto e imagen ----
  const tx = ev(`HR.texto('${LUN}')`); assert(/\*Horarios del 30\/11 al 6\/12\*/.test(tx) && /\*Ana\*/.test(tx) && /Lun 30\/11: 09:00–13:00 · 17:00–21:00/.test(tx) && /Mar 1\/12: Franco/.test(tx) && /Lun 30\/11: 09:00–17:00 \(cambio puntual\)/.test(tx) && /Lun 30\/11: 22:00–06:00 \(termina al día siguiente\)/.test(tx) && /Jue 3\/12: —/.test(tx), tx);
  assert(!/Caro/.test(ev(`HR.texto('${LUN}',${ana})`)) && /Ana/.test(ev(`HR.texto('${LUN}',${ana})`)), 'un solo empleado');
  assert.strictEqual(ev(`HR.wa('${LUN}')`), 'https://wa.me/?text=' + encodeURIComponent(tx)); let abierto = ''; w.open = u => { abierto = u; };
  ev(`HR.sem='${LUN}';document.querySelector("#masmenu button[data-t=hz]").click()`); click('#hz_wa'); assert.strictEqual(abierto, 'https://wa.me/?text=' + encodeURIComponent(ev(`HR.texto(HR.sem,0)`)), 'el botón abre wa.me');
  assert(/Franco/.test($('#hz_g').textContent) && /22:00–06:00 \(termina al día siguiente\)/.test($('#hz_g').textContent), 'la grilla muestra francos y turnos de noche');
  const dib = []; w.HTMLCanvasElement.prototype.getContext = function () { return new Proxy({}, { get: (_, k) => k === 'fillText' ? s => dib.push(s) : () => {}, set: () => true }); };
  const cv = ev(`HR.png('${LUN}')`); assert(cv && cv.width >= 1000 && cv.height > 200); assert(dib.includes('Ana') && dib.includes('Franco') && dib.includes('22:00-06:00 ☾') && dib.some(s => /Horarios 30\/11 al 6\/12/.test(s)), 'la imagen dibuja nombres, francos y turnos de noche');
  // administrador desde la interfaz: tocar un día abre el editor y guarda
  click(`#hz_g td[data-e="${beto}"][data-f="${D(2)}"]`); assert(!$('#hz_ed').classList.contains('hide')); $('#hz_a1').value = '08:00'; $('#hz_b1').value = '12:00'; click('#hz_gu'); assert.deepStrictEqual(cel(beto, D(2)), { t: [['08:00', '12:00']] });

  // ---- carga rápida de horas ----
  assert.deepStrictEqual(['9', '930', '0930', '21', '2130', '9.30', '9,30', '9:30', ' 7 ', '00', '0000'].map(s => ev(`HR.hora('${s}')`)), ['09:00', '09:30', '09:30', '21:00', '21:30', '09:30', '09:30', '09:30', '07:00', '00:00', '00:00']);
  assert(['2575', '25', '24:00', '9:75', 'abc', '', '12345', '9:5'].every(s => ev(`HR.hora('${s}')`) === null), 'horas inválidas');
  // "+1" (termina al día siguiente) solo cuando la salida es igual o menor que la entrada, comparando minutos y no texto
  assert.deepStrictEqual([['9', '17'], ['09:00', '5:00'], ['10:00', '9:00'], ['16:00', '00:00'], ['22', '06'], ['8', '18'], ['9', '9']].map(t => ev(`HR.cruza(${JSON.stringify(t)})`)), [false, true, true, true, true, false, true]);
  assert(!/siguiente/.test(ev(`HR.celTxt({t:[['9:00','17:00']]})`)) && /termina al día siguiente/.test(ev(`HR.celTxt({t:[['22:00','06:00']]})`)) && !/\+1/.test(ev(`HR.celTxt({t:[['22:00','06:00']]})`)));
  assert.deepStrictEqual([['09:00', '05:00'], ['22:00', '06:00'], ['16:00', '00:00'], ['09:00', '17:00'], ['8', '4']].map(t => ev(`HR.dudoso(${JSON.stringify(t)})`)), ['17:00', '', '', '', '16:00'], 'solo avisa de los errores típicos (9 a 5)');
  assert(poner(beto, 4, { t: [['9', '17'], ['1830', '2230']] }).ok && JSON.stringify(cel(beto, D(4)).t) === '[["09:00","17:00"],["18:30","22:30"]]', 'el armado acepta horas rápidas');
  const tecla = (id, key, shift) => $('#' + id).dispatchEvent(new w.KeyboardEvent('keydown', { key, shiftKey: !!shift, bubbles: true, cancelable: true })), val = (id, v) => { $('#' + id).value = v; $('#' + id).dispatchEvent(new w.Event('input', { bubbles: true })); };
  [2, 3, 4].forEach(i => poner(beto, i, { t: [] }));
  click(`#hz_g td[data-e="${beto}"][data-f="${D(0)}"]`); val('hz_a1', '9'); tecla('hz_a1', 'Enter'); assert.strictEqual(w.document.activeElement.id, 'hz_b1', 'Enter pasa a la salida'); val('hz_b1', '17'); tecla('hz_b1', 'Tab');
  assert.deepStrictEqual(cel(beto, D(0)).t, [['09:00', '17:00']], 'Tab después de la salida guarda'); assert(/Mar 1\/12/.test($('#hz_et').textContent) && w.document.activeElement.id === 'hz_a1', 'y pasa al día siguiente');
  val('hz_a1', '930'); val('hz_b1', '2130'); tecla('hz_b1', 'Enter'); assert.deepStrictEqual(cel(beto, D(1)).t, [['09:30', '21:30']]); assert(/Mié 2\/12/.test($('#hz_et').textContent));
  val('hz_a1', '9'); val('hz_b1', '2575'); tecla('hz_b1', 'Enter'); assert(!cel(beto, D(2)), 'una hora inválida no se guarda'); assert(/inválida/.test($('#hz_er').textContent) && /var\(--bad\)/.test($('#hz_b1').style.outline), 'se marca en rojo con un mensaje corto');
  val('hz_b1', '5'); tecla('hz_b1', 'Enter'); assert(!cel(beto, D(2)) && !$('#hz_q').classList.contains('hide') && /¿Termina a las 17:00\?/.test($('#hz_q').textContent), '9 a 5: pregunta antes de guardar');
  click('#hz_q [data-si]'); assert.deepStrictEqual(cel(beto, D(2)).t, [['09:00', '17:00']], 'si confirma, queda 9 a 17');
  val('hz_a1', '9'); val('hz_b1', '5'); tecla('hz_b1', 'Enter'); click('#hz_q [data-no]'); assert.deepStrictEqual(cel(beto, D(2)).t, [['09:00', '05:00']], 'si dice que no, queda como turno nocturno');
  val('hz_a1', '22'); val('hz_b1', '6'); tecla('hz_b1', 'Enter'); assert.deepStrictEqual(cel(beto, D(2)).t, [['22:00', '06:00']], 'un turno nocturno real no pregunta'); assert(/Jue 3\/12/.test($('#hz_et').textContent));
  $('#hz_ed').classList.add('hide');
  // ---- eliminar empleados ----
  const zeta = emp('Zeta', 9), lunHoy = ev(`HR.lunes(ld(new Date()))`), viejo = ev(`HR.mas('${lunHoy}',-14)`);
  ev(`HR.poner(${zeta},'${lunHoy}',{t:[['9','17']]});HR.poner(${zeta},HR.mas('${lunHoy}',9),{f:1});HR.poner(${zeta},'${viejo}',{t:[['9','17']]})`);
  ev('draw()');
  click(`#hz_em [data-quitar="${zeta}"]`); assert(H().emp.some(e => e.id === zeta) && /Quitar\?/.test($(`#hz_em [data-quitar="${zeta}"]`).textContent), 'pide confirmación'); click(`#hz_em [data-quitar="${zeta}"]`);
  assert(!H().emp.some(e => e.id === zeta), 'se quita de la grilla'); assert(!cel(zeta, lunHoy) && !cel(zeta, ev(`HR.mas('${lunHoy}',9)`)), 'sale de la planificación actual y futura'); assert(cel(zeta, viejo), 'lo pasado no se borra');
  assert(H().hist.some(h => /Empleado quitado de Horarios: Zeta/.test(h.txt)) && H().hist.some(h => /Zeta/.test(h.txt) && /agregado/.test(h.txt)), 'queda en el historial, que no se borra');
  click(`#hz_g td[data-e="${beto}"][data-f="${D(0)}"]`); assert(!$('#hz_ed').classList.contains('hide')); click(`#hz_em [data-quitar="${beto}"]`); click(`#hz_em [data-quitar="${beto}"]`); assert($('#hz_ed').classList.contains('hide') && !H().emp.some(e => e.id === beto), 'también se quita al que se está editando');
  ev(`AU.habilitado=true;AU.permisos={horarios:['ver','editar']};AU.usuario={id:11,user:'jefe',nombre:'Jefe',rol:'admin'}`); assert(ev(`HR.agregar('Jefe',11,'jefe').ok`) && ev('HR.yo().nombre') === 'Jefe');
  assert(ev(`HR.quitar(HR.yo().id).ok`) && !ev('HR.yo()'), 'también se puede quitar al usuario que está usando el programa'); ev('AU.habilitado=false;AU.permisos=null;AU.usuario=null');
  // ---- el empleado solo mira: interfaz ----
  ev(`AU.habilitado=true;AU.permisos={horarios:['ver']};AU.usuario={id:7,user:'ana',nombre:'Ana',rol:'empleado'};draw()`);
  assert(!ev(`HR.ed()`) && ev(`HR.yo().nombre`) === 'Ana');
  assert(ev(`HR.poner(${ana},'${D(0)}',{f:1}).err`) && ev(`HR.copiar('${LUN}',true).err`) && ev(`HR.agregar('Zeta').err`) && ev(`HR.quitar(${caro}).err`), 'sin permiso no edita');
  assert.deepStrictEqual(cel(ana, D(1)), { f: 1 }); click(`#hz_g td[data-e="${ana}"][data-f="${D(0)}"]`); $('#hz_ed').classList.add('hide'); click(`#hz_g td[data-e="${ana}"][data-f="${D(0)}"]`); assert($('#hz_ed').classList.contains('hide'), 'tocar un día no abre el editor');
  assert($('#hz_cf').classList.contains('hide') && $('#hz_cp').classList.contains('hide'), 'no ve empleados ni copiar semana'); assert($('#hz_g .hz-yo') && /Ana/.test($('#hz_g .hz-yo').textContent), 'resalta su fila');
  assert(ev(`HR.wa('${LUN}')`).startsWith('https://wa.me/') && ev(`HR.png('${LUN}')`), 'puede compartir lo que ve');
  // el empleado ve únicamente su propia fila: grilla, filtro, texto e imagen
  ev('draw()'); assert.strictEqual(w.document.querySelectorAll('#hz_g tbody tr').length, 1, 'solo su fila'); assert(!/Caro/.test($('#hz_g').textContent) && /Ana/.test($('#hz_g').textContent), 'sin los nombres ni turnos de los demás');
  assert($('#hz_v').parentNode.classList.contains('hide') && $('#hz_hc').classList.contains('hide') && !/Caro/.test($('#hz_v').innerHTML), 'sin filtro de otros ni historial');
  assert(!/Caro/.test(ev(`HR.texto('${LUN}')`)) && !/Caro/.test(ev(`HR.texto('${LUN}',${caro})`)) && /Ana/.test(ev(`HR.texto('${LUN}')`)), 'el texto de WhatsApp es solo suyo');
  dib.length = 0; ev(`HR.png('${LUN}')`); assert(dib.includes('Ana') && !dib.includes('Caro'), 'la imagen es solo suya'); dib.length = 0; ev(`HR.png('${LUN}',${caro})`); assert(!dib.includes('Caro'), 'ni pidiendo a otro');
  ev(`AU.usuario={id:99,user:'otro',nombre:'Otro',rol:'empleado'};draw()`); assert(/Todavía no tenés horarios asignados/.test($('#hz_g').textContent) && !/Ana|Caro/.test($('#hz_g').textContent) && !/Ana|Caro/.test(ev(`HR.texto('${LUN}')`)), 'sin empleado vinculado');
  ev(`AU.usuario={id:7,user:'ana',nombre:'Ana',rol:'empleado'};AU.permisos={horarios:['ver','editar']};draw()`); assert(/Caro/.test($('#hz_g').textContent) && /Caro/.test(ev(`HR.texto('${LUN}')`)), 'quien edita ve a todos'); ev(`AU.permisos={horarios:['ver']};draw()`);
  // el proceso principal no le manda los horarios ajenos (y no pierde los reales al guardar)
  const PH = require('../permisos-horarios'), dbx = { prods: [], horarios: { emp: [{ id: 1, uid: 7, nombre: 'Ana' }, { id: 2, uid: 8, user: 'caro', nombre: 'Caro' }], plan: { 1: { x: { f: 1 } }, 2: { x: { t: [D9] } } }, hist: [{ txt: 'Caro cambió' }], nid: 9 } };
  const vis = PH.ocultar(dbx, { id: 7, user: 'ana' }); assert.deepStrictEqual([vis.horarios.emp.map(e => e.nombre), Object.keys(vis.horarios.plan), vis.horarios.hist], [['Ana'], ['1'], []]); assert(!JSON.stringify(vis).includes('Caro') && dbx.horarios.emp.length === 2, 'no muta el original');
  assert.deepStrictEqual(PH.ocultar(dbx, { id: 99, user: 'otro' }).horarios.emp, [], 'sin vínculo: nada'); assert.deepStrictEqual(PH.ocultar(dbx, { id: 5, user: 'CARO' }).horarios.emp.map(e => e.nombre), ['Caro'], 'vínculo por usuario');
  assert.deepStrictEqual(PH.restaurar(dbx, { ...vis, prods: [1] }).horarios, dbx.horarios, 'al guardar vuelven los horarios reales'); assert.strictEqual(PH.ocultar({ a: 1 }, {}).a, 1);  ev(`AU.permisos={}`); assert.strictEqual(ev(`HR.wa('${LUN}')`), '', 'sin permiso de ver no comparte'); assert.strictEqual(ev(`HR.png('${LUN}')`), null);

  // ---- el proceso principal no confía en la interfaz ----
  const ver = (m, a) => m === 'horarios' && a === 'ver', edit = (m, a) => m === 'horarios', base = { horarios: { plan: { 1: { x: { f: 1 } } }, hist: [{ id: 1 }] } }, cl = o => JSON.parse(JSON.stringify(o));
  const con = f => { const o = cl(base); f(o.horarios); return o; };
  assert.strictEqual(autorizar(base, cl(base), ver), null, 'sin cambios');
  assert(/horarios/.test(autorizar(base, con(h => { h.plan[1].x = { t: [D9] }; }), ver)), 'un empleado no cambia la grilla');
  assert(/horarios/.test(autorizar(base, con(h => { h.hist = []; }), ver)) && /horarios/.test(autorizar(base, con(h => { h.emp = [{ id: 9 }]; }), ver)), 'ni el historial ni los empleados');
  assert(/horarios/.test(autorizar(base, con(h => { h.plan[1].x = { f: 0 }; }), () => false)), 'sin permisos tampoco');
  assert.strictEqual(autorizar(base, con(h => { h.plan[1].x = { t: [D9] }; }), edit), null, 'quien edita puede');
  const P = U.PERMISOS; assert.deepStrictEqual([P.admin.horarios, P.gerente.horarios, P.empleado.horarios, P.consulta.horarios], [['ver', 'crear', 'editar', 'eliminar'], ['ver', 'crear', 'editar', 'eliminar'], ['ver'], ['ver']], 'permisos por rol');
  assert(!validar(null, db()), 'los datos guardados son válidos');
  assert.deepStrictEqual(errs, []); console.log('HORARIOS_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
