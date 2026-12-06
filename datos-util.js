// Ayudas chicas que comparten las reglas de datos por usuario (permisos-*.js y portero.js). Sin dependencias.
'use strict';
const lista = v => (Array.isArray(v) ? v : []);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const porId = l => new Map(lista(l).filter(x => x && x.id != null).map(x => [x.id, x]));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
module.exports = { lista, r2, porId, igual, norm };
