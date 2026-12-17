#!/usr/bin/env node
// Convierte los CSV descargados de la hoja de precios en public/data/precios.json.
// Uso: node scripts/build-precios.mjs [carpeta_csv] [archivo_salida]
// Por defecto lee data/csv y escribe public/data/precios.json.
// Busca los archivos por el final del nombre: Parametros.csv, Categorias.csv, Lentes.csv, Tratamientos.csv
// (sirve también el nombre que pone Google Sheets al descargar, por ejemplo "Lista - Lentes.csv").

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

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

function tabla(filas) {
  if (!filas || !filas.length) return { cab: [], regs: [] };
  const cab = filas[0].map(c => c.trim());
  const regs = filas.slice(1).map((f, i) => ({ n: i + 2, v: cab.map((_, j) => (f[j] ?? '').trim()) }));
  return { cab, regs };
}

// Recibe las cuatro pestañas ya leídas (arreglos de filas) y devuelve { datos, errores, avisos }.
export function construir({ parametros, categorias, lentes, tratamientos }) {
  const errores = [], avisos = [];

  // Parámetros
  const params = {};
  {
    const { cab, regs } = tabla(parametros);
    const iK = cab.indexOf('clave'), iV = cab.indexOf('valor');
    if (iK < 0 || iV < 0) errores.push('Parametros: faltan las columnas clave y valor.');
    else regs.forEach(r => { params[r.v[iK]] = r.v[iV]; });
  }
  const descuentoMax = Number(String(params.descuento_max_pct ?? '').replace(',', '.'));
  if (!Number.isFinite(descuentoMax) || descuentoMax < 0 || descuentoMax > 100) {
    errores.push('Parametros: descuento_max_pct debe ser un número entre 0 y 100.');
  }

  // Categorías (el orden de los renglones es el orden en pantalla)
  const cats = [];
  {
    const { cab, regs } = tabla(categorias);
    const idx = Object.fromEntries(['id', 'nombre', 'nota'].map(k => [k, cab.indexOf(k)]));
    ['id', 'nombre'].forEach(k => { if (idx[k] < 0) errores.push(`Categorias: falta la columna ${k}.`); });
    if (idx.id >= 0 && idx.nombre >= 0) {
      const vistos = new Set();
      for (const r of regs) {
        const id = r.v[idx.id];
        if (!id) continue;
        if (!esId(id)) { errores.push(`Categorias, renglón ${r.n}: el id "${id}" solo puede tener minúsculas sin tildes, números y guion bajo.`); continue; }
        if (vistos.has(id)) { errores.push(`Categorias, renglón ${r.n}: el id "${id}" está repetido.`); continue; }
        vistos.add(id);
        const c = { id, nombre: r.v[idx.nombre] || id };
        if (idx.nota >= 0 && r.v[idx.nota]) c.nota = r.v[idx.nota];
        cats.push(c);
      }
    }
  }

  // Lentes
  const items = [];
  const todosLosIds = new Set();
  {
    const { cab, regs } = tabla(lentes);
    const idx = Object.fromEntries(['id', 'categoria', 'nombre', 'detalle', 'precio', 'nota', 'activo'].map(k => [k, cab.indexOf(k)]));
    ['id', 'categoria', 'nombre', 'precio'].forEach(k => { if (idx[k] < 0) errores.push(`Lentes: falta la columna ${k}.`); });
    if (['id', 'categoria', 'nombre', 'precio'].every(k => idx[k] >= 0)) {
      const idsCat = new Set(cats.map(c => c.id));
      for (const r of regs) {
        const id = r.v[idx.id];
        if (!id) continue;
        if (!esId(id)) { errores.push(`Lentes, renglón ${r.n}: el id "${id}" solo puede tener minúsculas sin tildes, números y guion bajo.`); continue; }
        if (todosLosIds.has(id)) { errores.push(`Lentes, renglón ${r.n}: el id "${id}" está repetido.`); continue; }
        if (idsCat.has(id)) { errores.push(`Lentes, renglón ${r.n}: el id "${id}" ya lo usa una categoría. Usa otro.`); continue; }
        todosLosIds.add(id);
        if (idx.activo >= 0 && !esSi(r.v[idx.activo])) continue;
        const cat = r.v[idx.categoria];
        if (!idsCat.has(cat)) { errores.push(`Lentes, renglón ${r.n}: la categoría "${cat}" no existe en la pestaña Categorias.`); continue; }
        const precio = parsePrecio(r.v[idx.precio]);
        if (precio === null || Number.isNaN(precio)) { errores.push(`Lentes, renglón ${r.n}: el precio de ${id} no es un número válido.`); continue; }
        const l = { id, categoria: cat, nombre: r.v[idx.nombre] || id, detalle: idx.detalle >= 0 ? r.v[idx.detalle] : '', precio };
        if (idx.nota >= 0 && r.v[idx.nota]) l.nota = r.v[idx.nota];
        items.push(l);
      }
    }
  }
  if (!items.length && !errores.length) errores.push('Lentes: no hay ningún lente activo.');
  const idsActivos = new Set(items.map(l => l.id));

  // Solo se muestran las categorías que tienen lentes activos
  const catsUsadas = cats.filter(c => {
    const hay = items.some(l => l.categoria === c.id);
    if (!hay) avisos.push(`Categorias: "${c.id}" no tiene lentes activos y no se muestra.`);
    return hay;
  });

  // Tratamientos: precio fijo, con la lista de lentes a los que se suman
  const trat = [];
  {
    const { cab, regs } = tabla(tratamientos);
    const idx = Object.fromEntries(['id', 'nombre', 'precio', 'aplica_a', 'nota', 'activo'].map(k => [k, cab.indexOf(k)]));
    ['id', 'nombre', 'precio', 'aplica_a'].forEach(k => { if (idx[k] < 0) errores.push(`Tratamientos: falta la columna ${k}.`); });
    if (['id', 'nombre', 'precio', 'aplica_a'].every(k => idx[k] >= 0)) {
      const vistos = new Set();
      for (const r of regs) {
        const id = r.v[idx.id];
        if (!id) continue;
        if (!esId(id)) { errores.push(`Tratamientos, renglón ${r.n}: el id "${id}" solo puede tener minúsculas sin tildes, números y guion bajo.`); continue; }
        if (vistos.has(id)) { errores.push(`Tratamientos, renglón ${r.n}: el id "${id}" está repetido.`); continue; }
        vistos.add(id);
        if (idx.activo >= 0 && !esSi(r.v[idx.activo])) continue;
        const precio = parsePrecio(r.v[idx.precio]);
        if (precio === null || Number.isNaN(precio)) { errores.push(`Tratamientos, renglón ${r.n}: el precio de ${id} no es un número válido.`); continue; }
        const lista = r.v[idx.aplica_a].split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
        if (!lista.length) { errores.push(`Tratamientos, renglón ${r.n}: aplica_a está vacío. Escribe los id de los lentes, o * para todos.`); continue; }
        let aplicaA;
        if (lista.includes('*')) aplicaA = '*';
        else {
          // Cada elemento puede ser el id de un lente o el id de una categoría (todos sus lentes).
          const idsCategoria = new Set(cats.map(c => c.id));
          const conjunto = new Set();
          const desconocidos = [];
          for (const x of lista) {
            if (idsCategoria.has(x)) items.filter(l => l.categoria === x).forEach(l => conjunto.add(l.id));
            else if (todosLosIds.has(x)) { if (idsActivos.has(x)) conjunto.add(x); }
            else desconocidos.push(x);
          }
          desconocidos.forEach(x => errores.push(`Tratamientos, renglón ${r.n}: aplica_a menciona "${x}", que no es un lente ni una categoría.`));
          aplicaA = items.filter(l => conjunto.has(l.id)).map(l => l.id);
          if (!aplicaA.length && !desconocidos.length) { avisos.push(`Tratamientos: ${id} solo aplica a lentes inactivos y no se muestra.`); continue; }
        }
        const t = { id, nombre: r.v[idx.nombre] || id, precio, aplicaA };
        if (idx.nota >= 0 && r.v[idx.nota]) t.nota = r.v[idx.nota];
        trat.push(t);
      }
    }
  }

  const datos = {
    ejemplo: esSi(params.precios_de_ejemplo),
    negocio: params.negocio || '',
    moneda: params.moneda || 'USD',
    descuentoMaxPct: descuentoMax,
    categorias: catsUsadas,
    lentes: items,
    tratamientos: trat,
  };
  return { datos, errores, avisos };
}

