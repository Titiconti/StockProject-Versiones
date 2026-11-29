// ===== Utilidades compartidas por los módulos nuevos =====
const UT={
  dk:d=>new Date(d).toLocaleDateString('sv-SE'),
  hoy:()=>UT.dk(Date.now()),
  add:(k,n)=>{const d=new Date(k+'T12:00:00');d.setDate(d.getDate()+n);return UT.dk(d)},
  // Devoluciones en efectivo (v5.8.1): cada una es una "venta" de importe negativo (dev:true) en la fecha en que se hizo, siempre en efectivo.
  // Así restan solas de ventas, unidades, kilos, más vendidos, ganancia y efectivo en todos los reportes. Para contar ventas se descartan con !s.dev.
  devs:(desde,hasta)=>{const o=[];db.sales.forEach(s=>(s.devs||[]).forEach(d=>{const k=UT.dk(d.date);if(k<desde||k>hasta)return;
    o.push({id:'dev'+s.id+'-'+d.id,dev:true,venta:s.id,date:d.date,pay:'Efectivo',total:-d.monto,cid:s.cid,items:d.items.map(x=>{const i=s.items[x.i]||{},kg=i.u==='kg';return{id:i.id,name:i.name||'?',price:i.price,cost:i.cost||0,...(kg?{u:'kg',g:-x.q,qty:-x.q/1000}:{qty:-x.q}),tot:-x.m}})})}));return o},
  ventas:(desde,hasta)=>[...db.sales.filter(s=>!s.void&&UT.dk(s.date)>=desde&&UT.dk(s.date)<=hasta),...UT.devs(desde,hasta)],
  suma:a=>a.reduce((x,s)=>x+s.total,0),
  ganancia:a=>a.reduce((x,s)=>x+s.total-s.items.reduce((y,i)=>y+i.qty*(i.cost||0),0),0),
  r2:n=>Math.round((n||0)*100)/100,
  // Líneas de venta/baja: por peso guardan g (gramos enteros), qty (kg) y u:'kg'. Todo cálculo de kilos pasa por gramos para no arrastrar errores de coma flotante.
  esKg:i=>!!i&&i.u==='kg',
  gDe:i=>i.g!=null?i.g:Math.round((i.qty||0)*1000),
  kg3:g=>(g/1000).toLocaleString('es-AR',{minimumFractionDigits:3,maximumFractionDigits:3})+' kg',
  qtyDe:i=>UT.esKg(i)?UT.gDe(i)/1000:i.qty,   // kg (o unidades) de la línea
  cantTxt:i=>UT.esKg(i)?UT.kg3(UT.gDe(i)):String(i.qty),
  itemTot:i=>i.tot!=null?i.tot:UT.r2(i.qty*i.price),
  // Unidades y gramos de una lista de líneas, por separado (nunca se suman kilos con unidades).
  sepCant:items=>items.reduce((a,i)=>{if(UT.esKg(i))a.g+=UT.gDe(i);else a.u+=i.qty;return a},{u:0,g:0}),
  // Bajas de stock: las nuevas guardan g/u:'kg' como las ventas; las viejas de productos por peso guardaron los gramos en qty (sin g).
  bajaG:i=>{if(UT.esKg(i))return UT.gDe(i);const p=db.prods.find(x=>x.id===i.id);return p&&p.unidad==='kg'?i.qty:null},
  bajaTxt:i=>{const g=UT.bajaG(i);return g==null?String(i.qty):UT.kg3(g)},
  bajar(nombre,texto,tipo='text/plain'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([texto],{type:tipo+';charset=utf-8'}));a.download=nombre;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)},
  csv:rows=>'\ufeff'+rows.map(r=>r.map(c=>{c=c==null?'':String(c);return /[";\n\r]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(';')).join('\r\n'),
  // Gráfico que se adapta al ancho: barras en HTML o línea en SVG con trazo de grosor constante. Cada barra/tramo lleva data-i (se puede tocar).
  grafico(vals,etq,{linea=false,alto=150,extra=null}={}){
    const n=Math.max(1,vals.length),todos=[...vals,...(extra||[])],hi=Math.max(1,...todos),lo=linea?Math.min(0,...todos):0,rg=(hi-lo)||1,pct=v=>Math.max(0,Math.min(100,(v-lo)/rg*100));
    const paso=Math.max(1,Math.ceil(n/6)),ejes=`<div class="gx">${etq.map((e,i)=>i%paso?'':`<span>${esc(e)}</span>`).join('')}</div>`;
    if(!linea)return `<div class="gr" style="height:${alto}px">${vals.map((v,i)=>`<div class="gc" data-i="${i}" title="${esc(etq[i])}: ${fmt(v)}"><div class="gb" style="height:${Math.max(1,pct(v))}%"></div>${extra&&extra[i]!=null?`<i class="gm" style="bottom:${pct(extra[i])}%"></i>`:''}</div>`).join('')}</div>${ejes}`;
    const x=i=>n>1?i/(n-1)*100:50,y=v=>96-pct(v)*0.92,pts=a=>a.map((v,i)=>`${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
    const cero=lo<0?`<line x1="0" x2="100" y1="${y(0)}" y2="${y(0)}" class="g0"/>`:'';
    return `<div style="position:relative;height:${alto}px"><svg viewBox="0 0 100 100" preserveAspectRatio="none" style="width:100%;height:100%;display:block">${cero}${extra?`<polyline class="gl gd" points="${pts(extra)}"/>`:''}<polyline class="gl" points="${pts(vals)}"/>${vals.map((v,i)=>`<rect x="${(i*100/n).toFixed(2)}" y="0" width="${(100/n).toFixed(2)}" height="100" fill="transparent" data-i="${i}"><title>${esc(etq[i])}: ${fmt(v)}</title></rect>`).join('')}</svg><span class="gmax">${fmt(hi)}</span></div>${ejes}`;
  }
};
// Número con formato libre: "1.234,56", "1,234.56", "$ 1234", "-50". null si está vacío, NaN si no es número.
UT.num=s=>{if(typeof s==='number')return s;s=String(s==null?'':s).trim();if(!s)return null;s=s.replace(/[^\d.,\-]/g,'');if(!/\d/.test(s))return NaN;const neg=s.startsWith('-');s=s.replace(/-/g,'');const lc=s.lastIndexOf(','),ld=s.lastIndexOf('.');let r;
  if(lc>-1&&ld>-1)r=lc>ld?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');
  else if(lc>-1)r=(s.match(/,/g).length>1||/^\d{1,3}(,\d{3})+$/.test(s))?s.replace(/,/g,''):s.replace(',','.');
  else if(ld>-1)r=(s.match(/\./g).length>1||/^\d{1,3}(\.\d{3})+$/.test(s))?s.replace(/\./g,''):s;else r=s;
  const n=parseFloat(r);return isNaN(n)?NaN:(neg?-n:n)};
// Fecha en YYYY-MM-DD desde "2026-03-05", "05/03/2026", "5-3-26". null si vacía, NaN si no es una fecha real.
UT.fecha=s=>{s=String(s==null?'':s).trim();if(!s)return null;let y,m,d,x;if(x=s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/)){y=+x[1];m=+x[2];d=+x[3]}else if(x=s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/)){d=+x[1];m=+x[2];y=+x[3];if(y<100)y+=2000}else return NaN;
  const t=new Date(Date.UTC(y,m-1,d));if(t.getUTCFullYear()!==y||t.getUTCMonth()!==m-1||t.getUTCDate()!==d)return NaN;return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`};
// CSV tolerante: detecta el separador (; , tab |), comillas, saltos de línea dentro de comillas y BOM.
UT.parseCSV=txt=>{txt=String(txt).replace(/^\ufeff/,'');const l1=txt.split(/\r?\n/,1)[0]||'';let del=[';',',','\t','|'].map(d=>[d,l1.split(d).length-1]).sort((a,b)=>b[1]-a[1])[0];del=del[1]?del[0]:',';
  const rows=[];let row=[],cur='',q=false;for(let i=0;i<txt.length;i++){const c=txt[i];
    if(q){if(c==='"'){if(txt[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}
    else if(c==='"'&&cur==='')q=true;else if(c===del){row.push(cur);cur=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&txt[i+1]==='\n')i++;row.push(cur);cur='';if(row.some(x=>x.trim()!==''))rows.push(row);row=[]}else cur+=c}
  row.push(cur);if(row.some(x=>x.trim()!==''))rows.push(row);return{delim:del,rows}};
// Cuenta corriente de un cliente: los pagos se aplican a las deudas más viejas primero. Devuelve saldo, deudas con su pendiente y antigüedad.
// Índice por cliente (ventas en cuenta corriente, pagos y cargos). Se reconstruye solo si cambian las cantidades o se recargan los datos.
UT._ix=null;UT._ixk='';UT._db=null;
UT.idx=()=>{const k=db.sales.length+'|'+db.pays.length+'|'+db.cargos.length;if(UT._ix&&UT._ixk===k&&UT._db===db)return UT._ix;const m=new Map(),g=id=>{let o=m.get(id);if(!o){o={s:[],p:[],c:[]};m.set(id,o)}return o};
  db.sales.forEach(s=>{if(s.cid!=null&&s.pay==='Cuenta corriente')g(s.cid).s.push(s)});db.pays.forEach(p=>g(p.cid).p.push(p));db.cargos.forEach(x=>g(x.cid).c.push(x));UT._ix=m;UT._ixk=k;UT._db=db;return m};
// Agrega un cargo manteniendo al día el índice (así no se reconstruye entero por cada cargo).
UT.pushCargo=c=>{db.cargos.push(c);if(UT._ix&&UT._db===db){let o=UT._ix.get(c.cid);if(!o){o={s:[],p:[],c:[]};UT._ix.set(c.cid,o)}o.c.push(c);UT._ixk=db.sales.length+'|'+db.pays.length+'|'+db.cargos.length}};
UT.cuenta=(cid,hoyK,ex)=>{hoyK=hoyK||UT.hoy();const deb=[],o=UT.idx().get(cid)||{s:[],p:[],c:[]};let cred=0;
  o.s.forEach(s=>{if(!s.void)deb.push({k:UT.dk(s.date),monto:s.total,ref:'v'+s.id,tipo:'venta',id:s.id})});
  o.c.forEach(x=>{if(ex&&ex.includes(x.id))return;if(x.amount>0)deb.push({k:UT.dk(x.date),monto:x.amount,ref:'g'+x.id,tipo:x.tipo||'cargo',id:x.id});else cred-=x.amount});
  o.p.forEach(p=>{cred+=p.amount});
  const totDeb=deb.reduce((a,b)=>a+b.monto,0),tot=cred;deb.sort((a,b)=>a.k<b.k?-1:a.k>b.k?1:0);
  const dias=k=>Math.round((new Date(hoyK+'T12:00:00')-new Date(k+'T12:00:00'))/864e5),ed={d0:0,d30:0,d60:0,d90:0};let mas=0;
  deb.forEach(d=>{const u=Math.min(cred,d.monto);d.pend=UT.r2(d.monto-u);cred-=u;d.dias=dias(d.k);if(d.pend>0.005){const b=d.dias<=30?'d0':d.dias<=60?'d30':d.dias<=90?'d60':'d90';ed[b]+=d.pend;mas=Math.max(mas,d.dias)}});
  return{saldo:UT.r2(totDeb-tot),deb,edades:ed,masVieja:mas}};
UT.notificar=(clave,texto)=>{if(typeof Notification==='undefined'||(db.cfg.encuesta&&db.cfg.encuesta.notif===false))return;db.cfg.avisos=db.cfg.avisos||{};const h=UT.hoy();if(db.cfg.avisos[clave]===h)return;db.cfg.avisos[clave]=h;save();
  const go=()=>{try{new Notification('StockProject',{body:texto})}catch(e){}};if(Notification.permission==='granted')go();else if(Notification.permission!=='denied')Notification.requestPermission().then(p=>{if(p==='granted')go()})};
UT.chk=(m,a)=>can(m,a)?true:(toast('Tu usuario no tiene permiso para esto'),false);
UT.tel=t=>String(t||'').replace(/[^\d]/g,'');

UT.addMes=(k,n)=>{const [y,m,d]=k.split('-').map(Number),t=new Date(Date.UTC(y,m-1+n,1)),ult=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();return `${t.getUTCFullYear()}-${String(t.getUTCMonth()+1).padStart(2,'0')}-${String(Math.min(d,ult)).padStart(2,'0')}`};

// Guía de instalación plegable con pasos numerados. pasos: [{t, d (html), ok: true|false|null, op}]. ok=null: se hace a mano (el programa no lo puede saber).
// Abierta mientras falte algún paso automático; si el usuario la abre o la cierra, se respeta. Sin colores solos: cada paso dice su estado para lectores de pantalla.
document.head.insertAdjacentHTML('beforeend','<style>.ig{margin:10px 0 14px;border:1px solid var(--bd);border-radius:10px;background:var(--bg)}.ig>summary{cursor:pointer;padding:10px 12px;font-weight:700;list-style:none;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ig>summary::-webkit-details-marker{display:none}.ig>summary::before{content:"▸";color:var(--mu);transition:transform .15s}.ig[open]>summary::before{transform:rotate(90deg)}.ig>summary:focus-visible,.ig button:focus-visible{outline:2px solid var(--ac);outline-offset:2px}.ig-n{font-weight:400;color:var(--mu);font-size:13px}.ig-l{list-style:none;margin:0;padding:0 12px 6px}.ig-l>li{display:flex;gap:10px;padding:9px 0;border-top:1px solid var(--bd)}.ig-k{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--bd);display:grid;place-items:center;font-size:13px;font-weight:700;color:var(--mu)}.ig-l>li.ok .ig-k{background:var(--ok);border-color:var(--ok);color:#fff}.ig-l>li.pend .ig-k{border-color:var(--ac);color:var(--ac)}.ig-t{font-weight:600}.ig-x{font-size:13.5px;color:var(--mu);margin-top:2px}.ig-x p{margin:4px 0}.ig-x ul{margin:4px 0;padding-left:18px}.ig-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}@media (prefers-reduced-motion:reduce){.ig>summary::before{transition:none}}</style>');
UT.guia=(id,titulo,pasos)=>{const req=pasos.filter(p=>p.ok!==null&&!p.op),listos=req.filter(p=>p.ok).length,falta=req.length-listos;
  return `<details class="ig" ${"id"}="${id}"${falta?' open':''}><summary>${esc(titulo)} <span class="ig-n">${falta?`${listos} de ${req.length} pasos automáticos listos`:'todo listo'}</span></summary><ol class="ig-l">`+
    pasos.map((p,i)=>`<li class="${p.ok===true?'ok':p.ok===false?'pend':'man'}"><span class="ig-k" aria-hidden="true">${p.ok===true?'✓':i+1}</span><div><div class="ig-t">${esc(p.t)}${p.op?' (opcional)':''}<span class="ig-sr"> — ${p.ok===true?'listo':p.ok===false?'falta':'se hace a mano'}</span></div>${p.d?`<div class="ig-x">${p.d}</div>`:''}</div></li>`).join('')+'</ol></details>'};
UT.guiaPintar=(box,id,titulo,pasos)=>{if(!box)return;const v=box.querySelector('details'),tocado=v&&v.dataset.t?v.open:null;box.innerHTML=UT.guia(id,titulo,pasos);const d=box.querySelector('details');
  if(tocado!==null){d.open=tocado;d.dataset.t=1}d.querySelector('summary').addEventListener('click',()=>{d.dataset.t=1})};