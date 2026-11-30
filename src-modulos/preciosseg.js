// ===== Precios seguros: bajas con aprobación, registro de cambios de precio y precio cambiado en el carrito =====
// Quien tiene precios.editar pero no precios.aprobar: las SUBAS (y las bajas dentro del margen de Configuración) se aplican al instante;
// las demás BAJAS quedan en db.preciosPend y el producto sigue vendiéndose al precio anterior hasta que alguien las apruebe (acá o desde el celular).
// Todo cambio de precio queda en db.preciosLog. El proceso principal vuelve a controlar esto al guardar (permisos-datos.js).
const PS={ov:{},pendN:0,aviso:''};
const _eqj=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const _iso=()=>new Date().toISOString();
PS.margen=()=>Math.max(0,Number(db.cfg.precioMargen)||0);
PS.aprueba=()=>can('precios','aprobar');
PS.efectivo=(p,q)=>{let b=Number(p.price)||0;if(!esPeso(p))[...(p.tramos||[])].sort((x,y)=>x.desde-y.desde).forEach(t=>{if(q>=t.desde)b=Number(t.precio)||0});return b};
// ¿n queda más barato que v, en alguna cantidad, más que el margen permitido?
PS.esBaja=(v,n)=>{const m=PS.margen(),qs=new Set([1,...(v.tramos||[]).map(t=>t.desde),...(n.tramos||[]).map(t=>t.desde)]);for(const q of qs){const a=PS.efectivo(v,q),b=PS.efectivo(n,q);if(b<a&&(a-b)/a*100>m+1e-9)return true}return false};
PS.txtTr=t=>(t||[]).map(x=>x.desde+'='+x.precio).join('; ')||'sin precios por cantidad';
PS.val=(campo,v)=>campo==='tramos'?PS.txtTr(v):fmt(v);
PS.registrar=(p,campo,antes,despues,origen,estado,extra={})=>{
  db.preciosLog=db.preciosLog||[];db.ppid=db.ppid||1;
  const a=campo==='tramos'?PS.txtTr(antes):antes,d=campo==='tramos'?PS.txtTr(despues):despues;
  db.preciosLog.push({id:db.ppid++,date:_iso(),user:quien()||'Sin registrar',pid:p.id,nombre:p.name,campo,antes:a,despues:d,origen,estado,...extra});
  if(PS.aprueba()&&db.preciosLog.length>3000)db.preciosLog.splice(0,db.preciosLog.length-3000);   // solo quien aprueba poda el registro
  ajuste({tipo:'producto.precio',pid:p.id,txt:`${p.name}: ${campo==='tramos'?'precios por cantidad':'precio'} ${campo==='tramos'?a:fmt(a)} → ${campo==='tramos'?d:fmt(d)} (${origen}${estado==='pendiente'?' · pendiente de aprobación':estado==='rechazado'?' · rechazado':''})`})};
PS.pedir=(p,campo,antes,nuevo,origen)=>{
  db.preciosPend=db.preciosPend||[];db.ppid=db.ppid||1;
  const ya=db.preciosPend.find(x=>x.pid===p.id&&x.campo===campo&&x.estado==='pendiente'),e=ya||{id:db.ppid++,pid:p.id,campo};
  Object.assign(e,{nombre:p.name,antes:JSON.parse(JSON.stringify(antes)),nuevo:JSON.parse(JSON.stringify(nuevo)),quien:quien()||'Sin registrar',date:_iso(),origen,estado:'pendiente'});
  if(!ya)db.preciosPend.push(e);
  PS.registrar(p,campo,antes,nuevo,origen,'pendiente');PS.pendN++;PS.aviso='La baja de precio de '+p.name+' queda pendiente de aprobación: se sigue vendiendo al precio anterior'};
