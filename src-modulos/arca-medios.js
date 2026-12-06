// ===== ARCA: cuándo se factura cada medio de pago =====
// Ningún medio queda sin facturar: lo único que se elige es EL MOMENTO (al cobrar, al cierre del día en lote, o a mano con recordatorio).
// El tipo de comprobante (A, B o C) no depende del medio de pago: sale de la condición del comercio (FA.letra).
// Config: db.cfg.arcaMedios = { medios: { 'Efectivo': { cuando:'al_cobrar'|'al_cierre'|'manual', plazo:0..7 } } }  (plazo = días extra para facturar a mano; 0 = el mismo día).
// En la venta: s.fp = { cuando, desde, limite } marca "pendiente de facturar" (FA.marcarPendiente: la usa también el delivery). El resultado de ARCA sigue en s.fe.
FA.CUANDO={al_cobrar:'Al cobrar (automático)',al_cierre:'Al cierre del día (en lote)',manual:'A mano, con recordatorio'};
FA.PLAZOS=[[0,'El mismo día'],[1,'1 día'],[2,'2 días'],[3,'3 días'],[5,'5 días'],[7,'7 días']];
FA.cierreDia=new Set();   // días con la caja cerrada en esta sesión: se retoma el lote solo si se cortó
// Cerrojo por venta: nunca dos emisiones simultáneas de la misma venta (por ejemplo el botón a mano durante el lote).
// Antes de pedir el comprobante se espera a que la venta esté guardada en el programa principal (el guardado es asíncrono: si no, ARCA diría que la venta no existe).
FA.ids=new Set();{const e0=FA.emitir;FA.emitir=async(id,r,c)=>{if(FA.ids.has(id))return null;FA.ids.add(id);try{try{await chain}catch(e){}return await e0(id,r,c)}finally{FA.ids.delete(id)}}}
FA.medioDe=s=>String(s&&s.pay||'Efectivo');
FA.listaMedios=()=>{const L=['Efectivo','Transferencia','Tarjeta de débito','Tarjeta de crédito','Cuenta corriente'];
  [...document.querySelectorAll('#pay option')].forEach(o=>{if(o.textContent&&!L.includes(o.textContent))L.push(o.textContent)});db.sales.forEach(s=>{if(s.pay&&!L.includes(s.pay))L.push(s.pay)});return L};
// Config vigente: lo guardado o, si nunca se configuró, lo que equivale al modo anterior (siempre = al cobrar; a pedido o clientes = a mano).
FA.cfgMedios=()=>{const g=(db.cfg&&db.cfg.arcaMedios&&db.cfg.arcaMedios.medios)||null,viejo=FA.e&&FA.e.cfg&&FA.e.cfg.modo,def=viejo==='manual'||viejo==='clientes'?{cuando:'manual',plazo:0}:{cuando:'al_cobrar',plazo:0},out={};
  FA.listaMedios().forEach(m=>{const x=g&&g[m]||def;out[m]={cuando:FA.CUANDO[x.cuando]?x.cuando:'al_cobrar',plazo:Number.isInteger(+x.plazo)&&+x.plazo>=0&&+x.plazo<=7?+x.plazo:0}});return out};
FA.cuandoDe=s=>(FA.cfgMedios()[FA.medioDe(s)]||{cuando:'al_cobrar',plazo:0});
// Guardar la configuración: solo quien puede configurar; cada cambio queda en Actividad (quién, qué, cuándo).
FA.guardarMedios=nuevo=>{if(!can('configuracion','editar'))return{ok:false,err:'Solo un administrador puede cambiar esto'};
  const ant=FA.cfgMedios(),medios={},ahora=new Date().toISOString();db.ajustes=db.ajustes||[];
  Object.keys(nuevo).forEach(m=>{const x=nuevo[m]||{},c=FA.CUANDO[x.cuando]?x.cuando:'al_cobrar',p=c==='manual'&&Number.isInteger(+x.plazo)&&+x.plazo>=0&&+x.plazo<=7?+x.plazo:0;medios[m]={cuando:c,plazo:p};
    const a=ant[m]||{};if(a.cuando!==c||(c==='manual'&&a.plazo!==p))db.ajustes.push({date:ahora,tipo:'arca.medios',user:quien(),txt:`${m}: ${FA.CUANDO[a.cuando]||'—'} → ${FA.CUANDO[c]}${c==='manual'?' (plazo: '+(FA.PLAZOS.find(z=>z[0]===p)||[0,''])[1].toLowerCase()+')':''}`})});
  db.cfg.arcaMedios={medios};save();return{ok:true}};
