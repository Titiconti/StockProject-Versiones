// ===== Heladería (v5.7.0): control de baldes aparte, tamaños de precio fijo =====
// Modelo (todo opcional; un negocio que no es heladería no cambia):
//   tamaño = producto `tipo:'tamano'` (cucurucho, 1/4, 1/2, 1 kg…) de precio fijo y sin stock propio: se vende como cualquier producto.
//   gusto  = producto por peso con `balde:1`: la unidad es el BALDE (el stock se guarda en milésimas de balde: 1 balde = 1000, 0,5 = 500). Nunca se muestran kilos ni gramos.
//            NO se toca con las ventas: solo se carga cuánto queda y qué baldes entran (sirve para ver qué hay que pedir). Cada carga queda en `db.baldes` (quién y cuándo).
// Configuración: db.cfg.hel = { pedir (baldes) }. Las ventas usan user y la caja del empleado, como en el resto del sistema.
const HL={};
HL.on=()=>PX.on('heladeria');
HL.cfg=()=>db.cfg.hel||{};
HL.esGusto=p=>!!p&&p.unidad==='kg'&&p.balde>0;
HL.gustos=()=>db.prods.filter(HL.esGusto);
HL.tamanos=()=>db.prods.filter(p=>p.tipo==='tamano');
// Lo propio de la heladería (tamaños de precio fijo, gustos por balde y los envases vinculados a un tamaño) solo se ve en los rubros que la usan.
// En otro rubro (por ejemplo, quedó de una prueba anterior) se oculta mientras esté vacío; con precio, stock o ventas se deja visible para no perder nada.
HL.envaseDeTamano=p=>p.cat==='Envases'&&db.prods.some(t=>t.tipo==='tamano'&&t.env===p.id);
HL.propio=p=>!!p&&(p.tipo==='tamano'||HL.esGusto(p)||HL.envaseDeTamano(p));
HL._vend=null;HL.vendido=id=>{if(!HL._vend||HL._vend.db!==db||HL._vend.n!==db.sales.length){const s=new Set();db.sales.forEach(v=>(v.items||[]).forEach(i=>s.add(i.id)));HL._vend={db,n:db.sales.length,s}}return HL._vend.s.has(id)};
HL.usado=p=>p.price>0||tot(p)>0||HL.vendido(p.id);
HL.fuera=p=>!HL.on()&&HL.propio(p)&&!HL.usado(p);
HL.visibles=()=>db.prods.filter(p=>!HL.fuera(p));
// Solo administrador y gerente cambian precios (lo vuelve a controlar el proceso principal en usuarios.js).
HL.puedePrecios=()=>!AU.habilitado||!HL.on()||(['admin','gerente'].includes((AU.usuario||{}).rol)&&can('productos','editar'));
HL.puedeStock=()=>can('productos','editar');
HL.baldes=p=>tot(p)/1000;
// Datos de la v5.7.0 (`balde` = kg por balde y stock en gramos) pasan una sola vez a baldes sin perder la cantidad. Idempotente: con `balde:1` no hace nada.
// Ya no existe la categoría "Tamaños": los tamaños (cucurucho, 1/4, 1/2, 1 kg) pasan a la categoría de los helados, con su precio, envase y ventas intactos. Idempotente.
HL.catHelados=()=>{const g=(db.prods||[]).find(p=>HL.esGusto(p)&&p.cat);return g?g.cat:'Helado'};
HL.migrarCat=()=>{(db.prods||[]).forEach(p=>{if(p.tipo==='tamano'&&p.cat==='Tamaños')p.cat=HL.catHelados()})};
HL.migrar=()=>{HL.migrarCat();(db.prods||[]).forEach(p=>{if(!HL.esGusto(p)||p.balde===1)return;const k=p.balde;p.lots.forEach(l=>{l.qty=Math.round(l.qty/k)});if(p.min>0)p.min=Math.round(p.min/k*1000)/1000;p.balde=1});if(db.cfg&&db.cfg.hel)delete db.cfg.hel.balde};
// Se muestra redondeado al medio balde (0,5 · 1 · 1,5); los gramos reales siguen guardados.
HL.fmtB=b=>{const r=Math.round(b*4)/4;return r===0&&b>0?'menos de 0,25':PX.coma(r,2)};
HL.pedir=p=>HL.baldes(p)<(HL.cfg().pedir||1);
// Antes de cobrar: los tamaños necesitan precio. Devuelve el motivo o ''.
HL.antes=()=>{if(!HL.on())return'';
  for(const id of Object.keys(cart)){const p=db.prods.find(x=>x.id==id);if(p&&p.tipo==='tamano'&&!(p.price>0))return p.name+': falta el precio (lo carga el gerente)'}return''};
