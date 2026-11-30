// ===== Ticket de venta: diseño, logo en blanco y negro y configuración por comercio =====
// Todo se guarda en db.shop.tk (junto a nombre, dirección y teléfono). El ancho del papel sigue siendo db.shop.w
// (48 = papel de 58 mm, 72 = papel de 80 mm, 'a4'). Los datos fiscales de ARCA (CAE + QR) los sigue dibujando FA.bloque.
const TK={MAX_LOGO:150000,MAX_ARCHIVO:4e6,MAX_SRC:120000,TAM:{c:.35,m:.6,g:1},tim:null};
const TK_B64=/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/;
TK.ep=e=>{e=e||{};return{tipo:e.tipo==='red'?'red':'windows',impresora:String(e.impresora||'').slice(0,200),ip:String(e.ip||'').slice(0,15),puerto:String(e.puerto||'').slice(0,5),qr:e.qr==='nativo'?'nativo':'imagen'}};
TK.cfg=()=>{const t=(db.shop&&db.shop.tk)||{};return{head:String(t.head||'').slice(0,240),foot:String(t.foot||'').slice(0,240),
  cuit:String(t.cuit||'').slice(0,20),iva:String(t.iva||'').slice(0,40),inicio:String(t.inicio||'').slice(0,10),
  modo:t.modo==='escpos'?'escpos':'driver',ep:TK.ep(t.ep),
  logo:{on:!!(t.logo&&t.logo.on),size:TK.TAM[t.logo&&t.logo.size]?t.logo.size:'m',data:t.logo&&TK_B64.test(t.logo.data||'')&&t.logo.data.length<=TK.MAX_LOGO?t.logo.data:'',src:t.logo&&TK_B64.test(t.logo.src||'')?t.logo.src:''}}};
TK.set=p=>{db.shop=db.shop||{};const a=TK.cfg();db.shop.tk={...a,...p,logo:{...a.logo,...(p.logo||{})},ep:{...a.ep,...(p.ep||{})}}};
// Datos del comercio: lo que escribió el dueño y, si falta, lo que ya tiene cargado ARCA.
TK.datos=()=>{const c=TK.cfg(),a=(typeof FA!=='undefined'&&FA.e&&FA.e.cfg)||{};
  return{cuit:c.cuit||a.cuit||'',iva:c.iva||(a.condIva?(a.condIva==='ri'?'IVA Responsable Inscripto':'Responsable Monotributo'):''),inicio:c.inicio||a.inicio||''}};

// Fiscal = factura real con CAE. Lo emitido en homologación (prueba de ARCA) se imprime igual que un ticket no fiscal, sin CAE ni QR.
TK.fiscal=s=>!!(s&&s.fe&&s.fe.cae&&s.fe.amb!=='homologacion');
const tkLineas=t=>esc(String(t||'')).split(/\r?\n/).slice(0,4).map(x=>x.trim()).filter(Boolean).join('<br>');
TK.cant=i=>UT.esKg(i)?UT.cantTxt(i):i.u&&i.u!=='u'?i.qty.toLocaleString('es-AR',{maximumFractionDigits:3})+' '+i.u:Number.isInteger(i.qty)?String(i.qty):i.qty.toLocaleString('es-AR',{maximumFractionDigits:3});
TK.lineaTot=i=>i.tot!=null?i.tot:i.qty*i.price;
TK.ahorro=s=>Math.round(s.items.reduce((a,i)=>a+(UT.esKg(i)||!(i.lp>i.price)?0:i.lp*i.qty-TK.lineaTot(i)),0)*100)/100;
TK.logoHtml=()=>{const l=TK.cfg().logo;return l.on&&l.data?`<div style="text-align:center;margin-bottom:4px"><img alt="" src="${l.data}" style="width:${TK.TAM[l.size]*100}%;image-rendering:pixelated;display:inline-block"></div>`:''};
TK.leyenda=s=>TK.fiscal(s)?'':'Comprobante no válido como factura';
// Una línea por producto (nombre a la izquierda, importe a la derecha); la cantidad y el precio unitario van en una segunda línea chica solo si la cantidad no es 1 o es por peso.
// Firma del sistema: siempre activa, al final y chica. En 58 mm no entra la dirección web en una línea, así que va solo el nombre.
TK.FIRMA='Sistema StockProject · stockprojectapp.vercel.app';TK.FIRMA_CORTA='Sistema StockProject';
TK.firmaHtml=w=>`<div class="fm" style="text-align:center;font-size:9px;margin-top:10px;white-space:nowrap">${w===72?TK.FIRMA:TK.FIRMA_CORTA}</div>`;
TK.item=i=>{const kg=UT.esKg(i),ser=i.series?` (N.º ${esc(i.series.join(', '))})`:'',
  det=kg||i.qty!==1?`<div style="font-size:11px;padding-left:12px;white-space:nowrap">${TK.cant(i)} x ${fmt(i.price)}${kg?'/kg':''}</div>`:'';
  return `<div class="r"><span>${esc(i.name)}${ser}</span><span style="white-space:nowrap">${fmt(TK.lineaTot(i))}</span></div>${det}`};
