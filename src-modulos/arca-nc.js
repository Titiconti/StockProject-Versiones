// ===== ARCA: notas de crédito (devolución parcial y anulación total de una venta facturada) =====
// Anulación total: la emite FA.anular (arca.js) y queda en s.fe.nc. Devolución parcial en efectivo (caja.js -> FA.alDevolver): cada devolución genera su nota de crédito
// por el importe devuelto, guardada en s.ncs = [{ devId, monto, date, estado:'pendiente'|'ok'|'error', fe?, err? }]. Si ARCA falla la devolución ya quedó hecha en el local
// y la nota queda pendiente: se reintenta sola (sin duplicar: el programa principal usa el mismo diario de intentos y consulta a ARCA antes de reintentar).
FA.ncEstado=n=>n.cae?'ok':n.estado==='error'?'error':'pendiente';
// Todas las notas de crédito de una venta, con la misma forma: { key, tipo:'total'|'parcial', monto, date, estado, fe, err, devId }.
FA.ncsDe=s=>{const o=[];if(s.fe&&s.fe.nc&&(s.fe.nc.cae||s.fe.nc.estado==='pendiente'))o.push({key:'t',tipo:'total',monto:s.total,date:s.voidAt||s.fe.nc.fecha||s.date,estado:FA.ncEstado(s.fe.nc),fe:s.fe.nc.cae?s.fe.nc:null,err:''});
  (s.ncs||[]).forEach(n=>o.push({key:'d'+n.devId,tipo:'parcial',monto:n.monto,date:n.date,estado:n.estado,fe:n.fe||null,err:n.err||'',devId:n.devId}));return o};
// Factura con devolución que todavía no tiene su nota de crédito emitida.
FA.requiereNC=s=>!!(s&&!s.void&&s.fe&&s.fe.cae&&(s.devs||[]).some(d=>!(s.ncs||[]).some(n=>n.devId===d.id&&n.estado==='ok')));
FA.nuevaNC=(s,dev)=>{s.ncs=s.ncs||[];let n=s.ncs.find(x=>x.devId===dev.id);if(!n){n={devId:dev.id,monto:dev.monto,date:dev.date,estado:'pendiente'};s.ncs.push(n)}return n};
// Gancho de la devolución en efectivo (caja.js): si la venta está facturada, se genera su nota de crédito.
FA.alDevolver=(s,dev)=>{if(!FA.ok()||!s||!dev||!s.fe||!s.fe.cae)return;FA.nuevaNC(s,dev);setTimeout(()=>FA.emitirNC(s.id,dev.id),0)};   // después de que la devolución termine de guardarse (si no, el programa principal todavía no la conoce)
Motor.on('devolucion-hecha',(s,dev)=>FA.alDevolver(s,dev));
FA.emitirNC=async(id,devId,callado)=>{const k='nc'+id+'.'+devId;if(FA.ids.has(k))return null;FA.ids.add(k);
  try{try{await chain}catch(e){}let s=db.sales.find(x=>x.id===id),n=s&&(s.ncs||[]).find(x=>x.devId===devId);if(!n||n.estado==='ok')return null;
    let r;try{r=await sp.arca.nc(id,devId)}catch(x){r={ok:false,err:'No se pudo emitir la nota de crédito'}}
    s=db.sales.find(x=>x.id===id);n=s&&(s.ncs||[]).find(x=>x.devId===devId);if(!n)return r;
    if(r.ok){n.estado='ok';n.fe=r.fe;delete n.err;if(!callado)toast('Nota de crédito emitida · CAE '+r.fe.cae)}
    else if(r.pendiente){n.estado='pendiente';n.err=String(r.err||'').slice(0,300);if(!callado)toast('Sin conexión con ARCA: la devolución quedó hecha y la nota de crédito se emite sola cuando vuelva')}
    else{n.estado='error';n.err=String(r.err||'').slice(0,300);if(!callado)toast('No se pudo emitir la nota de crédito: '+n.err)}
    save();draw();return r}finally{FA.ids.delete(k)}};
// Una a una, en orden; si se corta la conexión se frena (el resto sigue pendiente).
FA.reintentarNC=async()=>{if(FA.busy||!FA.ok())return;FA.busy=true;try{await FA.cargar();if(!FA.e||!FA.e.listo)return;
  for(const s of db.sales.filter(x=>!x.void&&(x.ncs||[]).some(n=>n.estado==='pendiente'))){for(const n of s.ncs.filter(x=>x.estado==='pendiente')){const r=await FA.emitirNC(s.id,n.devId,true);if(r&&!r.ok&&r.pendiente)return}}}finally{FA.busy=false}};
