#!/usr/bin/env node
// Convierte los CSV descargados de la hoja de precios en public/data/precios.json.
// Uso: node scripts/build-precios.mjs [carpeta_csv] [archivo_salida]
// Por defecto lee data/csv y escribe public/data/precios.json.
// Busca los archivos por el final del nombre: Parametros.csv, Lentes.csv, Tratamientos.csv
// (sirve también el nombre que pone Google Sheets al descargar, por ejemplo "Lista - Lentes.csv").

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const carpeta = resolve(process.argv[2] || 'data/csv');
const salida = resolve(process.argv[3] || 'public/data/precios.json');

const errores = [];
const avisos = [];

export function parseCSV(texto) {
  const filas = [];
  let fila = [], campo = '', entreComillas = false;
  const t = texto.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (entreComillas) {
      if (ch === '"' && t[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') entreComillas = false;
      else campo += ch;
    } else if (ch === '"') entreComillas = true;
    else if (ch === ',') { fila.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      filas.push(fila); fila = [];
    } else campo += ch;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter(f => f.some(c => c.trim() !== ''));
}

// "25", "$25.50", "25,50", "1,250.00" -> número. Vacío -> null. Texto no numérico -> NaN.
export function parsePrecio(s) {
  let v = String(s ?? '').trim().replace(/[$\s]/g, '');
  if (v === '') return null;
  if (v.includes(',') && v.includes('.')) v = v.replace(/,/g, '');
  else if (v.includes(',')) v = v.replace(',', '.');
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

const esSi = s => /^(si|sí|s|true|1|x)$/i.test(String(s ?? '').trim());
const esId = s => /^[a-z0-9_]+$/.test(s);

function leer(sufijo) {
  const archivos = readdirSync(carpeta).filter(f => f.toLowerCase().endsWith(sufijo.toLowerCase() + '.csv'));
  if (archivos.length === 0) { errores.push(`No encontré ningún archivo que termine en ${sufijo}.csv en ${carpeta}`); return []; }
  if (archivos.length > 1) avisos.push(`Hay varios archivos para ${sufijo}; uso ${archivos[0]}`);
  return parseCSV(readFileSync(join(carpeta, archivos[0]), 'utf8'));
}

function tabla(filas) {
  if (!filas.length) return { cab: [], regs: [] };
  const cab = filas[0].map(c => c.trim());
  const regs = filas.slice(1).map((f, i) => ({ n: i + 2, v: cab.map((_, j) => (f[j] ?? '').trim()) }));
  return { cab, regs };
}

// Parámetros
const params = {};
{
  const { cab, regs } = tabla(leer('Parametros'));
  const iK = cab.indexOf('clave'), iV = cab.indexOf('valor');
  if (iK < 0 || iV < 0) errores.push('Parametros: faltan las columnas clave y valor.');
  else regs.forEach(r => { params[r.v[iK]] = r.v[iV]; });
}
const descuentoMax = Number(String(params.descuento_max_pct ?? '').replace(',', '.'));
if (!Number.isFinite(descuentoMax) || descuentoMax < 0 || descuentoMax > 100) {
  errores.push('Parametros: descuento_max_pct debe ser un número entre 0 y 100.');
}

// Lentes
const lentes = [];
{
  const { cab, regs } = tabla(leer('Lentes'));
  const idx = Object.fromEntries(['id', 'nombre', 'detalle', 'precio', 'activo'].map(k => [k, cab.indexOf(k)]));
  ['id', 'nombre', 'precio'].forEach(k => { if (idx[k] < 0) errores.push(`Lentes: falta la columna ${k}.`); });
  if (!errores.length) {
    const vistos = new Set();
    for (const r of regs) {
      const id = r.v[idx.id];
      if (!id) continue;
      if (!esId(id)) { errores.push(`Lentes, renglón ${r.n}: el id "${id}" solo puede tener minúsculas sin tildes, números y guion bajo.`); continue; }
      if (vistos.has(id)) { errores.push(`Lentes, renglón ${r.n}: el id "${id}" está repetido.`); continue; }
      vistos.add(id);
      if (idx.activo >= 0 && !esSi(r.v[idx.activo])) continue;
      const precio = parsePrecio(r.v[idx.precio]);
      if (precio === null || Number.isNaN(precio)) { errores.push(`Lentes, renglón ${r.n}: el precio de ${id} no es un número válido.`); continue; }
      lentes.push({ id, nombre: r.v[idx.nombre] || id, detalle: idx.detalle >= 0 ? r.v[idx.detalle] : '', precio });
    }
  }
}
if (!lentes.length && !errores.length) errores.push('Lentes: no hay ningún lente activo.');

// Tratamientos (matriz: una columna por lente)
const tratamientos = [];
{
  const { cab, regs } = tabla(leer('Tratamientos'));
  const iId = cab.indexOf('id'), iNom = cab.indexOf('nombre'), iAct = cab.indexOf('activo');
  if (iId < 0 || iNom < 0) errores.push('Tratamientos: faltan las columnas id y nombre.');
  else {
    const fijas = new Set(['id', 'nombre', 'activo']);
    const colsLente = cab.map((c, j) => ({ c, j })).filter(x => x.c && !fijas.has(x.c));
    const idsLente = new Set(lentes.map(l => l.id));
    colsLente.forEach(x => {
      if (!idsLente.has(x.c)) avisos.push(`Tratamientos: la columna "${x.c}" no coincide con un lente activo y se ignora.`);
    });
    lentes.forEach(l => {
      if (!colsLente.some(x => x.c === l.id)) errores.push(`Tratamientos: falta la columna del lente "${l.id}".`);
    });
    const vistos = new Set();
    for (const r of regs) {
      const id = r.v[iId];
      if (!id) continue;
      if (!esId(id)) { errores.push(`Tratamientos, renglón ${r.n}: el id "${id}" solo puede tener minúsculas sin tildes, números y guion bajo.`); continue; }
      if (vistos.has(id)) { errores.push(`Tratamientos, renglón ${r.n}: el id "${id}" está repetido.`); continue; }
      vistos.add(id);
      if (iAct >= 0 && !esSi(r.v[iAct])) continue;
      const precios = {};
      for (const x of colsLente) {
        if (!idsLente.has(x.c)) continue;
        const p = parsePrecio(r.v[x.j]);
        if (Number.isNaN(p)) errores.push(`Tratamientos, renglón ${r.n}, columna ${x.c}: "${r.v[x.j]}" no es un precio válido.`);
        else if (p !== null) precios[x.c] = p;
      }
      if (!Object.keys(precios).length) avisos.push(`Tratamientos: ${id} no tiene precio en ningún lente, no aparecerá.`);
      else tratamientos.push({ id, nombre: r.v[iNom] || id, precios });
    }
  }
}

avisos.forEach(a => console.warn('Aviso:', a));
if (errores.length) {
  errores.forEach(e => console.error('Error:', e));
  console.error(`\nNo se generó ${salida}.`);
  process.exit(1);
}

const datos = {
  ejemplo: esSi(params.precios_de_ejemplo),
  negocio: params.negocio || '',
  moneda: params.moneda || 'USD',
  descuentoMaxPct: descuentoMax,
  lentes,
  tratamientos,
};
writeFileSync(salida, JSON.stringify(datos, null, 2) + '\n');
console.log(`Listo: ${lentes.length} lentes, ${tratamientos.length} tratamientos, descuento máximo ${descuentoMax} %.`);
console.log(`Archivo: ${salida}`);