// d = los campos de precio que se quieren guardar ({price?, tramos?}). Devuelve lo que sí se puede aplicar ahora; lo demás queda pedido.
PS.filtrar=(p,d,origen)=>{const out={...d};
  if('price' in d){const np=Number(d.price);if(Math.abs(np-(p.price||0))>0.004){
    const baja=np<p.price&&(p.price-np)/p.price*100>PS.margen()+1e-9;
    if(baja&&!PS.aprueba()){out.price=p.price;PS.pedir(p,'price',p.price,np,origen)}else PS.registrar(p,'price',p.price,np,origen,'aplicado')}}
  if('tramos' in d){const nt=d.tramos||[],ot=p.tramos||[];if(!_eqj(nt,ot)){
    const base=out.price!==undefined?out.price:p.price;
    if(!PS.aprueba()&&PS.esBaja({...p,price:base},{...p,price:base,tramos:nt})){out.tramos=ot;PS.pedir(p,'tramos',ot,nt,origen)}else PS.registrar(p,'tramos',ot,nt,origen,'aplicado')}}
  return out};
PS.tomarPend=()=>{const n=PS.pendN;PS.pendN=0;return n};
PS.tomarAviso=()=>{const n=PS.tomarPend(),a=PS.aviso;PS.aviso='';return n?(n===1?a:n+' bajas de precio quedan pendientes de aprobación'):''};
// Aprobar o rechazar un pedido (solo con precios.aprobar). Al aprobar se aplica el precio.
PS.resolver=(id,ok,motivo)=>{if(!UT.chk('precios','aprobar'))return false;
  const x=(db.preciosPend||[]).find(y=>y.id===id&&y.estado==='pendiente');if(!x)return false;
  const p=db.prods.find(q=>q.id===x.pid);
  if(ok&&!p){x.estado='rechazado';x.motivo='El producto ya no existe'}
  else if(ok){if(x.campo==='price'){const a=p.price;p.price=x.nuevo;PS.registrar(p,'price',a,x.nuevo,'aprobación del pedido de '+x.quien,'aprobado')}
    else{const a=p.tramos||[];p.tramos=JSON.parse(JSON.stringify(x.nuevo));PX.limpiar(p);PS.registrar(p,'tramos',a,x.nuevo,'aprobación del pedido de '+x.quien,'aprobado')}x.estado='aprobado'}
  else{x.estado='rechazado';x.motivo=String(motivo||'').slice(0,120);PS.registrar(p||{id:x.pid,name:x.nombre},x.campo,x.antes,x.nuevo,'pedido de '+x.quien,'rechazado')}
  x.por=quien()||'Sin registrar';x.resuelto=_iso();
  const res=db.preciosPend.filter(y=>y.estado!=='pendiente');if(res.length>300){const sacar=new Set(res.slice(0,res.length-300).map(y=>y.id));db.preciosPend=db.preciosPend.filter(y=>!sacar.has(y.id))}
  save();draw();toast(ok?(x.estado==='aprobado'?'Precio aprobado y aplicado':x.motivo):'Pedido rechazado');return true};
// ---- Precio cambiado en el carrito (= descuento): pide descuentos.crear y un motivo ----
PS.limpiarOv=()=>{Object.keys(PS.ov).forEach(id=>{if(cart[id]===undefined)delete PS.ov[id]})};
PS.pedirPrecioVenta=p=>{if(PS.ov[p.id]){delete PS.ov[p.id];return drawCart()}
  if(!UT.chk('descuentos','crear'))return;
  const ov=document.createElement('div');ov.className='ov';ov.id='ps_ov';ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');
  const lista=precioLista(p,cart[p.id]);
  ov.innerHTML=`<div class="card" style="max-width:420px;width:100%"><h3>Cambiar el precio de esta venta</h3><p class="mu" style="margin-top:0">${esc(p.name)}: precio de lista ${fmt(lista)}. Es un descuento: queda marcado en la venta y en los reportes.</p><div class="form"><div><label for="ps_p">Precio cobrado (ARS)</label><input id="ps_p" inputmode="decimal" autocomplete="off"></div><div><label for="ps_m">Motivo</label><input id="ps_m" maxlength="80" autocomplete="off" placeholder="Ej.: producto golpeado"></div></div><p id="ps_e" class="mu" style="color:var(--bad);min-height:1.2em"></p><div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn sec" id="ps_x">Cancelar</button><button class="btn" id="ps_ok">Aplicar</button></div></div>`;
  document.body.appendChild(ov);$('#ps_p').focus();
  $('#ps_x').onclick=()=>ov.remove();
  $('#ps_ok').onclick=()=>{const v=UT.num($('#ps_p').value),m=$('#ps_m').value.trim();
    if(v==null||!isFinite(v)||v<0||v>=1e9)return $('#ps_e').textContent='Escribí el precio que se cobra (0 o más).';
    if(m.length<3)return $('#ps_e').textContent='Escribí el motivo del cambio.';
    PS.ov[p.id]={p:Math.round(v*100)/100,motivo:m};ov.remove();drawCart()}};
