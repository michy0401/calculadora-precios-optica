import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { construir, parseCSV, parsePrecio } from '../scripts/build-precios.mjs';

const leer = n => parseCSV(readFileSync(new URL(`../data/csv/${n}.csv`, import.meta.url), 'utf8'));
const real = () => ({ parametros: leer('Parametros'), categorias: leer('Categorias'), lentes: leer('Lentes'), tratamientos: leer('Tratamientos') });

test('los CSV del repo generan datos sin errores', () => {
  const { datos, errores } = construir(real());
  assert.deepEqual(errores, []);
  assert.equal(datos.categorias.length, 3);
  assert.equal(datos.lentes.length, 12);
  assert.equal(datos.descuentoMaxPct, 15);
  assert.equal(datos.ejemplo, false);
});

test('precios y notas de la lista del equipo', () => {
  const { datos } = construir(real());
  const por = Object.fromEntries(datos.lentes.map(l => [l.id, l]));
  assert.equal(por.vs_blanco.precio, 40);
  assert.equal(por.vs_thin_lite.precio, 125);
  assert.equal(por.bif_foto_cil.precio, 160);
  assert.equal(por.mf_transitions.precio, 280);
  assert.match(por.bif_blanco_sin_cil.nota, /\$20/);
  assert.match(por.mf_blanco.nota, /corredor/);
  assert.equal(por.vs_blanco.nota, undefined);
});

test('el antirreflejo aplica a Thin & Lite, bifocales y multifocales', () => {
  const { datos } = construir(real());
  const ar = datos.tratamientos.find(t => t.id === 'antirreflejo');
  assert.equal(ar.precio, 80);
  assert.deepEqual(ar.aplicaA, ['vs_thin_lite', 'bif_blanco_sin_cil', 'bif_blanco_cil', 'bif_foto', 'bif_foto_cil', 'mf_blanco', 'mf_transitions']);
  assert.ok(!ar.aplicaA.includes('vs_blanco'));
});

test('aplica_a acepta categorías y salta lentes inactivos', () => {
  const f = real();
  f.lentes = f.lentes.map(r => (r[0] === 'bif_foto' ? [...r.slice(0, 6), 'NO'] : r));
  f.tratamientos = [['id', 'nombre', 'precio', 'aplica_a', 'nota', 'activo'], ['x', 'X', '5', 'bifocal', '', 'SI']];
  const { datos, errores } = construir(f);
  assert.deepEqual(errores, []);
  assert.deepEqual(datos.tratamientos[0].aplicaA, ['bif_blanco_sin_cil', 'bif_blanco_cil', 'bif_foto_cil']);
});

test('un id de lente igual al de una categoría es error', () => {
  const f = real();
  f.lentes = [...f.lentes, ['bifocal', 'bifocal', 'Repetido', '', '10', '', 'SI']];
  assert.ok(construir(f).errores.some(e => /ya lo usa una categoría/.test(e)));
});

test('una categoría inexistente es error', () => {
  const f = real();
  f.lentes = [...f.lentes, ['x_nuevo', 'no_existe', 'Nuevo', '', '10', '', 'SI']];
  const { errores } = construir(f);
  assert.ok(errores.some(e => /no existe en la pestaña Categorias/.test(e)));
});

test('un precio que no es número es error', () => {
  const f = real();
  f.lentes = f.lentes.map(r => (r[0] === 'vs_blanco' ? ['vs_blanco', 'vision_sencilla', 'Blanco', '', 'cuarenta', '', 'SI'] : r));
  const { errores } = construir(f);
  assert.ok(errores.some(e => /vs_blanco no es un número válido/.test(e)));
});

test('aplica_a con un lente desconocido es error y vacío también', () => {
  const f = real();
  f.tratamientos = [f.tratamientos[0], ['ar2', 'AR 2', '50', 'lente_fantasma', '', 'SI'], ['ar3', 'AR 3', '50', '', '', 'SI']];
  const { errores } = construir(f);
  assert.ok(errores.some(e => /lente_fantasma/.test(e)));
  assert.ok(errores.some(e => /aplica_a está vacío/.test(e)));
});

test('asterisco aplica a todos y activo NO oculta', () => {
  const f = real();
  f.tratamientos = [f.tratamientos[0], ['tinte', 'Tinte', '8', '*', '', 'SI'], ['viejo', 'Viejo', '5', '*', '', 'NO']];
  f.lentes = f.lentes.map(r => (r[0] === 'vs_blanco_ar' ? [...r.slice(0, 6), 'NO'] : r));
  const { datos, errores } = construir(f);
  assert.deepEqual(errores, []);
  assert.equal(datos.tratamientos.find(t => t.id === 'tinte').aplicaA, '*');
  assert.equal(datos.tratamientos.find(t => t.id === 'viejo'), undefined);
  assert.equal(datos.lentes.find(l => l.id === 'vs_blanco_ar'), undefined);
});

test('descuento máximo fuera de rango es error', () => {
  const f = real();
  f.parametros = f.parametros.map(r => (r[0] === 'descuento_max_pct' ? [r[0], '150', r[2]] : r));
  assert.ok(construir(f).errores.some(e => /descuento_max_pct/.test(e)));
});

test('parsePrecio acepta formatos comunes', () => {
  assert.equal(parsePrecio('$1,250.50'), 1250.5);
  assert.equal(parsePrecio('25,50'), 25.5);
  assert.equal(parsePrecio('40.00'), 40);
  assert.equal(parsePrecio(''), null);
  assert.ok(Number.isNaN(parsePrecio('abc')));
});

test('parseCSV maneja comillas y comas dentro del texto', () => {
  const f = parseCSV('a,b\n"uno, dos","dice ""hola"""\n');
  assert.deepEqual(f[1], ['uno, dos', 'dice "hola"']);
});
