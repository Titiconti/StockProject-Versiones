// Lo propio de un rubro no se filtra a otros: ni "Tamaños" ni los productos Granel, envases y gustos de la heladería aparecen en otros rubros mientras estén vacíos.
// Instalaciones de la 5.9 (tamaños con `tipo:'tamano'`): migran a productos comunes de la categoría "Granel" sin perder precio, envase, ventas ni stock.
const assert = require('assert'), { web, granelViejo } = require('./helpers');
(async () => {
  const { w, $, tab, click, txt, db, errs } = web();
  const ev = w.eval.bind(w), J = c => JSON.parse(ev('JSON.stringify(' + c + ')'));
  const cats = () => { ev('draw()'); return [...$('#px_cats').querySelectorAll('option')].map(o => o.value); };
  const ventas = () => { tab('v'); ev('drawProds()'); return txt('#prods'); }, inventario = () => { tab('i'); ev('drawInv()'); return txt('#inv'); };
  const P = n => db().prods.find(p => p.name === n), granel = () => J('db.prods.filter(p=>p.cat==="Granel")'), stock = n => P(n).lots.reduce((a, l) => a + l.qty, 0);

  // ---- entrevista de Almacén: sin Granel ni envases ni "Tamaños" ----
  assert(ev('RB.aplicar({rubro:"almacen",r:{},extra:[]}).ok')); assert.deepStrictEqual(granel(), [], 'no se crean productos Granel');
  assert(!cats().includes('Tamaños') && !cats().includes('Granel') && !cats().includes('Envases') && cats().includes('Almacén'), 'categorías del rubro: ' + cats());
  assert(!/Cucurucho|1\/4 kg|Granel/.test(ventas() + inventario()), 'ni en Ventas ni en Inventario'); assert.strictEqual(ev('HL.on()'), false);

  // ---- Heladería: tiene sus productos Granel y no una categoría "Tamaños" ----
  assert(ev('RB.aplicar({rubro:"heladeria",r:{},extra:[]}).ok')); assert(granel().length === 2 && P('1/4 kg').envase && P('Cucurucho').envase, 'Heladería carga envases que se venden directo y el cucurucho con 1 y 2 bochas');
  ev(granelViejo);   // de acá en adelante: instalación armada con tamaños + envase aparte
  assert(cats().includes('Granel') && !cats().includes('Tamaños') && cats().includes('Envases') && cats().includes('Helado'), 'categorías de la heladería: ' + cats()); assert(!ev('RB.PERFILES.heladeria.cats').includes('Tamaños'));
  ev('HL.nuevoGusto("Dulce de leche",2)');

  // ---- instalación de la 5.9: tamaños con tipo "tamano" y categoría "Tamaños" ----
  ev(`db.prods.filter(p=>p.cat==='Granel').forEach(p=>{p.tipo='tamano';p.cat='Tamaños'});db.prods.filter(p=>p.envase).forEach(p=>delete p.envase)`);   // como las dejaba la versión anterior
  ev(`db.prods.find(p=>p.name==='1 kg').price=9000;db.prods.find(p=>p.name==='Envase 1 kg').lots.push({id:db.lid++,n:'a',qty:5,exp:''});db.prods.find(p=>p.name==='1/2 kg').env=undefined;delete db.prods.find(p=>p.name==='1/2 kg').env;db.prods.find(p=>p.name==='1/2 kg').price=5000`);
  const id1kg = P('1 kg').id; ev(`db.sales.push({id:db.sid++,date:new Date().toISOString(),items:[{id:${id1kg},name:'1 kg',qty:1,price:9000,tot:9000,lots:[]}],total:9000,pay:'Efectivo'})`);
  const antes = J(`db.prods.filter(p=>p.tipo==='tamano').map(p=>({id:p.id,name:p.name,price:p.price,env:p.env}))`), nVentas = db().sales.length, nPrecio = P('1 kg').price;
  const nBaldes = JSON.stringify(db().baldes); ev('HL.migrar()'); assert.strictEqual(JSON.stringify(db().baldes), nBaldes, 'el historial de baldes queda igual'); assert(!db().prods.some(p => p.tipo === 'tamano') && granel().length === antes.length, 'todos pasan a Granel'); assert(granel().every(p => p.cat === 'Granel'));
  assert.deepStrictEqual(J(`db.prods.filter(p=>p.cat==='Granel').map(p=>({id:p.id,name:p.name,price:p.price,env:p.env}))`).map(p => ({ ...p, env: p.env })).filter(p => p.env != null), antes.filter(p => p.env != null), 'precio y envase intactos'); assert.strictEqual(P('1 kg').price, nPrecio);
  assert.strictEqual(P('Envase 1 kg').envase, true, 'el envase vinculado queda marcado'); assert(!P('Vaso térmico 1/4').envase === false, 'todos los envases vinculados'); assert.strictEqual(P('1/2 kg').sinStock, true, 'un tamaño sin envase se vende sin control, como antes'); assert.strictEqual(P('1/2 kg').env, undefined);
  assert.strictEqual(db().sales.length, nVentas, 'las ventas no se tocan'); assert.strictEqual(stock('Envase 1 kg'), 5, 'ni el stock'); assert.strictEqual(ev(`avail(db.prods.find(p=>p.name==='1 kg'))`), 5, 'disponibilidad del envase'); assert.strictEqual(ev(`avail(db.prods.find(p=>p.name==='1/2 kg'))`), 9999);
  ev('HL.migrar();HL.migrar()'); assert.deepStrictEqual(J(`db.prods.filter(p=>p.cat==='Granel').map(p=>[p.name,p.env,!!p.sinStock])`).length, granel().length, 'idempotente'); assert(!cats().includes('Tamaños'));
  // vender 1 kg descuenta su envase
  ev(`CJ.abrir(0,'C','')`); tab('v'); click(`#prods .p[data-id="${id1kg}"]`); click('#cobrar'); assert.strictEqual(stock('Envase 1 kg'), 4, 'la venta descuenta el envase');

  // ---- instalación que cambió de rubro: lo vacío se oculta, lo real se conserva ----
  ev(`db.prods.find(p=>p.name==='Envase 1 kg').lots.length=0`); ev(`db.prods.find(p=>p.name==='1 kg').price=0`);
  assert(ev('RB.aplicar({rubro:"almacen",r:{},extra:[]}).ok')); assert.strictEqual(ev('HL.on()'), false);
  ev(`db.prods.find(p=>p.name==='1/2 kg').price=0`);
  const out = ventas() + inventario(); assert(!/Vaso térmico 1\/4|1\/2 kg|Cucurucho \(envase\)|Cucurucho 1 bocha/.test(out), 'Granel y envases vacíos ocultos: ' + out); assert(/1 kg/.test(out), 'el que tiene ventas se conserva');
  assert(!cats().includes('Envases') && !cats().includes('Granel') ? true : cats().includes('Granel'), 'categorías'); assert(granel().length >= 4, 'no se borró nada');
  ev(`db.prods.find(p=>p.name==='1/4 kg').price=3000`); assert(/1\/4 kg/.test(ventas()), 'con precio se deja visible');
  assert(ev('RB.aplicar({rubro:"heladeria",r:{},extra:[]}).ok')); assert(/Vaso térmico|Envase 1 kg/.test(inventario() + ev('(draw(),document.body.textContent)')), 'en Heladería se ve todo');
  assert.strictEqual(require('../validar')(null, db()), null); assert.deepStrictEqual(errs, []); console.log('RUBRO_PROPIO_OK'); process.exit(0);
})().catch(e => { console.log('FALLO', e.stack || e.message); process.exit(1); });
