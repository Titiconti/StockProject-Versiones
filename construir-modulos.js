// Arma index.html: copia los archivos de src-modulos/ (en el orden de ORDEN) dentro de <!--MODULOS--> ... <!--/MODULOS-->.
// ANTES va en <!--MOTOR--> ... <!--/MOTOR-->, antes del núcleo: el núcleo ya dibuja al cargar y usa el stock del motor de ventas.
// Uso: node construir-modulos.js
const fs = require('fs'), path = require('path');
const ANTES = ['motor-ventas'];
const ORDEN = ['util', 'config', 'finanzas', 'cobros', 'clientes2', 'analitica', 'migracion', 'empresas', 'sistema', 'actualizaciones', 'productos2', 'rubros', 'catalogo', 'caja', 'atajos', 'reposicion', 'mercaderia', 'heladeria', 'promos', 'balanza', 'horarios', 'precios', 'plata', 'actividad', 'preciosseg', 'avisos', 'nube', 'mercadopago', 'arca', 'arca-medios', 'arca-nc', 'ticket', 'simple', 'fuente', 'tema', 'efectos', 'transiciones', 'ventascat'];
const dir = path.join(__dirname, 'src-modulos'), f = path.join(__dirname, 'index.html');
let h = fs.readFileSync(f, 'utf8');
const poner = (marca, lista) => {
  const bloque = lista.filter(n => fs.existsSync(path.join(dir, n + '.js'))).map(n => `<script>\n${fs.readFileSync(path.join(dir, n + '.js'), 'utf8').replace(/<\/script>/g, '<\\/script>')}</script>\n`).join('');
  const ini = `<!--${marca}-->`, fin = `<!--/${marca}-->`, a = h.indexOf(ini), b = h.indexOf(fin);
  if (a < 0) throw new Error(`falta ${ini} en index.html`);
  h = h.slice(0, a) + ini + '\n' + bloque + fin + h.slice(b < 0 ? a + ini.length : b + fin.length);
};
poner('MOTOR', ANTES); poner('MODULOS', ORDEN);
fs.writeFileSync(f, h);
console.log('index.html actualizado con ' + [...ANTES, ...ORDEN].filter(n => fs.existsSync(path.join(dir, n + '.js'))).join(', '));