const tkFila=(l,r)=>`<div class="r"><span>${l}</span><span style="white-space:nowrap">${r}</span></div>`;
const tkTitulo=(a,b)=>`<div style="text-align:center"><b style="font-size:13px">${a}</b>${b?'<br>'+b:''}</div>`;
// Ticket angosto (papel térmico). Bloques: comercio / comprobante / fecha y cliente / detalle / totales / pago / pie. `s` = venta, `sh` = db.shop, `d` = fecha.
TK.html=(s,sh,d)=>{const c=TK.cfg(),fis=TK.fiscal(s),f=fis?s.fe:null,e=f&&f.emisor||{},dt=TK.datos(),ah=TK.ahorro(s),sub=Math.round((s.total+ah)*100)/100,fa=typeof FA!=='undefined';
  const comercio=fis?[e.razon&&esc(e.razon),(e.domicilio||sh.a)&&esc(e.domicilio||sh.a),e.cuit&&'CUIT: '+esc(e.cuit),(e.condIva==='ri'?'IVA Responsable Inscripto':'Responsable Monotributo'),e.inicio&&'Inicio de actividades: '+esc(e.inicio)]
    :[sh.a&&esc(sh.a),sh.t&&'Tel: '+esc(sh.t),dt.cuit&&'CUIT: '+esc(dt.cuit),dt.iva&&esc(dt.iva),dt.inicio&&'Inicio de actividades: '+esc(dt.inicio)];
  const nf=fis&&fa?FA.nombre(f).replace(/^Factura\s+/,'').split(' '):[];
  const rc=f&&f.receptor||{},dc={80:'CUIT',86:'CUIL',96:'DNI'}[rc.docTipo],cli=fis?(dc?dc+' '+esc(rc.docNro):'Consumidor final'):(s.cname?esc(s.cname):'');
  const vuelto=s.pay==='Efectivo'&&s.rec>0?tkFila('Recibido',fmt(s.rec))+tkFila('Vuelto',fmt(Math.max(0,Math.round((s.rec-s.total)*100)/100))):'';
  const fecha=d.toLocaleString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(',','');
  // Sin nombre propio del comercio no se pone el nuestro arriba: StockProject solo va en la firma chica del final.
  const nomTk=String(sh.n||'').trim(),cab=[nomTk&&nomTk!=='StockProject'?`<b style="font-size:15px">${esc(nomTk)}</b>`:'',...comercio,c.head?tkLineas(c.head):''].filter(Boolean);
  return `${TK.logoHtml()}${cab.length?`<div style="text-align:center">${cab.join('<br>')}</div><hr>`:''}`
  +(s.nc?(fis?tkTitulo('NOTA DE CRÉDITO '+esc(f.letra||''),'N.º '+esc(fa?FA.num(f):'')+(s.orig&&fa?'<br>Comprobante asociado:<br>'+esc(FA.nombre(s.orig)):'')):tkTitulo('COMPROBANTE DE DEVOLUCIÓN','No válido como factura<br>Operación N.º '+String(s.id).padStart(6,'0'))):fis?tkTitulo('FACTURA '+esc(nf[0]||''),'N.º '+esc(nf[1]||'')):tkTitulo('COMPROBANTE DE PAGO','No válido como factura<br>Operación N.º '+String(s.id).padStart(6,'0')))+'<hr>'
  +tkFila('Fecha',fecha)+(cli?tkFila('Cliente',cli):'')+(fis&&dc&&fa?'<div style="font-size:11px">'+esc(FA.COND[rc.condIva]||'')+'</div>':'')+'<hr>'
  +s.items.map(TK.item).join('')+'<hr>'
  +(ah>0?tkFila('Subtotal',fmt(sub))+tkFila('Descuento'+(s.disc?' '+s.disc+' %':''),'-'+fmt(ah)):'')
  +(f&&f.iva>0?tkFila('Neto gravado',fmt(f.neto))+tkFila('IVA',fmt(f.iva)):'')
  +`<div class="r tt" style="font-size:18px;font-weight:700;margin:4px 0"><span>TOTAL</span><span>${fmt(s.total)}</span></div><hr>`
  +(s.nc?tkFila('Devolución','En efectivo'):tkFila('Pago',esc(s.pay))+vuelto)+(!ah&&s.disc?tkFila('Descuento',s.disc+' %'):'')
  +(fa?FA.transpBloque(s):'')
  +(fis&&fa?FA.pie(s):'')+'<hr>'
  +`<div style="text-align:center">${c.foot?tkLineas(c.foot):'¡Gracias por su compra!'}</div>`+TK.firmaHtml(sh.w)};// ---- Logo: gris -> blanco y negro de alto contraste (umbral o puntos) ----
