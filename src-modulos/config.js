// ===== Configuración: encuesta inicial, personalización, Inicio, ayuda, seguridad y privacidad =====
const CF={};
CF.TIPOS={minorista:'Minorista (ropa, electrónica, etc.)',servicios:'Servicios (consultoría, reparaciones, etc.)',restaurante:'Restaurante / Cafetería',online:'Comercio online',mayorista:'Distribuidor / Mayorista',otro:'Otro'};
CF.VOLS={pequeno:'Pequeño (1 a 10 transacciones por día)',mediano:'Mediano (11 a 50 por día)',grande:'Grande (51 o más por día)'};
CF.NECS={inventario:'Inventario físico',proveedores:'Proveedores y compras',facturas:'Facturas y cobros',empleados:'Empleados y nóminas',caja:'Caja y bancos',clientes:'Clientes y deudas',reportes:'Reportes financieros',automatizacion:'Automatización de procesos'};
CF.PAISES={AR:{n:'Argentina',mon:'ARS',loc:'es-AR',imp:'IVA',tasa:21,id:'CUIT'},ES:{n:'España',mon:'EUR',loc:'es-ES',imp:'IVA',tasa:21,id:'NIF'},MX:{n:'México',mon:'MXN',loc:'es-MX',imp:'IVA',tasa:16,id:'RFC'},CL:{n:'Chile',mon:'CLP',loc:'es-CL',imp:'IVA',tasa:19,id:'RUT'},UY:{n:'Uruguay',mon:'UYU',loc:'es-UY',imp:'IVA',tasa:22,id:'RUT'},CO:{n:'Colombia',mon:'COP',loc:'es-CO',imp:'IVA',tasa:19,id:'NIT'},PE:{n:'Perú',mon:'PEN',loc:'es-PE',imp:'IGV',tasa:18,id:'RUC'},BR:{n:'Brasil',mon:'BRL',loc:'pt-BR',imp:'ICMS',tasa:18,id:'CNPJ'},US:{n:'Estados Unidos',mon:'USD',loc:'en-US',imp:'Sales tax',tasa:0,id:'EIN'},OT:{n:'Otro país',mon:'USD',loc:'es-AR',imp:'Impuesto',tasa:0,id:'ID fiscal'}};
CF.MONEDAS={ARS:'Peso argentino',USD:'Dólar estadounidense',EUR:'Euro',MXN:'Peso mexicano',CLP:'Peso chileno',UYU:'Peso uruguayo',COP:'Peso colombiano',PEN:'Sol peruano',BRL:'Real brasileño'};
CF.WN={ventas:'Ventas de hoy',caja:'Dinero cobrado hoy',stock:'Stock bajo',vencer:'Productos por vencer',deudas:'Deuda de clientes',pedidos:'Pedidos abiertos',top:'Más vendidos',margen:'Ganancia del mes',tendencia:'Gráfico de ventas',cobros:'Cobros para recordar'};
CF.NAVN={h:'Inicio',v:'Ventas',i:'Inventario',p:'Productos',o:'Pedidos',c:'Clientes',e:'Baja de Stock',f:'Finanzas',r:'Reportes',a:'Analítica',g:'Configuración',u:'Usuarios'};
// Perfil por tipo de comercio: orden del menú, widgets del Inicio, categorías de gastos y consejos.
CF.PERFIL={
  minorista:{prim:['h','v','p','i','c','r'],menu:['h','v','p','i','c','o','f','r','a','e','g','u'],w:['ventas','caja','stock','top','tendencia','deudas','margen'],gastos:['Alquiler','Servicios','Sueldos','Impuestos','Mercadería','Publicidad','Mantenimiento','Otros']},
  servicios:{prim:['h','v','c','f','r','p'],menu:['h','v','c','f','r','a','p','o','i','e','g','u'],w:['ventas','caja','deudas','cobros','tendencia','margen'],gastos:['Alquiler','Servicios','Sueldos','Impuestos','Herramientas','Publicidad','Capacitación','Otros']},
  restaurante:{prim:['h','v','i','p','c','r'],menu:['h','v','i','e','p','o','f','c','r','a','g','u'],w:['ventas','caja','stock','vencer','top','tendencia','margen'],gastos:['Alquiler','Servicios','Sueldos','Impuestos','Insumos','Gas y energía','Mantenimiento','Otros']},
  online:{prim:['h','v','p','i','c','r'],menu:['h','v','p','i','c','f','r','a','o','e','g','u'],w:['ventas','tendencia','top','stock','margen','deudas'],gastos:['Plataforma','Envíos','Publicidad','Impuestos','Sueldos','Embalaje','Comisiones','Otros']},
  mayorista:{prim:['h','v','i','o','c','r'],menu:['h','v','o','i','p','c','f','r','a','e','g','u'],w:['ventas','deudas','stock','pedidos','tendencia','cobros','vencer'],gastos:['Alquiler','Flete y logística','Sueldos','Impuestos','Mercadería','Servicios','Mantenimiento','Otros']},
  otro:{prim:['h','v','p','i','c','r'],menu:['h','v','p','i','c','o','f','r','a','e','g','u'],w:['ventas','caja','stock','deudas','tendencia','top'],gastos:['Alquiler','Servicios','Sueldos','Impuestos','Mercadería','Otros']}
};
CF.NECTABS={inventario:['i','p'],proveedores:['o'],facturas:['f','c'],empleados:['f'],caja:['f'],clientes:['c'],reportes:['r','a','f'],automatizacion:['f','c']};
CF.enc=()=>db.cfg.encuesta||null;
CF.tabsActivas=()=>{const e=CF.enc();if(!e)return null;if(db.cfg.tabs)return db.cfg.tabs;const s=new Set(['h','v','g','u','p']);(e.necs||[]).forEach(n=>(CF.NECTABS[n]||[]).forEach(t=>s.add(t)));if(['minorista','mayorista','restaurante'].includes(e.tipo)&&(e.necs||[]).includes('inventario'))s.add('e');return [...s]};
CF.perfil=()=>CF.PERFIL[(CF.enc()||{}).tipo]||CF.PERFIL.otro;
CF.gastosCats=()=>db.cfg.gastosCats||CF.perfil().gastos;
// ¿Hay que mostrar la pestaña t? Sin encuesta: todo en escritorio/remoto; en la demo web, solo lo clásico.
relevante=t=>{const a=CF.tabsActivas();if(a)return a.includes(t);return KIND!=='local'||['v','i','p','o','c','e','r','u'].includes(t)};
CF.prim=()=>(CF.enc()&&CF.perfil().prim)||['h','v','p','i','c','r'];
CF.ordenar=()=>{const nav=$('nav'),mas=$('#masw'),menu=$('#masmenu'),prim=CF.prim(),ord=(CF.enc()?db.cfg.orden||CF.perfil().menu:['h','v','p','i','c','r','o','f','a','e','g','u']);
  prim.forEach(t=>{const b=document.querySelector(`nav button[data-t=${t}]`);if(b)nav.insertBefore(b,mas)});
  [...ord,...Object.keys(CF.NAVN)].forEach(t=>{const b=document.querySelector(`nav button[data-t=${t}]`);if(b&&!prim.includes(t))menu.appendChild(b)})};
