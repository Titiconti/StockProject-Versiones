// Las devoluciones en efectivo también restan de las estadísticas por cliente y de la reposición sugerida.
const assert = require('assert'), { web } = require('./helpers');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web(), ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));
  ev(`db.prods.length=0;db.sales.length=0;db.cajas=[];draw()`);
  tab('p'); click('#fx'); set('#fn', 'Queso'); set('#fp', '12000'); set('#fk', '7000'); $('#px_u').value = 'kg'; $('#px_u').dispatchEvent(new w.Event('change', { bubbles: true })); set('#fs', '5'); click('#fg');
  ev(`const pan={id:db.nid++,name:'Pan',code:'',price:1000,cost:400,min:0,lots:[]};db.prods.push(pan);addLot(pan,'L1',30,'');draw()`);
  const P = n => db().prods.find(p => p.name === n), cid = db().clients[0].id;
  const vender = carro => { ev(`cart=${JSON.stringify(carro)};setClient(${cid})`); w.__sinAutoRec = false; ev(`$('#pay').value='Efectivo'`); click('#cobrar'); return db().sales.at(-1); };
  assert(ev("CJ.abrir('0','Caja 1','').ok"));
  const antes = { n: 0, rv: 0, gain: 0, ...(ev(`CL.mapa().get(${cid})`) ? J(`CL.mapa().get(${cid})`) : {}) }, deuda0 = ev(`debtOf(${cid})`);
  const v1 = vender({ [P('Pan').id]: 3 }), v2 = vender({ [P('Queso').id]: 350 });
  let o = J(`CL.mapa().get(${cid})`); assert.deepStrictEqual([o.n - antes.n, Math.round((o.rv - antes.rv) * 100) / 100, Math.round((o.gain - antes.gain) * 100) / 100], [2, v1.total + v2.total, Math.round((v1.total + v2.total - 1200 - 2450) * 100) / 100], 'compras antes de devolver (el cliente puede tener descuento)');
  const stockPan = () => P('Pan').lots.reduce((a, l) => a + l.qty, 0), repo = id => ev(`RP.ventas(30).get(${id})||0`);
  assert.deepStrictEqual([repo(P('Pan').id), repo(P('Queso').id)], [3, 350], 'reposición: lo vendido antes de devolver');
  assert(ev(`CJ.devolver(${v1.id},{0:1},'Fallado').ok`)); assert(ev(`CJ.devolver(${v2.id},{0:100},'No le gustó').ok`));
  const m1 = db().sales.find(s => s.id === v1.id).devs[0].monto, m2 = db().sales.find(s => s.id === v2.id).devs[0].monto; o = J(`CL.mapa().get(${cid})`);
  assert.deepStrictEqual([o.n - antes.n, Math.round((o.rv - antes.rv) * 100) / 100, Math.round((o.gain - antes.gain) * 100) / 100], [2, Math.round((v1.total + v2.total - m1 - m2) * 100) / 100, Math.round((v1.total + v2.total - 1200 - 2450 - (m1 - 400) - (m2 - 700)) * 100) / 100], 'cliente: la compra neta y la ganancia bajan lo devuelto (y su costo)');
  const a = J(`aggOf(${cid})`); assert.strictEqual(a.rv, o.rv, 'las totales de la ficha coinciden'); assert.strictEqual(ev(`debtOf(${cid})`), deuda0, 'la deuda no cambia: es efectivo');
  assert.deepStrictEqual([repo(P('Pan').id), repo(P('Queso').id)], [2, 250], 'reposición: lo devuelto vuelve al stock y no cuenta como vendido');
  ev(`CL.sel=${cid};`); const hist = ev(`(()=>{const c=db.clients.find(x=>x.id===${cid});return typeof CL.ficha==='function'?CL.ficha(c):''})()`);
  const cache = ev(`JSON.stringify(CL.todos().P.find(x=>x.c.id===${cid}).p.rv)`); assert.strictEqual(+cache, J(`CL.mapa().get(${cid})`).rv, 'la segmentación usa el neto (y se recalcula al devolver)');
  assert.deepStrictEqual(errs, [], 'sin errores');
  console.log('OK devoluciones-resto'); process.exit(0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