// Promedia los píxeles al ancho pedido (sobre fondo blanco) y devuelve niveles de gris.
TK.escalarGris=(rgba,w,h,tw)=>{const th=Math.max(1,Math.round(h*tw/w)),g=new Uint8Array(tw*th),fx=w/tw,fy=h/th;
  for(let y=0;y<th;y++)for(let x=0;x<tw;x++){let sum=0,k=0;const y0=Math.floor(y*fy),y1=Math.max(y0+1,Math.floor((y+1)*fy)),x0=Math.floor(x*fx),x1=Math.max(x0+1,Math.floor((x+1)*fx));
    for(let yy=y0;yy<y1&&yy<h;yy++)for(let xx=x0;xx<x1&&xx<w;xx++){const p=(yy*w+xx)*4,a=rgba[p+3]/255;sum+=(.299*rgba[p]+.587*rgba[p+1]+.114*rgba[p+2])*a+255*(1-a);k++}
    g[y*tw+x]=k?Math.round(sum/k):255}return{g,w:tw,h:th}};
// modo 'umbral' (logos de línea/texto) o 'puntos' (Floyd-Steinberg, para fotos). Devuelve 0 = negro, 255 = blanco.
TK.binarizar=(g,w,h,modo)=>{const o=new Uint8Array(g.length);if(modo!=='puntos'){for(let i=0;i<g.length;i++)o[i]=g[i]<140?0:255;return o}
  const f=Float32Array.from(g);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,v=f[i]<128?0:255,e=f[i]-v;o[i]=v;
    if(x+1<w)f[i+1]+=e*7/16;if(y+1<h){if(x>0)f[i+w-1]+=e*3/16;f[i+w]+=e*5/16;if(x+1<w)f[i+w+1]+=e/16}}return o};
