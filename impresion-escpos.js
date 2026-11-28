// Envío de tickets ESC/POS a una térmica: por la cola de Windows (RAW, sin driver gráfico) o por red local (IP:9100).
// Todo lo que toca el sistema entra por `deps`, así las pruebas no necesitan impresora ni red.
const fs = require('fs'), os = require('os'), path = require('path');
const { construir, ipPrivada, COLS } = require('./escpos');

const LOGO_OK = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/, MAX_LOGO = 150000, ESPERA_MS = 8000;

// Script fijo (no se arma con datos del usuario): abre la impresora por su nombre y manda los bytes tal cual (datatype RAW).
const PS_RAW = `param([string]$Printer,[string]$File)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class SpRaw {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", EntryPoint="OpenPrinterW", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint="StartDocPrinterW", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool StartDocPrinter(IntPtr h, int l, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] static extern bool WritePrinter(IntPtr h, byte[] b, int n, out int w);
  public static void Send(string printer, byte[] data) {
    IntPtr h; if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("No se pudo abrir la impresora (error " + Marshal.GetLastWin32Error() + ")");
    try {
      var di = new DOCINFO { pDocName = "StockProject ticket", pDataType = "RAW" };
      if (!StartDocPrinter(h, 1, di)) throw new Exception("La impresora no acepta el trabajo (error " + Marshal.GetLastWin32Error() + ")");
      try { StartPagePrinter(h); int w; if (!WritePrinter(h, data, data.Length, out w) || w != data.Length) throw new Exception("No se pudieron enviar todos los datos (error " + Marshal.GetLastWin32Error() + ")"); EndPagePrinter(h); }
      finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
'@
try { [SpRaw]::Send($Printer, [System.IO.File]::ReadAllBytes($File)) } catch { $m = $_.Exception; if ($m.InnerException) { $m = $m.InnerException }; [Console]::Error.WriteLine($m.Message); exit 1 }
`;

function validar(p) {
  if (!p || typeof p !== 'object') throw new Error('Pedido de impresión inválido');
  const cols = +p.cols; if (!COLS[cols]) throw new Error('Ancho de papel inválido');
  const d = p.destino || {}, destino = { tipo: d.tipo === 'red' ? 'red' : 'windows' };
  if (destino.tipo === 'red') {
    const ip = String(d.ip || '').trim(), puerto = d.puerto === '' || d.puerto == null ? 9100 : +d.puerto;
    if (!ipPrivada(ip)) throw new Error('La impresora de red tiene que tener una IP de tu red local (por ejemplo 192.168.0.50)');
    if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) throw new Error('Puerto inválido');
    Object.assign(destino, { ip, puerto });
  } else {
    const n = String(d.impresora || '').trim(); if (!n || n.length > 200) throw new Error('Elegí la impresora');
    destino.impresora = n;
  }
  const logo = p.logo ? String(p.logo) : '';
  if (logo && (logo.length > MAX_LOGO || !LOGO_OK.test(logo))) throw new Error('El logo no es válido');
  return { cols, destino, logo, qr: p.qr === 'nativo' ? 'nativo' : 'imagen', doc: p.doc };
}

function crear(deps) {
  const D = { listar: async () => [], ejecutar: async () => ({ code: 1, stderr: 'no disponible' }), conectar: async () => { throw new Error('sin red'); }, decodificarLogo: () => null, tmp: os.tmpdir(), ...deps };
  const bytes = p => {
    const v = validar(p);
    return { v, buf: construir(v.doc, { cols: v.cols, qr: v.qr, logo: v.logo ? D.decodificarLogo(v.logo) : null }) };
  };
  async function porWindows(v, buf) {
    const lista = await D.listar();
    if (!lista.includes(v.destino.impresora)) return { ok: false, err: 'No encuentro la impresora "' + v.destino.impresora + '" en Windows. ¿Está instalada y encendida?' };
    const dir = fs.mkdtempSync(path.join(D.tmp, 'sp-escpos-')), bin = path.join(dir, 'ticket.bin'), ps1 = path.join(dir, 'enviar.ps1');
    try {
      fs.writeFileSync(bin, buf); fs.writeFileSync(ps1, PS_RAW, 'utf8');
      const r = await D.ejecutar('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Printer', v.destino.impresora, '-File', bin], 20000);
      return r.code === 0 ? { ok: true } : { ok: false, err: String(r.stderr || 'La impresora no respondió').trim().slice(0, 300) };
    } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* carpeta temporal: se limpia sola */ } }
  }
  async function enviar(p) {
    let b;
    try { b = bytes(p); } catch (e) { return { ok: false, err: e.message }; }
    try {
      const r = b.v.destino.tipo === 'red' ? (await D.conectar(b.v.destino.ip, b.v.destino.puerto, b.buf, ESPERA_MS), { ok: true }) : await porWindows(b.v, b.buf);
      return r.ok ? { ok: true, bytes: b.buf.length } : r;
    } catch (e) { return { ok: false, err: 'No se pudo imprimir: ' + (e && e.message ? e.message : 'error desconocido') }; }
  }
  return { enviar, bytes, impresoras: async () => { try { return { ok: true, lista: await D.listar() }; } catch (e) { return { ok: false, err: 'No se pudo leer la lista de impresoras', lista: [] }; } } };
}

// Dependencias reales (solo en el programa): lista de Electron, PowerShell sin shell y socket TCP.
function reales(electron) {
  const { execFile } = require('child_process'), net = require('net');
  return {
    listar: async () => { const w = electron.BrowserWindow.getAllWindows()[0]; return w ? (await w.webContents.getPrintersAsync()).map(x => x.name) : []; },
    ejecutar: (cmd, args, ms) => new Promise(res => execFile(cmd, args, { timeout: ms, windowsHide: true }, (err, so, se) => res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stderr: se || (err && err.message) || '' }))),
    conectar: (host, port, buf, ms) => new Promise((ok, no) => {
      const s = net.connect({ host, port }); let fin = false;
      const cerrar = e => { if (fin) return; fin = true; s.destroy(); e ? no(e) : ok(); };
      s.setTimeout(ms, () => cerrar(new Error('La impresora no responde en ' + host + ':' + port)));
      s.on('error', e => cerrar(new Error(e.code === 'ECONNREFUSED' ? 'La impresora rechazó la conexión (' + host + ':' + port + ')' : e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH' ? 'No se llega a la impresora (' + host + ')' : e.message)));
      s.on('connect', () => s.end(buf, () => setTimeout(() => cerrar(), 300)));
    }),
    decodificarLogo: url => {
      const im = electron.nativeImage.createFromDataURL(url), { width: w, height: h } = im.getSize(), px = im.toBitmap(), bits = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) bits[i] = (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3 < 128 && px[i * 4 + 3] > 127 ? 1 : 0;   // BGRA
      return { w, h, bits };
    }
  };
}
module.exports = { crear, reales, validar, PS_RAW };