CF.aplicar=()=>{const e=CF.enc();if(e){MON=e.mon||'ARS';LOC=e.loc||'es-AR'}if(db.cfg.moneda){MON=db.cfg.moneda;LOC=db.cfg.loc||LOC}$$('.mon').forEach(x=>x.textContent=MON);CF.ordenar();navRefresh();const vis=$$('nav button:not(.hide)');const on=vis.find(b=>$('#'+b.dataset.t)&&!$('#'+b.dataset.t).classList.contains('hide'));if(!on&&vis[0])vis[0].click()};

// ---------- Inicio: panel con widgets según el perfil ----------
CF.k=(tit,big,sub,dl)=>`<div class="card"><div class="mu" style="font-size:13px">${tit}</div><div class="big">${big}</div><div class="mu" style="font-size:13px">${sub||''}</div>${dl==null?'':`<div class="dl ${dl<0?'neg':''}">${dl>=0?'▲':'▼'} ${Math.abs(dl).toFixed(0)}% vs. ayer</div>`}</div>`;
CF.W={
  ventas:()=>{const h=UT.hoy(),v=UT.ventas(h,h),y=UT.ventas(UT.add(h,-1),UT.add(h,-1)),t=UT.suma(v),ty=UT.suma(y);const nv=v.filter(s=>!s.dev).length,dv=-v.filter(s=>s.dev).reduce((a,s)=>a+s.total,0);return CF.k('Ventas de hoy',fmt(t),`${nv} ventas · ticket ${fmt(nv?t/nv:0)}${dv?` · devoluciones ${fmt(dv)}`:''}`,ty?(t-ty)/ty*100:null)},
  caja:()=>{const h=UT.hoy(),v=UT.ventas(h,h).filter(s=>s.pay!=='Cuenta corriente'),c=db.pays.filter(p=>UT.dk(p.date)===h);return CF.k('Cobrado hoy',fmt(UT.suma(v)+c.reduce((a,p)=>a+p.amount,0)),`Ventas al contado ${fmt(UT.suma(v))} · cobros de deudas ${fmt(c.reduce((a,p)=>a+p.amount,0))}`)},
  stock:()=>{const l=db.prods.filter(p=>p.min&&avail(p)<=p.min);return CF.k('Stock bajo',l.length+' productos',l.slice(0,4).map(p=>esc(p.name)).join(', ')||'Todo en orden')},
  vencer:()=>{if(!vtoOn())return'';const lim=UT.add(UT.hoy(),30);let n=0,gr=0;db.prods.forEach(p=>p.lots.forEach(l=>{if(l.exp&&l.exp>=T()&&l.exp<=lim){if(esPeso(p))gr+=l.qty;else n+=l.qty}}));return CF.k('Vencen en 30 días',[n||!gr?n+' unidades':'',gr?UT.kg3(gr):''].filter(Boolean).join(' y '),'Revisá Inventario para ofertarlos a tiempo')},
  deudas:()=>{const d=db.clients.map(c=>({c,d:debtOf(c.id)})).filter(x=>x.d>0.005).sort((a,b)=>b.d-a.d);return CF.k('Deuda de clientes',fmt(d.reduce((a,x)=>a+x.d,0)),d.slice(0,3).map(x=>esc(x.c.name)+' '+fmt(x.d)).join(' · ')||'Sin deudas')},
  pedidos:()=>{const n=db.orders.filter(o=>!o.closed).length;return CF.k('Pedidos abiertos',n,'Pendientes de recibir o cerrar')},
  top:()=>{const m={},h=UT.hoy();const kgN=new Set();UT.ventas(UT.add(h,-29),h).forEach(s=>s.items.forEach(i=>{if(UT.esKg(i))kgN.add(i.name);m[i.name]=Math.round(((m[i.name]||0)+UT.qtyDe(i))*1000)/1000}));const l=Object.entries(m).sort((a,b)=>b[1]-a[1]).slice(0,5);return CF.k('Más vendidos (30 días)',l[0]?esc(l[0][0]):'-',l.map(x=>esc(x[0])+' ('+(kgN.has(x[0])?UT.kg3(x[1]*1000):x[1])+')').join(' · ')||'Todavía no hay ventas')},
  margen:()=>{if(!VR)return'';const h=UT.hoy(),d1=h.slice(0,8)+'01',v=UT.ventas(d1,h);return CF.k('Ganancia del mes',fmt(UT.ganancia(v)),`Sobre ventas por ${fmt(UT.suma(v))}`)},
  tendencia:()=>{const h=UT.hoy(),ks=[...Array(14)].map((_,i)=>UT.add(h,i-13)),vals=ks.map(k=>UT.suma(UT.ventas(k,k)));return `<div class="card" style="grid-column:1/-1"><div class="mu" style="font-size:13px">Ventas de los últimos 14 días</div>${UT.grafico(vals,ks.map(k=>k.slice(5).split('-').reverse().join('/')),{alto:130})}</div>`}
};
CF.tips=()=>{const t=[],e=CF.enc()||{},n=(e.necs||[]);
  if(VC&&db.prods.some(p=>!p.cost))t.push(['costos','Hay productos sin costo cargado: sin eso no se puede calcular la ganancia real.','p']);
  if(AU.habilitado&&!(AU.usuario||{}).pregunta&&!db.cfg.tipPreg)t.push(['pregunta','Configurá una pregunta de seguridad en Mi cuenta para poder recuperar tu contraseña.','u']);
  if(!AU.habilitado&&EDA)t.push(['usuarios','Todavía no activaste usuarios: cualquiera que abra el programa ve y modifica todo.','u']);
  if(n.includes('clientes')&&db.clients.some(c=>debtOf(c.id)>0.005)&&!(db.rules.recordatorio||{}).on)t.push(['recordatorios','Tenés clientes con deuda: podés activar recordatorios de cobro en Finanzas > Recordatorios.','f']);
  if(n.includes('inventario')&&db.prods.some(p=>!p.min))t.push(['minimos','Definí un stock mínimo en tus productos para recibir avisos de reposición.','p']);
  if((e.necs||[]).includes('reportes')&&db.sales.length>20)t.push(['analitica','Probá la pestaña Analítica: comparativas contra el período anterior y pronóstico de ventas.','a']);
  return t.filter(x=>!(db.cfg.tipsOff||[]).includes(x[0]))};
