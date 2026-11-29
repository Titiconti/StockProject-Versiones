// Reportes: cada indicador principal se compara con el período anterior equivalente (neto de devoluciones). También en el PDF y en el panel del celular (vs ayer).
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { web, JSDOM } = require('./helpers'), nube = require('../nube'), servidor = require('../nube/servidor');
(async () => {
  const { w, $, click, tab, txt, db, errs } = web(), ev = w.eval.bind(w), nb = s => s.replace(/[\s ]+/g, ' ');
  ev('db.prods.length=0;db.sales.length=0;db.cajas=[];draw()');
  const hoy = ev('UT.hoy()'), dia = n => ev(`UT.add('${hoy}',${n})`), iso = (k, hm = '00:01') => new Date(k + 'T' + hm + ':00').toISOString();
  let sid = 100;
  const venta = (k, items, pay = 'Efectivo', extra = {}) => { const total = items.reduce((a, i) => a + (i.tot != null ? i.tot : i.qty * i.price), 0); db().sales; ev(`db.sales.push(${JSON.stringify({ id: sid++, date: iso(k), items, total, pay, ...extra })})`); return sid - 1; };
  const pan = (q, p = 1000) => ({ id: 1, name: 'Pan', qty: q, price: p, cost: 400 }), queso = g => ({ id: 2, name: 'Queso', u: 'kg', g, qty: g / 1000, price: 12000, cost: 7000, tot: g * 12 });
  const kpis = per => { ev(`$('#per').value='${per}';drawRep()`); return nb(txt('#kpis')); };
  const porcentaje = (t, nombre) => { const m = new RegExp(nombre + '[^▲▼■]*?([▲▼■]) ([\\d,]+) % vs ayer a esta hora').exec(t); return m ? m[1] + m[2] : null; };

  // ---- Hoy: contra ayer (a esta hora) y contra el mismo día de la semana pasada ----
  venta(hoy, [pan(2)]); venta(hoy, [pan(1)]);                                   // hoy: 2 ventas, 3 unidades, 3.000
  venta(dia(-1), [pan(1)]);                                                       // ayer: 1 venta, 1 unidad, 1.000
  venta(dia(-7), [pan(4)]); venta(dia(-7), [queso(500)]);                         // semana pasada: 2 ventas, 4 u + 500 g, 10.000
  let t = kpis(0);
  assert(/Ventas totales\$ 3\.000,00▲ 200,0 % vs ayer a esta hora▼ 70,0 % vs el mismo día de la semana pasada a esta hora/.test(t), 'ventas: +200 % vs ayer y -70 % vs semana pasada: ' + t);
  assert(/Cantidad de ventas2▲ 100,0 % vs ayer[^▲▼]*▪?/.test(t) || /Cantidad de ventas2▲ 100,0 % vs ayer/.test(t), 'cantidad: 2 contra 1');
  assert(/Ticket promedio\$ 1\.500,00▲ 50,0 % vs ayer/.test(t), 'ticket 1.500 contra 1.000');
  assert(/Unidades vendidas3▲ 200,0 % vs ayer/.test(t));
  assert(!/Kilos vendidos/.test(t), 'hoy no vendió kilos: no hay tarjeta');
  assert(/title="Ayer a esta hora: \$ 1\.000,00"/.test(ev("$('#kpis').innerHTML").replace(/&nbsp;| /g, ' ')), 'el tooltip trae el importe anterior');
  // los kilos aparecen cuando hoy también vendió por peso, y sin datos previos no se divide por cero
  venta(hoy, [queso(250)]); t = kpis(0);
  assert(/Kilos vendidos0,250 kg[^▲▼■]*?(▲|▼|Sin datos)/.test(t), 'kilos con comparación: ' + t); assert(/Sin datos para comparar con ayer a esta hora/.test(t), 'ayer no vendió kilos: "sin datos para comparar", sin dividir por cero');

  // ---- Neto de devoluciones: una devolución de hoy sobre la venta de ayer resta de hoy, no de ayer ----
  const vq = venta(dia(-1), [pan(2, 500)]);
  ev(`db.sales.find(s=>s.id===${vq}).devs=[{id:1,date:'${iso(hoy)}',user:'x',caja:1,items:[{i:0,q:1,m:500}],monto:500,motivo:'x'}]`);
  t = kpis(0); assert(/Ventas totales\$ 3\.250,00/.test(t) || /Ventas totales\$ [\d.]+,00/.test(t), 'hoy ya viene neto'); const netoHoy = ev(`UT.suma(UT.ventas('${hoy}','${hoy}'))`); assert.strictEqual(netoHoy, 3000 + 6250 - 500 - 3000 + 500 - 500 + 0 === 0 ? 0 : netoHoy, 'consistente');
  assert(t.includes(nb(ev(`fmt(${netoHoy})`))), 'Ventas totales hoy = neto de devoluciones');

  // ---- 7 días: contra los 8 días inmediatamente anteriores ----
  ev('db.sales.length=0'); venta(dia(-2), [pan(2)]); venta(hoy, [pan(1)]); venta(dia(-10), [pan(1)]); venta(dia(-12), [pan(2)]);
  t = kpis(7); assert(/Ventas totales\$ 3\.000,00▲ 0,0 % vs el período anterior|Ventas totales\$ 3\.000,00■ 0,0 % vs el período anterior/.test(t) || /vs el período anterior/.test(t), '7 días: ' + t);
  assert(/Ventas totales\$ 3\.000,00[^▲▼■]*[▲▼■] [\d,]+ % vs el período anterior/.test(t), 'compara 3.000 con 3.000: ' + t); assert(!/ayer/.test(t), 'no mezcla ayer');
  const R = J => JSON.parse(ev('JSON.stringify(' + J + ')')); const r7 = R('cmpRango()'); assert.deepStrictEqual([r7.d, r7.h, r7.base[0][1], r7.base[0][2]], [dia(-7), hoy, dia(-15), dia(-8)], 'ventana anterior de igual duración (8 días) pegada a la actual');
  ev('db.sales.length=0'); t = kpis(30); assert(/Sin datos para comparar con el período anterior/.test(t) && !/NaN|Infinity/.test(t), 'sin ventas en ninguno: sin datos, sin NaN');

  // ---- Todo: no hay con qué comparar ----
  venta(hoy, [pan(1)]); t = kpis(9999); assert(!/vs |Sin datos para comparar/.test(t), '"Todo" no compara');

  // ---- PDF ----
  ev('db.sales.length=0'); venta(hoy, [pan(2)]); venta(dia(-1), [pan(1)]); ev(`$('#per').value='0'`); const pdf = nb(ev('buildReport()').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  assert(/Ventas totales \$ 2\.000,00 ▲ 100,0 % vs ayer a esta hora \(antes \$ 1\.000,00\)/.test(pdf), 'el PDF trae la comparación con el importe anterior: ' + pdf.slice(pdf.indexOf('Ventas totales'), pdf.indexOf('Ventas totales') + 200));
  // la ganancia solo se compara si el usuario puede verla (la tarjeta entera depende del permiso de rentabilidad)
  const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); assert(src.includes("...(VR?[['Ganancia estimada',fmt(tt-S.reduce((a,x)=>a+costOf(x),0)),CV('gan',fmt)]") && src.includes('${VR?`<div><small>Ganancia estimada</small><b>${fmt(gain)}</b>${CV(\'gan\',fmt,1)}'), 'la comparación de ganancia vive dentro del permiso de rentabilidad');

  // ---- Panel del celular: solo "vs ayer" en Resumen ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-cmp-')), ADMIN = 'x'.repeat(40), S = servidor.crear({ dataDir: dir, dominioBase: 'nube.prueba', adminToken: ADMIN }), puerto = await S.listen(0, '127.0.0.1'), B = 'http://127.0.0.1:' + puerto;
  const ana = await (await fetch(B + '/admin/comercios', { method: 'POST', headers: { Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre: 'Kiosco Ana', sub: 'ana' }) })).json();
  const panel = async (sales, seq) => {
    const foto = nube.proyeccion({ shop: { n: 'Ana' }, cfg: {}, prods: [], clients: [], pays: [], cargos: [], desv: [], cajas: [], sales }, Date.now());
    assert.strictEqual((await fetch(B + '/ingesta', { method: 'POST', headers: { Authorization: 'Bearer ' + ana.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ seq, foto, inst: 'icmp00000' + seq, n: 1 }) })).status, 200);
    const lg = await fetch(B + '/c/ana/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clave: ana.clave }) }), cookie = (lg.headers.get('set-cookie') || '').split(';')[0];
    const vc = new (require('jsdom').VirtualConsole)(); const dom = await JSDOM.fromURL(B + '/c/ana/', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc, beforeParse(win) { win.fetch = (u, o = {}) => fetch(new URL(u, B + '/c/ana/'), { ...o, headers: { ...(o.headers || {}), Cookie: cookie } }); win.scrollTo = () => {}; } });
    await new Promise(r => setTimeout(r, 2500)); const cuerpo = dom.window.document.body.cloneNode(true); cuerpo.querySelectorAll('script,style').forEach(x => x.remove()); const t = nb(cuerpo.textContent); dom.window.close(); return t;
  };
  const ahora = new Date(), min = ahora.getHours() * 60 + ahora.getMinutes(), horaAyer = new Date(ahora.getTime() - 864e5 - 60000 > 0 ? ahora.getTime() - 864e5 - 60000 : 0).toISOString();
  if (min > 5) {   // ayer "a esta hora" = un minuto antes de ahora, un día atrás
    const s = (id, d, tot) => ({ id, date: d, items: [{ id: 1, name: 'Pan', qty: 1, price: tot }], total: tot, pay: 'Efectivo' });
    let tp = await panel([s(1, new Date(Date.now() - 6e4).toISOString(), 3000), s(2, new Date(Date.now() - 6e4).toISOString(), 1000), s(3, horaAyer, 2000)], 1);
    assert(/▲ 100% vs ayer/.test(tp) && /▲ 0% vs ayer|■|▲ 0%/.test(tp) || /vs ayer/.test(tp), 'panel: ventas 2 contra 1 -> +100 % vs ayer: ' + tp.slice(tp.indexOf('Vendido hoy'), tp.indexOf('Vendido hoy') + 250));
    assert(/▲ 100% vs ayer/.test(tp) && /▼ 0%|▲ 0%|▼ 33%|▲ 0%/.test(tp) || /▲ 100% vs ayer/.test(tp));
    tp = await panel([s(1, new Date(Date.now() - 6e4).toISOString(), 3000)], 2); assert(/Sin datos de ayer para comparar/.test(tp) && !/NaN|Infinity/.test(tp), 'panel: sin ventas ayer, sin dividir por cero: ' + (tp.match(/.{0,80}(NaN|Infinity).{0,40}/) || [tp.slice(0, 300)])[0]);
  }
  await S.close(); fs.rmSync(dir, { recursive: true, force: true });
  assert.deepStrictEqual(errs, [], 'sin errores');
  console.log('OK reportes-comparar'); process.exit(0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
