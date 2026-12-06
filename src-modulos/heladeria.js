// ===== Heladería (v5.10): gustos por balde dentro de Inventario y productos "Granel" con envase =====
// Ya no hay pantalla propia. Modelo (todo opcional; un negocio que no es heladería no cambia):
//   gusto  = producto por peso con `balde:1`: la unidad es el BALDE (el stock se guarda en milésimas de balde: 1 balde = 1000, 0,5 = 500). Nunca se muestran kilos ni gramos.
//            NO se toca con las ventas: solo se carga cuánto queda y qué baldes entran. Cada movimiento queda en `db.baldes` (quién, cuándo, antes y después).
//   envase = producto común con `envase:true` (cucuruchos, vasos, envase de 1 kg) con su stock en Inventario.
//   granel = producto común de la categoría "Granel" (cucurucho 1 bocha, 2 bochas, 1/4, 1/2, 1 kg…) con su precio y `env` = id de su envase: vender 1 descuenta 1 de ese
//            envase y lo disponible sale del stock del envase (envaseDe, avail, sell y restore del núcleo). Varios productos pueden compartir el mismo envase.
//            `sinStock:true` = se vende sin controlar stock (así quedaron los tamaños viejos que no tenían envase).
// Configuración: db.cfg.hel = { pedir (baldes) }. Las ventas usan user y la caja del empleado, como en el resto del sistema.
const HL={};
HL.on=()=>PX.on('heladeria');
HL.cfg=()=>db.cfg.hel||{};
HL.esGusto=p=>!!p&&p.unidad==='kg'&&p.balde>0;
HL.gustos=()=>db.prods.filter(HL.esGusto);
HL.granel=p=>!!p&&(p.env!=null||!!p.sinStock);
// Lo propio de la heladería (gustos por balde, envases y productos Granel) solo se ve en los rubros que la usan.
// En otro rubro (por ejemplo, quedó de una prueba anterior) se oculta mientras esté vacío; con precio, stock o ventas se deja visible para no perder nada.
HL.propio=p=>!!p&&(HL.esGusto(p)||!!p.envase||HL.granel(p));
HL._vend=null;HL.vendido=id=>{if(!HL._vend||HL._vend.db!==db||HL._vend.n!==db.sales.length){const s=new Set();db.sales.forEach(v=>(v.items||[]).forEach(i=>s.add(i.id)));HL._vend={db,n:db.sales.length,s}}return HL._vend.s.has(id)};
HL.usado=p=>p.price>0||tot(p)>0||HL.vendido(p.id);
HL.fuera=p=>!HL.on()&&HL.propio(p)&&!HL.usado(p);
HL.visibles=()=>db.prods.filter(p=>!HL.fuera(p));
// Solo administrador y gerente cambian precios (lo vuelve a controlar el proceso principal en usuarios.js).
HL.puedePrecios=()=>!AU.habilitado||!HL.on()||(['admin','gerente'].includes((AU.usuario||{}).rol)&&can('productos','editar'));
HL.puedeStock=()=>can('productos','editar');
HL.baldes=p=>tot(p)/1000;
// Datos de la v5.7.0 (`balde` = kg por balde y stock en gramos) pasan una sola vez a baldes sin perder la cantidad. Idempotente: con `balde:1` no hace nada.
// Datos de la v5.9: los tamaños (`tipo:'tamano'`) pasan a productos comunes de la categoría "Granel" con su precio, su envase (que queda marcado como envase) y sus ventas intactos.
// Un tamaño sin envase (o con el envase borrado) sigue vendiéndose sin controlar stock (`sinStock`). Idempotente.
HL.migrarGranel=()=>{(db.prods||[]).forEach(p=>{if(p.tipo!=='tamano')return;const e=p.env!=null?db.prods.find(x=>x.id===p.env&&x.tipo!=='tamano'&&!(x.balde>0)):null;delete p.tipo;p.cat='Granel';if(e)e.envase=true;else{delete p.env;p.sinStock=true}});if(HL.on())(db.prods||[]).forEach(p=>{if(p.cat==='Envases'&&!p.envase&&!p.balde&&p.unidad!=='kg'&&!HL.granel(p))p.envase=true})};   // en la heladería, lo de la categoría "Envases" (también lo importado del catálogo) ya es envase
HL.migrar=()=>{HL.migrarGranel();(db.prods||[]).forEach(p=>{if(!HL.esGusto(p)||p.balde===1)return;const k=p.balde;p.lots.forEach(l=>{l.qty=Math.round(l.qty/k)});if(p.min>0)p.min=Math.round(p.min/k*1000)/1000;p.balde=1});if(db.cfg&&db.cfg.hel)delete db.cfg.hel.balde};
// Se muestra redondeado al cuarto de balde (0,5 · 1 · 1,5); los gramos reales siguen guardados.
HL.fmtB=b=>{const r=Math.round(b*4)/4;return r===0&&b>0?'menos de 0,25':PX.coma(r,2)};
HL.pedir=p=>HL.baldes(p)<(HL.cfg().pedir||1);
// ---------- Baldes: gustos, ingresos, ajustes e historial (quién, cuándo, antes y después) ----------
HL.log=(p,t,baldes,g,antes)=>{db.baldes=db.baldes||[];db.bid=db.bid||1;const a=Math.round(antes*1000)/1000;db.baldes.push({id:db.bid++,date:new Date().toISOString(),user:quien(),gid:p.id,gusto:p.name,t,baldes,g,antes:a,desp:Math.round((a+g/1000)*1000)/1000});if(db.baldes.length>5000)db.baldes.splice(0,db.baldes.length-5000)};
HL.nuevoGusto=(nombre,baldes)=>{nombre=String(nombre||'').trim().slice(0,60);if(!nombre)return{err:'Escribí el nombre del gusto'};if(db.prods.some(p=>norm(p.name)===norm(nombre)))return{err:'Ese nombre ya existe'};
  const n=baldes===''||baldes==null?0:PX.num(baldes);if(!(n>=0&&n<=1000))return{err:'Cantidad de baldes inválida'};
  const p={id:db.nid++,name:nombre,code:'',price:0,cost:0,min:0,unidad:'kg',balde:1,cat:'Helado',lots:[]};db.prods.push(p);HL.log(p,'alta',0,0,0);ajuste({tipo:'producto.alta',pid:p.id,txt:'Gusto '+p.name+' agregado'});if(n>0)HL.cargar(p.id,n);else save();return{ok:true,p}};