CF.drawInicio=()=>{const s=$('#h');if(s.classList.contains('hide'))return;const e=CF.enc(),ws=(db.cfg.widgets||CF.perfil().w.slice(0,5)).filter(w=>CF.W[w]&&(w!=='cobros'||(typeof COB!=='undefined'&&COB.R().recordatorio.on)));
  const tips=CF.tips().slice(0,2);
  s.querySelector('#hk').innerHTML=ws.map(w=>CF.W[w]()).join('')+(CF.W.cobros&&ws.includes('cobros')?'':'');
  $('#htips').innerHTML=tips.length?'<h3>Recomendaciones</h3>'+tips.map(([id,tx,tab])=>`<div class="tip">${esc(tx)} <button class="btn sec" data-ir="${tab}" style="padding:3px 9px;margin-left:6px">Ir</button> <button class="btn sec" data-nt="${id}" style="padding:3px 9px">No mostrar más</button></div>`).join(''):'';
  $('#hnom').textContent=(db.shop&&db.shop.n)||'Tu negocio';$('#hsub').textContent=e?`${(typeof RB!=='undefined'&&e.rubro&&RB.PERFILES[e.rubro]?RB.PERFILES[e.rubro].n:CF.TIPOS[e.tipo])||''} · ${CF.PAISES[e.pais]?CF.PAISES[e.pais].n:''}`:'Contestá la encuesta de Configuración para personalizar este panel.'};
MODS.push(CF.drawInicio);

