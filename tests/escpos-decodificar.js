// Decodificador de prueba para ESC/POS: convierte los bytes en eventos y en una vista de texto (con la imagen en ASCII).
// Sirve para verificar tickets sin impresora. Uso: node tests/escpos-decodificar.js archivo.bin
const { CP850 } = require('../escpos');
const INV = Object.fromEntries(Object.entries(CP850).map(([c, b]) => [b, c]));
function decodificar(buf) {
  const ev = []; let i = 0, al = 0, neg = 0, tam = 0, fuente = 0, linea = [];
  const vaciar = () => { if (linea.length) { ev.push({ t: 'texto', s: linea.map(b => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : INV[b] || '?')).join(''), al, neg, tam, fuente }); linea = []; } };
  while (i < buf.length) {
    const b = buf[i];
    if (b === 0x1b) {
      const c = buf[i + 1];
      if (c === 0x40) { ev.push({ t: 'init' }); i += 2; } else if (c === 0x74) { ev.push({ t: 'cp', n: buf[i + 2] }); i += 3; }
      else if (c === 0x61) { vaciar(); al = buf[i + 2]; i += 3; } else if (c === 0x45) { vaciar(); neg = buf[i + 2]; i += 3; }
      else if (c === 0x4d) { vaciar(); fuente = buf[i + 2]; i += 3; }
      else if (c === 0x64) { vaciar(); ev.push({ t: 'avance', n: buf[i + 2] }); i += 3; } else throw new Error('ESC desconocido 0x' + c.toString(16) + ' en ' + i);
    } else if (b === 0x1d) {
      const c = buf[i + 1];
      if (c === 0x21) { vaciar(); tam = buf[i + 2]; i += 3; }
      else if (c === 0x56) { vaciar(); const m = buf[i + 2]; ev.push({ t: 'corte', m }); i += (m === 65 || m === 66) ? 4 : 3; }
      else if (c === 0x76) { vaciar(); const wb = buf[i + 4] | (buf[i + 5] << 8), h = buf[i + 6] | (buf[i + 7] << 8), n = wb * h; ev.push({ t: 'imagen', w: wb * 8, h, datos: buf.subarray(i + 8, i + 8 + n), al }); i += 8 + n; }
      else if (c === 0x28 && buf[i + 2] === 0x6b) { const len = buf[i + 3] | (buf[i + 4] << 8), cuerpo = buf.subarray(i + 5, i + 5 + len); ev.push({ t: 'qr-nativo', cn: cuerpo[0], fn: cuerpo[1], datos: cuerpo.subarray(2) }); i += 5 + len; }
      else throw new Error('GS desconocido 0x' + c.toString(16) + ' en ' + i);
    } else if (b === 0x0a) { if (!linea.length) ev.push({ t: 'texto', s: '', al, neg, tam }); else vaciar(); i++; }
    else { linea.push(b); i++; }
  }
  vaciar(); return ev;
}
// Vista de texto: cada renglón como saldría (alineado según `cols`), imágenes en ASCII (# = negro).
function vista(ev, cols) {
  const out = [];
  for (const e of ev) {
    if (e.t === 'texto') { const s = e.al === 1 ? ' '.repeat(Math.max(0, (cols - e.s.length) >> 1)) + e.s : e.al === 2 ? e.s.padStart(cols) : e.s; out.push(s + (e.neg ? '   [negrita]' : '') + (e.tam ? ' [doble alto]' : '')); }
    else if (e.t === 'imagen') { const wb = e.w / 8; out.push(`[imagen ${e.w}x${e.h}]`); for (let y = 0; y < e.h; y += 4) { let r = ''; for (let x = 0; x < e.w; x += 3) r += e.datos[y * wb + (x >> 3)] & (0x80 >> (x & 7)) ? '#' : ' '; out.push('  |' + r.replace(/\s+$/, '')); } }
    else if (e.t === 'qr-nativo') out.push('[QR nativo cn=' + e.cn + ' fn=' + e.fn + (e.fn === 80 ? ' datos=' + Buffer.from(e.datos.subarray(1)).toString('latin1') : '') + ']');
    else if (e.t === 'corte') out.push('--- corte ---');
  }
  return out.join('\n');
}
module.exports = { decodificar, vista };
if (require.main === module) { const b = require('fs').readFileSync(process.argv[2]); console.log(vista(decodificar(b), +process.argv[3] || 48)); }