// ---- Reportes: descuentos y precios cambiados ----
PS.afectada=s=>s&&!s.void&&((s.items||[]).some(i=>i.ov)||Number(s.disc)>0);
PS.dejado=s=>(s.items||[]).reduce((a,i)=>{const ref=i.ov?Number(i.pl):(Number(s.disc)>0?Math.round(Number(i.price)*100/(100-Number(s.disc)))/100:Number(i.price));return a+Math.max(0,(ref-Number(i.price))*Number(i.qty))},0);
PS.resumen=ventas=>{const por={};let total=0,n=0;ventas.filter(PS.afectada).forEach(s=>{const d=PS.dejado(s),u=s.user||'Sin registrar';if(d<=0.004)return;n++;total+=d;por[u]=por[u]||{n:0,d:0,mot:new Set()};por[u].n++;por[u].d+=d;(s.items||[]).forEach(i=>{if(i.ov&&i.motivo)por[u].mot.add(i.motivo)})});return{n,total,por}};
PS.drawDesc=()=>{if($('#rp_desc')===null)$('#kpis').insertAdjacentHTML('afterend','<div class="card" id="rp_desc"></div>');
  const S=inRange(),R=PS.resumen(S),box=$('#rp_desc');
  box.innerHTML=`<h3 style="margin-top:0">Descuentos y precios cambiados</h3>${R.n?`<p style="margin:0 0 8px">En el período se dejaron de cobrar <b>${fmt(R.total)}</b> en <b>${R.n}</b> ${R.n===1?'venta':'ventas'} (descuentos a clientes y precios cambiados en el carrito).</p><div class="wrap"><table><thead><tr><th>Usuario</th><th class="n">Ventas</th><th class="n">Dejó de cobrar</th><th>Motivos</th></tr></thead><tbody>${Object.entries(R.por).sort((a,b)=>b[1].d-a[1].d).map(([u,v])=>`<tr><td>${esc(u)}</td><td class="n">${v.n}</td><td class="n">${fmt(v.d)}</td><td style="white-space:normal">${esc([...v.mot].slice(0,3).join(' · '))}</td></tr>`).join('')}</tbody></table></div>`:'<p class="mu" style="margin:0">No hubo descuentos ni precios cambiados en este período.</p>'}`;
  $$('#hist tr').forEach(tr=>{const b=tr.querySelector('[data-p]'),s=b&&db.sales.find(x=>x.id==b.dataset.p);if(s&&PS.afectada(s)&&PS.dejado(s)>0.004&&!tr.querySelector('.ps-tag')){const c=tr.children[1];if(c)c.insertAdjacentHTML('beforeend',` <span class="tag low ps-tag" title="${esc(s.items.filter(i=>i.ov).map(i=>i.motivo).join(' · ')||'Descuento a cliente')}">${s.items.some(i=>i.ov)?'Precio cambiado':'Descuento'} −${fmt(PS.dejado(s))}</span>`)}})};
{const r0=drawRep;drawRep=function(){const r=r0.apply(this,arguments);PS.drawDesc();return r}}
// ---- Vista «Precios»: pendientes de aprobación y registro de cambios ----
$('main').insertAdjacentHTML('beforeend',`<section id="j" class="hide"><div class="card"><div class="lh"><h3>Precios pendientes de aprobación</h3></div><p class="mu" style="margin-top:0" id="ps_ayuda"></p><div class="wrap"><table><thead><tr><th>Fecha</th><th>Pidió</th><th>Producto</th><th>Cambio</th><th>Origen</th><th></th></tr></thead><tbody id="ps_pl"></tbody></table></div></div>
<div class="card"><div class="lh"><h3>Cambios de precio</h3></div><div class="form"><div><label>Usuario</label><select id="ps_u"></select></div><div><label>Origen</label><select id="ps_o"></select></div><div><label>Buscar producto</label><input id="ps_b" placeholder="Nombre"></div></div><p id="ps_s" class="mu" style="margin:0 0 8px"></p><div class="wrap"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Producto</th><th>Antes</th><th>Después</th><th>Origen</th><th>Estado</th></tr></thead><tbody id="ps_ll"></tbody></table></div></div></section>`);
$('#masmenu').insertAdjacentHTML('beforeend','<button data-t="j">Precios</button>');
{const b=$('#masmenu button[data-t="j"]');b.onclick=()=>{$$('nav button').forEach(x=>x.classList.toggle('on',x===b));$$('nav button').map(x=>x.dataset.t).forEach(s=>$('#'+s)&&$('#'+s).classList.toggle('hide',s!=='j'));$('#masmenu').classList.add('hide');masRefresh();draw()}}
MODT.j='productos';if(typeof CF!=='undefined'&&CF.NAVN)CF.NAVN.j='Precios';
{const r0=relevante;relevante=t=>t==='j'?true:r0(t)}
PS.pendientes=()=>(db.preciosPend||[]).filter(x=>x.estado==='pendiente');
PS.dif=x=>x.campo==='tramos'?'Por cantidad: '+PS.txtTr(x.antes)+' → '+PS.txtTr(x.nuevo):fmt(x.antes)+' → '+fmt(x.nuevo)+(x.antes>0?` (${((x.nuevo-x.antes)/x.antes*100).toFixed(1).replace('.',',')} %)`:'');
PS.draw=()=>{if($('#j').classList.contains('hide'))return;const ap=PS.aprueba(),P=PS.pendientes();
  $('#ps_ayuda').textContent=ap?`Las bajas de precio de tus empleados esperan acá. Mientras tanto se vende al precio anterior. Las subas se aplican solas. Margen de baja sin aprobación: ${PS.margen()} % (se cambia en Configuración).`:'Tus bajas de precio esperan que las apruebe el dueño. Mientras tanto se sigue vendiendo al precio anterior.';
  $('#ps_pl').innerHTML=P.map(x=>`<tr><td>${new Date(x.date).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(x.quien)}</td><td><b>${esc(x.nombre)}</b></td><td style="white-space:normal">${esc(PS.dif(x))}</td><td>${esc(x.origen)}</td><td>${ap?`<input data-psm="${x.id}" placeholder="Motivo (si rechazás)" style="width:150px"> <button class="btn" data-psa="${x.id}">Aprobar</button> <button class="btn del" data-psr="${x.id}">Rechazar</button>`:'<span class="tag low">Pendiente</span>'}</td></tr>`).join('')||'<tr><td colspan="6" class="mu">No hay precios pendientes.</td></tr>';
  const L=(db.preciosLog||[]).slice().reverse(),su=$('#ps_u'),so=$('#ps_o'),cu=su.value,co=so.value,us=[...new Set(L.map(x=>x.user))].sort(),os=[...new Set(L.map(x=>x.origen))].sort();
  su.innerHTML='<option value="">Todos</option>'+us.map(u=>`<option>${esc(u)}</option>`).join('');su.value=us.includes(cu)?cu:'';so.innerHTML='<option value="">Todos</option>'+os.map(u=>`<option>${esc(u)}</option>`).join('');so.value=os.includes(co)?co:'';
  const q=norm($('#ps_b').value.trim()),F=L.filter(x=>(!su.value||x.user===su.value)&&(!so.value||x.origen===so.value)&&(!q||norm(x.nombre).includes(q)));
  $('#ps_s').textContent=`${F.length} ${F.length===1?'cambio':'cambios'}${F.length>200?' · se muestran los 200 más recientes':''}`;
  const ET={aplicado:'ok',aprobado:'ok',pendiente:'low',rechazado:'out'},f=(x,v)=>x.campo==='tramos'?esc(v):fmt(v);
  $('#ps_ll').innerHTML=F.slice(0,200).map(x=>`<tr><td>${new Date(x.date).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(x.user)}</td><td><b>${esc(x.nombre)}</b>${x.campo==='tramos'?' <span class="mu">(por cantidad)</span>':''}</td><td>${f(x,x.antes)}</td><td>${f(x,x.despues)}</td><td>${esc(x.origen)}</td><td><span class="tag ${ET[x.estado]||''}">${esc(x.estado)}</span></td></tr>`).join('')||'<tr><td colspan="7" class="mu">Todavía no hay cambios de precio registrados.</td></tr>'};
