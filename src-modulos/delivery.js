// ===== Pedidos de delivery (v5.9): PedidosYa, Rappi, Mercado Pago Delivery, Uber Eats y otros, con CARGA MANUAL =====
// Todavía no hay integración con ninguna plataforma (hace falta el alta de integrador): los pedidos se cargan a mano y rápido.
// Para enchufar una integración después alcanza con llamar DL.crear({origen, ext, items, ...}) por cada pedido que llegue: `ext` (el id de la plataforma)
// es único por origen y hace de clave de idempotencia (el mismo pedido nunca se carga dos veces), y el resto del circuito (stock, comanda, plata) ya está.
// Datos en db.delivery = { cfg:{activo,imprimirAuto,origenes:{clave:{on,com}}}, orders:[...], nid }. Nunca se borra un pedido.
//   pedido: {id, origen, ext, recibido, estado, items:[{id,name,q,price,lots}], obs, cli, bruto, desc, total, comPct, comision, cobro, stockOk, venta, liq, imp:[], hist:[]}
//   items[].q = unidades o, en productos por peso, gramos enteros (igual que el stock); items[].lots = de qué lotes salió el stock al confirmar.
//   estado: recibido → confirmado → preparacion → listo → entregado; cancelado y rechazado piden motivo.
// Stock: se descuenta al CONFIRMAR y vuelve (una sola vez) si se cancela. Plata: al ENTREGAR se registra una venta; si la cobró la plataforma el medio es
// "Cobrado por plataforma" y NO toca el efectivo de la caja; si el repartidor cobró en efectivo y lo trajo ("Efectivo en el local") entra a la caja abierta.
// Permisos: delivery.ver/crear/editar; cancelar un pedido ya confirmado y tocar comisiones o liquidaciones piden liquidaciones.editar (admin y gerente).
const DL={};
DL.ORIGENES={pedidosya:'PedidosYa',rappi:'Rappi',mp:'Mercado Pago Delivery',uber:'Uber Eats',otro:'Otro'};
DL.ESTADOS={recibido:'Recibido',confirmado:'Confirmado',preparacion:'En preparación',listo:'Listo',entregado:'Entregado',cancelado:'Cancelado',rechazado:'Rechazado'};
DL.SIG={recibido:'confirmado',confirmado:'preparacion',preparacion:'listo',listo:'entregado'};   // el paso siguiente de cada estado
DL.PAGO_PLAT='Cobrado por plataforma';
DL.RUBROS=['cafeteria','heladeria','panaderia','pizzeria','rotiseria'];   // rubros que lo muestran solos; el resto lo activa en Configuración
DL.d=()=>{const d=db.delivery=db.delivery||{};d.cfg=d.cfg||{};d.cfg.origenes=d.cfg.origenes||{};d.orders=d.orders||[];d.nid=d.nid||1;return d};
DL.cfg=()=>{const c=DL.d().cfg;return{activo:c.activo,imprimirAuto:!!c.imprimirAuto,origenes:Object.fromEntries(Object.keys(DL.ORIGENES).map(k=>{const o=c.origenes[k]||{};return[k,{on:o.on==null?k!=='uber':!!o.on,com:Number.isFinite(o.com)&&o.com>=0&&o.com<=100?o.com:0}]}))}};   // Uber Eats viene apagado: no opera en Rosario
DL.activo=()=>{const a=DL.d().cfg.activo;return a===true||(a!==false&&DL.RUBROS.includes(db.cfg.rubro))};
DL.ver=()=>can('delivery','ver');
DL.adm=()=>can('liquidaciones','editar');
DL.r2=n=>Math.round((+n||0)*100)/100;
DL.byId=id=>DL.d().orders.find(o=>o.id===+id);
DL.nomOrigen=k=>DL.ORIGENES[k]||k;
DL.log=(o,txt,motivo,de)=>{o.hist.push({t:new Date().toISOString(),quien:quien(),de:de||'',a:txt,motivo:motivo||''})};
DL.err=m=>({err:m});
// ---------- Cuentas ----------
DL.cant=(p,v)=>{const n=PX.cantidad(p,v);return n>0?n:0};   // texto del usuario → unidades o gramos
DL.linea=it=>{const p=db.prods.find(x=>x.id===it.id),c=Math.round(it.price*100);return p&&esPeso(p)?Math.round(c*it.q/1000)/100:Math.round(c*it.q)/100};
DL.bruto=items=>DL.r2(items.reduce((a,i)=>a+DL.linea(i),0));
DL.comision=o=>DL.r2(o.total*o.comPct/100);
// Lo que queda por liquidar: si la plataforma cobró, total − comisión; si el efectivo lo tiene el local, solo debe la comisión (negativo).
DL.aLiquidar=o=>DL.r2(o.cobro==='efectivo'?-o.comision:o.total-o.comision);
DL.recalcular=o=>{o.bruto=DL.bruto(o.items);o.desc=Math.min(DL.r2(o.desc),o.bruto);o.total=DL.r2(o.bruto-o.desc);o.comision=DL.comision(o)};
// ---------- Validar lo que se carga ----------
DL.itemsOk=items=>{if(!Array.isArray(items)||!items.length)return DL.err('Agregá al menos un producto');const vistos=new Set(),out=[];
  for(const x of items){const p=db.prods.find(y=>y.id===x.id);if(!p)return DL.err('Un producto ya no existe');
    if(esPadre(p)||esSerie(p))return DL.err(p.name+': los productos con variantes o número de serie no se cargan acá');
    if(vistos.has(p.id))return DL.err(p.name+' está repetido: sumá la cantidad en una sola línea');vistos.add(p.id);
    const q=+x.q;if(!(q>0)||!Number.isInteger(q))return DL.err('Revisá la cantidad de '+p.name+(esPeso(p)?' (en kg, hasta 3 decimales)':' (número entero)'));
    const price=x.price==null||x.price===''?p.price:+x.price;if(!(price>=0)||!Number.isFinite(price))return DL.err('Revisá el precio de '+p.name);
    out.push({id:p.id,name:p.name,q,price:DL.r2(price),lots:Array.isArray(x.lots)?x.lots:[]})}
  return{items:out}};