if(typeof AC!=='undefined')AC.AJN['arca.medios']='Facturación por medio de pago';
// Fin del día de la venta + plazo, sin pasar nunca del último día del mes.
FA.finDia=(k,plazo)=>{const d=new Date(k+'T12:00:00'),fm=new Date(d.getFullYear(),d.getMonth()+1,0,23,59,59,999),x=new Date(d.getFullYear(),d.getMonth(),d.getDate()+(plazo||0),23,59,59,999);return(x>fm?fm:x).toISOString()};
// Función única para dejar una venta "pendiente de facturar" (la usan el cobro, y después el delivery).
FA.marcarPendiente=(s,cuando,plazo)=>{if(!s||s.void||(s.fe&&s.fe.cae)||s.fp)return false;const c=FA.CUANDO[cuando]&&cuando!=='al_cobrar'?cuando:'manual',p=c==='manual'?(plazo!=null?+plazo:FA.cuandoDe(s).plazo)||0:0;
  s.fp={cuando:c,desde:new Date().toISOString(),limite:FA.finDia(UT.dk(s.date),p)};save();return true};
FA.alCobrar=s=>{if(!FA.ok()||!FA.e||!FA.e.listo||!s)return;const c=s.cid?cl$(s.cid):null;
  if((c&&c.facturar)||FA.cuandoDe(s).cuando==='al_cobrar')return FA.emitir(s.id,FA.receptorDe(c));
  FA.marcarPendiente(s,FA.cuandoDe(s).cuando)};
FA.pendientes=()=>db.sales.filter(s=>!s.void&&s.fp&&!(s.fe&&s.fe.cae));
FA.estadoDe=s=>s.fe&&s.fe.cae?'emitida':s.fe&&s.fe.estado==='error'?'error':(s.fp||(s.fe&&s.fe.estado==='pendiente'))?'pendiente':'';
// Devolución de una venta ya facturada: la factura sigue en pie y hace falta la nota de crédito (todavía no se emite sola: queda marcada).
FA.requiereNC=s=>!!(s&&!s.void&&s.fe&&s.fe.cae&&s.devs&&s.devs.length&&!(s.fe.nc&&s.fe.nc.cae));
FA.vencida=s=>!!(s.fp&&s.fp.limite&&!(s.fe&&s.fe.cae)&&Date.now()>new Date(s.fp.limite).getTime());
// Lote: de a una y en orden (la numeración es correlativa). Nunca dos veces la misma venta: se relee la venta justo antes de cada una, hay un cerrojo por venta,
// y en el proceso principal ARCA se consulta antes de reintentar. Si se corta la conexión se frena y se retoma después desde donde quedó.
FA.lote=async(dia,soloCierre)=>{if(FA.busy||!FA.ok())return{ocupado:true,ok:0,error:0,pendientes:0};FA.busy=true;const r={ok:0,error:0,pendientes:0,cortado:false};
  try{await FA.cargar();if(!FA.e||!FA.e.listo){r.sinArca=true;return r}
    const ids=FA.pendientes().filter(s=>(!dia||UT.dk(s.date)===dia)&&(!soloCierre||s.fp.cuando==='al_cierre')&&!(s.fe&&s.fe.estado==='error')).sort((a,b)=>a.id-b.id).map(s=>s.id);
    for(const id of ids){const s=db.sales.find(x=>x.id===id);if(!s||s.void||(s.fe&&s.fe.cae))continue;
      const x=await FA.emitir(id,(s.fe&&s.fe.receptor)||FA.receptorDe(s.cid?cl$(s.cid):null),true);if(!x)continue;
      if(x.ok)r.ok++;else if(x.pendiente){r.pendientes++;r.cortado=true;break}else r.error++}
  }finally{FA.busy=false}draw();return r};