// ---------- Encuesta inicial ----------
CF.paisAuto=()=>{const l=(navigator.language||'es-AR').split('-')[1];return CF.PAISES[l]?l:'AR'};
CF.abrirEncuesta=(forzar)=>{if($('#enc'))return;const e=CF.enc()||{};let paso=0;const RBok=typeof RB!=='undefined',ent=db.cfg.entrevista||{};const st={rubro:e.rubro||db.cfg.rubro||(RBok?RB.deTipo(e.tipo):'')||'',r:{...(ent.r||{})},extra:[...(ent.extra||[])],tipo:e.tipo||'minorista',vol:e.vol||'pequeno',necs:e.necs||['inventario','clientes','reportes'],pais:e.pais||CF.paisAuto(),mon:e.mon||null,nom:(db.shop&&db.shop.n&&db.shop.n!=='StockProject')?db.shop.n:'',panel:true,ha:(e.horario||{}).a||'09:00',hc:(e.horario||{}).c||'18:00',notif:e.notif!==false};
  const ov=document.createElement('div');ov.className='ov';ov.id='enc';document.body.appendChild(ov);
  const rad=(n,o,v)=>Object.entries(o).map(([k,t])=>`<label class="opt"><input type="radio" name="${n}" value="${k}" ${v===k?'checked':''}> ${esc(t)}</label>`).join('');
  // Pasos: rubro → preguntas propias del rubro (solo si las tiene) → volumen → necesidades → país y horario.
  const claves=()=>['tipo',...(RBok&&st.rubro&&RB.visibles(st).length?['rubro']:[]),...(RBok&&st.rubro&&typeof CT!=='undefined'&&CT.hay()&&CT.rubros().includes(st.rubro)&&can('productos','crear')?['catalogo']:[]),'vol','necs','conf'],clave=()=>claves()[paso];
  const P={tipo:()=>RBok?`<h3>¿Cuál es tu rubro?</h3><p class="mu" style="margin-top:0">El programa se adapta a lo que elijas: qué te pregunta al cargar un producto, cómo se vende y qué avisos ves.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:0 10px">${Object.entries(RB.PERFILES).map(([k,p])=>`<label class="opt"><input type="radio" name="tipo" value="${k}" ${st.rubro===k?'checked':''}> <span><b>${p.n}</b><br><span class="mu" style="font-size:12.5px">${p.d}</span></span></label>`).join('')}</div>`:`<h3>¿Qué tipo de comercio tenés?</h3>${rad('tipo',CF.TIPOS,st.tipo)}`,
    rubro:()=>`<h3>${esc(RB.PERFILES[st.rubro].n)}: contanos cómo trabajás</h3>${RB.htmlPregs(st,'#enc')}`,
    catalogo:()=>CT.htmlPaso(RB.PERFILES[st.rubro].n),
    vol:()=>`<h3>¿Cuántas operaciones hacés por día?</h3>${rad('vol',CF.VOLS,st.vol)}`,
    necs:()=>`<h3>¿Qué necesitás resolver?</h3>${Object.entries(CF.NECS).map(([k,t])=>`<label class="opt"><input type="checkbox" name="necs" value="${k}" ${st.necs.includes(k)?'checked':''}> ${esc(t)}</label>`).join('')}`,
    conf:()=>{const p=CF.PAISES[st.pais];return `<h3>Configuración inicial</h3><div class="form"><div style="grid-column:1/-1"><label>Nombre del negocio</label><input id="e_nom" maxlength="80" placeholder="Ej.: ${esc(typeof RB!=='undefined'&&st.rubro&&RB.PERFILES[st.rubro]?RB.PERFILES[st.rubro].n+' Don Tito':'Kiosco Ana')}" value="${esc(st.nom)}"></div>${typeof NB!=='undefined'&&NB.ok()?`<div id="e_clw" style="grid-column:1/-1;display:${st.panel?'grid':'none'};grid-template-columns:1fr 1fr;gap:8px 12px"><div><label for="e_cl">Elegí una clave para tu panel</label><input id="e_cl" type="password" maxlength="64" autocomplete="new-password" aria-describedby="e_clh"></div><div><label for="e_cl2">Repetila</label><input id="e_cl2" type="password" maxlength="64" autocomplete="new-password"></div><p class="mu" id="e_clh" style="grid-column:1/-1;margin:0;font-size:13px">Mínimo 8, con letras y números. Si lo dejás vacío, te damos una.</p></div>`:''}<div><label>País (define impuestos y formato)</label><select id="e_pais">${Object.entries(CF.PAISES).map(([k,v])=>`<option value="${k}" ${st.pais===k?'selected':''}>${v.n}</option>`).join('')}</select></div><div><label>Moneda principal</label><select id="e_mon">${Object.entries(CF.MONEDAS).map(([k,v])=>`<option value="${k}" ${(st.mon||p.mon)===k?'selected':''}>${k} · ${v}</option>`).join('')}</select></div><div><label>Abrís desde</label><input id="e_ha" type="time" value="${esc(st.ha)}"></div><div><label>Cerrás a las</label><input id="e_hc" type="time" value="${esc(st.hc)}"></div></div><label class="opt" style="margin-top:10px"><input type="checkbox" id="e_not" ${st.notif?'checked':''}> Avisarme con notificaciones del sistema (stock bajo, deudas, recomendaciones)</label><p class="mu">Impuesto sugerido para ${p.n}: ${p.imp} ${p.tasa}% (podés cambiarlo después).</p>${typeof NB!=='undefined'&&NB.ok()?`<label class="opt"><input type="checkbox" id="e_panel" ${st.panel?'checked':''}> Crear mi panel para ver las ventas desde el celular, desde cualquier lugar</label>`:''}`}};
  const leer=()=>{const q=n=>[...ov.querySelectorAll(`[name=${n}]:checked`)].map(x=>x.value);const k=clave();if(k==='tipo'){const v=q('tipo')[0];if(RBok){if(v&&v!==st.rubro){st.rubro=v;st.r={};st.extra=[];st.cat=null}if(st.rubro)st.tipo=RB.PERFILES[st.rubro].tipo}else st.tipo=v||st.tipo}if(k==='rubro')RB.leerPregs(st,'#enc');if(k==='vol')st.vol=q('vol')[0]||st.vol;if(k==='necs')st.necs=q('necs');if(k==='conf'){st.nom=($('#e_nom').value||'').replace(/\s+/g,' ').trim();st.panel=!!($('#e_panel')&&$('#e_panel').checked);st.pais=$('#e_pais').value;st.mon=$('#e_mon').value;st.ha=$('#e_ha').value;st.hc=$('#e_hc').value;st.notif=$('#e_not').checked}};
  const dibujar=()=>{ov.innerHTML=`<div class="card"><div class="mu" style="margin-bottom:6px">Paso ${paso+1} de ${claves().length} · Configuración inicial</div>${P[clave()]()}<div style="display:flex;gap:8px;margin-top:14px;justify-content:space-between"><button class="btn sec" id="e_atras" ${paso?'':'disabled'}>Atrás</button><span style="display:flex;gap:8px"><button class="btn sec" id="e_cerrar">${forzar?'Cancelar':'Más tarde'}</button><button class="btn" id="e_sig">${clave()==='conf'?'Terminar':'Siguiente'}</button></span></div></div>`;
    // La clave del panel no se guarda en st: si se redibuja el paso, se pasa de un dibujo al otro y listo.
    if(clave()==='conf'){$('#e_pais').onchange=()=>{const c1=$('#e_cl')?$('#e_cl').value:'',c2=$('#e_cl2')?$('#e_cl2').value:'';leer();st.mon=null;dibujar();if($('#e_cl')){$('#e_cl').value=c1;$('#e_cl2').value=c2}};if($('#e_panel')&&$('#e_clw'))$('#e_panel').onchange=()=>{$('#e_clw').style.display=$('#e_panel').checked?'grid':'none'}}if(clave()==='rubro')ov.querySelectorAll('input[type=radio]').forEach(i=>i.onchange=()=>{leer();dibujar()});
    if(clave()==='catalogo')CT.paso(st,$('#ct_box'));$('#e_atras').onclick=()=>{leer();paso--;dibujar()};$('#e_cerrar').onclick=()=>ov.remove();
    $('#e_sig').onclick=()=>{leer();if(RBok&&clave()==='tipo'&&!st.rubro)return toast('Elegí tu rubro');if(clave()==='rubro'){const er=RB.validar(st);if(er)return toast(er)}if(clave()!=='conf'){paso++;return dibujar()}if(st.nom.length<2){$('#e_nom').focus();return toast('Escribí el nombre de tu negocio')}
      let clPanel='';if(st.panel&&$('#e_cl')){const c1=$('#e_cl').value,c2=$('#e_cl2').value;if(c1||c2){const er=NB.errClave(c1,st.nom);if(er){$('#e_cl').focus();return toast(er)}if(c1!==c2){$('#e_cl2').focus();return toast('Las dos claves no coinciden')}clPanel=c1.trim()}}
      const p=CF.PAISES[st.pais];db.shop=db.shop||{};db.shop.n=st.nom.slice(0,80);if(typeof shn!=='undefined')shn.value=db.shop.n;
      db.cfg.moneda=st.mon||p.mon;db.cfg.loc=p.loc;if(RBok&&st.rubro)RB.aplicar(st);let nCat=0;if(st.cat&&st.cat.items&&st.cat.sel.size&&typeof CT!=='undefined'&&can('productos','crear'))nCat=CT.agregar(st.cat.items.filter((x,i)=>st.cat.sel.has(i))).n;db.cfg.encuesta={fecha:new Date().toISOString(),rubro:st.rubro||undefined,tipo:st.tipo,vol:st.vol,necs:st.necs,pais:st.pais,mon:st.mon||p.mon,loc:p.loc,horario:{a:st.ha,c:st.hc},notif:st.notif,fiscal:{imp:p.imp,tasa:p.tasa,id:p.id}};
      delete db.cfg.tabs;delete db.cfg.orden;delete db.cfg.widgets;delete db.cfg.gastosCats;
      if(call&&AU.habilitado)call('audit','config.encuesta',st.tipo);save();ov.remove();CF.aplicar();draw();CF.drawCfg();if(st.panel&&typeof NB!=='undefined')NB.crear(st.nom,clPanel);
      const fin=()=>{const ir=$('nav button:not(.hide)[data-t=h]');if(ir)ir.click();if(!db.cfg.tourVisto)setTimeout(CF.tour,300)};if(nCat)CT.ofrecer(fin);else fin()}};
  dibujar()};