// ---------- Baldes: gustos, ingresos, ajustes e historial ----------
HL.log=(p,t,baldes,g)=>{db.baldes=db.baldes||[];db.bid=db.bid||1;db.baldes.push({id:db.bid++,date:new Date().toISOString(),user:quien(),gid:p.id,gusto:p.name,t,baldes,g});if(db.baldes.length>5000)db.baldes.splice(0,db.baldes.length-5000)};
HL.nuevoGusto=(nombre,baldes)=>{nombre=String(nombre||'').trim().slice(0,60);if(!nombre)return{err:'Escribí el nombre del gusto'};if(db.prods.some(p=>norm(p.name)===norm(nombre)))return{err:'Ese nombre ya existe'};
  const n=baldes===''||baldes==null?0:PX.num(baldes);if(!(n>=0&&n<=1000))return{err:'Cantidad de baldes inválida'};
  const p={id:db.nid++,name:nombre,code:'',price:0,cost:0,min:0,unidad:'kg',balde:1,cat:'Helado',lots:[]};db.prods.push(p);if(n>0)HL.cargar(p.id,n);else save();return{ok:true,p}};
// Entran n baldes nuevos.
HL.cargar=(id,n)=>{const p=db.prods.find(x=>x.id===id),g=p&&Math.round(n*1000);if(!p||!(g>0))return{err:'Cargá una cantidad de baldes mayor a 0'};addLot(p,'Baldes',g,'');HL.log(p,'ingreso',n,g);ajuste({tipo:'stock.ingreso',pid:p.id,txt:p.name+': +'+PX.coma(n,2)+' balde(s)'});save();return{ok:true}};
// Ajuste manual ("queda medio balde"): deja el stock en `baldes` baldes y anota la diferencia.
HL.ajustar=(id,baldes)=>{const p=db.prods.find(x=>x.id===id),b=PX.num(baldes);if(!p)return{err:'Gusto inexistente'};if(!(b>=0))return{err:'Escribí cuántos baldes quedan (ej.: 0,5)'};
  const meta=Math.round(b*1000),dif=meta-tot(p);if(!dif)return{ok:true};
  if(dif>0)addLot(p,'Ajuste',dif,'');else{let n=-dif;p.lots.slice().sort((x,y)=>(x.exp||'9')>(y.exp||'9')?1:-1).forEach(l=>{const u=Math.min(l.qty,n);l.qty-=u;n-=u});p.lots=p.lots.filter(l=>l.qty>0)}
  HL.log(p,'ajuste',b,dif);ajuste({tipo:'stock.ajuste',pid:p.id,txt:p.name+': ajuste a '+PX.coma(b,2)+' balde(s) ('+(dif>0?'+':'')+PX.coma(dif/1000,2)+')'});save();return{ok:true,dif}};

// ---------- Tamaños de precio fijo ----------
HL.nuevoTamano=(nombre,precio)=>{nombre=String(nombre||'').trim().slice(0,60);precio=precio===''||precio==null?0:PX.num(precio);
  if(!nombre)return{err:'Escribí el nombre del tamaño'};if(db.prods.some(p=>norm(p.name)===norm(nombre)))return{err:'Ese nombre ya existe'};if(!(precio>=0))return{err:'Precio inválido'};
  const p={id:db.nid++,name:nombre,code:'',price:precio,cost:0,min:0,tipo:'tamano',cat:HL.catHelados(),lots:[]};db.prods.push(p);save();return{ok:true,p}};
