// ===== Ventas por categorías (v5.9): barra de categorías sobre la cuadrícula, vista agrupada y orden por más vendidas o A-Z =====
// Con la búsqueda escrita (o un código escaneado) SIEMPRE se busca en todos los productos: la categoría elegida solo ordena la cuadrícula.
// Se acuerda por equipo (localStorage): categoría (sp_vcat), modo plano/agrupado (sp_vcat_modo) y orden (sp_vcat_orden). Con menos de 2 categorías la barra no aparece.
// Pensado para 2.000+ productos: nunca se dibujan más de VCAT.lim botones (se muestra más con un botón) y las cuentas se hacen en una sola pasada.
const VCAT={K:'sp_vcat',KM:'sp_vcat_modo',KO:'sp_vcat_orden',LIM:60,PASO:120,PORGRUPO:12,TOPE:400,lim:60,SIN:'Sin categoría'};
VCAT.leer=(k,d)=>{try{return localStorage.getItem(k)||d}catch(e){return d}};
VCAT.guardar=(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}};
VCAT.cat=VCAT.leer(VCAT.K,'');VCAT.modo=VCAT.leer(VCAT.KM,'plano')==='grupo'?'grupo':'plano';VCAT.orden=VCAT.leer(VCAT.KO,'ventas')==='az'?'az':'ventas';
VCAT.clave=p=>norm(String(p.cat||'').trim());
VCAT.nombre=p=>String(p.cat||'').trim()||VCAT.SIN;
// Lo que se puede vender desde la cuadrícula (la misma regla de siempre: sin gustos sin precio, sin lo propio de otro rubro, sin envases que se venden por tamaño).
VCAT.base=()=>{const env=new Set(db.prods.filter(t=>t.tipo==='tamano'&&t.env!=null).map(t=>t.env));
  return db.prods.filter(p=>!(typeof HL!=='undefined'&&HL.fuera(p))&&!(p.balde>0&&!(p.price>0))&&!(!(p.price>0)&&env.has(p.id)))};
// Cuántas veces se vendió cada producto (líneas de venta): una pasada por las ventas, guardada hasta que cambien.
VCAT._v=null;VCAT.vendidos=()=>{if(!VCAT._v||VCAT._v.db!==db||VCAT._v.n!==db.sales.length){const m=new Map();db.sales.forEach(s=>{if(s.void)return;(s.items||[]).forEach(i=>m.set(i.id,(m.get(i.id)||0)+1))});VCAT._v={db,n:db.sales.length,m}}return VCAT._v.m};
// Grupos: [{k, n (nombre), items, vendidas}] en el orden elegido; "Sin categoría" siempre al final.
VCAT.grupos=todos=>{const M=new Map(),v=VCAT.vendidos();todos.forEach(p=>{const k=VCAT.clave(p);let g=M.get(k);if(!g){g={k,n:VCAT.nombre(p),items:[],vendidas:0};M.set(k,g)}g.items.push(p);g.vendidas+=v.get(p.id)||0});
  const az=(a,b)=>String(a).localeCompare(String(b),'es',{sensitivity:'base'}),porProd=VCAT.orden==='az'?(a,b)=>az(a.name,b.name):(a,b)=>(v.get(b.id)||0)-(v.get(a.id)||0)||az(a.name,b.name);
  const G=[...M.values()];G.forEach(g=>g.items.sort(porProd));
  G.sort((a,b)=>(a.k===''?1:0)-(b.k===''?1:0)||(VCAT.orden==='az'?az(a.n,b.n):b.vendidas-a.vendidas||az(a.n,b.n)));return G};