// ---------- Recorrido guiado y ayuda contextual ----------
CF.HELP={h:'Es tu panel del día: ventas, caja, stock y deudas de un vistazo. Los cuadros que ves dependen de tu tipo de comercio y los podés elegir en Configuración > Negocio.',v:'Buscá o escaneá el producto, elegí el medio de pago y tocá Cobrar. Si vendés en cuenta corriente, elegí primero al cliente. Para cobrar tiene que haber una caja abierta. Atajos: F2 buscar, F4 efectivo, F5 tarjeta, F6 transferencia, F7 cuenta corriente, F8 cobrar (pide confirmación).',k:'Historial de cajas: apertura, dinero inicial, esperado, contado y diferencia de cada turno. Filtrá por empleado, fecha o las que tuvieron diferencia.',z:'Actividad reciente: ventas, anulaciones, cobros, cajas, bajas, pedidos, ajustes de stock y cambios de precio, con su responsable.',p:'Cargá productos con código, costo, precio y stock mínimo. Con el costo cargado el programa calcula tu ganancia real.',i:'Muestra el stock por lote y vencimiento. Los productos en rojo están por debajo del mínimo o vencidos.',o:'Armá pedidos a proveedores y registrá lo que recibís: el stock sube solo al recibir.',c:'Fichas de clientes con deuda, descuentos, historial de contactos, puntos y planes de pago.',e:'Baja de Stock: registra salidas sin venta (vencimientos, daños, extravíos, retiros) con motivo y justificación, para encontrar pérdidas.',f:'Movimientos de caja, cuentas a pagar, conciliación bancaria, libro mayor y recordatorios de cobro.',r:'Resumen de ventas por período, con exportación a PDF.',a:'Compará períodos, mirá tendencias y un pronóstico de ventas. Podés exportar a Excel (CSV) o imprimir.',g:'Ajustes del negocio, usuarios, ventas y caja, productos y stock, cobros, facturación, panel del celular, respaldos, apariencia y funciones avanzadas. Usá el buscador para encontrar un ajuste.',u:'Usuarios, roles, permisos y registro de actividad.'};
CF.tabActual=()=>{const b=$$('nav button').find(b=>$('#'+b.dataset.t)&&!$('#'+b.dataset.t).classList.contains('hide'));return b?b.dataset.t:'v'};
$('#ayuda').onclick=()=>{if($('#ayu'))return;const t=CF.tabActual(),ov=document.createElement('div');ov.className='ov';ov.id='ayu';ov.innerHTML=`<div class="card"><h3>Ayuda: ${CF.NAVN[t]||''}</h3><p>${esc(CF.HELP[t]||'')}</p><p class="mu">Atajos: Alt+1, Alt+2… cambian de pantalla en el orden del menú · F8 cobra en Ventas (con confirmación).</p><div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn sec" id="ay_t">Repetir el recorrido guiado</button><button class="btn" id="ay_x">Cerrar</button></div></div>`;document.body.appendChild(ov);$('#ay_x').onclick=()=>ov.remove();$('#ay_t').onclick=()=>{ov.remove();CF.tour()}};
CF.tour=()=>{if($('#tour'))return;const pasos=$$('nav button:not(.hide)').map(b=>({el:b.closest('#masmenu')?$('#masb'):b,b,t:b.dataset.t})).filter(x=>CF.HELP[x.t]);let i=0;if(!pasos.length)return;
  const box=document.createElement('div');box.id='tour';box.style.cssText='position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:80;width:min(520px,94vw)';document.body.appendChild(box);
  const fin=()=>{pasos.forEach(p=>p.el.classList.remove('spot'));box.remove();db.cfg.tourVisto=true;save()};
  const mostrar=()=>{pasos.forEach(p=>p.el.classList.remove('spot'));const p=pasos[i];p.el.classList.add('spot');p.b.click();box.innerHTML=`<div class="card" style="margin:0"><div class="mu" style="font-size:12px">Recorrido ${i+1} de ${pasos.length}</div><h3 style="margin:2px 0 6px">${CF.NAVN[p.t]}</h3><p style="margin:0 0 10px">${esc(CF.HELP[p.t])}</p><div style="display:flex;gap:8px;justify-content:space-between"><button class="btn sec" id="t_s">Salir</button><span style="display:flex;gap:8px"><button class="btn sec" id="t_a" ${i?'':'disabled'}>Atrás</button><button class="btn" id="t_n">${i===pasos.length-1?'Listo':'Siguiente'}</button></span></div></div>`;
    $('#t_s').onclick=fin;$('#t_a').onclick=()=>{i--;mostrar()};$('#t_n').onclick=()=>{if(i===pasos.length-1)return fin();i++;mostrar()}};mostrar()};

// ---------- Atajos de teclado (dentro de la ventana, para no molestar a otros programas) ----------
document.addEventListener('keydown',e=>{if(e.altKey&&/^[1-9]$/.test(e.key)){const b=$$('nav button:not(.hide)')[+e.key-1];if(b){e.preventDefault();b.click()}}
  else if(e.key==='F9'&&!$('#v').classList.contains('hide')){e.preventDefault();$('#cobrar').click()}
  else if(e.key==='Escape'){const o=$('#ayu');if(o)o.remove()}});

// ---------- Avisos del sistema (una vez por día) ----------
CF.avisar=()=>{const e=CF.enc();if(!e||e.notif===false||typeof Notification==='undefined')return;const h=UT.hoy();if(db.cfg.avisoDia===h)return;const t=CF.tips();if(!t.length)return;db.cfg.avisoDia=h;save();
  const go=()=>{try{new Notification('StockProject',{body:t[0][1]})}catch(x){}};if(Notification.permission==='granted')go();else if(Notification.permission!=='denied')Notification.requestPermission().then(p=>{if(p==='granted')go()})};