DL.hora=h=>{if(!h)return new Date().toISOString();const m=/^(\d{1,2}):(\d{2})$/.exec(String(h).trim());if(!m||+m[1]>23||+m[2]>59)return null;const d=new Date();d.setHours(+m[1],+m[2],0,0);return d.toISOString()};
// ---------- Crear ----------
DL.crear=d=>{if(!can('delivery','crear'))return DL.err('Tu usuario no puede cargar pedidos de delivery');const D=DL.d(),C=DL.cfg();d=d||{};
  if(!DL.ORIGENES[d.origen])return DL.err('Elegí la plataforma');if(!C.origenes[d.origen].on)return DL.err(DL.nomOrigen(d.origen)+' está desactivada en Configuración');
  const ext=String(d.ext==null?'':d.ext).trim().slice(0,40);if(!ext)return DL.err('Escribí el número de pedido de la plataforma');
  if(D.orders.some(o=>o.origen===d.origen&&norm(o.ext)===norm(ext)))return DL.err('El pedido '+ext+' de '+DL.nomOrigen(d.origen)+' ya está cargado');
  const it=DL.itemsOk(d.items);if(it.err)return it;const rec=DL.hora(d.hora);if(!rec)return DL.err('La hora tiene que ser como 21:30');
  let pct=d.comPct==null||d.comPct===''?C.origenes[d.origen].com:+d.comPct;if(!(pct>=0&&pct<=100))return DL.err('La comisión es un porcentaje entre 0 y 100');
  if(pct!==C.origenes[d.origen].com&&!DL.adm())return DL.err('Solo el administrador o el gerente cambian la comisión de un pedido');
  const cobro=d.cobro==='efectivo'?'efectivo':'plataforma',desc=+d.desc||0;if(desc<0)return DL.err('El descuento no puede ser negativo');
  const o={id:D.nid++,origen:d.origen,ext,recibido:rec,estado:'recibido',items:it.items,obs:String(d.obs||'').trim().slice(0,300),cli:String(d.cli||'').trim().slice(0,60),desc,comPct:pct,cobro,stockOk:false,venta:null,liq:null,imp:[],hist:[]};
  DL.recalcular(o);DL.log(o,'Recibido');D.orders.push(o);save();return{ok:true,o}};
// ---------- Entrada única (carga manual hoy, integración mañana) ----------
// Estados de PedidosYa (RECEIVED, ACCEPTED/CONFIRMED, READY_FOR_PICKUP, DISPATCHED, DELIVERED, CANCELLED/REJECTED) ↔ estados propios. Sin conexión todavía: solo la tabla.
DL.PEDIDOSYA={RECEIVED:'recibido',ACCEPTED:'confirmado',CONFIRMED:'confirmado',READY_FOR_PICKUP:'listo',DISPATCHED:'listo',DELIVERED:'entregado',CANCELLED:'cancelado',REJECTED:'rechazado'};
DL.haciaPedidosYa={recibido:'RECEIVED',confirmado:'ACCEPTED',preparacion:'ACCEPTED',listo:'READY_FOR_PICKUP',entregado:'DELIVERED',cancelado:'CANCELLED',rechazado:'REJECTED'};   // PedidosYa no distingue "en preparación"
DL.estadoDe=ext=>DL.PEDIDOSYA[String(ext||'').toUpperCase()]||null;
// Todo pedido que llega (tipeado o de una API) entra por acá. Idempotente por (origen, id de la plataforma): si ya está, devuelve {ok:true,duplicado:true,o}
// sin tocar nada; si no, lo crea en estado "recibido" (el stock se descuenta recién al confirmar). `id` es sinónimo de `ext`.
DL.recibirExterno=p=>{p=p||{};const ext=String(p.ext!=null?p.ext:p.id==null?'':p.id).trim(),viejo=DL.d().orders.find(o=>o.origen===p.origen&&norm(o.ext)===norm(ext));
  if(viejo)return{ok:true,duplicado:true,o:viejo};return DL.crear({...p,ext})};
// ---------- Stock ----------
DL.falta=items=>{for(const i of items){const p=db.prods.find(x=>x.id===i.id);if(!p)return'Un producto ya no existe';if(avail(p)<i.q)return 'Stock insuficiente de '+p.name+': hay '+fq(p,avail(p))+' y el pedido pide '+fq(p,i.q)}return''};
DL.descontar=o=>{o.items.forEach(i=>{i.lots=sell(db.prods.find(x=>x.id===i.id),i.q)});o.stockOk=true};
DL.devolver=o=>{if(!o.stockOk)return;o.items.forEach(i=>{const p=db.prods.find(x=>x.id===i.id);if(p)restore(p,i.lots,i.q);i.lots=[]});o.stockOk=false};
// ---------- Cambios de estado ----------
DL.confirmar=id=>{if(!can('delivery','editar'))return DL.err('Tu usuario no puede cambiar el estado de los pedidos');const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');
  if(o.estado!=='recibido')return DL.err('Este pedido ya está '+DL.ESTADOS[o.estado].toLowerCase());   // doble clic o doble confirmación: no descuenta dos veces
  const f=DL.falta(o.items);if(f)return DL.err(f);DL.descontar(o);o.estado='confirmado';DL.log(o,'Confirmado','','recibido');save();
  if(DL.cfg().imprimirAuto&&!o.imp.length)DL.imprimir(o.id,'auto');return{ok:true,o}};
DL.avanzar=(id,pago)=>{const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');if(!can('delivery','editar'))return DL.err('Tu usuario no puede cambiar el estado de los pedidos');
  const sig=DL.SIG[o.estado];if(!sig)return DL.err('Este pedido ya está '+DL.ESTADOS[o.estado].toLowerCase());
  if(sig==='confirmado')return DL.confirmar(id);if(sig==='entregado')return DL.entregar(id);
  const de=o.estado;o.estado=sig;DL.log(o,DL.ESTADOS[sig],'',de);save();return{ok:true,o}};