// Nombres de ejemplo (sin precio: lo carga el gerente). No pisa los que ya existen.
// Cada tamaño se vincula a un envase (producto común en unidades, stock 0): al vender 1 tamaño se descuenta 1 envase (envaseDe, sell y restore del núcleo).
HL.EJ=[['Cucurucho','Cucurucho (envase)'],['1/4 kg','Vaso térmico 1/4'],['1/2 kg','Vaso térmico 1/2'],['1 kg','Envase 1 kg']];
HL.ejemplos=()=>{let n=0;HL.EJ.forEach(([t,e])=>{const hay=x=>db.prods.find(p=>norm(p.name)===norm(x));let tp=hay(t),ep=hay(e);if(!tp){tp=HL.nuevoTamano(t,0).p;n++}if(!ep){ep={id:db.nid++,name:e,code:'',price:0,cost:0,min:0,cat:'Envases',lots:[]};db.prods.push(ep);n++}if(tp.tipo==='tamano'&&tp.env==null&&ep.tipo!=='tamano'&&!ep.balde){tp.env=ep.id;n++}});if(n)save();return n};
// Vincula un tamaño con su envase ('' = sin vincular). El envase tiene que ser un producto común por unidad.
HL.vincular=(tid,eid)=>{const t=db.prods.find(x=>x.id===tid);if(!t||t.tipo!=='tamano')return{err:'Tamaño inexistente'};if(eid===''||eid==null){delete t.env;save();return{ok:true}}const e=db.prods.find(x=>x.id===eid);if(!e||e.tipo==='tamano'||e.balde>0||e.unidad==='kg')return{err:'El envase tiene que ser un producto común por unidad'};t.env=e.id;save();return{ok:true}};
// Elimina un gusto o un tamaño (misma regla que Eliminar producto: las ventas y el historial guardan el nombre, no se rompen).
// Tamaños que usan este envase: se avisa antes de borrarlo y después quedan sin vincular.
HL.usan=id=>HL.tamanos().filter(t=>t.env===id);
HL.avisoEnvase=id=>{const u=HL.usan(id);if(u.length)toast('El tamaño '+u.map(t=>t.name).join(', ')+' usa este envase y va a quedar sin control de stock: tocá otra vez para eliminar')};
HL.desvincular=id=>HL.usan(id).forEach(t=>{delete t.env});
HL.eliminar=id=>{const p=db.prods.find(x=>x.id===id);if(!p||!(HL.esGusto(p)||p.tipo==='tamano'))return{err:'Solo se eliminan gustos y tamaños'};db.prods=db.prods.filter(x=>x.id!==id);delete cart[id];HL.tamanos().forEach(t=>{if(t.env===id)delete t.env});ajuste({tipo:'producto.eliminar',pid:id,txt:p.name+': eliminado'});save();return{ok:true}};

