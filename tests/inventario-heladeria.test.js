// Heladería: Inventario separa los gustos (conteo por balde) de los productos que se venden (envases, paletas, bebidas...). Los gustos no se
// mezclan con la tabla de productos, ni con su valor de inventario ni con su exportación. Otros rubros no cambian.
const assert = require('assert'), { web } = require('./helpers');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web(), ev = w.eval.bind(w), P = n => db().prods.find(p => p.name === n);
  const filas = () => [...w.document.querySelectorAll('#inv tr')].map(r => r.textContent.replace(/\s+/g, ' ').trim()), gustos = () => [...w.document.querySelectorAll('#hl_ib .hlr b')].map(b => b.textContent);
  const tipear = (sel, v) => { const i = $(sel); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); };
  assert(ev("RB.aplicar({rubro:'heladeria',r:{},extra:[]}).ok")); ev('draw()');
  assert(ev("HL.nuevoGusto('Chocolate','2').ok") && ev("HL.nuevoGusto('Limón','0,5').ok") && ev("HL.nuevoGusto('Frutilla','1,5').ok"));
  ev(`db.prods.find(p=>p.name==='Chocolate').cost=500`);   // un costo cargado a un gusto no puede inflar el valor del inventario
  ev(`['Paleta bombón',100,40,20,5],['Agua mineral',200,90,3,5],['Cucurucho (envase)',10,5,50,10]`.length && `(()=>{[['Paleta bombón',1500,600,20,5],['Agua mineral',2000,900,3,5],['Cucurucho (envase)',0,50,50,10]].forEach(([name,price,cost,qty,min])=>{const p={id:db.nid++,name,code:'',price,cost,min,cat:name.startsWith('Cucu')?'Envases':'Varios',lots:[]};db.prods.push(p);addLot(p,'L',qty,'')});draw()})()`);
  ev(`db.prods.push({id:db.nid++,name:'1/4 kg',code:'',price:4000,cost:0,min:0,cat:'Granel',sinStock:true,lots:[]})`); ev(`db.prods.push({id:db.nid++,name:'Promo helado + agua',code:'',price:3000,cost:0,min:0,tipo:'promo',lots:[]});draw()`);

  // 1) dos secciones con título; empieza en Gustos
  tab('i'); const I = $('#i'); assert(!$('#hl_tabs').classList.contains('hide'), 'pestañas visibles con rubro heladería');
  assert.deepStrictEqual([...w.document.querySelectorAll('#hl_tabs button')].map(b => b.textContent), ['Gustos (baldes)', 'Productos y envases']);
  assert.strictEqual(I.dataset.ht, 'g', 'abre en Gustos'); assert(/Gustos \(baldes\)/.test(txt('#hl_inv h3'))); assert.strictEqual(txt('#inv_t'), 'Productos y envases');
  assert.deepStrictEqual(gustos().sort(), ['Chocolate', 'Frutilla', 'Limón']); assert(/3 gustos · 4 baldes en total/.test(txt('#hl_cnt')), txt('#hl_cnt'));
  assert(/Chocolate\s*2 baldes/.test(txt('#hl_ib')) && /Frutilla\s*1,5 baldes/.test(txt('#hl_ib')) && !/\bkg\b|gramos/.test(txt('#hl_ib')), 'conteo por balde');

  // 2) la tabla de productos no tiene gustos ni promos (los productos Granel sí: se venden)
  const F = filas().join('|'); assert(/Paleta bombón/.test(F) && /Agua mineral/.test(F) && /Cucurucho \(envase\)/.test(F), 'productos y envases');
  assert(!/Chocolate|Limón|Frutilla|Promo/.test(F) && /1\/4 kg/.test(F), 'sin gustos ni promos y con el Granel en la tabla: ' + F);
  assert(!/Paleta|Agua|Cucurucho/.test(txt('#hl_ib')), 'y los productos no están en la lista de gustos');

  // 3) cada sección tiene su búsqueda y su filtro
  tipear('#hl_q', 'limo'); assert.deepStrictEqual(gustos(), ['Limón']); tipear('#hl_q', 'zzz'); assert(/Ningún gusto coincide/.test(txt('#hl_ib'))); tipear('#hl_q', '');
  const pd = $('#hl_pd'); pd.checked = true; pd.dispatchEvent(new w.Event('change', { bubbles: true })); assert.deepStrictEqual(gustos(), ['Limón'], 'solo los que hay que pedir (menos de 1 balde)'); pd.checked = false; pd.dispatchEvent(new w.Event('change', { bubbles: true }));
  click('#hl_tabs [data-ht=p]'); assert.strictEqual(I.dataset.ht, 'p'); assert([...w.document.querySelectorAll('#hl_tabs button.on')].map(b => b.dataset.ht).join() === 'p');
  tipear('#iq', 'bombón'); assert.strictEqual(filas().length, 1); assert(/Paleta bombón/.test(filas()[0])); tipear('#iq', ''); const todas = filas().length;
  const f = $('#ivf'); assert(!f.classList.contains('hide')); f.value = 'p'; f.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert(filas().some(r => /Agua mineral/.test(r) && /Stock bajo/.test(r)) && !filas().some(r => /Paleta bombón/.test(r)) && filas().length < todas, 'filtro "con problemas": ' + filas().join('|')); f.value = ''; f.dispatchEvent(new w.Event('change', { bubbles: true })); assert.strictEqual(filas().length, todas);
  click('#hl_tabs [data-ht=g]'); assert.strictEqual(I.dataset.ht, 'g');

  // 4) los gustos se siguen cargando y editando desde su sección
  const l0 = P('Limón').lots.reduce((a, l) => a + l.qty, 0); click(`#hl_ib [data-hm="${P('Limón').id}"]`); assert.strictEqual(P('Limón').lots.reduce((a, l) => a + l.qty, 0), l0 + 1000, 'Entró balde');
  click(`#hl_ib [data-hed="${P('Limón').id}"]`); assert(!$('#p').classList.contains('hide'), 'Editar abre la ficha del gusto'); tab('i');

  // 5) totales y exportación de productos: sin gustos
  const inv = ev('FN.balance().inv'); const esperado = db().prods.filter(p => !(p.unidad === 'kg' && p.balde > 0)).reduce((a, p) => a + p.lots.reduce((x, l) => x + l.qty, 0) * (p.cost || 0), 0), conGustos = db().prods.reduce((a, p) => a + p.lots.reduce((x, l) => x + l.qty, 0) * (p.cost || 0), 0); assert(conGustos > esperado + 100000, 'el costo cargado al gusto sí inflaría el total');
  assert(Number.isFinite(inv) && Math.abs(inv - esperado) < 0.01, 'el valor del inventario no suma los gustos: ' + inv + ' vs ' + esperado);
  ev("window.__csv='';UT.bajar=(n,x)=>{window.__csv=x}"); ev('MG.st=MG.nuevo();MG.render()'); const bx = w.document.querySelector('[data-ex="productos"]'); assert(bx, 'botón de exportar productos');
  click(bx); const csv = w.__csv; const nombresCsv = csv.split(/\r?\n/).map(l => l.split(';')[0].replace(/^\ufeff/, '')); assert(nombresCsv.includes('Paleta bombón') && !['Chocolate', 'Limón', 'Frutilla'].some(g => nombresCsv.includes(g)), 'la exportación de productos no incluye gustos: ' + csv.slice(0, 200));

  // 6) otros rubros: nada cambia
  ev("db.cfg.caps.heladeria=false;draw()"); tab('i');
  assert($('#hl_tabs').classList.contains('hide') && $('#hl_inv').classList.contains('hide') && $('#ivf').classList.contains('hide') && !$('#i').classList.contains('hlg') && $('#i').dataset.ht === undefined, 'sin heladería no hay pestañas ni filtro');
  assert.strictEqual(txt('#inv_t'), 'Inventario'); assert.strictEqual($('#iq').placeholder, 'Buscar producto o código');
  ev("db.cfg.caps.heladeria=true;draw()");
  assert.deepStrictEqual(errs, []); console.log('INVENTARIO_HELADERIA_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