// Rechazar (antes de confirmar) y cancelar piden motivo. Cancelar después de confirmar devuelve el stock exacto (una vez) y lo hace el administrador o el gerente.
DL.anular=(id,estado,motivo)=>{const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');if(!can('delivery','editar'))return DL.err('Tu usuario no puede cambiar el estado de los pedidos');
  motivo=String(motivo||'').trim().slice(0,200);if(!['cancelado','rechazado'].includes(estado))return DL.err('Estado inválido');if(!motivo)return DL.err('Escribí el motivo');
  if(['entregado','cancelado','rechazado'].includes(o.estado))return DL.err('Este pedido ya está '+DL.ESTADOS[o.estado].toLowerCase());
  if(estado==='rechazado'&&o.estado!=='recibido')return DL.err('Un pedido ya confirmado no se rechaza: se cancela');
  if(o.stockOk&&!DL.adm())return DL.err('Cancelar un pedido ya confirmado lo hace el administrador o el gerente');
  const de=o.estado;DL.devolver(o);o.estado=estado;DL.log(o,DL.ESTADOS[estado],motivo,de);save();return{ok:true,o}};
// Modificar ítems, observaciones o descuento. Con el pedido confirmado se ajusta solo la diferencia de stock (devuelve lo anterior y descuenta lo nuevo, todo o nada).
DL.modificar=(id,d)=>{if(!can('delivery','editar'))return DL.err('Tu usuario no puede modificar pedidos');const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');
  if(!['recibido','confirmado','preparacion','listo'].includes(o.estado))return DL.err('Un pedido '+DL.ESTADOS[o.estado].toLowerCase()+' no se modifica');
  const it=DL.itemsOk(d.items);if(it.err)return it;const desc=+d.desc||0;if(desc<0)return DL.err('El descuento no puede ser negativo');
  let pct=d.comPct==null||d.comPct===''?o.comPct:+d.comPct;if(!(pct>=0&&pct<=100))return DL.err('La comisión es un porcentaje entre 0 y 100');if(pct!==o.comPct&&!DL.adm())return DL.err('Solo el administrador o el gerente cambian la comisión de un pedido');
  const antes=new Map(o.items.map(i=>[i.id,i]));
  if(o.stockOk){   // hay stock tomado: alcanza con lo que hay más lo que el pedido ya tenía
    for(const i of it.items){const p=db.prods.find(x=>x.id===i.id),viejo=antes.get(i.id),libre=avail(p)+(viejo?viejo.q:0);if(libre<i.q)return DL.err('Stock insuficiente de '+p.name+': hay '+fq(p,libre)+' para este pedido')}
    for(const i of it.items){const viejo=antes.get(i.id);if(viejo&&viejo.q===i.q){i.lots=viejo.lots;antes.delete(i.id)}}
    antes.forEach(v=>{const p=db.prods.find(x=>x.id===v.id);if(p)restore(p,v.lots,v.q)});   // lo que se quitó o cambió vuelve; lo cambiado se vuelve a descontar
    it.items.forEach(i=>{if(!o.items.some(v=>v.id===i.id&&v.q===i.q))i.lots=sell(db.prods.find(x=>x.id===i.id),i.q)})}
  const txt=DL.difItems(o.items,it.items);o.items=it.items;o.obs=d.obs==null?o.obs:String(d.obs).trim().slice(0,300);o.cli=d.cli==null?o.cli:String(d.cli).trim().slice(0,60);o.desc=desc;o.comPct=pct;
  if(d.cobro)o.cobro=d.cobro==='efectivo'?'efectivo':'plataforma';DL.recalcular(o);DL.log(o,'Modificado'+(txt?': '+txt:''),'',o.estado);save();return{ok:true,o}};
DL.difItems=(a,b)=>{const t=[],A=new Map(a.map(i=>[i.id,i])),B=new Map(b.map(i=>[i.id,i])),nom=(i,q)=>{const p=db.prods.find(x=>x.id===i.id);return(p?fq(p,q):q)+' '+i.name};
  b.forEach(i=>{const v=A.get(i.id);if(!v)t.push('+'+nom(i,i.q));else if(v.q!==i.q)t.push(i.name+' '+(db.prods.find(x=>x.id===i.id)?fq(db.prods.find(x=>x.id===i.id),v.q)+' → '+fq(db.prods.find(x=>x.id===i.id),i.q):v.q+' → '+i.q))});
  a.forEach(i=>{if(!B.has(i.id))t.push('−'+nom(i,i.q))});return t.join(', ')};
// ---------- Entregar: registra la venta del comercio ----------
DL.entregar=id=>{const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');if(!can('delivery','editar'))return DL.err('Tu usuario no puede cambiar el estado de los pedidos');
  if(o.estado!=='listo')return DL.err(o.estado==='entregado'?'Este pedido ya está entregado':'El pedido tiene que estar listo para entregarlo');
  const ef=o.cobro==='efectivo';if(ef&&!(typeof CJ!=='undefined'&&CJ.abierta()))return DL.err('Abrí la caja para registrar el efectivo que trajo el repartidor');
  if(typeof CJ!=='undefined'&&!CJ.puedeVender())return DL.err('Para registrar la venta tiene que haber una caja abierta');
  const items=o.items.map(i=>{const p=db.prods.find(x=>x.id===i.id),kg=p&&esPeso(p),it={id:i.id,name:i.name,qty:kg?i.q/1000:i.q,price:i.price,lp:p?p.price:i.price,cost:p?(kg?DL.r2(p.cost||0):(p.cost||0)):0,lots:i.lots,tot:DL.linea(i)};
    if(kg){it.g=i.q;it.u='kg'}if(p&&p.cat)it.cat=p.cat;return it});
  const sale={id:db.sid++,date:new Date().toISOString(),items,total:o.total,pay:ef?'Efectivo':DL.PAGO_PLAT,origen:DL.nomOrigen(o.origen),dl:{id:o.id,origen:o.origen,ext:o.ext,bruto:o.bruto,desc:o.desc,comision:o.comision,neto:DL.aLiquidar(o)}};
  if(typeof CJ!=='undefined')CJ.tag(sale);sale.user=quien();db.sales.push(sale);o.venta=sale.id;o.estado='entregado';o.liq={estado:'pendiente'};DL.log(o,'Entregado','','listo');save();
  if(typeof FA!=='undefined')FA.alCobrar(sale);return{ok:true,o,sale}};