FA.resumenLote=r=>r.sinArca?'ARCA no está lista: las ventas quedan pendientes de facturar':r.ocupado?'Ya se está facturando: esperá un momento':`Facturación en lote: ${r.ok} emitida${r.ok===1?'':'s'}${r.error?', '+r.error+' con error':''}${r.cortado?'. Se cortó la conexión: el resto sigue pendiente y se retoma solo':''}`;
// Al cerrar la caja: se factura el lote del día y se avisa de lo que quedó a mano. (Enganche mínimo: no se toca el cierre de caja.)
FA.alCerrarCaja=async()=>{if(!FA.ok()||!FA.e||!FA.e.listo)return;const dia=UT.hoy();FA.cierreDia.add(dia);const n=FA.pendientes().filter(s=>s.fp.cuando==='manual').length;
  const r=await FA.lote(dia,true);if(r.ok||r.error||r.cortado)toast(FA.resumenLote(r)+(n?` · Quedan ${n} para facturar a mano`:''));else if(n)toast(`Quedan ${n} ventas para facturar a mano (Comprobantes)`)};
Motor.on('caja-cerrada',()=>FA.alCerrarCaja());Motor.on('venta-guardada',s=>FA.alCobrar(s));   // facturación electrónica automática (según la configuración de ARCA)
// Cada minuto: lo que quedó de días anteriores (o de un cierre que se cortó) se retoma solo.
FA.retomar=async()=>{if(FA.busy||!FA.ok()||!FA.e||!FA.e.listo)return;const hoy=UT.hoy(),dias=[...new Set(FA.pendientes().filter(s=>s.fp.cuando==='al_cierre'&&!(s.fe&&s.fe.estado==='error')).map(s=>UT.dk(s.date)).filter(d=>d<hoy||FA.cierreDia.has(d)))].sort();
  for(const d of dias){const r=await FA.lote(d,true);if(r.cortado||r.ocupado)break}};
// Campana: lo que falta facturar.
FA.avisosLista=()=>{if(!FA.ok()||!FA.e||!FA.e.listo)return[];const o=[],p=FA.pendientes(),v=p.filter(FA.vencida),nc=db.sales.filter(FA.requiereNC),er=db.sales.filter(s=>!s.void&&s.fe&&s.fe.estado==='error');
  if(v.length)o.push({t:'comprobantes',k:'fv'+v.length,cls:'out',txt:`${v.length} ${v.length===1?'venta pasó':'ventas pasaron'} el plazo para facturarse. Facturalas desde Comprobantes.`,ir:'cpb'});
  const n=p.length-v.length;if(n>0)o.push({t:'comprobantes',k:'fp'+n,cls:'low',txt:`${n} ${n===1?'venta espera':'ventas esperan'} su factura (se emiten al cierre o a mano).`,ir:'cpb'});
  if(nc.length)o.push({t:'comprobantes',k:'fn'+nc.length,cls:'out',txt:`${nc.length} ${nc.length===1?'factura tiene una devolución y necesita':'facturas tienen devoluciones y necesitan'} nota de crédito.`,ir:'cpb'});
  if(er.length)o.push({t:'comprobantes',k:'fe'+er.length,cls:'out',txt:`${er.length} ${er.length===1?'factura con error':'facturas con error'}: revisá el motivo en Comprobantes.`,ir:'cpb'});return o};
if(typeof AV!=='undefined')AV.TIPOS.comprobantes='Comprobantes sin emitir';
// ARCA en uso = conectada y lista (con ARCA lista se facturan todos los medios). Comprobantes también se ve si ya hay papeles fiscales en el historial.
FA.activa=()=>!!(FA.ok()&&FA.e&&FA.e.listo);
FA.usa=()=>FA.activa()||db.sales.some(s=>s.fe||s.fp||(s.ncs&&s.ncs.length));
MODS.push(()=>{const c=$('#cfa');if(c)c.closest('div').classList.toggle('hide',!FA.activa())});   // "Facturarle siempre" del cliente: solo con ARCA (el valor guardado no se toca)

