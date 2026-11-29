// Lo propio de un rubro no se filtra a otros y la categoría "Tamaños" ya no existe en ningún rubro:
// los tamaños de la heladería viven en la categoría de los helados y se conservan intactos (precio, envase, ventas).
const assert = require('assert'), { web } = require('./helpers');
(async () => {
  const { w, $, tab, click, txt, db, errs } = web();
  const ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));
  const cats = () => { ev('draw()'); return [...$('#px_cats').querySelectorAll('option')].map(o => o.value); };
  const ventas = () => { tab('v'); ev('drawProds()'); return txt('#prods'); }, inventario = () => { tab('i'); ev('drawInv()'); return txt('#inv'); };
  const tam = () => J('db.prods.filter(p=>p.tipo==="tamano")'), P = n => db().prods.find(p => p.name === n), stock = n => P(n).lots.reduce((a, l) => a + l.qty, 0);

  // ---- entrevista de Almacén: sin tamaños ni categoría "Tamaños" ----
  assert(ev('RB.aplicar({rubro:"almacen",r:{},extra:[]}).ok')); assert.deepStrictEqual(tam(), [], 'no se crean tamaños');
  assert(!cats().includes('Tamaños') && !cats().includes('Envases') && cats().includes('Almacén'), 'categorías del rubro: ' + cats());
  assert(!/Cucurucho|1\/4 kg|Tamaños/.test(ventas() + inventario()), 'ni en Ventas ni en Inventario'); assert.strictEqual(ev('HL.on()'), false);

  // ---- Heladería: tiene sus tamaños, pero NO una categoría "Tamaños" ----
  assert(ev('RB.aplicar({rubro:"heladeria",r:{},extra:[]}).ok')); assert(tam().length >= 4 && tam().some(p => p.name === 'Cucurucho'), 'Heladería carga sus tamaños');
  assert(!cats().includes('Tamaños') && cats().includes('Helado') && cats().includes('Envases'), 'categorías de la heladería: ' + cats()); assert(tam().every(p => p.cat === 'Helado'), 'los tamaños van con los helados');
  assert(!ev('RB.PERFILES.heladeria.cats').includes('Tamaños')); assert(/Cucurucho/.test(ventas()), 'se ven en Ventas de la heladería'); const t = ev('HL.nuevoTamano("Medio kilo especial",4000).p.cat'); assert.strictEqual(t, 'Helado', 'un tamaño nuevo tampoco crea "Tamaños"');
  ev('HL.nuevoGusto("Dulce de leche",2)');

  // ---- instalación existente con datos viejos: migra sin perder nada ----
  ev(`db.prods.filter(p=>p.tipo==='tamano').forEach(p=>p.cat='Tamaños')`);   // como las dejaba la versión anterior
  const id1kg = ev(`db.prods.find(p=>p.name==='1 kg').id`);
  ev(`db.prods.find(p=>p.name==='1 kg').price=9000;db.prods.find(p=>p.name==='Envase 1 kg').lots.push({id:db.lid++,n:'a',qty:5,exp:''})`);
  ev(`db.sales.push({id:db.sid++,date:new Date().toISOString(),items:[{id:${id1kg},name:'1 kg',qty:1,price:9000,tot:9000,lots:[]}],total:9000,pay:'Efectivo'})`);
  const antes = J(`db.prods.filter(p=>p.tipo==='tamano').map(p=>({id:p.id,name:p.name,price:p.price,env:p.env}))`), ventasAntes = db().sales.length;
  ev('HL.migrar()'); assert(tam().every(p => p.cat === 'Helado'), 'los tamaños pasan a la categoría de los helados');
  assert.deepStrictEqual(J(`db.prods.filter(p=>p.tipo==='tamano').map(p=>({id:p.id,name:p.name,price:p.price,env:p.env}))`), antes, 'precio y envase intactos'); assert.strictEqual(db().sales.length, ventasAntes); assert(db().sales.at(-1).items[0].name === '1 kg', 'las ventas no se tocan');
  ev('HL.migrar();HL.migrar()'); assert(tam().every(p => p.cat === 'Helado'), 'idempotente'); assert(!cats().includes('Tamaños'));
  // usa la categoría que ya usen los helados
  ev(`db.prods.find(p=>p.name==='Dulce de leche').cat='Helados';db.prods.find(p=>p.name==='Cucurucho').cat='Tamaños';HL.migrar()`); assert.strictEqual(P('Cucurucho').cat, 'Helados', 'o la que ya usan los gustos');
  ev(`db.prods.find(p=>p.name==='Dulce de leche').cat='Helado';HL.migrar()`);
  // un producto común que el dueño puso a mano en "Tamaños" no se toca
  ev(`db.prods.push({id:db.nid++,name:'Mi producto',code:'',price:100,cost:0,min:0,cat:'Tamaños',lots:[{id:db.lid++,n:'a',qty:3,exp:''}]});HL.migrar()`); assert.strictEqual(P('Mi producto').cat, 'Tamaños', 'lo que no es un tamaño de heladería queda como estaba');
  ev(`db.prods=db.prods.filter(p=>p.name!=='Mi producto')`);
  // la venta por tamaño sigue descontando su envase y la disponibilidad sigue igual
  tab('v'); ev('drawProds()'); const e0 = stock('Envase 1 kg'); assert(ev(`avail(db.prods.find(p=>p.name==='1 kg'))`) === e0, 'disponibilidad = envases disponibles'); click(`#prods .p[data-id="${id1kg}"]`); assert.strictEqual(ev(`cart[${id1kg}]`), 1); click('#cobrar');
  assert.strictEqual(stock('Envase 1 kg'), e0 - 1, 'cada tamaño descuenta su envase'); assert.strictEqual(db().sales.at(-1).total, 9000);

  // ---- instalación que cambió de rubro: lo vacío se oculta, lo real se conserva ----
  ev(`db.prods.find(p=>p.name==='Envase 1 kg').lots.length=0`); ev(`db.prods.find(p=>p.name==='1 kg').price=0`);   // vacíos otra vez (el tamaño vendido se conserva por sus ventas)
  assert(ev('RB.aplicar({rubro:"almacen",r:{},extra:[]}).ok')); assert.strictEqual(ev('HL.on()'), false);
  const out = ventas() + inventario(); assert(!/Vaso térmico|1\/2 kg|1\/4 kg|Envase 1 kg|Cucurucho \(envase\)/.test(out), 'tamaños y envases vacíos ocultos: ' + out);
  assert(!cats().includes('Envases'), 'categoría Envases vacía oculta'); assert(tam().length >= 5, 'no se borró nada');
  ev(`db.prods.find(p=>p.name==='1/4 kg').price=3000`); assert(/1\/4 kg/.test(ventas()), 'con precio se deja visible');
  assert(ev('RB.aplicar({rubro:"heladeria",r:{},extra:[]}).ok')); assert(/Vaso térmico|Envase 1 kg/.test(inventario() + ventas() + ev('(draw(),document.body.textContent)')), 'en Heladería se ve todo');
  assert.strictEqual(require('../validar')(null, db()), null); assert.deepStrictEqual(errs, []); console.log('RUBRO_PROPIO_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