// Muchos grises intermedios = foto (puntos); pocos = logo de línea o texto (umbral).
TK.esFoto=g=>{let m=0;for(let i=0;i<g.length;i++)if(g[i]>50&&g[i]<205)m++;return m/g.length>.12};
TK.anchoPx=()=>{const w=db.shop&&db.shop.w;return w==='a4'?576:Math.round((w||72)*8)};   // 203 dpi ≈ 8 puntos por mm
TK.validarLogo=url=>typeof url==='string'&&TK_B64.test(url)&&url.length<=TK.MAX_LOGO;
const tkImg=url=>new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>no(new Error('No se pudo leer la imagen'));im.src=url});
const tkCanvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
// Reduce hasta que el PNG entre en el límite de tamaño (nunca se guarda algo más grande).
TK.generar=async()=>{const c=TK.cfg();if(!c.logo.src)return;const im=await tkImg(c.logo.src);let ancho=Math.max(32,Math.round(TK.anchoPx()*TK.TAM[c.logo.size]));
  for(let n=0;n<8;n++){const cv=tkCanvas(im.width,im.height),cx=cv.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,cv.width,cv.height);cx.drawImage(im,0,0);
    const id=cx.getImageData(0,0,cv.width,cv.height),r=TK.escalarGris(id.data,cv.width,cv.height,ancho),b=TK.binarizar(r.g,r.w,r.h,TK.esFoto(r.g)?'puntos':'umbral');
    const out=tkCanvas(r.w,r.h),ox=out.getContext('2d'),oi=ox.createImageData(r.w,r.h);for(let i=0;i<b.length;i++){oi.data[i*4]=oi.data[i*4+1]=oi.data[i*4+2]=b[i];oi.data[i*4+3]=255}
    ox.putImageData(oi,0,0);const url=out.toDataURL('image/png');if(TK.validarLogo(url)){TK.set({logo:{data:url}});save();return true}ancho=Math.round(ancho*.75)}
  throw new Error('El logo es demasiado complejo: probá con una imagen más simple')};
// Carga el archivo, lo achica a 576 px máx. en grises (esa es la "fuente" que se reusa al cambiar papel o tamaño) y arma el logo.
TK.cargar=async f=>{if(!f||!/^image\/(png|jpeg|gif|webp|bmp)$/.test(f.type))throw new Error('Elegí una imagen (PNG o JPG)');if(f.size>TK.MAX_ARCHIVO)throw new Error('La imagen pesa más de 4 MB: elegí una más liviana');
  const url=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(new Error('No se pudo leer el archivo'));r.readAsDataURL(f)});const im=await tkImg(url);
  let w=Math.min(576,im.width);for(let n=0;n<6;n++){const h=Math.max(1,Math.round(im.height*w/im.width)),cv=tkCanvas(w,h),cx=cv.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.drawImage(im,0,0,w,h);
    const s=cv.toDataURL('image/jpeg',.8);if(s.length<=TK.MAX_SRC){TK.set({logo:{src:s,on:true}});await TK.generar();return true}w=Math.round(w*.7)}
  throw new Error('La imagen es demasiado grande para guardarla')};