// ---------- Liquidación de la plataforma ----------
DL.liquidar=(id,fecha,monto)=>{if(!DL.adm())return DL.err('Solo el administrador o el gerente registran liquidaciones');const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');
  if(o.estado!=='entregado')return DL.err('Solo se liquidan pedidos entregados');const f=UT.fecha(fecha),m=UT.num(monto);if(!f||typeof f!=='string')return DL.err('Escribí la fecha de la liquidación');if(m==null||!Number.isFinite(m))return DL.err('Escribí el monto que liquidó la plataforma');
  const esp=DL.aLiquidar(o);o.liq={estado:'liquidado',fecha:f,monto:DL.r2(m),dif:DL.r2(m-esp)};DL.log(o,'Liquidado '+fmt(DL.r2(m))+' el '+f.split('-').reverse().join('/')+(Math.abs(m-esp)>=.005?' (esperado '+fmt(esp)+')':''),'','entregado');save();return{ok:true,o}};
// Cambiar la comisión de un pedido ya cargado (administrador o gerente).
DL.comision_=(id,pct)=>{if(!DL.adm())return DL.err('Solo el administrador o el gerente cambian comisiones');const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');pct=+pct;if(!(pct>=0&&pct<=100))return DL.err('La comisión es un porcentaje entre 0 y 100');
  if(o.liq&&o.liq.estado==='liquidado')return DL.err('Este pedido ya está liquidado');const a=o.comPct;o.comPct=pct;o.comision=DL.comision(o);if(o.venta){const s=db.sales.find(x=>x.id===o.venta);if(s&&s.dl)s.dl={...s.dl,comision:o.comision,neto:DL.aLiquidar(o)}}DL.log(o,'Comisión '+a+' % → '+pct+' %');save();return{ok:true,o}};
// ---------- Comanda ----------
DL.comandaHtml=(o,tipo)=>{const sh=db.shop||{},hora=new Date(o.recibido).toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit'}),fecha=new Date(o.recibido).toLocaleDateString('es-AR',{dateStyle:'short'});
  const lineas=o.items.map(i=>{const p=db.prods.find(x=>x.id===i.id),kg=p&&esPeso(p);return `<div class="r"><b>${esc(TK.cant(kg?{u:'kg',g:i.q,qty:i.q/1000}:{qty:i.q}))}</b><span style="flex:1;margin-left:8px">${esc(i.name)}</span></div>`}).join('');
  return `<div style="text-align:center"><b style="font-size:15px">COMANDA</b><br>${esc(sh.n||'StockProject')}</div>${tipo==='reimpresion'?'<div style="text-align:center"><b>*** REIMPRESIÓN ***</b></div>':''}<hr>`
  +`<div class="r"><b style="font-size:14px">${esc(DL.nomOrigen(o.origen))}</b><b style="font-size:14px">N.º ${esc(o.ext)}</b></div>${fecha} · Recibido ${hora}${o.cli?'<br>Cliente: '+esc(o.cli):''}<br>Cobro: ${o.cobro==='efectivo'?'efectivo en el local':'lo cobra la plataforma'}<hr>`
  +lineas+`<hr>${o.obs?'<b>Observaciones:</b><br>'+esc(o.obs)+'<hr>':''}<div style="text-align:center">Pedido interno N.º ${o.id}</div>`};
// Imprime y deja registro: 'auto' solo la primera vez; después siempre es una reimpresión.
DL.imprimir=(id,tipo)=>{if(!can('delivery','ver'))return DL.err('Tu usuario no puede imprimir pedidos');const o=DL.byId(id);if(!o)return DL.err('No existe el pedido');
  if(tipo==='auto'&&o.imp.length)return DL.err('La comanda ya se imprimió');const t=o.imp.length?'reimpresion':tipo==='auto'?'auto':'manual';
  o.imp.push({t:new Date().toISOString(),quien:quien(),tipo:t});save();doPrint(DL.comandaHtml(o,t));return{ok:true,tipo:t}};
// ---------- Resumen: ventas por origen y pendiente de liquidar ----------
DL.resumen=(desde,hasta)=>{const R={};Object.keys(DL.ORIGENES).forEach(k=>R[k]={n:0,ventas:0,comision:0,neto:0,pendiente:0,liquidado:0,cancelados:0});
  DL.d().orders.forEach(o=>{const r=R[o.origen];if(!r)return;if(['cancelado','rechazado'].includes(o.estado)){r.cancelados++;return}if(o.estado!=='entregado')return;
    const dk=UT.dk(db.sales.find(s=>s.id===o.venta)?db.sales.find(s=>s.id===o.venta).date:o.recibido);if((desde&&dk<desde)||(hasta&&dk>hasta))return;
    const neto=DL.aLiquidar(o);r.n++;r.ventas=DL.r2(r.ventas+o.total);r.comision=DL.r2(r.comision+o.comision);r.neto=DL.r2(r.neto+neto);
    if(o.liq&&o.liq.estado==='liquidado')r.liquidado=DL.r2(r.liquidado+o.liq.monto);else r.pendiente=DL.r2(r.pendiente+neto)});
  const T={n:0,ventas:0,comision:0,neto:0,pendiente:0,liquidado:0,cancelados:0};Object.values(R).forEach(r=>Object.keys(T).forEach(k=>T[k]=DL.r2(T[k]+r[k])));return{por:R,total:T}};