// Entran n baldes nuevos.
HL.cargar=(id,n)=>{const p=db.prods.find(x=>x.id===id),g=p&&Math.round(n*1000);if(!p||!(g>0))return{err:'Cargá una cantidad de baldes mayor a 0'};const a=HL.baldes(p);addLot(p,'Baldes',g,'');HL.log(p,'ingreso',n,g,a);ajuste({tipo:'stock.ingreso',pid:p.id,txt:p.name+': +'+PX.coma(n,2)+' balde(s)'});save();return{ok:true}};
// Ajuste manual ("queda medio balde"): deja el stock en `baldes` baldes y anota la diferencia.
HL.ajustar=(id,baldes)=>{const p=db.prods.find(x=>x.id===id),b=PX.num(baldes);if(!p)return{err:'Gusto inexistente'};if(!(b>=0))return{err:'Escribí cuántos baldes quedan (ej.: 0,5)'};
  const meta=Math.round(b*1000),dif=meta-tot(p),a=HL.baldes(p);if(!dif)return{ok:true};
  if(dif>0)addLot(p,'Ajuste',dif,'');else{let n=-dif;p.lots.slice().sort((x,y)=>(x.exp||'9')>(y.exp||'9')?1:-1).forEach(l=>{const u=Math.min(l.qty,n);l.qty-=u;n-=u});p.lots=p.lots.filter(l=>l.qty>0)}
  HL.log(p,'ajuste',b,dif,a);ajuste({tipo:'stock.ajuste',pid:p.id,txt:p.name+': ajuste a '+PX.coma(b,2)+' balde(s) ('+(dif>0?'+':'')+PX.coma(dif/1000,2)+')'});save();return{ok:true,dif}};