// Ticket de la nota de crédito: una "venta" de ticket con los datos de la nota (mismo diseño que la factura).
FA.ncVenta=(s,nc)=>{const orig=s.fe;let items,fe;
  if(nc.tipo==='total'){items=s.items.map(i=>({...i,lots:undefined,lp:undefined}));fe=s.fe.nc}
  else{const dev=(s.devs||[]).find(d=>d.id===nc.devId)||{items:[]};fe=nc.fe;items=dev.items.map(x=>{const i=s.items[x.i]||{},kg=UT.esKg(i);return{name:i.name||'?',price:i.price,...(kg?{u:'kg',g:x.q,qty:x.q/1000}:{qty:x.q}),tot:x.m}})}
  return{id:s.id,date:nc.date||(fe&&fe.fecha?fe.fecha+'T12:00:00':s.date),items,total:nc.monto,pay:'Efectivo',fe,nc:true,orig,cid:s.cid,cname:s.cname}};
FA.verNC=(s,nc)=>{if(nc.estado!=='ok'||!nc.fe)return toast('Esa nota de crédito todavía no se emitió');printTicket(FA.ncVenta(s,nc))};
// Comprobantes: las notas aparecen debajo de su factura, vinculadas.
FA.ncFilas=(d,h,m,e)=>{const o=[];db.sales.forEach(s=>{if(!s.fe||!s.fe.cae)return;if(m&&FA.medioDe(s)!==m)return;
  FA.ncsDe(s).forEach(n=>{const k=UT.dk(n.date);if((d&&k<d)||(h&&k>h)||(e&&n.estado!==({emitida:'ok',pendiente:'pendiente',error:'error'})[e]))return;
    const det=n.estado==='ok'?`Nota de crédito ${esc(n.fe.letra)} ${FA.num(n.fe)} · CAE ${esc(n.fe.cae)} · de la ${esc(FA.nombre(s.fe))}${n.tipo==='total'?' (anulación)':''}`:n.estado==='error'?esc(n.err||'ARCA rechazó la nota de crédito'):'Nota de crédito pendiente: se emite sola cuando vuelva la conexión con ARCA',
      st={ok:'emitida',pendiente:'pendiente',error:'error'}[n.estado],acc=n.estado==='ok'?`<button class="btn sec" data-fcv="${s.id}|${n.key}">Ver ticket</button>`:n.tipo==='parcial'?`<button class="btn sec" data-fcn="${s.id}|${n.devId}">Reintentar</button>`:'';
    o.push({d:n.date,h:`<tr><td>${FA.fechaHora(n.date)}</td><td>N.º ${String(s.id).padStart(6,'0')}<br><span class="mu">Nota de crédito</span></td><td>Efectivo</td><td>${fmt(n.monto)}</td><td>${FA.tagEst[st]}</td><td style="white-space:normal">${det}</td><td>${acc}</td></tr>`})})});return o};
FA.accionNC=async b=>{if(b.dataset.fcq){const s=db.sales.find(x=>x.id===+b.dataset.fcq);if(!s)return;b.disabled=true;(s.devs||[]).forEach(d=>FA.nuevaNC(s,d));save();for(const d of s.devs||[])await FA.emitirNC(s.id,d.id);return FA.dibujarTabla()}
  const [id,k]=String(b.dataset.fcn||b.dataset.fcv).split('|'),s=db.sales.find(x=>x.id===+id);if(!s)return;
  if(b.dataset.fcn){b.disabled=true;const n=(s.ncs||[]).find(x=>x.devId===+k);if(n&&n.estado==='error')n.estado='pendiente';await FA.emitirNC(+id,+k);return FA.dibujarTabla()}
  const nc=FA.ncsDe(s).find(x=>x.key===k);if(nc)FA.verNC(s,nc)};
// Campana: notas pendientes o con error.
{const a0=FA.avisosLista;FA.avisosLista=()=>{const o=a0();if(!FA.ok()||!FA.e||!FA.e.listo)return o;const n=db.sales.reduce((a,s)=>a+FA.ncsDe(s).filter(x=>x.estado==='pendiente').length,0),er=db.sales.reduce((a,s)=>a+FA.ncsDe(s).filter(x=>x.estado==='error').length,0);
  if(n)o.push({t:'comprobantes',k:'np'+n,cls:'low',txt:`${n} ${n===1?'nota de crédito espera':'notas de crédito esperan'} emitirse (se reintenta sola).`,ir:'cpb'});
  if(er)o.push({t:'comprobantes',k:'ne'+er,cls:'out',txt:`${er} ${er===1?'nota de crédito con error':'notas de crédito con error'}: revisá el motivo en Comprobantes.`,ir:'cpb'});return o}}
if(FA.ok()){setInterval(()=>FA.reintentarNC(),6e4);setTimeout(()=>FA.reintentarNC(),9e3)}