// ---------- Pantalla Heladería (Más) ----------
$('main').insertAdjacentHTML('beforeend',`<section id="hl" class="hide"><div class="card"><div class="lh"><h3>Baldes</h3></div><p class="mu" style="margin-top:0">Control aparte de las ventas: cuánto queda de cada gusto y qué baldes entran. Se cuenta en baldes: 1, 0,5, 1,5…</p>
<div class="form"><div><label>Nombre del gusto</label><input id="hl_gn" placeholder="Ej.: Dulce de leche"></div><div><label>Baldes iniciales</label><input id="hl_gb" inputmode="decimal" placeholder="0"></div><div><button class="btn" id="hl_ga">Agregar gusto</button></div></div>
<div class="wrap"><table><thead><tr><th>Gusto</th><th class="n">Baldes</th><th>Entró un balde / queda</th><th></th></tr></thead><tbody id="hl_gl"></tbody></table></div></div>
<div class="card"><h3>Historial de baldes</h3><div class="wrap"><table><thead><tr><th>Cuándo</th><th>Quién</th><th>Gusto</th><th>Movimiento</th></tr></thead><tbody id="hl_hl"></tbody></table></div></div>
<div class="card"><div class="lh"><h3>Tamaños de precio fijo</h3><button class="btn sec" id="hl_ej">Cargar tamaños de ejemplo</button></div><p class="mu" style="margin-top:0">Se venden como cualquier producto (cucurucho, 1/4, 1/2, 1 kg…). Solo el gerente o el administrador cambian precios.</p>
<div class="form"><div><label>Nombre</label><input id="hl_tn" placeholder="Ej.: 1/2 kg"></div><div><label>Precio</label><input id="hl_tp" inputmode="decimal" placeholder="0"></div><div><button class="btn" id="hl_ta">Agregar tamaño</button></div></div>
<div class="wrap"><table><thead><tr><th>Tamaño</th><th class="n">Precio</th><th>Envase (se descuenta 1 por venta)</th><th></th></tr></thead><tbody id="hl_tl"></tbody></table></div></div></section>`);
$('#masmenu').insertAdjacentHTML('beforeend','<button data-t="hl">Heladería</button>');
{const b=$('#masmenu button[data-t="hl"]');b.onclick=()=>{$$('nav button').forEach(x=>x.classList.toggle('on',x===b));$$('nav button').map(x=>x.dataset.t).forEach(s=>$('#'+s)&&$('#'+s).classList.toggle('hide',s!=='hl'));$('#masmenu').classList.add('hide');masRefresh();draw()}}
$('#i').insertAdjacentHTML('afterbegin','<div class="pills hide" id="hl_tabs" role="group" aria-label="Secciones de Inventario"><button data-ht="g">Gustos (baldes)</button><button data-ht="p">Productos y envases</button></div>');
$('#i').insertAdjacentHTML('beforeend','<div class="card hide" id="hl_inv"><div class="lh"><h3>Gustos (baldes)</h3><button class="btn sec" data-hh="1">Historial</button></div><p class="mu" style="margin-top:0">El conteo es por balde. Los productos que se venden (envases, paletas, bebidas) están en la otra sección.</p><div class="hlf"><input id="hl_q" class="srch" placeholder="Buscar gusto" autocomplete="off" aria-label="Buscar gusto"><label><input type="checkbox" id="hl_pd"> Solo los que hay que pedir</label><span class="mu" id="hl_cnt"></span></div><div id="hl_ib"></div></div>');
MODT.hl='inventario';if(typeof CF!=='undefined'&&CF.NAVN)CF.NAVN.hl='Heladería';
{const r0=relevante;relevante=t=>t==='hl'?HL.on():r0(t)}
HL.mov=h=>h.t==='ingreso'?'Entró '+PX.coma(h.baldes,2)+' balde(s)':'Quedó en '+PX.coma(h.baldes,2)+' balde(s)';
// Botón Eliminar con confirmación (dos toques, como Eliminar producto) y selector de envase.
HL.btnEliminar=p=>`<button class="btn del" data-hd="${p.id}" ${can('productos','eliminar')?'':'disabled'}>${arm==='hd'+p.id?'¿Seguro? Eliminar':'Eliminar'}</button>`;
HL.selEnvase=t=>{const ok=db.prods.filter(x=>x.tipo!=='tamano'&&!(x.balde>0)&&x.unidad!=='kg');return`<select data-te="${t.id}" aria-label="Envase de ${esc(t.name)}" ${HL.puedeStock()?'':'disabled'}><option value="">${envaseDe(t)?'Sin vincular':'Elegí un envase…'}</option>${ok.map(x=>`<option value="${x.id}" ${t.env===x.id?'selected':''}>${esc(x.name)} (${tot(x)})</option>`).join('')}</select>`};
HL.drawPant=()=>{if($('#hl').classList.contains('hide'))return;const pp=HL.puedePrecios(),ps=HL.puedeStock();
  $('#hl_gl').innerHTML=HL.gustos().map(p=>`<tr><td><b>${esc(p.name)}</b>${HL.pedir(p)?' <span class="tag low">Pedir</span>':''}</td><td class="n">${HL.fmtB(HL.baldes(p))}</td><td><button class="btn sec" data-hm="${p.id}" ${ps?'':'disabled'}>Entró 1 balde</button> <input data-hq="${p.id}" inputmode="decimal" placeholder="Queda (baldes)" style="width:130px" ${ps?'':'disabled'}> <button class="btn sec" data-ha="${p.id}" ${ps?'':'disabled'}>Ajustar</button></td><td>${HL.btnEliminar(p)}</td></tr>`).join('')||'<tr><td colspan="4" class="mu">Todavía no cargaste gustos.</td></tr>';
  $('#hl_hl').innerHTML=(db.baldes||[]).slice(-50).reverse().map(h=>`<tr><td>${new Date(h.date).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(h.user||'-')}</td><td>${esc(h.gusto)}</td><td>${HL.mov(h)}</td></tr>`).join('')||'<tr><td colspan="4" class="mu">Todavía no hay movimientos.</td></tr>';
  $('#hl_tl').innerHTML=HL.tamanos().map(p=>`<tr><td><b>${esc(p.name)}</b>${envaseDe(p)?'':' <span class="tag low">Sin envase vinculado</span>'}</td><td class="n"><input data-tp="${p.id}" value="${p.price?PX.coma(p.price,2):''}" placeholder="Sin precio" inputmode="decimal" style="width:110px" ${pp?'':'disabled'}></td><td>${HL.selEnvase(p)}</td><td>${HL.btnEliminar(p)}</td></tr>`).join('')||'<tr><td colspan="4" class="mu">Todavía no hay tamaños: cargá los de ejemplo o agregá el tuyo.</td></tr>';
  $('#hl_ej').disabled=!pp;$('#hl_ta').disabled=!pp};
{const sin=()=>toast('Tu usuario no tiene permiso para esto'),fin=(r,m)=>{if(r.err)return toast(r.err);draw();if(m)toast(m)};
  $('#hl_ga').onclick=()=>{if(!can('productos','crear'))return sin();const r=HL.nuevoGusto($('#hl_gn').value,$('#hl_gb').value);if(!r.err)['#hl_gn','#hl_gb'].forEach(s=>$(s).value='');fin(r,'Gusto agregado')};
  $('#hl_ta').onclick=()=>{if(!HL.puedePrecios())return sin();const r=HL.nuevoTamano($('#hl_tn').value,$('#hl_tp').value);if(!r.err)['#hl_tn','#hl_tp'].forEach(s=>$(s).value='');fin(r,'Tamaño agregado')};
  $('#hl_ej').onclick=()=>{if(!HL.puedePrecios())return sin();const n=HL.ejemplos();fin({},n?'Tamaños y envases cargados y vinculados: completá el precio de cada tamaño y el stock de los envases en Inventario':'Los tamaños y envases de ejemplo ya estaban')};
  const acc=cont=>e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.hd){if(!can('productos','eliminar'))return sin();if(armed('hd'+b.dataset.hd))fin(HL.eliminar(+b.dataset.hd),'Eliminado');return}if(b.dataset.hh){$('#masmenu button[data-t="hl"]').click();return}if(!HL.puedeStock())return sin();if(b.dataset.hm)fin(HL.cargar(+b.dataset.hm,1),'Balde cargado');else if(b.dataset.ha){const i=$(`#${cont} [data-hq="${b.dataset.ha}"]`);fin(HL.ajustar(+b.dataset.ha,i.value),'Stock ajustado')}};
  $('#hl_gl').onclick=acc('hl_gl');$('#hl_tl').addEventListener('click',acc('hl_tl'));$('#hl_tl').addEventListener('change',e=>{const s=e.target.closest('[data-te]');if(!s)return;if(!HL.puedeStock()){draw();return sin()}fin(HL.vincular(+s.dataset.te,s.value===''?'':+s.value))});$('#hl_inv').onclick=acc('hl_inv');
  // Cambio de precio de un tamaño: se guarda al salir del campo.
  $('#hl_tl').onchange=e=>{const i=e.target,p=db.prods.find(x=>x.id===+i.dataset.tp);if(!p)return;if(!HL.puedePrecios()){draw();return sin()}
    const v=PX.num(i.value);if(i.value.trim()===''||!(v>=0)){draw();return toast('Precio inválido')}if(Math.abs(v-p.price)>0.004){Object.assign(p,PS.filtrar(p,{price:v},'programa'));const n=PS.tomarPend();if(n)toast('La baja de precio queda pendiente de aprobación')}save();draw()}}
