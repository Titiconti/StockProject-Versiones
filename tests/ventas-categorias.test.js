// Ventas por categorías: barra de chips con cantidades, vista agrupada, orden (más vendidas / A-Z), recuerda por equipo,
// búsqueda y escáner siempre sobre TODOS los productos, teclado y 2.000+ productos sin trabarse.
const assert = require('assert'), { web } = require('./helpers');
(async () => {
  const { w, $, click, set, tab, txt, db, errs } = web();
  const ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));
  const CATS = Array.from({ length: 24 }, (_, i) => 'Cat ' + String.fromCharCode(65 + i)), POR = 90;
  // 24 categorías x 90 productos + 20 sin categoría = 2.180 productos vendibles (los de demo se quitan)
  ev(`db.prods=[];db.sales=[];const C=${JSON.stringify(CATS)};for(let c=0;c<C.length;c++)for(let k=0;k<${POR};k++)db.prods.push({id:db.nid++,name:C[c]+' prod '+String(k).padStart(3,'0'),code:'C'+c+'-'+k,cat:C[c],price:100+k,cost:50,min:0,unidad:'u',lots:[{id:db.lid++,n:'a',qty:10,exp:''}]});
    for(let k=0;k<20;k++)db.prods.push({id:db.nid++,name:'Suelto '+k,code:'S'+k,price:50,cost:20,min:0,unidad:'u',lots:[{id:db.lid++,n:'a',qty:10,exp:''}]});`);
  // ventas: "Cat Z"(índice 23) es la más vendida, después "Cat C"
  const prodDe = (c, k) => J(`db.prods.find(p=>p.code==='C${c}-${k}').id`);
  ev(`const dia=new Date().toISOString();const add=(id,n)=>{for(let i=0;i<n;i++)db.sales.push({id:db.sid++,date:dia,items:[{id,name:'x',qty:1,price:1,tot:1}],total:1,pay:'Transferencia'})};add(${prodDe(23, 5)},9);add(${prodDe(2, 7)},5);add(${prodDe(2, 8)},2);add(${prodDe(0, 1)},1)`);
  const chips = () => [...$('#vcat_c').querySelectorAll('[data-vc]')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
  const botones = () => $('#prods').querySelectorAll('.p').length;
  tab('v'); const t0 = Date.now(); ev('draw()'); const ms = Date.now() - t0;
  assert(ms < 1500, 'dibujar Ventas con 2.180 productos: ' + ms + ' ms'); assert(!$('#vcat').classList.contains('hide'), 'la barra aparece con varias categorías');
  let c = chips(); assert.strictEqual(c[0], 'Todos 2180'); assert.strictEqual(c.length, 1 + 24 + 1, 'Todos + 24 categorías + Sin categoría'); assert.strictEqual(c.at(-1), 'Sin categoría 20', '"Sin categoría" al final');
  assert(/^Cat X /.test(c[1]) && /^Cat C /.test(c[2]) && /^Cat A /.test(c[3]), 'más vendidas primero, el resto en orden alfabético: ' + c.slice(1, 5));
  assert(botones() <= 60, 'nunca se dibujan más de 60 botones al principio: ' + botones()); assert(/Mostrar más/.test(txt('#prods')));
  click('#prods [data-vcmas]'); assert(botones() > 60 && botones() <= 180, 'Mostrar más suma otros 120');

  // orden A-Z (se recuerda)
  set('#vcat_o', 'az'); c = chips(); assert(/^Cat A /.test(c[1]) && /^Cat B /.test(c[2]), 'A-Z: ' + c.slice(1, 4)); assert.strictEqual(ev(`localStorage.getItem('sp_vcat_orden')`), 'az'); set('#vcat_o', 'ventas');
  // categoría elegida: solo sus productos; se recuerda por equipo
  click(`#vcat_c [data-vc="cat c"]`); assert(botones() === 90 - 0 || botones() <= 60, 'muestra la categoría'); assert([...$('#prods').querySelectorAll('.p b')].every(b => /^Cat C /.test(b.textContent)), 'solo Cat C');
  assert.strictEqual(ev(`localStorage.getItem('sp_vcat')`), 'cat c'); assert.strictEqual(ev('VCAT.leer("sp_vcat","")'), 'cat c');
  // dentro de la categoría, más vendidos primero (prod 007 y 008 de Cat C)
  assert(/Cat C prod 007/.test($('#prods .p b').textContent), 'dentro de la categoría: lo más vendido primero');
  // buscar y escanear siempre en TODOS los productos, aunque haya una categoría elegida
  set('#q', 'Cat K prod 050'); ev('drawProds()'); assert(/Cat K prod 050/.test(txt('#prods')) && /todas las categorías/.test(txt('#vcat')), 'buscar encuentra productos de otras categorías'); set('#q', '');
  set('#q', 'C11-30'); $('#q').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); assert.strictEqual(ev(`cart[${prodDe(11, 30)}]`), 1, 'Enter con un código de otra categoría lo agrega');
  ev(`cart={}`); ev(`onScan('C5-5')`); assert.strictEqual(ev(`cart[${prodDe(5, 5)}]`), 1, 'el escáner lee productos de cualquier categoría'); ev('cart={};drawCart()');
  // volver a Todos
  click(`#vcat_c [data-vc=""]`); assert(botones() <= 60);

  // vista agrupada con encabezados
  assert(!$('#vcat_g').classList.contains('hide')); click('#vcat_g'); assert.strictEqual(ev(`localStorage.getItem('sp_vcat_modo')`), 'grupo');
  const hs = [...$('#prods').querySelectorAll('.vch')]; assert(hs.length >= 10 && /Cat X/.test(hs[0].textContent), 'encabezados por categoría'); assert(botones() <= 400, 'tope de productos en la vista agrupada: ' + botones());
  const antes = hs[0].nextElementSibling; assert(antes && antes.classList.contains('p')); click('#prods [data-vcir]'); assert(/^Cat X/.test(ev('VCAT.estado().G.find(g=>g.k===VCAT.cat).n')), '"Ver las N" abre la categoría'); assert($('#vcat_g').classList.contains('hide'), 'agrupar solo en Todos');
  click(`#vcat_c [data-vc=""]`); click('#vcat_g'); assert.strictEqual(ev('VCAT.modo'), 'plano');

  // teclado: flechas entre categorías
  const b0 = $('#vcat_c [data-vc=""]'); b0.focus(); b0.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); assert(ev('VCAT.cat') !== '', 'flecha derecha elige la siguiente'); assert.strictEqual($('#vcat_c .on').getAttribute('aria-selected'), 'true');
  $('#vcat_c .on').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })); assert.strictEqual(ev('VCAT.cat'), '', 'Home vuelve a Todos');
  $('#q').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true })); assert(ev('VCAT.cat') !== '', 'Alt+flecha en el buscador cambia de categoría'); click(`#vcat_c [data-vc=""]`);
  // una categoría guardada que ya no existe vuelve a Todos
  ev(`VCAT.cat='no existe';drawProds()`); assert(botones() > 0 && !$('#vcat_c .on').dataset.vc); ev(`VCAT.cat=''`);

  // vender sigue igual
  ev('cart={}'); const btn = $('#prods .p'); click(btn); assert.strictEqual(ev(`cart[${btn.dataset.id}]`), 1, 'tocar un producto lo agrega'); ev('cart={};drawCart()');
  // con una sola categoría (o ninguna) la barra no estorba
  ev(`db.prods.forEach(p=>p.cat='Única');VCAT._e=null;draw()`); assert($('#vcat').classList.contains('hide'), 'una sola categoría: sin barra'); assert(botones() > 0);
  ev(`db.prods.forEach(p=>delete p.cat);VCAT._e=null;draw()`); assert($('#vcat').classList.contains('hide'), 'sin categorías: sin barra');
  assert.deepStrictEqual(errs, []); console.log('VENTAS_CATEGORIAS_OK ' + ms + ' ms'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