// ---------- Pantalla Configuración ----------
// Menú lateral fijo con 10 secciones + buscador. Cada sección es un panel [data-sub="<id>"]; los ajustes viven en tarjetas con título y una línea de explicación.
// CF.LEG: los ids viejos (n, m, d, s, x) que sirven los módulos que dibujan adentro de la sección (ver CF.extras).
CF.SECS=['n','u','v','p','c','f','l','r','a','x'];CF.LEG={n:['m'],p:['d'],r:['s']};
CF.sub='n';CF.extras={};CF._ult=null;
CF.activa=leg=>CF.sub===leg||(CF.LEG[CF.sub]||[]).includes(leg);
CF.norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
CF.hayUsuarios=()=>{const b=$('nav button[data-t=u]');return !!b&&!b.classList.contains('hide')};
// Secciones que el usuario actual puede ver: sin tarjetas (p. ej. Mercado Pago o ARCA fuera del programa instalado) no hay nada que mostrar.
CF.visibles=()=>!can('configuracion','ver')?['r']:CF.SECS.filter(s=>s==='u'?CF.hayUsuarios():!!$(`[data-sub="${s}"] .card, [data-sub="${s}"] [data-libre]`));
// Sin permiso para editar la configuración se ve todo pero no se cambia nada (la apariencia es personal y siempre se puede elegir).
CF.permisos=()=>{const ro=!can('configuracion','editar');$('#cfg_ro').classList.toggle('hide',!ro||!can('configuracion','ver'));
  $$('#g .cfg-pane').forEach(p=>{if(p.dataset.sub==='a')return;p.querySelectorAll('input,select,textarea,button').forEach(el=>{if(el.closest('[data-libre]'))return;if(ro){if(!el.disabled){el.disabled=true;el.dataset.ro='1'}}else if(el.dataset.ro){el.disabled=false;delete el.dataset.ro}})})};
// Preferencias de este equipo (tema, animaciones, atajos, avisos): las mismas de la campana, se reflejan acá.
CF.sincPrefs=()=>{if(typeof AV==='undefined')return;const P=AV.prefs();$$('input[name=cf_tema]').forEach(r=>r.checked=r.value===AV.temaActual());
  const a=$('#cf_an');if(a)a.checked=!!P.anim;const t=$('#cf_at');if(t)t.checked=!!P.atajos;const av=$('#cf_av');if(!av)return;
  if(!av.dataset.ok){av.innerHTML=Object.entries(AV.TIPOS).map(([k,v])=>`<label class="opt"><input type="checkbox" data-cfav="${k}"> ${v}</label>`).join('');av.dataset.ok=1}
  $$('#cf_av input').forEach(i=>i.checked=P.avisos[i.dataset.cfav]!==false)};