// ---- ESC/POS directo: el ticket de pantalla (HTML) se convierte en un documento simple y el programa principal arma los bytes ----
TK.htmlADoc=raiz=>{const doc=[];let buf='',cen=false,neg=true,hay=false,ind='';
  const flush=()=>{const sg=buf.replace(/[\s\u00a0]+/g,' ').trim(),s=ind+sg;if(sg)doc.push({k:'txt',s,al:cen?'c':'l',b:hay&&neg});buf='';neg=true;hay=false};
  const sp2=n=>n.textContent.replace(/[\s\u00a0]+/g,' ').trim();
  const walk=(n,enB)=>{for(const x of n.childNodes){
    if(x.nodeType===3){if(x.textContent.trim()){if(enB)hay=true;else neg=false}buf+=x.textContent;continue}
    if(x.nodeType!==1)continue;const g=x.tagName.toUpperCase(),st=x.getAttribute('style')||'';
    if(g==='BR'){flush();continue}if(g==='HR'){flush();doc.push({k:'hr'});continue}
    if(g==='IMG'){flush();doc.push({k:'logo'});continue}if(g==='SVG')continue;
    if(g==='DIV'&&x.classList.contains('r')){flush();const h=[...x.children],big=x.classList.contains('tt');doc.push({k:'lr',l:sp2(h[0]),r:sp2(h[1]||h[0]),b:big,big});continue}
    if(x.classList.contains('fm')){flush();doc.push({k:'feed',n:1},{k:'txt',s:sp2(x),al:'c',sm:true});continue}
    if(x.querySelector('svg')){flush();doc.push({k:'qr'});continue}
    if(g==='DIV'){flush();const ant=cen,ai=ind;cen=cen||/center/.test(st);if(/padding-left/.test(st))ind='  ';walk(x,enB);flush();cen=ant;ind=ai;continue}
    walk(x,enB||g==='B')}};
  walk(raiz,false);flush();return doc};
TK.escpos=async s=>{const c=TK.cfg(),e=c.ep,w=db.shop.w;if(!window.sp||!sp.escpos)return{ok:false,err:'Esta función solo está en el programa de escritorio'};
  if(w==='a4')return{ok:false,err:'ESC/POS es para papel de 58 u 80 mm'};
  const el=document.createElement('div');el.innerHTML=TK.html(s,db.shop,new Date(s.date));
  const doc=TK.htmlADoc(el).map(x=>x.k==='qr'?{k:'qr',d:TK.fiscal(s)?s.fe.qr:''}:x);
  try{return await sp.escpos.imprimir({doc,cols:w==48?32:48,logo:c.logo.on?c.logo.data:'',qr:e.qr,destino:{tipo:e.tipo,impresora:e.impresora,ip:e.ip,puerto:e.puerto}})}catch(x){return{ok:false,err:'No se pudo imprimir'}}};
// Imprime por ESC/POS si está elegido; si falla ofrece el driver de Windows (la venta ya está guardada: no se pierde nada).
TK.imprimir=async(s,porDriver)=>{const r=await TK.escpos(s);if(r.ok)return;let usar=false;try{usar=confirm('No se pudo imprimir directo (ESC/POS): '+(r.err||'error')+'\n\n¿Querés imprimirlo por el driver de Windows?')}catch(x){}if(usar)porDriver()};
TK.usaEscpos=h=>!!(window.sp&&sp.escpos&&TK.cfg().modo==='escpos'&&db.shop.w!=='a4'&&lastS&&h===lastH);
// ---- Pantalla de configuración (Configuración > Mi negocio) ----
TK.MUESTRA=()=>({id:128,date:new Date().toISOString(),pay:'Efectivo',rec:15000,total:11400,items:[{name:'Yerba mate 1 kg',qty:1,price:4200,lp:4200},{name:'Queso cremoso',qty:.35,u:'kg',price:12000,tot:4200},{name:'Alfajor triple',qty:2,price:1500,lp:1700,tot:3000}]});
TK.preview=()=>{const p=document.getElementById('tk_prev');if(!p||!db.shop)return;const w=db.shop.w;p.style.width=w==='a4'?'':((w||72)+8)+'mm';p.innerHTML=TK.html(TK.MUESTRA(),db.shop,new Date())};
TK.pintar=forzar=>{const k=document.getElementById('cfg_ticket');if(!k||!db.shop||(forzar!==true&&k.contains(document.activeElement)))return;const c=TK.cfg(),v=(i,x)=>{document.getElementById(i).value=x};
  v('tk_w',String(db.shop.w||72));v('tk_cuit',c.cuit);v('tk_iva',c.iva);v('tk_ini',c.inicio);v('tk_head',c.head);v('tk_foot',c.foot);v('tk_sz',c.logo.size);
  document.getElementById('tk_on').checked=c.logo.on;document.getElementById('tk_quitar').classList.toggle('hide',!c.logo.src);
  v('tk_modo',c.modo);v('tk_tipo',c.ep.tipo);v('tk_ip',c.ep.ip);v('tk_pto',c.ep.puerto);v('tk_qr',c.ep.qr);TK.opcionImp(c.ep.impresora);v('tk_imp',c.ep.impresora);
  const e=document.getElementById('tk_ep');e.classList.toggle('hide',c.modo!=='escpos'||!(window.sp&&sp.escpos));document.getElementById('tk_wi').classList.toggle('hide',c.ep.tipo!=='windows');document.getElementById('tk_red').classList.toggle('hide',c.ep.tipo!=='red');TK.preview()};