// ---------- Pantalla ----------
DL.sel=null;DL.edit=null;DL.borr={items:[],prod:null};DL.fil='activos';
$('main').insertAdjacentHTML('beforeend',`<section id="dl" class="hide"><div class="card"><div class="lh"><h3>Pedidos de delivery</h3><div class="pills" style="margin:0" id="dl_fil"><button data-f="activos" class="on">Activos</button><button data-f="entregados">Entregados</button><button data-f="cerrados">Cancelados</button><button data-f="todos">Todos</button></div></div>
<p class="mu" style="margin:0 0 8px">Cargá el pedido que te llega de la plataforma: elegí la plataforma, escribí su número y sumá los productos. Todavía no hay conexión automática.</p>
<div class="form" id="dl_f"><div><label for="dl_o">Plataforma</label><select id="dl_o"></select></div><div><label for="dl_x">N.º de pedido</label><input id="dl_x" maxlength="40" autocomplete="off" placeholder="Ej.: 2193-4471"></div><div><label for="dl_h">Hora (opcional)</label><input id="dl_h" placeholder="21:30" maxlength="5"></div>
<div style="position:relative"><label for="dl_q">Producto</label><input id="dl_q" autocomplete="off" placeholder="Buscá por nombre o código"><div id="dl_sg" class="sugg hide"></div></div><div><label for="dl_c" id="dl_cl">Cantidad</label><input id="dl_c" inputmode="decimal" value="1" style="width:90px"></div><div><label>&nbsp;</label><button class="btn sec" id="dl_ai">Agregar</button></div></div>
<div class="wrap"><table><thead><tr><th>Producto</th><th class="n">Cantidad</th><th class="n">Precio</th><th class="n">Subtotal</th><th></th></tr></thead><tbody id="dl_it"></tbody></table></div>
<div class="form" style="margin-top:8px"><div style="grid-column:span 2"><label for="dl_ob">Observaciones</label><input id="dl_ob" maxlength="300" placeholder="Sin cebolla, tocar timbre…"></div><div><label for="dl_cli">Cliente (opcional)</label><input id="dl_cli" maxlength="60"></div><div><label for="dl_ds">Descuento ($)</label><input id="dl_ds" inputmode="decimal" value="0"></div><div><label for="dl_cp">Comisión (%)</label><input id="dl_cp" inputmode="decimal"></div><div><label for="dl_co">Cobro</label><select id="dl_co"><option value="plataforma">Lo cobró la plataforma</option><option value="efectivo">Efectivo en el local</option></select></div></div>
<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px"><button class="btn" id="dl_gu">Cargar pedido</button><button class="btn sec hide" id="dl_ca">Cancelar edición</button><b id="dl_tt"></b><span class="mu" id="dl_ne"></span></div></div>
<div class="card"><div class="wrap"><table><thead><tr><th>Recibido</th><th>Plataforma</th><th>N.º</th><th>Detalle</th><th class="n">Total</th><th>Estado</th><th></th></tr></thead><tbody id="dl_l"></tbody></table></div></div>
<div class="card hide" id="dl_dt"></div>
<div class="card"><h3>Ventas por plataforma</h3><div class="form" style="margin:0 0 8px"><div><label for="dl_rp">Período</label><select id="dl_rp"><option value="1">Hoy</option><option value="7">Últimos 7 días</option><option value="30" selected>Últimos 30 días</option><option value="0">Todo</option></select></div></div><div class="wrap"><table id="dl_rs"></table></div><p class="mu" id="dl_rn" style="margin:6px 0 0"></p></div></section>`);
$('#masmenu').insertAdjacentHTML('beforeend','<button data-t="dl">Delivery</button>');
{const b=$('#masmenu button[data-t="dl"]');b.onclick=()=>{$$('nav button').forEach(x=>x.classList.toggle('on',x===b));$$('nav button').map(x=>x.dataset.t).forEach(s=>$('#'+s)&&$('#'+s).classList.toggle('hide',s!=='dl'));$('#masmenu').classList.add('hide');masRefresh();draw()}}
MODT.dl='delivery';if(typeof CF!=='undefined'&&CF.NAVN)CF.NAVN.dl='Delivery';
{const r0=relevante;relevante=t=>t==='dl'?DL.activo():r0(t)}   // solo si el rubro lo usa o se activó en Configuración
DL.tag=o=>`<span class="tag ${o.estado==='cancelado'||o.estado==='rechazado'?'out':o.estado==='entregado'?'':'low'}">${DL.ESTADOS[o.estado]}</span>`;
DL.resumenItems=o=>o.items.map(i=>{const p=db.prods.find(x=>x.id===i.id);return (p?fq(p,i.q):i.q)+' × '+i.name}).join(', ');
DL.draw=()=>{if(!$('#dl')||$('#dl').classList.contains('hide'))return;const D=DL.d(),C=DL.cfg(),ed=can('delivery','crear'),adm=DL.adm();
  $('#dl_f').closest('.card').querySelectorAll('input,select,button').forEach(x=>{if(!x.closest('#dl_fil'))x.disabled=!ed&&!DL.edit});
  const so=$('#dl_o'),cur=so.value;so.innerHTML=Object.entries(DL.ORIGENES).filter(([k])=>C.origenes[k].on).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('');so.value=C.origenes[cur]&&C.origenes[cur].on?cur:so.options[0]?so.options[0].value:'';
  if(document.activeElement!==$('#dl_cp'))$('#dl_cp').value=DL.edit?String((DL.byId(DL.edit)||{}).comPct):C.origenes[so.value]?String(C.origenes[so.value].com):'0';$('#dl_cp').disabled=!adm;
  $('#dl_x').disabled=!!DL.edit;so.disabled=!!DL.edit;$('#dl_gu').textContent=DL.edit?'Guardar cambios':'Cargar pedido';$('#dl_ca').classList.toggle('hide',!DL.edit);
  const p=DL.borr.prod;$('#dl_cl').textContent=p&&esPeso(p)?'Cantidad (kg)':'Cantidad';
  const B=DL.borr.items;$('#dl_it').innerHTML=B.map((i,k)=>{const pp=db.prods.find(x=>x.id===i.id);return `<tr><td>${esc(i.name)}</td><td class="n">${esc(pp?fq(pp,i.q):i.q)}</td><td class="n"><input data-pr="${k}" value="${esc(String(i.price).replace('.',','))}" style="width:90px;text-align:right" aria-label="Precio de ${esc(i.name)}"></td><td class="n">${fmt(DL.linea(i))}</td><td><button class="btn del" data-rm="${k}">Quitar</button></td></tr>`}).join('')||'<tr><td colspan="5" class="mu">Todavía no agregaste productos.</td></tr>';
  const br=DL.bruto(B),ds=Math.min(DL.r2(UT.num($('#dl_ds').value)||0),br),tot=DL.r2(br-ds),pct=UT.num($('#dl_cp').value)||0;$('#dl_tt').textContent='Total '+fmt(tot);$('#dl_ne').textContent=B.length?`Comisión ${fmt(DL.r2(tot*pct/100))} · Neto ${fmt(DL.r2(tot-DL.r2(tot*pct/100)))}`:'';
  const fl=D.orders.filter(o=>DL.fil==='todos'||(DL.fil==='activos'&&!['entregado','cancelado','rechazado'].includes(o.estado))||(DL.fil==='entregados'&&o.estado==='entregado')||(DL.fil==='cerrados'&&['cancelado','rechazado'].includes(o.estado))).slice().reverse();
  $$('#dl_fil button').forEach(b=>b.classList.toggle('on',b.dataset.f===DL.fil));
  $('#dl_l').innerHTML=fl.map(o=>`<tr data-o="${o.id}" style="cursor:pointer${DL.sel===o.id?';background:color-mix(in srgb,var(--ac) 10%,transparent)':''}"><td>${new Date(o.recibido).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(DL.nomOrigen(o.origen))}</td><td>${esc(o.ext)}</td><td style="white-space:normal">${esc(DL.resumenItems(o))}</td><td class="n">${fmt(o.total)}</td><td>${DL.tag(o)}${o.liq&&o.liq.estado==='liquidado'?' <span class="tag">Liquidado</span>':o.liq?' <span class="tag low">A liquidar</span>':''}</td><td>${DL.SIG[o.estado]&&can('delivery','editar')?`<button class="btn sec" data-av="${o.id}">${o.estado==='recibido'?'Confirmar':DL.SIG[o.estado]==='entregado'?'Entregar':'→ '+DL.ESTADOS[DL.SIG[o.estado]]}</button>`:''}</td></tr>`).join('')||'<tr><td colspan="7" class="mu">No hay pedidos en esta vista.</td></tr>';
  DL.drawDetalle();DL.drawResumen()};