CF.drawCfg=()=>{if($('#g').classList.contains('hide'))return;
  const vis=CF.visibles();if(!vis.includes(CF.sub))CF.sub=vis[0]||'n';const nueva=CF.sub!==CF._ult;CF._ult=CF.sub;
  $$('#gp button').forEach(b=>{const on=b.dataset.s===CF.sub;b.classList.toggle('on',on);b.classList.toggle('hide',!vis.includes(b.dataset.s));if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  const q=$('#cfg_q').value.trim();$('#cfg_res').classList.toggle('hide',!q);$('#cfg_panes').classList.toggle('hide',!!q);
  $$('#g [data-sub]').forEach(x=>x.classList.toggle('hide',x.dataset.sub!==CF.sub));
  const e=CF.enc();
  $('#g_res').innerHTML=e?`<b>${esc((typeof RB!=='undefined'&&e.rubro&&RB.PERFILES[e.rubro]?RB.PERFILES[e.rubro].n:CF.TIPOS[e.tipo])||'')}</b> · ${esc(CF.VOLS[e.vol])}<br>Necesidades: ${e.necs.map(n=>esc(CF.NECS[n])).join(', ')||'ninguna'}<br>${esc(CF.PAISES[e.pais].n)} · ${esc(e.mon)} · ${esc(e.fiscal.imp)} ${esc(e.fiscal.tasa)}% · Horario ${esc(e.horario.a)} a ${esc(e.horario.c)}`:'Todavía no completaste la encuesta de configuración.';
  const act=CF.tabsActivas()||[],ord=db.cfg.orden||CF.perfil().menu;$('#g_tabs').innerHTML=ord.filter(t=>t!=='u'&&t!=='g'&&t!=='h').map(t=>`<label class="opt"><input type="checkbox" data-tab="${t}" ${act.includes(t)?'checked':''}> ${CF.NAVN[t]}</label>`).join('');
  const ws=db.cfg.widgets||CF.perfil().w.slice(0,5);$('#g_ws').innerHTML=Object.keys(CF.W).map(w=>`<label class="opt"><input type="checkbox" data-w="${w}" ${ws.includes(w)?'checked':''}> ${CF.WN[w]||w}</label>`).join('');
  if(document.activeElement!==$('#g_gc'))$('#g_gc').value=CF.gastosCats().join(', ');
  if(nueva)$('#g_mb').value=(db.cfg.motivosBaja||[]).join(', ');
  if(CF.sub==='u'){const u=AU.usuario;$('#cfg_usr_e').innerHTML=AU.habilitado?`Los usuarios están activados.${u?` Ingresaste como <b>${esc(u.nombre||u.usuario||'')}</b> (${esc((typeof ROLN!=='undefined'&&ROLN[u.rol])||u.rol||'')}).`:''}`:'Todavía no activaste usuarios: cualquiera que abra el programa ve y modifica todo.'}
  CF.sincPrefs();if(CF.sub==='r')CF.drawSeg();if(!can('configuracion','ver'))$('#cfg_ro').classList.add('hide');
  [...new Set([CF.sub,...(CF.LEG[CF.sub]||[])])].forEach(l=>Object.values(CF.extras).forEach(f=>{try{f(l,nueva)}catch(x){console.error(x)}}));
  CF.permisos();if(q)CF.buscar(q);
  if(nueva&&!CF._busc)window.scrollTo(0,0);CF._busc=false};
CF.drawSeg=async()=>{const sinCfg=!can('configuracion','ver');$('#cfg_priv').classList.toggle('hide',sinCfg);const hay=EDA&&sp.seg&&!sinCfg;$('#sg_ed').classList.toggle('hide',!hay);$('#sg_pel').classList.toggle('hide',!hay);if(!hay)return;const s=await sp.seg.estado();
  $('#sg_c').innerHTML=s.disponible?(s.activo?'<span class="tag">Activado</span> Tus datos y respaldos se guardan cifrados (AES-256).':'<span class="tag out">Desactivado</span> Los datos se guardan sin cifrar en este equipo.'):'Windows no ofrece protección de claves en este equipo; el cifrado no está disponible.';
  $('#sg_on').classList.toggle('hide',!s.disponible||s.activo);$('#sg_off').classList.toggle('hide',!s.activo);$('#sg_off').closest('.aj').classList.toggle('hide',!s.activo);};
// ---- Buscador de ajustes: busca en el título, la explicación y palabras clave de cada tarjeta, sin distinguir tildes ni mayúsculas ----
CF.NOMS={n:'Mi negocio',u:'Usuarios y permisos',v:'Ventas y caja',p:'Productos y stock',c:'Cobros (Mercado Pago)',f:'Facturación (ARCA)',l:'Panel del celular',r:'Respaldos y seguridad',a:'Apariencia',x:'Avanzado'};
CF.oculto=(el,tope)=>{for(let n=el;n&&n!==tope;n=n.parentNode)if(n.classList&&n.classList.contains('hide'))return true;return false};
CF.indice=()=>{const o=[],vis=CF.visibles();
  vis.forEach(s=>{const p=$(`[data-sub="${s}"]`);if(!p)return;const ti=(p.querySelector('h2')||{}).textContent||CF.NOMS[s],ex=(p.querySelector('.cfg-i')||{}).textContent||'';
    o.push({s,el:p,t:ti,sec:true,x:ex,txt:CF.norm(ti+' '+ex)});
    p.querySelectorAll('.card[data-kw],[data-kw]:not(.card),.cfg-peligro,#g_x .card,#g_d .card,#g_m .card').forEach(el=>{if(CF.oculto(el,p)||(document.body.classList.contains('simple')&&el.closest('#cfg_emp,#cfg_menu,#cfg_priv')))return;const h=el.querySelector('h3,summary,h4'),t=h?h.textContent.trim():ti,ex2=el.querySelector('.cfg-e,.mu');
      o.push({s,el,t,x:ex2?ex2.textContent.trim():'',txt:CF.norm((el.dataset.kw||'')+' '+el.textContent)})})});return o};
CF.buscar=q=>{const ts=CF.norm(q).split(/\s+/).filter(Boolean),box=$('#cfg_res');
  const r=CF.indice().filter(i=>ts.every(t=>i.txt.includes(t))).map(i=>({...i,pt:ts.every(t=>CF.norm(i.t).includes(t))?0:1})).sort((a,b)=>a.pt-b.pt).slice(0,14);CF.res=r;
  box.innerHTML=`<h2 class="cfg-rt">Resultados para "${esc(q)}"</h2>${r.length?'<ul class="cfg-rl">'+r.map((i,k)=>`<li><button type="button" class="cfg-r" data-r="${k}"><b>${esc(i.t)}</b><span class="mu">${esc(CF.NOMS[i.s])}${i.x?' · '+esc(i.x.replace(/\s+/g,' ').slice(0,110)):''}</span></button></li>`).join('')+'</ul>':'<p class="mu">No encontramos ningún ajuste con eso. Probá con otra palabra (por ejemplo "tema", "factura", "respaldo" o "caja").</p>'}`};
CF.ir=(s,el)=>{$('#cfg_q').value='';CF.sub=s;CF._busc=true;CF.drawCfg();if(!el)return;el.scrollIntoView({block:'start'});const h=el.querySelector('h2,h3,summary,h4')||el;h.setAttribute('tabindex','-1');h.focus({preventScroll:true});el.classList.add('cfg-flash');setTimeout(()=>el.classList.remove('cfg-flash'),1800)};
$('#cfg_q').addEventListener('input',()=>{CF.drawCfg()});
$('#cfg_q').addEventListener('keydown',e=>{if(e.key==='Escape'){e.target.value='';CF.drawCfg()}else if(e.key==='Enter'||e.key==='ArrowDown'){const b=$('#cfg_res .cfg-r');if(b){e.preventDefault();e.key==='Enter'?b.click():b.focus()}}});
$('#cfg_res').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b)return;const i=CF.res[+b.dataset.r];if(i)CF.ir(i.s,i.sec?null:i.el)});
$('#cfg_res').addEventListener('keydown',e=>{if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;const l=$$('#cfg_res .cfg-r'),k=l.indexOf(document.activeElement);if(k<0)return;e.preventDefault();const n=l[k+(e.key==='ArrowDown'?1:-1)];if(n)n.focus();else if(e.key==='ArrowUp')$('#cfg_q').focus()});
// Menú lateral: flechas arriba/abajo para moverse entre secciones.
$('#gp').addEventListener('keydown',e=>{if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;const l=$$('#gp button:not(.hide)'),k=l.indexOf(document.activeElement);if(k<0)return;e.preventDefault();const n=l[k+(e.key==='ArrowDown'?1:-1)];if(n)n.focus()});
CF.nombreVal=s=>String(s||'').trim();
CF.mostrarClave=hex=>{const ov=document.createElement('div');ov.className='ov';ov.id='clv';ov.innerHTML=`<div class="card"><h3>Guardá tu clave de recuperación</h3><p>Si reinstalás Windows o cambiás de usuario, <b>solo con esta clave</b> vas a poder abrir tus datos y respaldos cifrados. Guardala en un lugar seguro y distinto de esta PC (un pendrive, tu gestor de contraseñas).</p><input readonly id="clv_k" value="${hex}" style="font:13px monospace;width:100%"><div style="display:flex;gap:8px;margin:10px 0"><button class="btn sec" id="clv_d">Descargar como archivo</button></div><label class="opt"><input type="checkbox" id="clv_ok"> Ya guardé la clave en un lugar seguro</label><button class="btn" id="clv_x" style="margin-top:8px" disabled>Continuar</button></div>`;document.body.appendChild(ov);
  $('#clv_ok').onchange=()=>$('#clv_x').disabled=!$('#clv_ok').checked;$('#clv_x').onclick=()=>ov.remove();$('#clv_d').onclick=()=>UT.bajar('StockProject-clave-de-recuperacion.txt','Clave de recuperación de StockProject (no la compartas):\n'+hex+'\n')};