// Eliminar un gusto: solo quien puede eliminar productos (el proceso principal lo vuelve a controlar). Las ventas y el historial de baldes guardan el nombre y no se rompen.
HL.eliminarGusto=id=>{const p=db.prods.find(x=>x.id===id);if(!HL.esGusto(p))return{err:'Solo se eliminan gustos'};if(!can('gustos','eliminar'))return{err:'Solo el administrador puede eliminar gustos'};
  HL.log(p,'baja',0,-tot(p),HL.baldes(p));db.prods=db.prods.filter(x=>x.id!==id);delete cart[id];ajuste({tipo:'producto.eliminado',pid:id,txt:p.name+': gusto eliminado'});save();return{ok:true}};
// ---------- Productos Granel con envase ----------
// Nombres de ejemplo al elegir el rubro (sin precio: lo carga el gerente). No pisa los que ya existen.
// El 1/4, 1/2 y 1 kg se venden directo como envase (cada uno con su precio y su stock). Solo el cucurucho tiene
// tres precios sobre el mismo stock: suelto (el envase mismo), 1 bocha y 2 bochas (Granel que usa ese envase).
HL.EJ_ENV=['1/4 kg','1/2 kg','1 kg','Cucurucho'];
HL.EJ=[['Cucurucho 1 bocha','Cucurucho'],['Cucurucho 2 bochas','Cucurucho']];
HL.ejemplos=()=>{let n=0;const hay=x=>db.prods.find(p=>norm(p.name)===norm(x));
  HL.EJ_ENV.forEach(e=>{if(!hay(e)){db.prods.push({id:db.nid++,name:e,code:'',price:0,cost:0,min:0,cat:'Envases',envase:true,lots:[]});n++}});
  HL.EJ.forEach(([t,e])=>{let tp=hay(t),ep=hay(e);if(!ep){ep={id:db.nid++,name:e,code:'',price:0,cost:0,min:0,cat:'Envases',envase:true,lots:[]};db.prods.push(ep);n++}
    if(!tp){tp={id:db.nid++,name:t,code:'',price:0,cost:0,min:0,cat:'Granel',lots:[]};db.prods.push(tp);n++}
    if(tp.env==null&&!tp.sinStock&&ep.envase&&!ep.balde&&tp.cat==='Granel'){tp.env=ep.id;n++}});if(n)save();return n};
// Productos que usan este envase: se avisa antes de borrarlo y después quedan sin control de stock (como antes de tener envase).
HL.usan=id=>db.prods.filter(t=>t.env===id);
HL.avisoEnvase=id=>{const u=HL.usan(id);if(u.length)toast(u.map(t=>t.name).join(', ')+' usa este envase y va a quedar sin control de stock: tocá otra vez para eliminar')};
HL.desvincular=id=>HL.usan(id).forEach(t=>{delete t.env;t.sinStock=true});