DL.drawDetalle=()=>{const o=DL.sel&&DL.byId(DL.sel),box=$('#dl_dt');box.classList.toggle('hide',!o);if(!o||box.contains(document.activeElement)&&box.dataset.o==String(o.id)&&box.dataset.e===o.estado+(o.liq?o.liq.estado:''))return;
  box.dataset.o=o.id;box.dataset.e=o.estado+(o.liq?o.liq.estado:'');const adm=DL.adm(),ed=can('delivery','editar'),abierto=!['entregado','cancelado','rechazado'].includes(o.estado),imp=o.imp.length;
  box.innerHTML=`<div class="lh"><h3>${esc(DL.nomOrigen(o.origen))} · N.º ${esc(o.ext)} ${DL.tag(o)}</h3><button class="btn sec" id="dl_x2">Cerrar</button></div>
<p class="mu" style="margin:0 0 6px">${esc(DL.resumenItems(o))}${o.obs?'<br>Obs.: '+esc(o.obs):''}${o.cli?'<br>Cliente: '+esc(o.cli):''}</p>
<div class="kpis" style="margin:0 0 8px"><div class="card"><div class="mu">Venta bruta</div><div class="big">${fmt(o.bruto)}</div></div><div class="card"><div class="mu">Descuento</div><div class="big">${fmt(o.desc)}</div></div><div class="card"><div class="mu">Comisión ${o.comPct} %</div><div class="big">${fmt(o.comision)}</div></div><div class="card"><div class="mu">${o.cobro==='efectivo'?'A favor de la plataforma':'Neto a liquidar'}</div><div class="big">${fmt(DL.aLiquidar(o))}</div></div></div>
<div class="form" style="margin:0"><div><label>Cobro</label><div>${o.cobro==='efectivo'?'Efectivo en el local':'Lo cobró la plataforma'}</div></div>${o.liq?`<div><label>Liquidación</label><div>${o.liq.estado==='liquidado'?'Liquidado el '+o.liq.fecha.split('-').reverse().join('/')+' por '+fmt(o.liq.monto):'Pendiente'}</div></div>`:''}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0">${abierto&&ed?`<button class="btn sec" id="dl_mo">Modificar productos</button>`:''}<button class="btn sec" id="dl_pr">${imp?'Reimprimir comanda':'Imprimir comanda'}</button></div>
${abierto&&ed?`<div class="form" style="margin:0"><div style="grid-column:span 2"><label for="dl_mt">Motivo (obligatorio para cancelar o rechazar)</label><input id="dl_mt" maxlength="200"></div><div><label>&nbsp;</label><button class="btn del" id="dl_rz">${o.estado==='recibido'?'Rechazar':'Cancelar pedido'}</button></div></div>`:''}
${o.estado==='entregado'&&adm?`<div class="form" style="margin:8px 0 0"><div><label for="dl_lf">Fecha de liquidación</label><input id="dl_lf" type="date" value="${o.liq&&o.liq.fecha||ld(new Date())}"></div><div><label for="dl_lm">Monto liquidado</label><input id="dl_lm" inputmode="decimal" value="${o.liq&&o.liq.estado==='liquidado'?String(o.liq.monto).replace('.',','):''}"></div><div><label>&nbsp;</label><button class="btn" id="dl_li">Registrar liquidación</button></div>${o.liq&&o.liq.estado!=='liquidado'?`<div><label for="dl_pc">Cambiar comisión (%)</label><input id="dl_pc" inputmode="decimal" value="${o.comPct}" style="width:90px"> <button class="btn sec" id="dl_pcb">Aplicar</button></div>`:''}</div>`:''}
<h4 style="margin:10px 0 4px">Historial</h4><div class="wrap"><table><tbody>${o.hist.slice().reverse().map(h=>`<tr><td>${new Date(h.t).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(h.quien)}</td><td style="white-space:normal">${esc(h.a)}${h.motivo?' · motivo: '+esc(h.motivo):''}</td></tr>`).join('')}${o.imp.map(h=>`<tr><td>${new Date(h.t).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}</td><td>${esc(h.quien)}</td><td>Comanda impresa (${{auto:'automática',manual:'manual',reimpresion:'reimpresión'}[h.tipo]||h.tipo})</td></tr>`).join('')}</tbody></table></div>`};
DL.drawResumen=()=>{const d=+$('#dl_rp').value,h=UT.hoy(),R=DL.resumen(d?UT.add(h,1-d):'',h),f=(k,r)=>`<tr><td>${esc(k)}</td><td class="n">${r.n}</td><td class="n">${fmt(r.ventas)}</td><td class="n">${fmt(r.comision)}</td><td class="n">${fmt(r.neto)}</td><td class="n">${fmt(r.pendiente)}</td></tr>`;
  $('#dl_rs').innerHTML='<thead><tr><th>Plataforma</th><th class="n">Pedidos</th><th class="n">Ventas</th><th class="n">Comisión</th><th class="n">Neto</th><th class="n">Pendiente de liquidar</th></tr></thead><tbody>'+Object.entries(R.por).filter(([k,r])=>r.n||r.cancelados).map(([k,r])=>f(DL.nomOrigen(k),r)).join('')+f('Total',R.total)+'</tbody>';
  const pend=DL.resumen('','9999-12-31').total.pendiente;$('#dl_rn').textContent='Pendiente de liquidar en total (todos los períodos): '+fmt(pend)+'. Lo cobrado por la plataforma no entra a la caja de efectivo.'};
