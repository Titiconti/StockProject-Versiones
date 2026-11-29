// ESC/POS: convierte un "documento" simple (lo arma la pantalla desde la venta) en los bytes para una impresora térmica.
// Es código puro (sin Electron ni red) para poder probarlo y guardar el .bin. Papel de 58 mm = 32 columnas / 384 puntos; 80 mm = 48 columnas / 576 puntos.
// Página de códigos: CP850 (acentos, ñ, ¡ ¿ º). Lo que no existe en CP850 se imprime sin tilde o como "?".
const ESC = 0x1b, GS = 0x1d, LF = 0x0a;
const COLS = { 32: 384, 48: 576 };               // columnas -> puntos de ancho imprimibles (203 dpi)
const MAX_ELEMENTOS = 400, MAX_TEXTO = 200, MAX_QR = 600, MAX_ALTO_IMG = 800, BANDA = 128;

const CP850 = { 'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b, 'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f,
  'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97, 'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, 'ø': 0x9b, '£': 0x9c, 'Ø': 0x9d, '×': 0x9e,
  'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7, '¿': 0xa8, '®': 0xa9, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae, '»': 0xaf,
  'Á': 0xb5, 'Â': 0xb6, 'À': 0xb7, '©': 0xb8, 'ã': 0xc6, 'Ã': 0xc7, '¤': 0xcf, 'Ê': 0xd2, 'Ë': 0xd3, 'È': 0xd4, 'Í': 0xd6, 'Î': 0xd7, 'Ï': 0xd8, 'Ó': 0xe0, 'Ô': 0xe2, 'Ò': 0xe3, 'õ': 0xe4, 'Õ': 0xe5, 'Ú': 0xe9, 'Û': 0xea, 'Ù': 0xeb, 'ý': 0xec, 'Ý': 0xed, '°': 0xf8, '·': 0xfa, '²': 0xfd };
const SUSTITUTOS = { '—': '-', '–': '-', '·': '-', '“': '"', '”': '"', '‘': "'", '’': "'", '…': '...', '€': 'EUR', ' ': ' ', ' ': ' ', '•': '*' };
function codificar(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c >= 0x20 && c < 0x7f) { out.push(c); continue; }
    if (CP850[ch] !== undefined) { out.push(CP850[ch]); continue; }
    if (SUSTITUTOS[ch] !== undefined) { for (const x of SUSTITUTOS[ch]) out.push(x.charCodeAt(0)); continue; }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    out.push(base.length === 1 && base.charCodeAt(0) >= 0x20 && base.charCodeAt(0) < 0x7f ? base.charCodeAt(0) : 0x3f);
  }
  return Buffer.from(out);
}

// Parte un texto en renglones de hasta `n` columnas, cortando en espacios cuando se puede.
function partir(s, n) {
  const out = [];
  for (const parrafo of String(s).split(/\r?\n/)) {
    let r = parrafo.replace(/\s+$/, '');
    if (!r) { out.push(''); continue; }
    while (r.length > n) {
      let i = r.lastIndexOf(' ', n);
      if (i <= 0) i = n;
      out.push(r.slice(0, i).replace(/\s+$/, '')); r = r.slice(i).replace(/^\s+/, '');
    }
    out.push(r);
  }
  return out;
}

// Imagen en blanco y negro (bits: 1 = negro) como "raster" GS v 0, en bandas para que la impresora no se quede sin memoria.
function raster(bits, w, h) {
  const wb = Math.ceil(w / 8), partes = [];
  for (let y0 = 0; y0 < h; y0 += BANDA) {
    const alto = Math.min(BANDA, h - y0), datos = Buffer.alloc(wb * alto);
    for (let y = 0; y < alto; y++) for (let x = 0; x < w; x++) if (bits[(y0 + y) * w + x]) datos[y * wb + (x >> 3)] |= 0x80 >> (x & 7);
    partes.push(Buffer.from([GS, 0x76, 0x30, 0, wb & 255, wb >> 8, alto & 255, alto >> 8]), datos);
  }
  return Buffer.concat(partes);
}

function matrizQr(texto) {
  const q = require('qrcode-generator')(0, 'M'); q.addData(String(texto)); q.make();
  const n = q.getModuleCount();
  return { n, oscuro: (r, c) => q.isDark(r, c) };
}
// QR como imagen: funciona en cualquier impresora que acepte imágenes. Módulo de 2 a 5 puntos, con 4 módulos de margen.
function qrImagen(texto, puntos) {
  const { n, oscuro } = matrizQr(texto), m = Math.max(2, Math.min(5, Math.floor((puntos * 0.75) / (n + 8)))), lado = (n + 8) * m, bits = new Uint8Array(lado * lado);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (oscuro(r, c)) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) bits[((r + 4) * m + y) * lado + (c + 4) * m + x] = 1;
  return raster(bits, lado, lado);
}
// QR con el comando propio de la impresora (GS ( k): más liviano, pero no todas lo tienen.
function qrNativo(texto, tam) {
  const d = Buffer.from(String(texto), 'latin1'), len = d.length + 3, k = (...b) => Buffer.from([GS, 0x28, 0x6b, ...b]);
  return Buffer.concat([k(4, 0, 0x31, 0x41, 0x32, 0), k(3, 0, 0x31, 0x43, tam), k(3, 0, 0x31, 0x45, 0x31), k(len & 255, len >> 8, 0x31, 0x50, 0x30), d, k(3, 0, 0x31, 0x51, 0x30)]);
}

