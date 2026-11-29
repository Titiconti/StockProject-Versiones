// Panel del celular: pestaña Horarios (grilla de la semana, editar un día, copiar semana, estados de cada cambio y envío por WhatsApp).
// DOM falso (jsdom), red falsa: no toca ningún servidor.
const assert = require('assert'), fs = require('fs'), path = require('path'), { JSDOM } = require('jsdom');
(async () => {
  const HTML = fs.readFileSync(path.join(__dirname, '..', 'nube', 'panel.html'), 'utf8');
  const hoy = new Date(), pad = n => String(n).padStart(2, '0'), ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const l0 = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - (hoy.getDay() + 6) % 7), L0 = ymd(l0), mas = (d, n) => ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
  const L1 = mas(l0, 7), corto = f => +f.slice(8) + '/' + +f.slice(5, 7), NOM = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'], dia = (d, i) => NOM[i] + ' ' + corto(mas(d, i));
  const iso = () => new Date().toISOString();
  const foto = { v: 1, generado: iso(), negocio: { nombre: 'Kiosco', moneda: 'ARS', loc: 'es-AR' }, ventas: [], stock: [], cajas: [], clientes: [], bajas: [], vencimientos: [], baldes: [],
    horarios: { emp: [{ id: 1, nombre: 'Ana' }, { id: 2, nombre: 'Beto' }], semanas: [
      { lunes: L0, h: 'h0', plan: { 1: { [mas(l0, 0)]: { t: [['09:00', '17:00']] }, [mas(l0, 1)]: { t: [['22:00', '06:00']], nota: 'cubre a Luis' }, [mas(l0, 2)]: { f: 1 } }, 2: { [mas(l0, 0)]: { t: [['14:00', '22:00']] } } } },
      { lunes: L1, h: 'h1', plan: {} }] } };
  let pedidos = [], posts = [], falla = false;
  const resp = (status, cuerpo) => Promise.resolve({ status, ok: status < 400, json: () => Promise.resolve(cuerpo) });
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'http://localhost/c/kiosco/', pretendToBeVisual: true, beforeParse(w) {
    w.scrollTo = () => {};
    w.fetch = (u, o) => {
      if (u === '/api/horario') { if (falla) return Promise.reject(new TypeError('sin red')); const b = JSON.parse(o.body); posts.push(b);
        return resp(201, { repetido: false, pedido: { opId: b.opId, op: b.op, resumen: b.resumen, lunes: b.lunes, cuando: iso(), estado: 'pendiente', motivo: '' } }); }
      if (u === '/api/datos') return resp(200, { negocio: { nombre: 'Kiosco' }, foto, ultimaSync: iso(), ahora: iso(), desactualizado: false, ver: 'v1', cambios: [], cobros: [], pedidosHorario: pedidos });
      if (u === '/api/ver') return resp(200, { v: 'v1', viejo: false });
      return resp(404, {});
    };
  } });
  const w = dom.window, d = w.document, tic = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
  await tic();
  const abrir = async () => { d.querySelector('nav button[data-s=horarios]').click(); await tic(); };
  await abrir(); let vista = d.getElementById('vista').textContent;
  assert(vista.includes('Ana') && vista.includes('Beto') && vista.includes('09:00–17:00') && vista.includes('22:00–06:00 (+1)') && vista.includes('Franco') && vista.includes('cubre a Luis'), 'la grilla muestra turnos, la salida que cruza la medianoche, el franco y la nota');
  assert(vista.includes(dia(l0, 0)) && vista.includes(dia(l0, 6)), 'los siete días de la semana');
  assert(d.querySelector('[aria-pressed=true]') && vista.includes('Esta semana') && vista.includes('Siguiente'), 'elegir semana');
  // por empleado
  [...d.querySelectorAll('#vista button')].find(b => b.textContent === 'Por empleado').click(); await tic();
  assert(d.getElementById('vista').querySelectorAll('.tarj').length >= 2); [...d.querySelectorAll('#vista button')].find(b => b.textContent === 'Por día').click(); await tic();

  // texto de WhatsApp: el mismo formato del programa, sin pasar por la PC
  const esperado = ['*Horarios del ' + corto(L0) + ' al ' + corto(mas(l0, 6)) + '*', '', '*Ana*', dia(l0, 0) + ': 09:00–17:00', dia(l0, 1) + ': 22:00–06:00 (+1) (cubre a Luis)', dia(l0, 2) + ': Franco', ...[3, 4, 5, 6].map(i => dia(l0, i) + ': —'),
    '', '*Beto*', dia(l0, 0) + ': 14:00–22:00', ...[1, 2, 3, 4, 5, 6].map(i => dia(l0, i) + ': —')].join('\n');
  const wa = d.getElementById('hz-wa'); assert(wa.href.startsWith('https://wa.me/?text='), 'abre wa.me'); assert.strictEqual(decodeURIComponent(wa.href.slice('https://wa.me/?text='.length)), esperado, 'texto exacto'); assert.strictEqual(wa.target, '_blank'); assert(/noopener/.test(wa.rel));
  const sel = d.querySelector('select[aria-label^="Enviar"]'); sel.value = '2'; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await tic();
  const t2 = decodeURIComponent(d.getElementById('hz-wa').href.slice(20)); assert(t2.includes('*Beto*') && !t2.includes('*Ana*'), 'enviar solo los de un empleado');
  assert(![...d.querySelectorAll('#vista button')].some(b => b.textContent === 'Compartir imagen'), 'sin Web Share en este navegador no aparece el botón de imagen');
  w.navigator.share = () => Promise.resolve(); w.navigator.canShare = () => true; [...d.querySelectorAll('#vista button')].find(b => b.textContent === 'Por empleado').click(); await tic();
  assert([...d.querySelectorAll('#vista button')].some(b => b.textContent === 'Compartir imagen'), 'con Web Share aparece compartir imagen');
  [...d.querySelectorAll('#vista button')].find(b => b.textContent === 'Por día').click(); await tic();

  // editar un día: manda un pedido con su opId y lo deja Pendiente; doble toque = un solo envío
  const fila = d.querySelector('button[aria-label="Cambiar Beto ' + dia(l0, 3) + '"]'); fila.click(); await tic();
  const ed = d.querySelector('.hz-ed'); assert(ed, 'se abre el editor'); const hs = ed.querySelectorAll('input[type=time], input[type=text]');
  const poner = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  poner(d.querySelector('.hz-ed input[aria-label="Entrada turno 1"]'), '08:00'); poner(d.querySelector('.hz-ed input[aria-label="Salida turno 1"]'), '08:00');
  [...d.querySelectorAll('.hz-ed button')].find(b => b.textContent === 'Guardar cambio').click(); await tic(); assert.strictEqual(posts.length, 0, 'entrada igual a salida: no se envía');
  assert(d.getElementById('vista').textContent.includes('entrada y salida distintas'));
  [...d.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Cambiar Beto ' + dia(l0, 3)).click(); await tic();
  poner(d.querySelector('.hz-ed input[aria-label="Entrada turno 1"]'), '08:00'); poner(d.querySelector('.hz-ed input[aria-label="Salida turno 1"]'), '16:00'); poner(d.querySelector('.hz-ed input[aria-label=Nota]'), 'cambio');
  const g = [...d.querySelectorAll('.hz-ed button')].find(b => b.textContent === 'Guardar cambio'); g.click(); g.click(); await tic();
  assert.strictEqual(posts.length, 1, 'doble toque: un solo pedido'); const p = posts[0];
  assert.deepStrictEqual([p.op, p.e, p.f, p.t, p.fr, p.nota, p.lunes, p.vs], ['celda', 2, mas(l0, 3), [['08:00', '16:00']], false, 'cambio', L0, 'h0']);
  assert(/^[A-Za-z0-9_-]{16,64}$/.test(p.opId)); assert(p.resumen.includes('Beto') && p.resumen.includes('08:00–16:00'));
  vista = d.getElementById('vista').textContent; assert(vista.includes('Pendiente') && vista.includes('Enviado'), 'queda Pendiente'); assert(!vista.includes('Aplicado'), 'nunca Aplicado sin el ack de la PC');
  // con un cambio pendiente en la semana no se edita otro (evita conflictos propios)
  pedidos = [{ opId: p.opId, op: 'celda', resumen: p.resumen, lunes: L0, estado: 'pendiente', motivo: '' }];
  d.querySelector('button[aria-label="Actualizar"]').click(); await tic();
  d.querySelector('button[aria-label="Cambiar Ana ' + dia(l0, 4) + '"]').click(); await tic(); assert(!d.querySelector('.hz-ed') && d.getElementById('vista').textContent.includes('esperando al local'), 'semana con un cambio pendiente: no se edita');

  // estados: aplicado / rechazado (conflicto) / vencido
  pedidos = [{ opId: 'a'.repeat(20), resumen: 'Ana, Lun: x → y', lunes: L0, estado: 'aplicado', motivo: '' }, { opId: 'b'.repeat(20), resumen: 'Beto, Mar: x → y', lunes: L0, estado: 'rechazado', motivo: 'Conflicto: la semana cambió en la computadora del local' }, { opId: 'c'.repeat(20), resumen: 'Ana, Mié', lunes: L0, estado: 'vencido', motivo: '' }];
  d.querySelector('button[aria-label="Actualizar"]').click(); await tic(); vista = d.getElementById('vista').textContent;
  assert(vista.includes('Aplicado') && vista.includes('Rechazado') && vista.includes('Conflicto') && vista.includes('Sin respuesta del local'));

  // reintento tras un corte: mismo opId, y copiar semana (pide confirmar si la siguiente ya tiene horarios)
  pedidos = []; falla = true; posts.length = 0; d.querySelector('button[aria-label="Actualizar"]').click(); await tic();
  d.querySelector('button[aria-label="Cambiar Ana ' + dia(l0, 4) + '"]').click(); await tic(); poner(d.querySelector('.hz-ed input[aria-label="Entrada turno 1"]'), '10:00'); poner(d.querySelector('.hz-ed input[aria-label="Salida turno 1"]'), '18:00');
  [...d.querySelectorAll('.hz-ed button')].find(b => b.textContent === 'Guardar cambio').click(); await tic(); assert(d.getElementById('vista').textContent.includes('No se pudo conectar') && posts.length === 0);
  falla = false; [...d.querySelectorAll('.hz-ed button')].find(b => b.textContent === 'Guardar cambio').click(); await tic(); assert.strictEqual(posts.length, 1);
  const op1 = posts[0].opId; assert(op1);
  const cp = [...d.querySelectorAll('#vista button')].find(b => b.textContent === 'Copiar esta semana a la siguiente'); assert(cp, 'copiar a la siguiente'); cp.click(); await tic();
  assert.strictEqual(posts.length, 2); const c = posts[1]; assert.deepStrictEqual([c.op, c.lunes, c.vs, c.vd, c.reemplazar], ['copiar', L0, 'h0', 'h1', false]); assert(c.resumen.includes('copiada'));
  console.log('panel-horarios OK'); w.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