TK.opcionImp=n=>{const s=document.getElementById('tk_imp');if(n&&![...s.options].some(o=>o.value===n))s.add(new Option(n,n))};
TK.buscar=async()=>{const m=document.getElementById('tk_epmsg');if(!window.sp||!sp.escpos)return;const r=await sp.escpos.impresoras(),s=document.getElementById('tk_imp'),a=s.value;
  if(!r.ok){m.textContent=r.err;return}s.innerHTML='';s.add(new Option('(elegí una)',''));r.lista.forEach(n=>s.add(new Option(n,n)));TK.opcionImp(a);s.value=a;m.textContent=r.lista.length?'Encontré '+r.lista.length+' impresora(s) instalada(s) en Windows.':'Windows no tiene impresoras instaladas.'};
TK.prueba=async()=>{const m=document.getElementById('tk_epmsg');TK.guardar();m.textContent='Enviando prueba…';const r=await TK.escpos(TK.MUESTRA());m.textContent=r.ok?'Listo: se envió la prueba. Si no salió nada, revisá que la impresora esté encendida, con papel y que sea ESC/POS.':'No se pudo imprimir la prueba: '+(r.err||'error')+'. Mientras tanto podés elegir "Por el driver de Windows".'};
TK.guardar=()=>{const g=i=>document.getElementById(i).value.trim();TK.set({modo:g('tk_modo')==='escpos'?'escpos':'driver',ep:{tipo:g('tk_tipo'),impresora:g('tk_imp'),ip:g('tk_ip'),puerto:g('tk_pto'),qr:g('tk_qr')},cuit:g('tk_cuit'),iva:g('tk_iva'),inicio:g('tk_ini'),head:g('tk_head'),foot:g('tk_foot'),logo:{on:document.getElementById('tk_on').checked,size:g('tk_sz')}});
  const w=g('tk_w');db.shop.w=w==='a4'?'a4':+w;clearTimeout(TK.tim);TK.tim=setTimeout(save,300);TK.preview()};