MODS.push(()=>HL.drawPant());

// ---------- Conteo de baldes dentro de Inventario (solo heladería): mismas funciones HL.cargar / HL.ajustar ----------
HL.invTab='g';HL.invQ='';HL.invPedir=false;
HL.enGustos=p=>HL.on()&&HL.esGusto(p);   // con rubro heladería, los gustos no se mezclan con los productos (tabla, totales ni exportación)
HL.drawInv=()=>{const on=HL.on(),ps=HL.puedeStock();$('#i').classList.toggle('hlg',on);$('#hl_inv').classList.toggle('hide',!on);$('#hl_tabs').classList.toggle('hide',!on);$('#ivf').classList.toggle('hide',!on);$('#inv_t').textContent=on?'Productos y envases':'Inventario';$('#iq').placeholder=on?'Buscar producto o envase':'Buscar producto o código';
  if(!on){delete $('#i').dataset.ht;return}
  $('#i').dataset.ht=HL.invTab;$$('#hl_tabs button').forEach(b=>b.classList.toggle('on',b.dataset.ht===HL.invTab));
  const G=HL.gustos(),q=norm(HL.invQ),M=G.filter(p=>(!q||norm(p.name).includes(q))&&(!HL.invPedir||HL.pedir(p)));$('#hl_cnt').textContent=G.length+(G.length===1?' gusto · ':' gustos · ')+HL.fmtB(G.reduce((a,p)=>a+HL.baldes(p),0))+' baldes en total';
  $('#hl_ib').innerHTML=M.map(p=>`<div class="hlr"><div class="hln"><b>${esc(p.name)}</b>${HL.pedir(p)?' <span class="tag low">Pedir</span>':''}<span class="mu">${HL.fmtB(HL.baldes(p))} ${HL.fmtB(HL.baldes(p))==='1'?'balde':'baldes'}</span></div><div class="hla"><button class="btn sec" data-hm="${p.id}" ${ps?'':'disabled'}>Entró balde</button><input data-hq="${p.id}" inputmode="decimal" placeholder="Queda" aria-label="Baldes que quedan de ${esc(p.name)}" ${ps?'':'disabled'}><button class="btn sec" data-ha="${p.id}" ${ps?'':'disabled'}>Ajustar</button><button class="btn sec" data-hed="${p.id}" ${can('productos','editar')?'':'disabled'}>Editar</button></div></div>`).join('')||(G.length?'<p class="mu">Ningún gusto coincide con la búsqueda.</p>':'<p class="mu">Todavía no cargaste gustos (Más › Heladería).</p>')};
