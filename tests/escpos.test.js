// ESC/POS directo: bytes, acentos, ancho, logo, QR, destino solo en red local, errores sin perder la venta.
const assert = require('assert'), fs = require('fs'), { web } = require('./helpers.js');
const { construir, codificar, partir, ipPrivada } = require('../escpos'), { crear, PS_RAW } = require('../impresion-escpos'), { decodificar, vista } = require('./escpos-decodificar');
const hex = b => Buffer.from(b).toString('hex');

(async () => {
  // ---- bytes ----
  const b = construir([{ k: 'txt', s: 'Ñandú $ 1.234,50', al: 'c', b: true }, { k: 'hr' }, { k: 'lr', l: 'TOTAL', r: '$ 1.234,50', b: true, big: true }], { cols: 32 });
  assert.strictEqual(hex(b.subarray(0, 5)), '1b40' + '1b7402', 'inicia (ESC @) y elige CP850');
  assert.strictEqual(hex(b.subarray(b.length - 4)), '1d564203', 'termina con corte parcial');
  assert(b.includes(Buffer.from([0xa5, 0x61, 0x6e, 0x64, 0xa3, 0x20, 0x24])), 'Ñandú en CP850: Ñ=A5, ú=A3');
  assert.strictEqual(hex(codificar('áéíóúñÑ¡¿üº')), 'a082a1a2a3a4a5ada881a7', 'acentos');
  assert.strictEqual(codificar('a—b€').toString('latin1'), 'a-bEUR', 'sin equivalente: se reemplaza');
  assert.strictEqual(codificar('Ωx').toString('latin1'), '?x', 'desconocido: ?');
  const ev = decodificar(b), t = ev.filter(e => e.t === 'texto');
  assert.deepStrictEqual(t.map(e => [e.s, e.al, e.neg]).slice(0, 1), [['Ñandú $ 1.234,50', 1, 1]], 'centrado y en negrita');
  assert.strictEqual(t[1].s, '-'.repeat(32), '58 mm = 32 columnas'); assert.strictEqual(t[2].s.length, 32, 'TOTAL a la izquierda y monto a la derecha en 32 columnas'); assert.strictEqual(t[2].tam, 1, 'doble alto');
  assert.strictEqual(construir([{ k: 'hr' }], { cols: 48 }).includes(Buffer.from('-'.repeat(48))), true, '80 mm = 48 columnas');
  assert.deepStrictEqual(partir('uno dos tres cuatro', 8), ['uno dos', 'tres', 'cuatro']); assert(decodificar(construir([{ k: 'lr', l: 'Producto con un nombre larguísimo de prueba', r: '$ 10,00' }], { cols: 32 })).filter(e => e.t === 'texto').every(e => e.s.length <= 32), 'nombres largos se parten');
  assert.throws(() => construir([{ k: 'raro' }]), /desconocido/); assert.throws(() => construir([]), /vacío/); assert.throws(() => construir('x'), /vacío/);

  // ---- logo (raster GS v 0) ----
  const w = 16, h = 3, bits = new Uint8Array(w * h); bits[0] = 1; bits[15] = 1;
  const lg = construir([{ k: 'logo' }], { cols: 32, logo: { w, h, bits } }), i = lg.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0]));
  assert(i >= 0 && lg[i + 4] === 2 && lg[i + 6] === 3, 'cabecera: 2 bytes de ancho, 3 filas'); assert.strictEqual(lg[i + 8], 0x80); assert.strictEqual(lg[i + 9], 0x01, 'primer y último punto');
  assert(!construir([{ k: 'logo' }], { cols: 32, logo: { w: 400, h: 2, bits: new Uint8Array(800) } }).includes(Buffer.from([0x1d, 0x76])), 'logo más ancho que el papel: no se imprime');
  assert(!construir([{ k: 'logo' }], { cols: 32, logo: null }).includes(Buffer.from([0x1d, 0x76])), 'sin logo no hay imagen');
  const grande = construir([{ k: 'logo' }], { cols: 48, logo: { w: 8, h: 300, bits: new Uint8Array(2400) } }); assert.strictEqual(decodificar(grande).filter(e => e.t === 'imagen').length, 3, 'imagen alta en bandas de 128 filas');

  // ---- QR ----
  const url = 'https://www.afip.gob.ar/fe/qr/?p=eyJ2ZXIiOjF9';
  const qi = construir([{ k: 'qr', d: url }], { cols: 32 }), qn = construir([{ k: 'qr', d: url }], { cols: 48, qr: 'nativo' });
  const im = decodificar(qi).filter(e => e.t === 'imagen'), alto = im.reduce((a, e) => a + e.h, 0); assert(im.length && im.every(e => e.w <= 384) && im[0].w - alto < 8 && im[0].w >= alto, 'QR como imagen cuadrada dentro del ancho');
  const nat = decodificar(qn).filter(e => e.t === 'qr-nativo'); assert.deepStrictEqual(nat.map(e => e.fn), [65, 67, 69, 80, 81], 'QR nativo: modelo, tamaño, corrección, datos, imprimir');
  assert.strictEqual(Buffer.from(nat[3].datos.subarray(1)).toString(), url, 'el QR lleva la URL de ARCA');

  // ---- destino: solo red local ----
  for (const ok of ['192.168.0.50', '10.0.0.7', '172.16.5.5', '172.31.255.1', '127.0.0.1', '169.254.1.1']) assert(ipPrivada(ok), ok);
  for (const no of ['8.8.8.8', '172.32.0.1', '11.0.0.1', 'impresora.local', '192.168.0.256', '192.168.0', '', '0192.168.0.1', '192.168.0.1:9100', '1.2.3.4']) assert(!ipPrivada(no), no);
  const doc = [{ k: 'txt', s: 'Hola' }], llamadas = { red: [], run: [] };
  const mk = extra => crear({ listar: async () => ['POS-58', 'Microsoft Print to PDF'], conectar: async (ip, p, buf) => { llamadas.red.push([ip, p, buf.length]); }, tmp: require('os').tmpdir(),
    ejecutar: async (cmd, args) => { llamadas.run.push([cmd, args]); const bin = args[args.indexOf('-File', 6) + 1]; llamadas.bin = fs.readFileSync(bin); return { code: 0, stderr: '' }; }, ...extra });
  let r = await mk().enviar({ doc, cols: 32, destino: { tipo: 'red', ip: '8.8.8.8', puerto: 9100 } });
  assert(!r.ok && /red local/.test(r.err) && !llamadas.red.length, 'IP pública rechazada sin conectarse');
  r = await mk().enviar({ doc, cols: 32, destino: { tipo: 'red', ip: '192.168.0.50', puerto: '' } }); assert(r.ok && llamadas.red[0][0] === '192.168.0.50' && llamadas.red[0][1] === 9100, 'red: puerto 9100 por defecto');
  assert(!(await mk().enviar({ doc, cols: 32, destino: { tipo: 'red', ip: '192.168.0.50', puerto: 70000 } })).ok, 'puerto fuera de rango');
  assert(!(await mk().enviar({ doc, cols: 40, destino: { tipo: 'red', ip: '192.168.0.50' } })).ok, 'ancho de papel inválido');
  r = await mk({ conectar: async () => { throw new Error('La impresora rechazó la conexión (192.168.0.50:9100)'); } }).enviar({ doc, cols: 48, destino: { tipo: 'red', ip: '192.168.0.50' } });
  assert(!r.ok && /rechazó/.test(r.err), 'error de red: mensaje claro');
  r = await mk().enviar({ doc, cols: 32, destino: { tipo: 'windows', impresora: 'POS-58' } });
  assert(r.ok && llamadas.run[0][0] === 'powershell.exe' && llamadas.run[0][1].includes('POS-58') && llamadas.bin.length === r.bytes, 'Windows: powershell con el nombre exacto y el .bin con los bytes');
  assert(!llamadas.run[0][1].some(a => /;|&|\|/.test(a) && a !== 'Microsoft Print to PDF' && !/\.ps1$|\.bin$/.test(a)), 'sin metacaracteres en los argumentos');
  r = await mk().enviar({ doc, cols: 32, destino: { tipo: 'windows', impresora: 'x"; calc; "' } }); assert(!r.ok && /No encuentro la impresora/.test(r.err) && llamadas.run.length === 1, 'un nombre que no es una impresora instalada no se ejecuta');
  r = await mk({ ejecutar: async () => ({ code: 1, stderr: 'No se pudo abrir la impresora (error 5)' }) }).enviar({ doc, cols: 32, destino: { tipo: 'windows', impresora: 'POS-58' } }); assert(!r.ok && /No se pudo abrir/.test(r.err), 'impresora desconectada: error claro');
  r = await mk({ listar: async () => { throw new Error('x'); } }).enviar({ doc, cols: 32, destino: { tipo: 'windows', impresora: 'POS-58' } }); assert(!r.ok && /No se pudo imprimir/.test(r.err), 'falla al listar');
  assert(!(await mk().enviar({ doc, cols: 32, logo: 'http://x/logo.png', destino: { tipo: 'red', ip: '10.0.0.2' } })).ok, 'logo inválido');
  assert(!(await mk().enviar({ doc, cols: 32, logo: 'data:image/png;base64,' + 'A'.repeat(150001), destino: { tipo: 'red', ip: '10.0.0.2' } })).ok, 'logo demasiado grande');
  assert(!(await mk().enviar(null)).ok && !(await mk().enviar({ doc: [], cols: 32, destino: { tipo: 'red', ip: '10.0.0.2' } })).ok, 'pedido vacío');
  assert(/RAW/.test(PS_RAW) && /WritePrinter/.test(PS_RAW), 'script de envío RAW');

  const main = fs.readFileSync(require('path').join(__dirname, '..', 'main.js'), 'utf8');
  assert(/'escpos:imprimir'.*permite\('ventas', 'crear'\)/.test(main) && /'escpos:impresoras'.*permite\('ventas', 'crear'\)/.test(main), 'IPC con permiso de ventas');
  assert(/escpos\.js/.test(fs.readFileSync(require('path').join(__dirname, '..', 'package.json'), 'utf8')), 'empaquetado');

  // ---- firma: letra chica (ESC M 1), centrada, al final; 80 mm con la web, 58 mm solo el nombre ----
  const fm = [{ k: 'txt', s: 'x' }, { k: 'feed', n: 1 }, { k: 'txt', s: 'Sistema StockProject · stockprojectapp.vercel.app', al: 'c', sm: true }];
  const f80 = construir(fm, { cols: 48 }), f58 = construir([{ k: 'txt', s: 'Sistema StockProject', al: 'c', sm: true }], { cols: 32 });
  assert(f80.includes(Buffer.from([0x1b, 0x4d, 0x01])) && f80.includes(Buffer.from([0x1b, 0x4d, 0x00])), 'fuente B y vuelta a la normal');
  assert.strictEqual(decodificar(f80).filter(e => e.t === 'texto').pop().s, 'Sistema StockProject · stockprojectapp.vercel.app', 'una sola línea en 80 mm (64 columnas en fuente B)');
  assert(decodificar(construir([{ k: 'txt', s: 'Sistema StockProject · stockprojectapp.vercel.app', sm: true }], { cols: 32 })).filter(e => e.t === 'texto').length === 2, 'en 58 mm (42 columnas) la versión larga se partiría: por eso va la corta');
  assert(f58.includes(Buffer.from('Sistema StockProject')));
  // ---- pantalla: el ticket se convierte en documento y, si falla, se ofrece el driver ----
  const A = web(), ev2 = A.w.eval.bind(A.w), venta = { id: 77, date: new Date().toISOString(), items: [{ name: 'Queso', qty: 0.35, u: 'kg', price: 12000, tot: 4200 }, { name: 'Ñandú', qty: 2, price: 1500, tot: 3000 }], total: 7200, pay: 'Efectivo', rec: 10000 };
  let enviado = null, imprimioDriver = 0, pregunto = 0; A.w.print = () => imprimioDriver++; A.w.confirm = () => { pregunto++; return true; };
  A.w.sp = { escpos: { imprimir: async p => { enviado = p; return A.w.__resp || { ok: true }; }, impresoras: async () => ({ ok: true, lista: ['POS-58'] }) } };
  ev2("db.shop.w=72;db.shop.tk={modo:'escpos',ep:{tipo:'red',ip:'192.168.0.50'}};lastS=" + JSON.stringify(venta) + ';showPrev()');
  A.click('#pvp'); await new Promise(r => setTimeout(r, 200));
  assert(enviado && enviado.cols === 48 && enviado.destino.ip === '192.168.0.50' && !imprimioDriver, 'ESC/POS en vez del driver');
  let txt = vista(decodificar(construir(enviado.doc, { cols: 48 })), 48);
  assert(/COMPROBANTE DE PAGO/.test(txt) && /No válido como factura/.test(txt) && !/Documento/.test(txt) && /Operación N.º\s+000077/.test(txt) && /Queso\s+\$ 4.200,00\n\s+0,350 kg x \$ 12.000,00\/kg/.test(txt) && /Vuelto\s+\$ 2.800,00/.test(txt) && /Ñandú/.test(txt) && /TOTAL.*\[doble alto\]/.test(txt), 'contenido del ticket:\n' + txt);
  assert(enviado.doc[enviado.doc.length - 1].sm && enviado.doc[enviado.doc.length - 1].s === 'Sistema StockProject · stockprojectapp.vercel.app' && /Sistema StockProject/.test(txt), 'firma al final del ESC/POS de 80 mm');
  A.w.__resp = { ok: false, err: 'La impresora no responde' }; enviado = null; A.click('#pvp'); await new Promise(r => setTimeout(r, 200));
  A.click('#pvp'); await new Promise(r => setTimeout(r, 300)); assert(pregunto >= 1 && imprimioDriver >= 1, 'si falla, ofrece el driver y la venta sigue');
  // 58 mm, A4 y modo driver
  enviado = null; A.w.__resp = null; ev2("db.shop.w=48;showPrev()"); A.click('#pvp'); await new Promise(r => setTimeout(r, 150)); assert.strictEqual(enviado.cols, 32, '58 mm -> 32 columnas');
  enviado = null; imprimioDriver = 0; ev2("db.shop.w='a4';showPrev()"); A.click('#pvp'); await new Promise(r => setTimeout(r, 150)); assert(!enviado && imprimioDriver === 1, 'A4 siempre por el driver');
  enviado = null; imprimioDriver = 0; ev2("db.shop.w=72;db.shop.tk.modo='driver';showPrev()"); A.click('#pvp'); await new Promise(r => setTimeout(r, 150)); assert(!enviado && imprimioDriver === 1, 'por defecto: driver');
  // fiscal real: CAE y QR. Homologación: igual que un ticket no fiscal, sin CAE ni QR.
  const fe = { estado: 'ok', letra: 'B', ptoVta: 1, nro: 5, cae: '70000000000001', vto: '2026-12-01', fecha: '2026-11-28', receptor: { docTipo: 99, docNro: '0', condIva: 5 }, emisor: { razon: 'Yampi SRL', cuit: '20111111112', condIva: 'ri' }, qr: url };
  ev2("FA.qrC['70000000000001']='<svg viewBox=\"0 0 1 1\"></svg>';db.shop.tk.modo='escpos'");
  ev2("db.shop.w=72;lastS=" + JSON.stringify({ ...venta, fe: { ...fe, amb: 'produccion' } }) + ';showPrev()'); enviado = null; A.click('#pvp'); await new Promise(r => setTimeout(r, 150));
  txt = vista(decodificar(construir(enviado.doc, { cols: 48 })), 48); assert(/CAE: 70000000000001/.test(txt) && !/COMPROBANTE DE PAGO/.test(txt) && enviado.doc.some(e => e.k === 'qr' && e.d === url), 'fiscal real: CAE + QR');
  ev2("lastS=" + JSON.stringify({ ...venta, fe: { ...fe, amb: 'homologacion' } }) + ';showPrev()'); const pv = A.txt('#pvb'); enviado = null; A.click('#pvp'); await new Promise(r => setTimeout(r, 150));
  txt = vista(decodificar(construir(enviado.doc, { cols: 48 })), 48);
  for (const s of [pv, txt]) assert(/COMPROBANTE DE PAGO/.test(s) && /no válido como factura/i.test(s) && !/CAE|PRUEBA|HOMOLOG|ARCA|SIN VALIDEZ/i.test(s), 'homologación: ticket común, sin CAE ni menciones: ' + s);
  assert(!enviado.doc.some(e => e.k === 'qr'), 'homologación: sin QR');

  // ---- configuración ----
  assert(A.$('#tk_modo') && A.$('#tk_prueba') && A.$('#tk_ip'), 'opciones en Configuración');
  A.set('#tk_modo', 'escpos'); A.set('#tk_tipo', 'red'); A.set('#tk_ip', '192.168.1.9'); assert.strictEqual(A.db().shop.tk.ep.ip, '192.168.1.9'); assert(!A.$('#tk_ep').classList.contains('hide') && A.$('#tk_wi').classList.contains('hide'));
  enviado = null; A.click('#tk_prueba'); await new Promise(r => setTimeout(r, 200)); assert(enviado && /listo/i.test(A.txt('#tk_epmsg')), 'Imprimir prueba');
  A.w.__resp = { ok: false, err: 'No se llega a la impresora (192.168.1.9)' }; A.click('#tk_prueba'); await new Promise(r => setTimeout(r, 200)); assert(/No se llega/.test(A.txt('#tk_epmsg')), 'error de la prueba a la vista');
  assert.deepStrictEqual(A.errs, []);
  console.log('escpos: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