TK.init=()=>{const base=document.getElementById('cfg_datos');if(!base||document.getElementById('cfg_ticket'))return;
  base.insertAdjacentHTML('afterend',`<div class="card" id="cfg_ticket" data-kw="ticket logo comprobante papel impresora 58 80 encabezado pie cuit"><h3>Ticket de venta</h3><p class="mu cfg-e">Elegí cómo sale impreso el comprobante. La vista previa se actualiza sola.</p>
<div class="form" style="margin:0"><div><label for="tk_w">Ancho del papel</label><select id="tk_w"><option value="48">Papel de 58 mm</option><option value="72">Papel de 80 mm</option><option value="a4">Hoja A4</option></select></div>

<div><label for="tk_cuit">CUIT</label><input id="tk_cuit" maxlength="20" placeholder="Si usás ARCA se toma de ahí"></div><div><label for="tk_iva">Condición frente al IVA</label><input id="tk_iva" maxlength="40" placeholder="Ej: Responsable Monotributo"></div>
<div><label for="tk_ini">Inicio de actividades</label><input id="tk_ini" maxlength="10" placeholder="dd/mm/aaaa"></div>
<div><label for="tk_head">Encabezado (opcional)</label><textarea id="tk_head" rows="2" maxlength="240"></textarea></div><div><label for="tk_foot">Pie (opcional)</label><textarea id="tk_foot" rows="2" maxlength="240"></textarea></div>
<div class="tk-logo"><div class="tk-logo-f"><label class="tk-on"><input type="checkbox" id="tk_on"> Mostrar logo</label><input type="file" id="tk_file" accept="image/*" hidden><button class="btn sec" id="tk_elegir" type="button">Elegir logo</button><button class="btn sec hide" id="tk_quitar" type="button">Quitar logo</button><span class="tk-sz"><label for="tk_sz">Tamaño del logo</label><select id="tk_sz"><option value="c">Chico</option><option value="m">Mediano</option><option value="g">Grande</option></select></span></div><div class="mu" id="tk_msg">Se convierte a blanco y negro. Algunas impresoras térmicas no imprimen imágenes: si es tu caso, destildá el logo.</div></div></div>
<div style="margin-top:10px"><label for="tk_modo">Impresión</label><select id="tk_modo"><option value="driver">Por el driver de Windows (actual)</option><option value="escpos">ESC/POS directo (térmicas)</option></select>
<div id="tk_ep" class="hide" style="margin-top:8px"><p class="mu">Manda el ticket directo a la impresora térmica, sin pasar por el driver gráfico. Si falla, el programa te ofrece imprimirlo por el driver y la venta no se pierde.</p>
<div class="form" style="margin:0"><div><label for="tk_tipo">Conexión</label><select id="tk_tipo"><option value="windows">Impresora instalada en Windows</option><option value="red">Impresora de red (IP)</option></select></div>
<div id="tk_wi"><label for="tk_imp">Impresora</label><select id="tk_imp"><option value="">(elegí una)</option></select> <button class="btn sec" id="tk_buscar" type="button">Buscar</button></div>
<div id="tk_red" class="hide"><label for="tk_ip">IP de la impresora</label><input id="tk_ip" maxlength="15" placeholder="192.168.0.50"> <label for="tk_pto">Puerto</label><input id="tk_pto" maxlength="5" placeholder="9100" style="width:80px"><div class="mu">Solo IP de tu red local.</div></div>
<div><label for="tk_qr">QR de la factura</label><select id="tk_qr"><option value="imagen">Como imagen (recomendado)</option><option value="nativo">Comando propio de la impresora</option></select></div>
<div><button class="btn" id="tk_prueba" type="button">Imprimir prueba</button><div class="mu" id="tk_epmsg" role="status"></div></div></div></div></div>
<div style="margin-top:10px"><b>Vista previa</b><div id="tk_prev" style="margin:6px auto 0;background:#fff;color:#000;font:12px/1.35 monospace;padding:4mm;box-shadow:0 2px 10px rgba(0,0,0,.25);max-width:100%;overflow:hidden"></div></div></div>`);
  const k=document.getElementById('cfg_ticket');k.addEventListener('input',TK.guardar);k.addEventListener('change',async e=>{TK.guardar();if(/^tk_(modo|tipo)$/.test(e.target.id))TK.pintar(true);if(e.target.id==='tk_w'||e.target.id==='tk_sz'){try{await TK.generar();TK.preview()}catch(x){toast(x.message)}}});
  document.getElementById('tk_elegir').onclick=()=>document.getElementById('tk_file').click();
  document.getElementById('tk_file').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{await TK.cargar(f);toast('Logo cargado');TK.pintar()}catch(x){toast(x.message)}});
  document.getElementById('tk_buscar').onclick=TK.buscar;document.getElementById('tk_prueba').onclick=TK.prueba;if(window.sp&&sp.escpos)TK.buscar();
  document.getElementById('tk_quitar').onclick=()=>{TK.set({logo:{on:false,data:'',src:''}});save();TK.pintar()};MODS.push(TK.pintar);TK.pintar()};
TK.init();