MODS.push(()=>HL.drawInv());
document.head.insertAdjacentHTML('beforeend','<style>#hl_inv.hide,#hl_tabs.hide{display:none}#i.hlg[data-ht="g"]>.card:not(#hl_inv){display:none}.hlf{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:0 0 8px}.hlf label{display:flex;gap:6px;align-items:center;margin:0;font-size:14px;white-space:nowrap}.hlf input[type=checkbox]{width:auto}#i.hlg[data-ht="p"]>#hl_inv{display:none}#hl_tabs{margin:0 0 12px}.hlr{padding:8px 0;border-bottom:1px solid var(--bd)}.hlr:last-child{border:0}.hln{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px}.hla{display:flex;gap:6px;flex-wrap:wrap}.hla input{width:76px;flex:0 0 76px}.hla .btn{padding:6px 8px}</style>');HL.migrar();
$('#hl_inv').addEventListener('click',e=>{const b=e.target.closest('[data-hed]');if(!b||b.disabled)return;const p=db.prods.find(x=>x.id==b.dataset.hed);if(p){pick(p,true);$('nav button[data-t="p"]').click()}});$('#hl_q').oninput=e=>{HL.invQ=e.target.value;HL.drawInv()};$('#hl_pd').onchange=e=>{HL.invPedir=e.target.checked;HL.drawInv()};$('#hl_tabs').onclick=e=>{const b=e.target.closest('[data-ht]');if(!b)return;HL.invTab=b.dataset.ht;HL.drawInv()};
