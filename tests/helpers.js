// Utilidades compartidas por las pruebas: navegador simulado (jsdom) con la aplicación cargada.
const { JSDOM } = require('jsdom'), fs = require('fs'), path = require('path');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(40); } return false; }

// Desde que el "Recibido" volvió a ser opcional no hace falta completarlo: la función queda para las pruebas que todavía la llaman (no hace nada).
function autoRec() {}
function api(w) {
  const d = w.document, $ = s => d.querySelector(s);
  w.Element.prototype.scrollIntoView = () => {}; w.scrollTo = () => {};   // jsdom no los implementa
  const errs = []; w.addEventListener('error', e => errs.push(e.message));
  autoRec(w);
  const ev = (el, t, o) => el.dispatchEvent(new w.Event(t, { bubbles: true, ...o }));
  return {
    w, d, $, errs,
    click: s => (typeof s === 'string' ? $(s) : s).dispatchEvent(new w.MouseEvent('click', { bubbles: true })),
    set: (s, v) => { $(s).value = v; ev($(s), 'input'); ev($(s), 'change'); },
    pick: s => $(s).querySelector('[data-s]').dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true })),
    tab: t => $('nav button[data-t=' + t + ']').dispatchEvent(new w.MouseEvent('click', { bubbles: true })),
    txt: s => $(s).textContent.replace(/[\s\u00a0]+/g, ' '),
    f: n => w.eval(`fmt(${n})`).replace(/[\s\u00a0]+/g, ' '),
    db: () => JSON.parse(w.eval('JSON.stringify(db)')),
    ev
  };
}
// Versión web (datos en el navegador) con la demo de productos y clientes.
function web() { const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true }); return api(dom.window); }
// Heladería armada "a la vieja": tamaños Granel (1/4, 1/2, 1 kg) que descuentan de un envase aparte. Sigue funcionando y se prueba así.
const granelViejo = `[['1/4 kg','Vaso térmico 1/4'],['1/2 kg','Vaso térmico 1/2'],['1 kg','Envase 1 kg'],['Cucurucho','Cucurucho (envase)']].forEach(([a,b])=>{db.prods.find(p=>p.name===a).name=b});
  [['1/4 kg','Vaso térmico 1/4'],['1/2 kg','Vaso térmico 1/2'],['1 kg','Envase 1 kg']].forEach(([t,e])=>db.prods.push({id:db.nid++,name:t,code:'',price:0,cost:0,min:0,cat:'Granel',env:db.prods.find(p=>p.name===e).id,lots:[]}));draw()`;
module.exports = { autoRec, JSDOM, HTML, wait, until, api, web, granelViejo };
