// El portero: decide qué datos recibe cada usuario y qué guardados acepta (diseño: Planes/Diseño - Portero de datos por usuario.md).
// Una regla = { id, permiso, toca, ocultar(db, ctx), restaurar(previo, nuevo, ctx) }, puras (no mutan nada).
//   permiso: [modulo, accion] | [[modulo, accion], ...] (alcanza UNO) | (tiene) => bool. Quien lo tiene NO queda alcanzado por la regla.
//   toca: claves de primer nivel de `db` que modifica (distintas en cada regla: así el orden no importa; lo verifica tests/portero-reglas.test.js).
//   ctx = { usuario, tiene(modulo, accion), salida: 'ventana' }.
// `entregar` aplica las reglas en el orden de la lista; `aceptar` las restaura en el orden INVERSO. La validación de lo que se escribe
// (permisos-datos.js) es otra fase: corre después, dentro de store.put. Los pedidos del dueño desde el celular no pasan por acá.
// Sin dependencias de Electron: se prueba con Node solo.
'use strict';
const costos = require('./permisos-costos'), horarios = require('./permisos-horarios'), cajas = require('./permisos-cajas');

// Adaptadores sobre los módulos actuales (las firmas se unifican en el paso 4).
const REGLAS = [
  { id: 'costos', permiso: [['costos', 'ver'], ['margenes', 'ver'], ['rentabilidad', 'ver']], toca: ['prods', 'sales', 'desv', 'orders', 'recepciones', 'ajustes'],
    ocultar: db => costos.ocultar(db), restaurar: (previo, nuevo) => costos.restaurar(previo, nuevo) },
  { id: 'horarios', permiso: ['horarios', 'editar'], toca: ['horarios'],
    ocultar: (db, ctx) => horarios.ocultar(db, ctx.usuario), restaurar: (previo, nuevo) => horarios.restaurar(previo, nuevo) },
  { id: 'cajas', permiso: ['caja', 'ver'], toca: ['cajas'],
    ocultar: (db, ctx) => cajas.ocultar(db, ctx.usuario), restaurar: (previo, nuevo, ctx) => cajas.restaurar(previo, nuevo, ctx.usuario) }
];

// Salidas que no son la ventana (copias de seguridad, consolidado): quien tiene alguno de estos permisos puede sacar los datos completos.
const SALIDAS = { respaldo: [['costos', 'ver'], ['margenes', 'ver'], ['rentabilidad', 'ver']], consolidado: [['rentabilidad', 'ver']] };

function crearPortero({ usr, reglas = REGLAS }) {
  const ctxDe = q => ({ usuario: q, tiene: (m, a) => usr.tiene(q, m, a), salida: 'ventana' });
  const tiene = (r, ctx) => { const p = r.permiso; return typeof p === 'function' ? !!p(ctx.tiene) : Array.isArray(p[0]) ? p.some(([m, a]) => ctx.tiene(m, a)) : ctx.tiene(p[0], p[1]); };
  const alcanzan = ctx => reglas.filter(r => !tiene(r, ctx));
  return {
    // ¿Puede este usuario sacar los datos completos por esa salida? Sin usuarios activados, sí.
    puedeSalir(q, salida) { return !usr.habilitado() || (SALIDAS[salida] || []).some(([m, a]) => usr.tiene(q, m, a)); },
    // Lo que recibe la interfaz. '' si algo falla (cerrado: no entrega nada).
    entregar(q, texto) {
      if (!texto || !usr.habilitado()) return texto;
      const ctx = ctxDe(q), rs = alcanzan(ctx); if (!rs.length) return texto;
      try { let o = JSON.parse(texto); for (const r of rs) o = r.ocultar(o, ctx); return JSON.stringify(o); } catch (x) { return ''; }
    },
    // Lo que se manda a guardar: vuelve lo que la interfaz no vio. `previo` = texto de los datos en disco (o una función que lo da: solo se lee si hace falta).
    aceptar(q, texto, previo) {
      const ctx = ctxDe(q), rs = alcanzan(ctx); if (!rs.length) return { ok: true, texto };
      try {
        const antes = JSON.parse((typeof previo === 'function' ? previo() : previo) || 'null'); let o = JSON.parse(texto);
        for (const r of rs.slice().reverse()) o = r.restaurar(antes, o, ctx);
        return { ok: true, texto: JSON.stringify(o) };
      } catch (x) { return { ok: false, err: 'datos inválidos' }; }
    }
  };
}
module.exports = { crearPortero, reglas: REGLAS };