// ---------- Gustos por balde dentro de Inventario (solo heladería) ----------
$('#i').insertAdjacentHTML('afterbegin','<div class="pills hide" id="hl_tabs" role="group" aria-label="Secciones de Inventario"><button data-ht="g">Gustos (baldes)</button><button data-ht="p">Productos y envases</button></div>');
$('#i').insertAdjacentHTML('beforeend','<div class="card hide" id="hl_inv"><div class="lh"><h3>Gustos (baldes)</h3><button class="btn sec" data-hh="1" id="hl_bh">Historial</button></div><p class="mu" style="margin-top:0">El conteo es por balde. Los productos que se venden (envases, paletas, bebidas) están en la otra sección.</p><div class="form hlnew"><div><label for="hl_gn">Nuevo gusto</label><input id="hl_gn" placeholder="Ej.: Dulce de leche" autocomplete="off"></div><div><label for="hl_gb">Baldes</label><input id="hl_gb" inputmode="decimal" placeholder="0"></div><div><button class="btn" id="hl_ga" type="button">Agregar gusto</button></div></div><div class="hlf"><input id="hl_q" class="srch" placeholder="Buscar gusto" autocomplete="off" aria-label="Buscar gusto"><label><input type="checkbox" id="hl_pd"> Solo los que hay que pedir</label><span class="mu" id="hl_cnt"></span></div><div id="hl_ib"></div><div id="hl_hist" class="hide"><h4 style="margin:12px 0 4px">Historial de baldes</h4><div class="wrap"><table><thead><tr><th>Cuándo</th><th>Quién</th><th>Gusto</th><th>Antes → después</th></tr></thead><tbody id="hl_hl"></tbody></table></div></div></div>');
HL.antesDesp=h=>{const a=h.antes!=null?h.antes:h.t==='ajuste'?h.baldes-h.g/1000:null,d=h.desp!=null?h.desp:h.t==='ajuste'?h.baldes:null;return a==null||d==null?null:[a,d]};
HL.mov=h=>{const x=HL.antesDesp(h),n=v=>HL.fmtB(v);return h.t==='alta'?'Gusto agregado':h.t==='baja'?'Gusto eliminado'+(x?' (había '+n(x[0])+')':''):(h.t==='ingreso'?'Entró '+PX.coma(h.baldes,2)+' balde(s)':'Ajuste')+(x?' · '+n(x[0])+' → '+n(x[1]):'')};
HL.invTab='g';HL.invQ='';HL.invPedir=false;HL.verHist=false;
HL.enGustos=p=>HL.on()&&HL.esGusto(p);   // con rubro heladería, los gustos no se mezclan con los productos (tabla, totales ni exportación)
HL.btnEliminar=p=>`<button class="btn del" data-hd="${p.id}" ${can('gustos','eliminar')?'':'disabled title="Solo el administrador puede eliminar gustos"'}>${arm==='hd'+p.id?'¿Seguro? Eliminar':'Eliminar'}</button>`;
HL.drawInv=()=>{const on=HL.on(),ps=HL.puedeStock(),pc=can('productos','crear');$('#i').classList.toggle('hlg',on);$('#hl_inv').classList.toggle('hide',!on);$('#hl_tabs').classList.toggle('hide',!on);$('#ivf').classList.toggle('hide',!on);$('#inv_t').textContent=on?'Productos y envases':'Inventario';$('#iq').placeholder=on?'Buscar producto o envase':'Buscar producto o código';
  if(!on){delete $('#i').dataset.ht;return}
  $('#i').dataset.ht=HL.invTab;$$('#hl_tabs button').forEach(b=>b.classList.toggle('on',b.dataset.ht===HL.invTab));
  $('#hl_ga').disabled=!pc;$('#hl_gn').disabled=!pc;$('#hl_gb').disabled=!pc;$('#hl_hist').classList.toggle('hide',!HL.verHist);$('#hl_bh').textContent=HL.verHist?'Ocultar historial':'Historial';
  const G=HL.gustos(),q=norm(HL.invQ),M=G.filter(p=>(!q||norm(p.name).includes(q))&&(!HL.invPedir||HL.pedir(p)));$('#hl_cnt').textContent=G.length+(G.length===1?' gusto · ':' gustos · ')+HL.fmtB(G.reduce((a,p)=>a+HL.baldes(p),0))+' baldes en total';
  $('#hl_ib').innerHTML=M.map(p=>`<div class="hlr"><div class="hln"><b>${esc(p.name)}</b>${HL.pedir(p)?' <span class="tag low">Pedir</span>':''}<span class="mu">${HL.fmtB(HL.baldes(p))} ${HL.fmtB(HL.baldes(p))==='1'?'balde':'baldes'}</span></div><div class="hla"><button class="btn sec" data-hm="${p.id}" ${ps?'':'disabled'}>Entró balde</button><input data-hq="${p.id}" inputmode="decimal" placeholder="Queda" aria-label="Baldes que quedan de ${esc(p.name)}" ${ps?'':'disabled'}><button class="btn sec" data-ha="${p.id}" ${ps?'':'disabled'}>Ajustar</button><button class="btn sec" data-hed="${p.id}" ${can('productos','editar')?'':'disabled'}>Editar</button>${HL.btnEliminar(p)}</div></div>`).join('')||(G.length?'<p class="mu">Ningún gusto coincide con la búsqueda.</p>':'<p class="mu">Todavía no cargaste gustos: escribí el nombre arriba y tocá Agregar gusto.</p>');
  $('#hl_hl').innerHTML=HL.verHist?(db.baldes||[]).slice(-100).reverse().map(h=>`<tr><td>${new Date(h.date).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(h.user||'-')}</td><td>${esc(h.gusto)}</td><td>${esc(HL.mov(h))}</td></tr>`).join('')||'<tr><td colspan="4" class="mu">Todavía no hay movimientos.</td></tr>':''};