CF.msg=(r,ok)=>toast(r&&r.ok?ok:(r&&r.err)||'No se pudo completar');
$('#gp').onclick=e=>{const b=e.target.closest('button');if(!b)return;$('#cfg_q').value='';CF.sub=b.dataset.s;CF.drawCfg()};
$('#g_enc').onclick=()=>CF.abrirEncuesta(true);
$('#cfg_usr_ir').onclick=()=>{const b=$('nav button[data-t=u]');if(b)b.click()};
$('#cf_tu').onclick=()=>AV.tutorial();
$('#g').addEventListener('change',e=>{const t=e.target;if(t.dataset.tab){const a=new Set(CF.tabsActivas()||[]);t.checked?a.add(t.dataset.tab):a.delete(t.dataset.tab);['h','g','u','v'].forEach(x=>a.add(x));db.cfg.tabs=[...a];save();CF.aplicar()}
  if(t.dataset.w){const ws=new Set(db.cfg.widgets||CF.perfil().w.slice(0,5));t.checked?ws.add(t.dataset.w):ws.delete(t.dataset.w);db.cfg.widgets=Object.keys(CF.W).filter(w=>ws.has(w));save();draw()}
  if(t.name==='cf_tema')AV.elegirTema(t.value);else if(t.id==='cf_an')AV.set(p=>{p.anim=t.checked});else if(t.id==='cf_at')AV.set(p=>{p.atajos=t.checked});else if(t.dataset.cfav)AV.set(p=>{p.avisos[t.dataset.cfav]=t.checked});
  if(t.name==='cf_tema'||t.id==='cf_an'||t.id==='cf_at'||t.dataset.cfav)AV.draw()});
$('#g_gcs').onclick=()=>{const l=$('#g_gc').value.split(',').map(x=>x.trim()).filter(Boolean);if(!l.length)return toast('Escribí al menos una categoría');db.cfg.gastosCats=l;save();toast('Categorías guardadas');draw()};
$('#g_rst').onclick=()=>{delete db.cfg.tabs;delete db.cfg.orden;delete db.cfg.widgets;delete db.cfg.gastosCats;save();CF.aplicar();draw();toast('Se restablecieron los valores sugeridos para tu perfil')};
$('#sg_on').onclick=async()=>{const r=await sp.seg.activar();if(r.ok){CF.mostrarClave(r.clave);CF.drawSeg()}else CF.msg(r)};
$('#sg_off').onclick=async()=>{if(!armed('sgoff'))return toast('Tocá de nuevo para desactivar el cifrado');const r=await sp.seg.desactivar();CF.msg(r,'Cifrado desactivado');CF.drawSeg()};
$('#sg_cp').onclick=async()=>{const r=await sp.seg.copiaProtegida($('#sg_pw').value);if(r.ok){$('#sg_pw').value='';toast('Copia protegida guardada')}else if(r.err)toast(r.err)};
$('#sg_rp').onclick=async()=>{const r=await sp.seg.restaurarProtegida($('#sg_pw').value);if(r.err)toast(r.err)};
MODS.push(CF.drawCfg);

// ---------- Privacidad (RGPD / LOPDGDD): derechos de acceso y supresión por cliente ----------
CF.datosCliente=c=>({cliente:c,ventas:db.sales.filter(s=>s.cid===c.id),pagos:db.pays.filter(p=>p.cid===c.id),cargos:db.cargos.filter(x=>x.cid===c.id),interacciones:db.inter.filter(x=>x.cid===c.id),planes:db.planes.filter(x=>x.cid===c.id),exportado:new Date().toISOString()});
CF.anonimizar=c=>{if(debtOf(c.id)>0.005)return {ok:false,err:'No se puede anonimizar mientras tenga deuda: se necesita el dato para cobrarla.'};
  const n='Cliente anonimizado '+c.id;db.sales.forEach(s=>{if(s.cid===c.id)s.cname=n});c.name=n;c.phone='';c.note='';c.notes='';c.mail='';c.doc='';c.anon=true;db.inter=db.inter.filter(x=>x.cid!==c.id);return{ok:true}};
$('#cdet').addEventListener('click',e=>{const b=e.target.closest('#cgdpr,#canon');if(!b)return;const c=cl$(cSel);if(!c)return;
  if(b.id==='cgdpr'){UT.bajar('cliente-'+c.id+'-datos.json',JSON.stringify(CF.datosCliente(c),null,2),'application/json');call('audit','privacidad.exportar_cliente','#'+c.id)}
  if(b.id==='canon'){if(!UT.chk('clientes','eliminar')||!armed('anon'+c.id))return;const r=CF.anonimizar(c);if(!r.ok)return toast(r.err);save();call('audit','privacidad.anonimizar_cliente','#'+c.id);cSel=null;toast('Cliente anonimizado');draw()}});
$('#htips').onclick=e=>{const g=e.target.closest('[data-ir]'),n=e.target.closest('[data-nt]');if(g){const b=$('nav button[data-t='+g.dataset.ir+']');if(b&&!b.classList.contains('hide'))b.click()}if(n){db.cfg.tipsOff=[...(db.cfg.tipsOff||[]),n.dataset.nt];save();draw()}};
window.arrancar=()=>{CF.aplicar();if(can('finanzas','editar')){try{if(typeof COB!=='undefined')COB.arranque();if(typeof FN!=='undefined')FN.arranque()}catch(e){console.error(e)}}if(!CF.enc()&&KIND!=='local'&&(!AU.habilitado||can('configuracion','editar')))setTimeout(()=>CF.abrirEncuesta(false),400);else{CF.avisar();const inicio=$('nav button[data-t=h]');if(CF.enc()&&inicio&&!inicio.classList.contains('hide')&&!(AU.usuario&&(AU.usuario.prefs||{}).inicio))inicio.click()}};