// ---- Validación del documento (viene de la pantalla: nunca se confía) ----
const AL = { l: 0, c: 1, r: 2 };
function validarDoc(doc) {
  if (!Array.isArray(doc) || !doc.length || doc.length > MAX_ELEMENTOS) throw new Error('El ticket está vacío o es demasiado largo');
  const t = s => String(s == null ? '' : s).slice(0, MAX_TEXTO);
  return doc.map(e => {
    switch (e && e.k) {
      case 'txt': return { k: 'txt', s: t(e.s), al: AL[e.al] !== undefined ? e.al : 'l', b: !!e.b, big: !!e.big, sm: !!e.sm };
      case 'lr': return { k: 'lr', l: t(e.l), r: t(e.r), b: !!e.b, big: !!e.big };
      case 'hr': return { k: 'hr' };
      case 'box': return { k: 'box', s: t(e.s) };
      case 'logo': return { k: 'logo' };
      case 'qr': return { k: 'qr', d: String(e.d == null ? '' : e.d).slice(0, MAX_QR) };
      case 'feed': return { k: 'feed', n: Math.max(0, Math.min(10, e.n | 0)) };
      default: throw new Error('Elemento de ticket desconocido');
    }
  });
}

// opts: { cols: 32|48, logo: {w,h,bits}|null, qr: 'imagen'|'nativo', corte: bool }
function construir(docEntrada, opts = {}) {
  const cols = COLS[opts.cols] ? opts.cols : 48, puntos = COLS[cols], doc = validarDoc(docEntrada), o = [];
  const raw = (...b) => o.push(Buffer.from(b)), txt = s => o.push(codificar(s)), lf = () => raw(LF);
  const estilo = (al, b, big) => { raw(ESC, 0x61, AL[al]); raw(ESC, 0x45, b ? 1 : 0); raw(GS, 0x21, big ? 0x01 : 0); };
  raw(ESC, 0x40);            // inicializar
  raw(ESC, 0x74, 0x02);      // CP850
  for (const e of doc) {
    if (e.k === 'txt') { estilo(e.al, e.b, e.big); if (e.sm) raw(ESC, 0x4d, 1); for (const r of partir(e.s, e.sm ? (cols === 48 ? 64 : 42) : cols)) { txt(r); lf(); } if (e.sm) raw(ESC, 0x4d, 0); }   // sm = letra chica (fuente B: 64 o 42 columnas)
    else if (e.k === 'lr') {
      estilo('l', e.b, e.big);
      const l = partir(e.l, Math.max(1, cols - e.r.length - 1)); const ult = l.pop() || '';
      for (const r of l) { txt(r); lf(); }
      txt(ult + ' '.repeat(Math.max(1, cols - ult.length - e.r.length)) + e.r); lf();
    } else if (e.k === 'hr') { estilo('l', false, false); txt('-'.repeat(cols)); lf(); }
    else if (e.k === 'box') { estilo('c', true, false); txt('='.repeat(cols)); lf(); for (const r of partir(e.s, cols - 2)) { txt(r); lf(); } txt('='.repeat(cols)); lf(); }
    else if (e.k === 'logo') {
      const g = opts.logo;
      if (g && g.w > 0 && g.h > 0 && g.w <= puntos && g.h <= MAX_ALTO_IMG && g.bits && g.bits.length >= g.w * g.h) { estilo('c', false, false); o.push(raster(g.bits, g.w, g.h)); lf(); }
    } else if (e.k === 'qr' && e.d) { estilo('c', false, false); o.push(opts.qr === 'nativo' ? qrNativo(e.d, cols === 32 ? 4 : 6) : qrImagen(e.d, puntos)); lf(); }
    else if (e.k === 'feed') { raw(ESC, 0x64, e.n); }
  }
  estilo('l', false, false);
  raw(ESC, 0x64, 4);                                  // avanzar el papel hasta pasar la cuchilla
  if (opts.corte !== false) raw(GS, 0x56, 0x42, 0x03); // corte parcial
  return Buffer.concat(o);
}

// ---- Destino: solo red local ----
function ipPrivada(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip).trim());
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some(x => x > 255) || String(ip).trim().split('.').some(x => x.length > 1 && x[0] === '0')) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127;
}

module.exports = { CP850, construir, codificar, partir, raster, validarDoc, ipPrivada, COLS };