MODS.push(DL.draw);
DL.msg=r=>{if(r&&r.err)toast(r.err);return r&&!r.err};
DL.limpiar=()=>{DL.borr={items:[],prod:null};DL.edit=null;['dl_x','dl_h','dl_q','dl_ob','dl_cli'].forEach(i=>$('#'+i).value='');$('#dl_ds').value='0';$('#dl_c').value='1';$('#dl_co').value='plataforma';$('#dl_cp').value=''};
DL.sugerir=()=>{const q=norm($('#dl_q').value.trim()),g=$('#dl_sg'),m=q?db.prods.filter(p=>!esPadre(p)&&!esSerie(p)&&(norm(p.name).includes(q)||norm(p.code||'').includes(q))).slice(0,8):[];
  g.innerHTML=m.map(p=>`<div data-s="${p.id}"><b>${esc(p.name)}</b> <span class="mu">· ${esPeso(p)?fmt(p.price)+' por kg':fmt(p.price)}</span></div>`).join('');g.classList.toggle('hide',!m.length)};
DL.sumar=()=>{const p=DL.borr.prod||db.prods.find(x=>norm(x.name)===norm($('#dl_q').value.trim()));if(!p)return toast('Elegí un producto de la lista');const q=DL.cant(p,$('#dl_c').value);if(!q)return toast('Escribí la cantidad'+(esPeso(p)?' en kg':''));
  const B=DL.borr.items,v=B.find(i=>i.id===p.id);if(v)v.q+=q;else B.push({id:p.id,name:p.name,q,price:p.price,lots:[]});DL.borr.prod=null;$('#dl_q').value='';$('#dl_c').value='1';$('#dl_sg').classList.add('hide');draw();$('#dl_q').focus()};