VCAT.hay=G=>G.length>=2;   // con una sola categoría no hace falta la barra
VCAT._e=null;VCAT.estado=()=>{if(VCAT._e)return VCAT._e;const todos=VCAT.base(),G=VCAT.grupos(todos),hay=VCAT.hay(G),sel=hay&&VCAT.cat!==''&&G.some(g=>g.k===VCAT.cat)?VCAT.cat:'';return VCAT._e={todos,G,hay,sel}};
VCAT.text=p=>(p.name+(p.code||'')+(p.cat||'')).toLowerCase();
// Lista plana para la cuadrícula. Con texto escrito se busca en TODOS los productos; sin texto, en la categoría elegida.
VCAT.lista=q=>{const E=VCAT.estado();let L=E.todos;
  if(q)L=L.filter(p=>VCAT.text(p).includes(q));else if(E.sel)L=(E.G.find(g=>g.k===E.sel)||{items:[]}).items;
  if(E.hay&&!q&&!E.sel)L=E.G.flatMap(g=>g.items);   // "Todos": categorías en orden y, dentro de cada una, los productos en el orden elegido
  else if(E.hay&&q){const v=VCAT.vendidos();L=VCAT.orden==='az'?L.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'es',{sensitivity:'base'})):L.slice().sort((a,b)=>(v.get(b.id)||0)-(v.get(a.id)||0))}
  prodMas=L.length>VCAT.lim?L.length-VCAT.lim:0;return L.slice(0,VCAT.lim)};
VCAT.grupoOn=q=>{const E=VCAT.estado();return E.hay&&!q&&!E.sel&&VCAT.modo==='grupo'};
// Vista agrupada de "Todos": encabezado por categoría con sus primeros productos y un enlace para ver el resto.
VCAT.html=(q,btn)=>{const E=VCAT.estado();let n=0,tot=E.todos.length,out='';
  for(const g of E.G){if(n>=VCAT.TOPE)break;const t=g.items.slice(0,Math.min(VCAT.PORGRUPO,VCAT.TOPE-n));n+=t.length;
    out+=`<h4 class="vch" data-vcg="${esc(g.k)}"><span>${esc(g.n)} <small class="mu">${g.items.length}</small></span>${g.items.length>t.length?`<button type="button" class="vcm" data-vcir="${esc(g.k)}">Ver las ${g.items.length}</button>`:''}</h4>`+t.map(btn).join('')}
  prodMas=0;if(n<tot)out+=`<p class="mu" style="grid-column:1/-1">Se muestran ${n} de ${tot} productos: elegí una categoría para ver el resto.</p>`;return out};
// ---------- Barra ----------
VCAT.elegir=(k,foco)=>{VCAT._e=null;VCAT.cat=k;VCAT.guardar(VCAT.K,k);VCAT.lim=VCAT.LIM;drawProds();if(foco){const b=[...$('#vcat_c').querySelectorAll('[data-vc]')].find(x=>x.dataset.vc===k);if(b)b.focus()}};
VCAT.barra=q=>{const bar=$('#vcat');if(!bar)return;const E=VCAT.estado();bar.classList.toggle('hide',!E.hay);if(!E.hay)return;
  $('#vcat_c').innerHTML=`<button type="button" role="tab" data-vc="" aria-selected="${E.sel===''}" tabindex="${E.sel===''?0:-1}" class="${E.sel===''?'on':''}">Todos <small>${E.todos.length}</small></button>`+E.G.map(g=>`<button type="button" role="tab" data-vc="${esc(g.k)}" aria-selected="${E.sel===g.k}" tabindex="${E.sel===g.k?0:-1}" class="${E.sel===g.k?'on':''}">${esc(g.n)} <small>${g.items.length}</small></button>`).join('');
  $('#vcat_o').value=VCAT.orden;const g=$('#vcat_g');g.classList.toggle('hide',E.sel!=='');g.classList.toggle('on',VCAT.modo==='grupo');g.setAttribute('aria-pressed',String(VCAT.modo==='grupo'));
  $('#vcat_n').textContent=q?'Buscando en todas las categorías':'';bar.classList.toggle('vcat-q',!!q);
  const on=$('#vcat_c .on');if(on&&on.scrollIntoView&&!VCAT._ini){try{on.scrollIntoView({block:'nearest',inline:'nearest'})}catch(e){}}};