MODS.push(()=>HL.drawInv());
{const sin=()=>toast('Tu usuario no tiene permiso para esto'),fin=(r,m)=>{if(r.err)return toast(r.err);draw();if(m)toast(m)};
  $('#hl_ga').onclick=()=>{if(!can('productos','crear'))return sin();const r=HL.nuevoGusto($('#hl_gn').value,$('#hl_gb').value);if(!r.err)['#hl_gn','#hl_gb'].forEach(s=>$(s).value='');fin(r,'Gusto agregado')};
  $('#hl_gn').onkeydown=$('#hl_gb').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('#hl_ga').click()}};
  $('#hl_inv').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.hh){HL.verHist=!HL.verHist;return HL.drawInv()}
    if(b.dataset.hd){if(!can('gustos','eliminar'))return sin();if(armed('hd'+b.dataset.hd))fin(HL.eliminarGusto(+b.dataset.hd),'Gusto eliminado');return}
    if(b.dataset.hed){const p=db.prods.find(x=>x.id==b.dataset.hed);if(p){pick(p,true);$('nav button[data-t="p"]').click()}return}
    if(!HL.puedeStock())return sin();if(b.dataset.hm)fin(HL.cargar(+b.dataset.hm,1),'Balde cargado');else if(b.dataset.ha){const i=$(`#hl_ib [data-hq="${b.dataset.ha}"]`);fin(HL.ajustar(+b.dataset.ha,i.value),'Stock ajustado')}});
  $('#hl_q').oninput=e=>{HL.invQ=e.target.value;HL.drawInv()};$('#hl_pd').onchange=e=>{HL.invPedir=e.target.checked;HL.drawInv()};$('#hl_tabs').onclick=e=>{const b=e.target.closest('[data-ht]');if(!b)return;HL.invTab=b.dataset.ht;HL.drawInv()}}
document.head.insertAdjacentHTML('beforeend','<style>#hl_inv.hide,#hl_tabs.hide{display:none}#i.hlg[data-ht="g"]>.card:not(#hl_inv){display:none}.hlf{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:0 0 8px}.hlf label{display:flex;gap:6px;align-items:center;margin:0;font-size:14px;white-space:nowrap}.hlf input[type=checkbox]{width:auto}#i.hlg[data-ht="p"]>#hl_inv{display:none}#hl_tabs{margin:0 0 12px}.hlnew{margin:0 0 10px}.hlr{padding:8px 0;border-bottom:1px solid var(--bd)}.hlr:last-child{border:0}.hln{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px}.hla{display:flex;gap:6px;flex-wrap:wrap}.hla input{width:76px;flex:0 0 76px}.hla .btn{padding:6px 8px}</style>');HL.migrar();