$('#j').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.psa)PS.resolver(+b.dataset.psa,true);if(b.dataset.psr){const m=$(`#j [data-psm="${b.dataset.psr}"]`);PS.resolver(+b.dataset.psr,false,m&&m.value)}});
['#ps_u','#ps_o'].forEach(s=>$(s).onchange=PS.draw);$('#ps_b').oninput=PS.draw;
MODS.push(PS.draw);
// ---- Configuración: margen de baja sin aprobación ----
{const k=$('#cfg_motivos');if(k)k.insertAdjacentHTML('afterend',`<div class="card" id="cfg_precios" data-kw="precios bajas aprobacion margen descuento empleado"><h3>Bajas de precio</h3><p class="mu cfg-e">Quien no aprueba precios puede subirlos al instante, pero una <b>baja</b> queda pendiente hasta que el dueño la apruebe (acá o desde el celular). Margen: la baja de hasta este porcentaje se aplica sin aprobación. Con 0 %, toda baja pide aprobación.</p><div class="form"><div><label for="cfg_pm">Margen de baja sin aprobación (%)</label><input id="cfg_pm" type="number" min="0" max="100" step="0.5"></div></div></div>`);
  const i=$('#cfg_pm');if(i){const ver=()=>{i.value=PS.margen();i.disabled=!PS.aprueba()};ver();MODS.push(ver);
    i.onchange=()=>{if(!UT.chk('precios','aprobar')){ver();return}const v=Math.min(100,Math.max(0,parseFloat(i.value)||0));db.cfg.precioMargen=v;save();i.value=v;toast('Margen guardado: '+v+' %')}}}
// ---- Campana del dueño ----
PS.avisos=()=>{if(!PS.aprueba())return[];const o=[],yo=quien();
  PS.pendientes().forEach(x=>o.push({t:'precios',k:'pp'+x.id,cls:'out',txt:`${x.quien} pidió bajar ${x.nombre}: ${PS.dif(x)}. Aprobalo o rechazalo en Precios.`,ir:'j'}));
  const desde=Date.now()-7*864e5;(db.preciosLog||[]).filter(x=>x.estado==='aplicado'&&x.user!==yo&&Date.parse(x.date)>=desde&&x.origen!=='carga rápida').slice(-5).forEach(x=>o.push({t:'precios',k:'pl'+x.id,cls:'low',txt:`${x.user} cambió el precio de ${x.nombre}: ${x.campo==='tramos'?String(x.antes)+' → '+String(x.despues):fmt(x.antes)+' → '+fmt(x.despues)}.`,ir:'j'}));
  return o};