$('#q').closest('.card').querySelector('#prods').insertAdjacentHTML('beforebegin',`<div id="vcat" class="vcat hide"><div class="pills" id="vcat_c" role="tablist" aria-label="Categorías de productos"></div><div class="vcat-o"><span class="mu" id="vcat_n"></span><label for="vcat_o" class="mu">Orden</label><select id="vcat_o" aria-label="Orden de las categorías y de los productos"><option value="ventas">Más vendidas</option><option value="az">A-Z</option></select><button type="button" class="btn sec" id="vcat_g" aria-pressed="false" title="Ver todos agrupados por categoría">Agrupar</button></div></div>`);
document.head.insertAdjacentHTML('beforeend','<style>.vcat{display:flex;gap:10px;align-items:center;margin:10px 0 8px}.vcat{min-width:0}.vcat .pills{flex:1 1 0;min-width:0;max-width:100%;flex-wrap:nowrap;overflow-x:auto;margin:0;padding:2px 2px 6px;scrollbar-width:thin}.vcat .pills button{flex:none;white-space:nowrap;padding:6px 12px}.vcat .pills button small{opacity:.75;font-weight:500;margin-left:3px}.vcat-o{flex:none;display:flex;gap:6px;align-items:center}.vcat-o select{width:auto;padding:6px 8px}.vcat-o .btn{padding:6px 10px}.vcat-o .btn.on{background:var(--ac);color:#fff;border-color:var(--ac)}.vcat-q .pills{opacity:.55}.vch{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;margin:10px 0 0;padding:4px 2px;border-bottom:1px solid var(--bd);font-size:14px}.vch:first-child{margin-top:0}.vcm{border:0;background:none;color:var(--ac);font:inherit;font-weight:600;cursor:pointer;padding:4px 6px}@media(max-width:700px){.vcat{flex-wrap:wrap}.vcat-o{width:100%;justify-content:flex-end}}@media (prefers-reduced-motion:no-preference){.vcat .pills{scroll-behavior:smooth}}</style>');
$('#vcat_c').onclick=e=>{const b=e.target.closest('[data-vc]');if(!b)return;VCAT.elegir(b.dataset.vc);if(e.detail>0)$('#q').focus()};   // con el mouse el cursor vuelve al buscador: el lector y lo que se escriba siguen entrando ahí
$('#vcat_c').onkeydown=e=>{const bs=[...$('#vcat_c').querySelectorAll('[data-vc]')],i=bs.indexOf(document.activeElement);if(i<0)return;let j=i;
  if(e.key==='ArrowRight')j=Math.min(bs.length-1,i+1);else if(e.key==='ArrowLeft')j=Math.max(0,i-1);else if(e.key==='Home')j=0;else if(e.key==='End')j=bs.length-1;else return;
  e.preventDefault();VCAT.elegir(bs[j].dataset.vc,true)};
// Alt + flechas en el buscador cambia de categoría sin salir de él.
VCAT.paso=n=>{VCAT._e=null;const E=VCAT.estado();if(!E.hay)return;const ks=['',...E.G.map(g=>g.k)],i=Math.max(0,ks.indexOf(E.sel)),j=Math.min(ks.length-1,Math.max(0,i+n));if(j!==i)VCAT.elegir(ks[j])};
$('#q').addEventListener('keydown',e=>{if(e.altKey&&(e.key==='ArrowRight'||e.key==='ArrowLeft')){e.preventDefault();VCAT.paso(e.key==='ArrowRight'?1:-1)}});
$('#vcat_o').onchange=()=>{VCAT._e=null;VCAT.orden=$('#vcat_o').value==='az'?'az':'ventas';VCAT.guardar(VCAT.KO,VCAT.orden);VCAT.lim=VCAT.LIM;drawProds()};
$('#vcat_g').onclick=()=>{VCAT._e=null;VCAT.modo=VCAT.modo==='grupo'?'plano':'grupo';VCAT.guardar(VCAT.KM,VCAT.modo);VCAT.lim=VCAT.LIM;drawProds()};
$('#prods').addEventListener('click',e=>{const m=e.target.closest('[data-vcir]');if(m){e.stopPropagation();VCAT.elegir(m.dataset.vcir);return}const mas=e.target.closest('[data-vcmas]');if(mas){e.stopPropagation();VCAT.lim+=VCAT.PASO;drawProds()}},true);
// Al cambiar el texto de búsqueda se vuelve al tamaño inicial de la lista.
$('#q').addEventListener('input',()=>{VCAT.lim=VCAT.LIM});
$('#vcat').parentElement.style.minWidth='0';   // la tarjeta no se ensancha con la fila de categorías: esa fila se desplaza sola
VCAT._ini=true;drawProds();VCAT._ini=false;