// ---- Pantallas (solo en el programa de escritorio) ----
if(FA.ok()){
  // Configuración > Facturación: tabla por medio de pago.
  FA.pintarMedios=()=>{const w=$('#fa_med');if(!w)return;const M=FA.listaMedios(),C=FA.cfgMedios(),ed=can('configuracion','editar');
    w.innerHTML=`<h4 style="margin:16px 0 4px">5. Cuándo facturar cada medio de pago</h4><p class="mu" style="margin:0 0 8px">Todas las ventas se facturan: lo que elegís acá es <b>el momento</b>. <b>Al cobrar</b> sale la factura en el acto. <b>Al cierre del día</b> se emiten todas juntas cuando cerrás la caja. <b>A mano</b> queda "pendiente de facturar", el programa te lo recuerda y te avisa si se pasa el plazo. El tipo de factura (A, B o C) no depende del medio de pago: sale de la condición de tu comercio frente al IVA.</p>
    <div class="wrap"><table><thead><tr><th>Medio de pago</th><th>Cuándo facturar</th><th>Plazo (si es a mano)</th></tr></thead><tbody>${M.map((m,i)=>`<tr><td>${esc(m)}</td><td><select class="fm_c" data-i="${i}" aria-label="Cuándo facturar ${esc(m)}" ${ed?'':'disabled'}>${Object.entries(FA.CUANDO).map(([k,v])=>`<option value="${k}" ${C[m].cuando===k?'selected':''}>${v}</option>`).join('')}</select></td><td><select class="fm_p" data-i="${i}" aria-label="Plazo ${esc(m)}" ${ed&&C[m].cuando==='manual'?'':'disabled'}>${FA.PLAZOS.map(([k,v])=>`<option value="${k}" ${C[m].plazo===k?'selected':''}>${v}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="fm_g" ${ed?'':'disabled'}>Guardar</button><button class="btn sec" id="fm_lote">Facturar pendientes del día</button></div>${ed?'':'<p class="mu">Solo un administrador puede cambiar esto.</p>'}`;
    $$('.fm_c').forEach(s=>s.onchange=()=>{$$('.fm_p')[+s.dataset.i].disabled=s.value!=='manual'});
    $('#fm_g').onclick=()=>{const n={};M.forEach((m,i)=>{n[m]={cuando:$$('.fm_c')[i].value,plazo:+$$('.fm_p')[i].value}});const r=FA.guardarMedios(n);toast(r.ok?'Guardado':r.err);FA.pintarMedios()};
    $('#fm_lote').onclick=async()=>{const r=await FA.lote(UT.hoy());toast(FA.resumenLote(r))}};
  // Comprobantes: emitidos, pendientes y con error.
  $('main').insertAdjacentHTML('beforeend',`<section id="cpb" class="hide"><div class="card"><div class="lh"><h3>Comprobantes</h3><button class="btn" id="fc_lote">Facturar pendientes del día</button></div><div class="form"><div><label for="fc_d">Desde</label><input id="fc_d" type="date"></div><div><label for="fc_h">Hasta</label><input id="fc_h" type="date"></div><div><label for="fc_m">Medio de pago</label><select id="fc_m"></select></div><div><label for="fc_e">Estado</label><select id="fc_e"><option value="">Todos</option><option value="emitida">Emitidos</option><option value="pendiente">Pendientes</option><option value="error">Con error</option><option value="nc">Requieren nota de crédito</option></select></div></div><p id="fc_s" class="mu" style="margin:0 0 8px"></p><div class="wrap"><table><thead><tr><th>Fecha</th><th>Venta</th><th>Medio</th><th>Total</th><th>Estado</th><th>Detalle</th><th></th></tr></thead><tbody id="fc_l"></tbody></table></div></div></section>`);
  $('#masmenu').insertAdjacentHTML('beforeend','<button data-t="cpb">Comprobantes</button>');
  {const b=$('#masmenu button[data-t="cpb"]');b.onclick=()=>{$$('nav button').forEach(x=>x.classList.toggle('on',x===b));$$('nav button').map(x=>x.dataset.t).forEach(s=>$('#'+s)&&$('#'+s).classList.toggle('hide',s!=='cpb'));$('#masmenu').classList.add('hide');masRefresh();draw()}}
  MODT.cpb='ventas';if(typeof CF!=='undefined'&&CF.NAVN)CF.NAVN.cpb='Comprobantes';
  {const r0=relevante;relevante=t=>t==='cpb'?FA.usa():r0(t)}
  MODS.push(()=>{const b=$('#masmenu button[data-t="cpb"]'),v=navVis('cpb');if(b&&b.classList.contains('hide')===v){b.classList.toggle('hide',!v);masRefresh()}});
  FA.tagEst={emitida:'<span class="tag">Emitida</span>',pendiente:'<span class="tag low">Pendiente</span>',error:'<span class="tag out">Con error</span>'};
  FA.fechaHora=d=>new Date(d).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'});
  FA.filaF=s=>{const st=FA.estadoDe(s),det=st==='emitida'?esc(FA.nombre(s.fe))+' · CAE '+esc(s.fe.cae)+(FA.requiereNC(s)?' <span class="tag out">Requiere nota de crédito</span>':''):st==='error'?esc(s.fe.err||'ARCA rechazó el comprobante'):(FA.vencida(s)?'<b style="color:var(--bad)">Plazo vencido</b> · ':'')+(s.fp?(s.fp.cuando==='al_cierre'?'Se factura al cierre del día':'Hasta el '+new Date(s.fp.limite).toLocaleDateString('es-AR')):'Sin conexión con ARCA: se reintenta sola'),
      acc=st==='error'?`<button class="btn sec" data-fcr="${s.id}">Reintentar</button>`:st==='pendiente'?`<button class="btn sec" data-fcf="${s.id}">Facturar</button>`:(FA.requiereNC(s)?`<button class="btn sec" data-fcq="${s.id}">Emitir nota de crédito</button>`:'');
    return {d:s.date,h:`<tr><td>${FA.fechaHora(s.date)}</td><td>N.º ${String(s.id).padStart(6,'0')}</td><td>${esc(FA.medioDe(s))}</td><td>${fmt(s.total)}</td><td>${FA.tagEst[st]||''}</td><td style="white-space:normal">${det}</td><td>${acc}</td></tr>`}};
  FA.tabla=()=>{const d=$('#fc_d').value,h=$('#fc_h').value,m=$('#fc_m').value,e=$('#fc_e').value;
    const L=db.sales.filter(s=>(FA.estadoDe(s)||FA.requiereNC(s))&&(!d||UT.dk(s.date)>=d)&&(!h||UT.dk(s.date)<=h)&&(!m||FA.medioDe(s)===m)&&(!e||(e==='nc'?FA.requiereNC(s):FA.estadoDe(s)===e))).map(FA.filaF);
    const R=[...L,...(e==='nc'||!FA.ncFilas?[]:FA.ncFilas(d,h,m,e))].sort((a,b)=>a.d<b.d?1:-1);
    $('#fc_s').textContent=`${R.length} ${R.length===1?'comprobante':'comprobantes'}${R.length>200?' · se muestran los 200 más recientes':''}`;
    $('#fc_l').innerHTML=R.slice(0,200).map(x=>x.h).join('')||'<tr><td colspan="7" class="mu">No hay comprobantes con estos filtros.</td></tr>'};
  FA.dibujarTabla=()=>{if($('#cpb').classList.contains('hide'))return;const m=$('#fc_m'),a=m.value;m.innerHTML='<option value="">Todos</option>'+FA.listaMedios().map(x=>`<option>${esc(x)}</option>`).join('');m.value=FA.listaMedios().includes(a)?a:'';FA.tabla()};
  ['#fc_d','#fc_h','#fc_m','#fc_e'].forEach(s=>$(s).onchange=FA.tabla);
  $('#fc_lote').onclick=async()=>{const r=await FA.lote(UT.hoy());toast(FA.resumenLote(r))};
  // Reintentar es seguro: la venta ya emitida no se vuelve a pedir, y ARCA se consulta antes de reintentar.
  $('#fc_l').onclick=async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.fcn||b.dataset.fcv||b.dataset.fcq)return FA.accionNC&&FA.accionNC(b);const id=+(b.dataset.fcr||b.dataset.fcf),s=db.sales.find(x=>x.id===id);if(!s)return;
    if(b.dataset.fcr){b.disabled=true;const r=await FA.emitir(id,(s.fe&&s.fe.receptor)||FA.receptorDe(s.cid?cl$(s.cid):null),true);toast(r&&r.ok?'Comprobante emitido':r&&r.pendiente?'Sin conexión con ARCA: probá de nuevo en un rato':'Sigue con error: '+((r&&r.err)||'revisá los datos'));FA.dibujarTabla()}else FA.dialogo(s)};
  MODS.push(FA.dibujarTabla);
  FA.pintarMedios();MODS.push(()=>{if($('#fa_med')&&!$('#fa_med').contains(document.activeElement))FA.pintarMedios()});
  setInterval(()=>FA.retomar(),6e4);setTimeout(()=>FA.retomar(),7e3)}