$('#dl_q').oninput=()=>{DL.borr.prod=null;DL.sugerir();draw()};
$('#dl_sg').onmousedown=e=>{const r=e.target.closest('[data-s]');if(!r)return;e.preventDefault();DL.borr.prod=db.prods.find(p=>p.id==r.dataset.s);$('#dl_q').value=DL.borr.prod.name;$('#dl_sg').classList.add('hide');if(esPeso(DL.borr.prod))$('#dl_c').value='';draw();$('#dl_c').focus();$('#dl_c').select()};
$('#dl_ai').onclick=DL.sumar;$('#dl_c').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();DL.sumar()}};
$('#dl_q').onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();const f=$('#dl_sg').firstChild;if(!DL.borr.prod&&f&&!$('#dl_sg').classList.contains('hide')){DL.borr.prod=db.prods.find(p=>p.id==f.dataset.s);$('#dl_q').value=DL.borr.prod.name;$('#dl_sg').classList.add('hide');if(esPeso(DL.borr.prod))$('#dl_c').value=''}$('#dl_c').focus();$('#dl_c').select()};
$('#dl_it').onclick=e=>{const b=e.target.closest('[data-rm]');if(b){DL.borr.items.splice(+b.dataset.rm,1);draw()}};
$('#dl_it').addEventListener('change',e=>{const t=e.target;if(t.dataset.pr==null)return;const n=UT.num(t.value);if(n!=null&&n>=0)DL.borr.items[+t.dataset.pr].price=DL.r2(n);draw()});
['dl_ds','dl_cp'].forEach(i=>$('#'+i).oninput=draw);$('#dl_o').onchange=()=>{$('#dl_cp').value=String(DL.cfg().origenes[$('#dl_o').value].com);draw()};
DL.leerForm=()=>({origen:$('#dl_o').value,ext:$('#dl_x').value,hora:$('#dl_h').value,items:DL.borr.items,obs:$('#dl_ob').value,cli:$('#dl_cli').value,desc:UT.num($('#dl_ds').value)||0,comPct:UT.num($('#dl_cp').value),cobro:$('#dl_co').value});
$('#dl_gu').onclick=()=>{const d=DL.leerForm(),r=DL.edit?DL.modificar(DL.edit,d):DL.recibirExterno(d);if(r.duplicado)return toast('El pedido '+d.ext.trim()+' de '+DL.nomOrigen(d.origen)+' ya está cargado');if(!DL.msg(r))return;const o=r.o;DL.limpiar();DL.sel=o.id;toast(DL.edit===null&&o.hist.length===1?'Pedido cargado: tocá Confirmar para descontar el stock':'Pedido guardado');draw()};
$('#dl_ca').onclick=()=>{DL.limpiar();draw()};
$('#dl_fil').onclick=e=>{const b=e.target.closest('[data-f]');if(b){DL.fil=b.dataset.f;draw()}};
$('#dl_rp').onchange=draw;
$('#dl_l').onclick=e=>{const av=e.target.closest('[data-av]');if(av){e.stopPropagation();const k=+av.dataset.av,ahora=Date.now();if(DL.ultAv&&DL.ultAv.id===k&&ahora-DL.ultAv.t<700)return;DL.ultAv={id:k,t:ahora};if(DL.msg(DL.avanzar(+av.dataset.av))){DL.sel=+av.dataset.av;toast('Pedido '+DL.ESTADOS[DL.byId(+av.dataset.av).estado].toLowerCase());draw()}return}const tr=e.target.closest('tr[data-o]');if(tr){DL.sel=+tr.dataset.o;draw()}};
DL.modo=id=>{const o=DL.byId(id);DL.edit=o.id;DL.borr={items:o.items.map(i=>({...i,lots:[]})),prod:null};$('#dl_ob').value=o.obs;$('#dl_cli').value=o.cli;$('#dl_ds').value=String(o.desc);$('#dl_co').value=o.cobro;$('#dl_x').value=o.ext;$('#dl_o').value=o.origen;$('#dl_cp').value=String(o.comPct);draw();$('#dl_q').focus()};
$('#dl_dt').onclick=e=>{const o=DL.byId(DL.sel),b=e.target.closest('button');if(!b||!o)return;
  if(b.id==='dl_x2'){DL.sel=null;draw()}else if(b.id==='dl_mo')DL.modo(o.id);
  else if(b.id==='dl_pr'){const r=DL.imprimir(o.id,'manual');if(DL.msg(r))toast(r.tipo==='reimpresion'?'Comanda reimpresa':'Comanda enviada a la impresora');draw()}
  else if(b.id==='dl_rz'){const r=DL.anular(o.id,o.estado==='recibido'?'rechazado':'cancelado',$('#dl_mt').value);if(DL.msg(r)){toast('Pedido '+DL.ESTADOS[r.o.estado].toLowerCase());draw()}}
  else if(b.id==='dl_li'){if(DL.msg(DL.liquidar(o.id,$('#dl_lf').value,$('#dl_lm').value))){toast('Liquidación registrada');draw()}}
  else if(b.id==='dl_pcb'){if(DL.msg(DL.comision_(o.id,$('#dl_pc').value))){toast('Comisión actualizada');draw()}}};
// ---------- Configuración (Configuración > Mi negocio) ----------
{const n=$('#cfg_atajos');if(n){n.insertAdjacentHTML('beforebegin',`<div class="card" id="dl_cfg" data-kw="delivery pedidosya rappi mercado pago uber eats comision comanda plataformas pedidos"><h3>Pedidos de delivery</h3><p class="mu cfg-e">Si recibís pedidos de PedidosYa, Rappi u otras plataformas, activá esta pantalla y cargalos a mano. Las comisiones sirven para calcular cuánto te tienen que liquidar.</p>
<label class="opt"><input type="checkbox" id="dlc_on"> <span><b>Usar pedidos de delivery</b></span></label><label class="opt"><input type="checkbox" id="dlc_im"> <span><b>Imprimir la comanda al confirmar</b><br><span class="mu" style="font-size:12.5px">Sale sola una vez; después solo con el botón (como reimpresión).</span></span></label>
<div class="form" id="dlc_o">${Object.entries(DL.ORIGENES).map(([k,v])=>`<div><label><input type="checkbox" id="dlc_on_${k}"> ${esc(v)}${k==='uber'?' (no opera en Rosario)':''}</label><br><input id="dlc_c_${k}" inputmode="decimal" aria-label="Comisión de ${esc(v)} en %" placeholder="Comisión %" style="width:110px"></div>`).join('')}</div><button class="btn" id="dlc_gu" style="margin-top:8px">Guardar</button></div>`);
  DL.pintarCfg=()=>{if(!$('#dlc_on')||$('#dl_cfg').contains(document.activeElement))return;const C=DL.cfg();$('#dlc_on').checked=DL.activo();$('#dlc_im').checked=C.imprimirAuto;Object.keys(DL.ORIGENES).forEach(k=>{$('#dlc_on_'+k).checked=C.origenes[k].on;$('#dlc_c_'+k).value=String(C.origenes[k].com).replace('.',',')});$('#dlc_gu').disabled=!DL.adm()&&!can('configuracion','editar')};
  $('#dlc_gu').onclick=()=>{if(!DL.adm()&&!can('configuracion','editar'))return toast('Tu usuario no puede cambiar esta configuración');const c=DL.d().cfg;c.activo=$('#dlc_on').checked;c.imprimirAuto=$('#dlc_im').checked;
    for(const k of Object.keys(DL.ORIGENES)){const v=UT.num($('#dlc_c_'+k).value)||0;if(!(v>=0&&v<=100))return toast('La comisión de '+DL.nomOrigen(k)+' tiene que estar entre 0 y 100');c.origenes[k]={on:$('#dlc_on_'+k).checked,com:v}}
    save();navRefresh();draw();toast('Configuración de delivery guardada')};
  MODS.push(DL.pintarCfg)}}