function leerCarpeta(carpeta) {
  const faltan = [];
  const leer = sufijo => {
    const archivos = readdirSync(carpeta).filter(f => f.toLowerCase().endsWith(sufijo.toLowerCase() + '.csv'));
    if (!archivos.length) { faltan.push(`No encontré ningún archivo que termine en ${sufijo}.csv en ${carpeta}`); return []; }
    return parseCSV(readFileSync(join(carpeta, archivos[0]), 'utf8'));
  };
  const fuente = {
    parametros: leer('Parametros'),
    categorias: leer('Categorias'),
    lentes: leer('Lentes'),
    tratamientos: leer('Tratamientos'),
  };
  return { fuente, faltan };
}

function main() {
  const carpeta = resolve(process.argv[2] || 'data/csv');
  const salida = resolve(process.argv[3] || 'public/data/precios.json');
  const { fuente, faltan } = leerCarpeta(carpeta);
  if (faltan.length) {
    faltan.forEach(e => console.error('Error:', e));
    process.exit(1);
  }
  const { datos, errores, avisos } = construir(fuente);
  avisos.forEach(a => console.warn('Aviso:', a));
  if (errores.length) {
    errores.forEach(e => console.error('Error:', e));
    console.error(`\nNo se generó ${salida}.`);
    process.exit(1);
  }
  writeFileSync(salida, JSON.stringify(datos, null, 2) + '\n');
  console.log(`Listo: ${datos.categorias.length} categorías, ${datos.lentes.length} lentes, ${datos.tratamientos.length} tratamientos, descuento máximo ${datos.descuentoMaxPct} %.`);
  console.log(`Archivo: ${salida}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
