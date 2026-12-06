// v5.10: heladería sin pantalla propia — productos "Granel" con envase compartido, gustos por balde en Inventario (agregar, cargar, historial antes/después,
// borrar solo con permiso), migración de los tamaños de la 5.9 y permiso de precios.
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), { web, granelViejo } = require('./helpers'), autorizar = require('../permisos-datos'), validar = require('../validar');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web();
  const ev = w.eval.bind(w), toast = () => $('#toast').textContent, P = n => db().prods.find(p => p.name === n), tot0 = p => p.lots.reduce((a, l) => a + l.qty, 0), kg = n => tot0(P(n));
  const sinPerm = rol => ev(`AU.habilitado=true;AU.usuario={id:0,rol:'${rol}',user:'${rol}',nombre:'${rol}'};AU.permisos=${JSON.stringify(rol === 'empleado' ? { ventas: ['ver', 'crear'], inventario: ['ver'], productos: ['ver', 'crear', 'editar'] } : { ventas: ['ver', 'crear'], inventario: ['ver', 'crear', 'editar'], productos: ['ver', 'crear', 'editar', 'eliminar'], anulacion: ['crear'], devoluciones: ['crear'], caja: ['ver', 'crear'], gustos: rol === 'admin' ? ['eliminar'] : [] })};draw()`);
  assert(ev("RB.aplicar({rubro:'heladeria',r:{},extra:[]}).ok"), 'el rubro heladería se aplica'); ev('draw()');
  assert(ev("PX.on('heladeria')") && ev("PX.on('peso')"));

  // ---- sin pantalla Heladería ----
  assert(!$('#hl') && !$('#masmenu button[data-t="hl"]') && !$('#hl_gl') && !$('#hl_tl'), 'ya no hay pantalla Heladería en el menú Más');

  // ---- productos Granel: ejemplos, envase compartido y marcas ----
  // 1/4, 1/2 y 1 kg se venden directo como envase; solo el cucurucho (suelto) tiene además 1 y 2 bochas sobre su mismo stock
  assert.deepStrictEqual(db().prods.filter(p => p.cat === 'Granel').map(p => p.name), ['Cucurucho 1 bocha', 'Cucurucho 2 bochas']); assert(!db().prods.some(p => p.tipo === 'tamano'), 'ya no hay tipo tamaño');
  assert.deepStrictEqual(db().prods.filter(p => p.envase).map(p => p.name), ['1/4 kg', '1/2 kg', '1 kg', 'Cucurucho']); assert(db().prods.filter(p => p.envase).every(p => p.cat === 'Envases' && tot0(p) === 0));
  assert.strictEqual(P('Cucurucho 1 bocha').env, P('Cucurucho').id); assert.strictEqual(P('Cucurucho 2 bochas').env, P('Cucurucho').id, 'dos productos con el mismo envase');
  assert.strictEqual(ev('HL.ejemplos()'), 0, 'no pisa lo que ya está'); assert(/Granel/.test(ev('JSON.stringify(PX.rubro().cats)')) && !/Tamaños/.test(ev('JSON.stringify(PX.rubro().cats)')));
  ev(granelViejo);   // de acá en adelante: instalación armada con tamaños + envase aparte (sigue funcionando)
  // en la ficha: "Usa envase" lista SOLO productos marcados como envase
  tab('p'); ev(`pick(db.prods.find(p=>p.name==='1/4 kg'))`); const ops = [...$('#px_env').options].map(o => o.textContent); assert.deepStrictEqual(ops, ['Sin envase', 'Vaso térmico 1/4', 'Vaso térmico 1/2', 'Envase 1 kg', 'Cucurucho (envase)'], 'solo envases'); assert.strictEqual($('#px_env').value, String(P('Vaso térmico 1/4').id));
  set('#px_env', String(P('Vaso térmico 1/2').id)); click('#fg'); assert.strictEqual(P('1/4 kg').env, P('Vaso térmico 1/2').id, 'se cambia desde la ficha'); ev(`pick(db.prods.find(p=>p.name==='1/4 kg'))`); set('#px_env', String(P('Vaso térmico 1/4').id)); click('#fg'); assert.strictEqual(P('1/4 kg').env, P('Vaso térmico 1/4').id);
  click('#fx'); set('#fn', 'Cucurucho 3 bochas'); set('#fp', '6500'); set('#px_cat', 'Granel'); set('#px_env', String(P('Cucurucho (envase)').id)); click('#fg'); assert.strictEqual(P('Cucurucho 3 bochas').env, P('Cucurucho (envase)').id, 'un producto nuevo con envase'); assert.strictEqual(P('Cucurucho 3 bochas').cat, 'Granel');
  click('#fx'); set('#fn', 'Mal'); set('#fp', '1'); ev(`document.querySelector('#px_env').innerHTML+='<option value="${P('Cucurucho 1 bocha').id}">x</option>'`); set('#px_env', String(P('Cucurucho 1 bocha').id)); click('#fg'); assert(/marcado como envase/.test(toast()) && !P('Mal'), 'solo se elige un envase'); click('#fx');
  set('#fn', 'Caja de cartón'); set('#fp', '300'); $('#px_ee').checked = true; click('#fg'); assert.strictEqual(P('Caja de cartón').envase, true, 'marcar un producto como envase desde la ficha'); ev(`db.prods.splice(db.prods.findIndex(p=>p.name==='Caja de cartón'),1);draw()`);

  // ---- ventas: disponibilidad, descuento, anular y devolver el envase correcto ----
  ev(`addLot(db.prods.find(p=>p.name==='Vaso térmico 1/4'),'L',3,'');addLot(db.prods.find(p=>p.name==='Cucurucho (envase)'),'L',10,'');db.prods.find(p=>p.name==='1/4 kg').price=8000;db.prods.find(p=>p.name==='Cucurucho 1 bocha').price=3000;db.prods.find(p=>p.name==='Cucurucho 2 bochas').price=4500;db.prods.find(p=>p.name==='Cucurucho 3 bochas').price=6500;draw()`);
  tab('v'); assert(!$(`#prods .p[data-id="${P('Vaso térmico 1/4').id}"]`), 'los envases sin precio no se ofrecen'); assert.strictEqual(ev(`avail(db.prods.find(p=>p.name==='1/4 kg'))`), 3, 'disponible = stock del envase'); assert.strictEqual(ev(`avail(db.prods.find(p=>p.name==='Cucurucho 2 bochas'))`), 10);
  for (let i = 0; i < 4; i++) click(`#prods .p[data-id="${P('1/4 kg').id}"]`); assert(/No quedan vaso térmico 1\/4/.test(toast()), 'no deja agregar más que envases'); click('#vaciar');
  ev("CJ.abrir(1000,'Caja 1','')"); click(`#prods .p[data-id="${P('1/4 kg').id}"]`); click('#cobrar'); const s = db().sales[0];
  assert.strictEqual(tot0(P('Vaso térmico 1/4')), 2, 'vender 1/4 descuenta un vaso'); assert.strictEqual(s.total, 8000);
  click(`#prods .p[data-id="${P('Cucurucho 1 bocha').id}"]`); click(`#prods .p[data-id="${P('Cucurucho 2 bochas').id}"]`); click(`#prods .p[data-id="${P('Cucurucho 3 bochas').id}"]`); click('#cobrar');
  assert.strictEqual(tot0(P('Cucurucho (envase)')), 7, 'tres productos distintos descuentan del MISMO envase'); assert.strictEqual(ev('CJ.calc(CJ.abierta()).vendido'), 8000 + 14000);
  tab('r'); const sid = db().sales[0].id; click(`#hist [data-v="${sid}"]`); click(`#hist [data-v="${sid}"]`); assert(db().sales[0].void); assert.strictEqual(tot0(P('Vaso térmico 1/4')), 3, 'anular devuelve el vaso'); assert.strictEqual(tot0(P('Cucurucho (envase)')), 7);
  const s2 = db().sales[1], idx = n => s2.items.findIndex(i => i.name === n); const d = ev(`CJ.devolver(${s2.id},{${idx('Cucurucho 2 bochas')}:1},'cambió de idea')`); assert(d.ok, JSON.stringify(d)); assert.strictEqual(tot0(P('Cucurucho (envase)')), 8, 'devolver 2 bochas devuelve UN cucurucho al envase compartido');
  assert(ev(`CJ.devolver(${s2.id},{${idx('Cucurucho 1 bocha')}:1,${idx('Cucurucho 3 bochas')}:1},'x')`).ok); assert.strictEqual(tot0(P('Cucurucho (envase)')), 10, 'devoluciones de los otros dos');
  // un producto sin envase (o con el envase borrado) queda sin control, como antes, y se vende
  ev(`HL.desvincular(${P('Vaso térmico 1/2').id});db.prods=db.prods.filter(p=>p.name!=='Vaso térmico 1/2');db.prods.find(p=>p.name==='1/2 kg').price=5000;draw()`); assert.strictEqual(ev(`avail(db.prods.find(p=>p.name==='1/2 kg'))`), 9999); tab('v'); assert.strictEqual($(`#prods .p[data-id="${P('1/2 kg').id}"]`).disabled, false, 'sin envase se vende sin control');
  tab('i'); ev("HL.invTab='p';draw()"); assert(/Cucurucho 1 bocha[\s\S]*10[\s\S]*de Cucurucho \(envase\)/.test(txt('#inv')), 'Inventario muestra el Granel con su envase'); assert(/1\/2 kg[\s\S]*Sin control/.test(txt('#inv')));
  // cucurucho suelto: el envase con precio se vende directo y descuenta su propio stock
  ev(`db.prods.find(p=>p.name==='Cucurucho (envase)').price=1000;draw()`); tab('v'); click(`#prods .p[data-id="${P('Cucurucho (envase)').id}"]`); click('#cobrar'); assert.strictEqual(tot0(P('Cucurucho (envase)')), 9, 'vender el envase solo descuenta uno'); assert(db().sales.some(s => s.total === 1000 && s.items[0].name === 'Cucurucho (envase)'), 'venta del cucurucho suelto');
  // Lotes de un producto con envase abre los lotes del envase (cargar stock en "2 bochas" va al cucurucho)
  tab('i'); ev("HL.invTab='p';draw()"); assert.strictEqual($(`#inv [data-e="${P('Cucurucho 2 bochas').id}"]`).parentElement.querySelector('[data-l]').dataset.l, String(P('Cucurucho (envase)').id), 'Lotes del 2 bochas = lotes del cucurucho');
  // un tamaño viejo "sin control" pasa a controlar stock al marcarlo como envase
  assert.strictEqual(P('1/2 kg').sinStock, true); tab('p'); ev(`pick(db.prods.find(p=>p.name==='1/2 kg'))`); $('#px_ee').checked = true; click('#fg'); assert(P('1/2 kg').envase && !P('1/2 kg').sinStock, 'marcado como envase controla stock'); assert.strictEqual(ev(`avail(db.prods.find(p=>p.name==='1/2 kg'))`), 0);

  // ---- gustos en Inventario: agregar, cargar, historial antes/después ----
  ev("HL.invTab='g';draw()"); set('#hl_gn', 'Chocolate'); set('#hl_gb', '2'); click('#hl_ga'); assert.strictEqual(kg('Chocolate'), 2000, '2 baldes = 2000 milésimas'); assert.strictEqual(P('Chocolate').balde, 1);
  set('#hl_gn', 'Limón'); set('#hl_gb', '0,5'); click('#hl_ga'); assert.strictEqual(kg('Limón'), 500); set('#hl_gn', 'limón'); click('#hl_ga'); assert(/ya existe/.test(toast()));
  assert.deepStrictEqual([ev('HL.fmtB(0.5)'), ev('HL.fmtB(1)'), ev('HL.fmtB(1.2)'), ev('HL.fmtB(0.1)')], ['0,5', '1', '1,25', 'menos de 0,25']);
  click(`#hl_ib [data-hm="${P('Limón').id}"]`); assert.strictEqual(kg('Limón'), 1500, 'Entró balde'); const q = $(`#hl_ib [data-hq="${P('Limón').id}"]`); q.value = '0,5'; click(`#hl_ib [data-ha="${P('Limón').id}"]`); assert.strictEqual(kg('Limón'), 500, 'Ajustar');
  assert(/Limón\s*Pedir/.test(txt('#hl_ib')), 'avisa qué pedir'); assert(!/\bkg\b|gramos|kilo/i.test(txt('#hl_ib')), 'ni kilos ni gramos');
  const hb = db().baldes.filter(h => h.gusto === 'Limón'); assert.deepStrictEqual(hb.map(h => [h.t, h.antes, h.desp]), [['alta', 0, 0], ['ingreso', 0, 0.5], ['ingreso', 0.5, 1.5], ['ajuste', 1.5, 0.5]], 'antes y después de cada cambio'); assert(hb.every(h => h.user === 'Sin usuario' && h.date), 'quién y cuándo');
  click('#hl_bh'); assert(!$('#hl_hist').classList.contains('hide') && /Limón/.test(txt('#hl_hl')) && /1,5 → 0,5/.test(txt('#hl_hl')) && /0 → 0,5/.test(txt('#hl_hl')) && /Sin usuario/.test(txt('#hl_hl')), 'historial a la vista: ' + txt('#hl_hl')); click('#hl_bh');
  tab('v'); assert(!$(`#prods .p[data-id="${P('Chocolate').id}"]`), 'un gusto no se vende suelto');
  ev("db.prods.push({id:db.nid++,name:'Viejo',code:'',price:0,cost:0,min:0,unidad:'kg',balde:5,cat:'Helado',lots:[{id:db.lid++,n:'Baldes',qty:7500,exp:''}]});HL.migrar();draw()"); assert.deepStrictEqual([P('Viejo').balde, kg('Viejo')], [1, 1500], 'datos de la 5.7.0'); ev('HL.migrar();HL.migrar()'); assert.strictEqual(kg('Viejo'), 1500, 'idempotente');

  // ---- empleado: agrega gustos y carga baldes; no borra. Admin sí ----
  sinPerm('empleado'); tab('i'); ev("HL.invTab='g';draw()"); assert.strictEqual($(`#hl_ib [data-hd="${P('Viejo').id}"]`).disabled, true, 'el empleado no ve habilitado Eliminar'); assert(!$('#hl_ga').disabled);
  set('#hl_gn', 'Frutilla'); set('#hl_gb', '1'); click('#hl_ga'); assert.strictEqual(kg('Frutilla'), 1000, 'el empleado agrega un gusto'); click(`#hl_ib [data-hm="${P('Frutilla').id}"]`); assert.strictEqual(kg('Frutilla'), 2000, 'y carga baldes'); assert.strictEqual(db().baldes.at(-1).user, 'empleado');
  assert(ev(`HL.eliminarGusto(${P('Frutilla').id}).err`) && P('Frutilla'), 'ni por código'); $(`#hl_ib [data-hd="${P('Viejo').id}"]`).disabled = false; click(`#hl_ib [data-hd="${P('Viejo').id}"]`); click(`#hl_ib [data-hd="${P('Viejo').id}"]`); assert(P('Viejo'), 'forzando el botón tampoco');
  sinPerm('gerente'); tab('i'); ev("HL.invTab='g';draw()"); assert.strictEqual($(`#hl_ib [data-hd="${P('Viejo').id}"]`).disabled, true, 'el gerente tampoco puede eliminar gustos'); assert(/Solo el administrador/.test(ev(`HL.eliminarGusto(${P('Viejo').id}).err`)) && P('Viejo'), 'ni por código');
  sinPerm('admin'); tab('i'); ev("HL.invTab='g';draw()"); const gid = P('Viejo').id, nH = db().baldes.length, nV = db().sales.length; click(`#hl_ib [data-hd="${gid}"]`); assert(P('Viejo') && /¿Seguro\?/.test($(`#hl_ib [data-hd="${gid}"]`).textContent), 'pide confirmación'); click(`#hl_ib [data-hd="${gid}"]`); assert(!P('Viejo'), 'el admin elimina el gusto');
  assert.strictEqual(db().baldes.length, nH + 1); assert.deepStrictEqual([db().baldes.at(-1).t, db().baldes.at(-1).antes, db().baldes.at(-1).desp], ['baja', 1.5, 0], 'la baja queda en el historial'); assert.strictEqual(db().sales.length, nV, 'las ventas quedan');
  ev('AU.habilitado=false;draw()');

  // ---- proceso principal: eliminar gustos y el historial de baldes ----
  const base = db(), cl = o => JSON.parse(JSON.stringify(o)), emp = (m, a) => m === 'productos' && ['ver', 'crear', 'editar'].includes(a), adm = () => true;
  const sinGusto = cl(base); sinGusto.prods = sinGusto.prods.filter(p => p.name !== 'Chocolate');
  assert(/Solo el administrador puede eliminar gustos/.test(autorizar(base, sinGusto, emp)), 'el empleado no elimina un gusto'); assert.strictEqual(autorizar(base, sinGusto, adm), null, 'el administrador sí'); const ger = (m, a) => (m === 'productos' && ['ver', 'crear', 'editar', 'eliminar'].includes(a)) || m === 'ventas'; assert(/Solo el administrador puede eliminar gustos/.test(autorizar(base, sinGusto, ger)), 'el gerente (aunque pueda eliminar productos) no elimina gustos'); const sinPaleta = cl(base); sinPaleta.prods = sinPaleta.prods.filter(p => p.name !== 'Paleta bombón' && p.name !== 'Cucurucho 3 bochas'); assert.strictEqual(autorizar(base, sinPaleta, ger), null, 'un producto común sí lo elimina el gerente');
  const conBalde = cl(base); conBalde.baldes.push({ id: 99999, date: new Date().toISOString(), user: 'x', gid: 1, gusto: 'Chocolate', t: 'ingreso', baldes: 1, g: 1000, antes: 2, desp: 3 }); assert.strictEqual(autorizar(base, conBalde, emp), null, 'el empleado agrega movimientos'); assert(/cargar baldes/.test(autorizar(base, conBalde, () => false)), 'sin permisos no');
  const editado = cl(base); editado.baldes[0].desp = 77; assert(/no se puede modificar/.test(autorizar(base, editado, adm)), 'el historial no se edita, ni el administrador'); const borrado = cl(base); borrado.baldes.pop(); assert(/no se puede borrar/.test(autorizar(base, borrado, adm)), 'ni se borra');

  // ---- permiso de precios (rubro heladería) ----
  ev("AU.habilitado=true;AU.usuario={id:2,rol:'empleado',user:'luis',nombre:'Luis'};AU.permisos={ventas:['ver','crear'],inventario:['ver'],productos:['ver','crear','editar']};draw()"); assert.strictEqual(ev('HL.puedePrecios()'), false);
  tab('p'); ev(`pick(db.prods.find(p=>p.name==='Chocolate'))`); assert.strictEqual($('#fp').disabled, true, 'el campo precio queda bloqueado'); $('#fp').disabled = false; set('#fp', '9999'); click('#fg'); assert(/Solo el gerente/.test(toast()) && P('Chocolate').price === 0, 'ni forzando el campo');
  ev("AU.usuario.rol='gerente';draw()"); assert.strictEqual(ev('HL.puedePrecios()'), true); ev("AU.habilitado=false;draw()");
  const base2 = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-hel-')), us = require('../usuarios.js')({ usersFile: path.join(base2, 'u.json'), auditFile: path.join(base2, 'a.jsonl') });
  us.crear(null, { user: 'ana', nombre: 'Ana', rol: 'admin', clave: 'Clave1234' }); const ses = n => us.sesion(us.login(n, 'Clave1234').token), adm2 = ses('ana');
  ['luis:empleado', 'gero:gerente'].forEach(x => { const [u, r] = x.split(':'); assert(us.crear(adm2, { user: u, rol: r, clave: 'Clave1234' }).ok); });
  assert(us.puedePrecios(adm2) && us.puedePrecios(ses('gero')) && !us.puedePrecios(ses('luis'))); assert(us.tiene(adm2, 'gustos', 'eliminar') && !us.tiene(ses('gero'), 'gustos', 'eliminar') && !us.tiene(ses('luis'), 'gustos', 'eliminar'), 'borrar gustos: solo el administrador (usuarios.js)');
  const hel = (precio, extra = {}) => JSON.stringify({ cfg: { rubro: 'heladeria', ...extra }, prods: [{ id: 1, name: 'x', price: precio }, { id: 2, name: 'y', price: 5 }] });
  assert.strictEqual(us.cambiaPrecios(hel(100), hel(120)), true); assert.strictEqual(us.cambiaPrecios(hel(100), hel(100)), false);
  assert.strictEqual(us.cambiaPrecios(JSON.stringify({ cfg: { rubro: 'kiosco' }, prods: [{ id: 1, price: 1 }] }), JSON.stringify({ cfg: { rubro: 'kiosco' }, prods: [{ id: 1, price: 2 }] })), false);

  // ---- lo guardado pasa la validación del proceso principal ----
  assert.strictEqual(validar(null, db()), null); const mal = db(); mal.prods.find(p => p.balde).balde = 500; assert(validar(null, mal), 'balde inválido se rechaza'); const mal2 = db(); mal2.prods.find(p => p.cat === 'Granel').tipo = 'otro'; assert(validar(null, mal2), 'tipo inválido se rechaza');
  assert.deepStrictEqual(errs, []); console.log('HELADERIA_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
