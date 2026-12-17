import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { leerUsuarios } from '../src/worker.js';

const USUARIOS = JSON.stringify({ maria: 'clave-maria', juan: 'clave-juan' });
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');
const assets = { fetch: async () => new Response('<html>ok</html>', { headers: { 'content-type': 'text/html' } }) };

async function llamar(headers = {}, env = { USUARIOS }, ruta = '/') {
  const request = new Request('https://calc.example' + ruta, { headers });
  return worker.fetch(request, { ASSETS: assets, ...env });
}

test('sin credenciales responde 401 con desafío', async () => {
  const res = await llamar();
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate'), /^Basic realm=/);
});

test('contraseña incorrecta responde 401', async () => {
  assert.equal((await llamar({ Authorization: basic('maria', 'mala') })).status, 401);
});

test('usuario inexistente responde 401', async () => {
  assert.equal((await llamar({ Authorization: basic('pedro', 'clave-maria') })).status, 401);
});

test('la clave de otro usuario no sirve', async () => {
  assert.equal((await llamar({ Authorization: basic('maria', 'clave-juan') })).status, 401);
});

test('credenciales correctas entregan la página', async () => {
  const res = await llamar({ Authorization: basic('juan', 'clave-juan') });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<html>ok</html>');
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
});

test('los archivos de datos también piden login', async () => {
  const res = await llamar({}, undefined, '/data/precios.json');
  assert.equal(res.status, 401);
});

test('la clave puede tener dos puntos', async () => {
  const env = { USUARIOS: JSON.stringify({ ana: 'a:b:c' }) };
  assert.equal((await llamar({ Authorization: basic('ana', 'a:b:c') }, env)).status, 200);
});

test('Authorization mal formado responde 401', async () => {
  assert.equal((await llamar({ Authorization: 'Basic %%%no-base64%%%' })).status, 401);
});

test('sin el secreto USUARIOS el sitio queda cerrado', async () => {
  for (const env of [{}, { USUARIOS: '' }, { USUARIOS: '   ' }]) {
    const res = await llamar({ Authorization: basic('x', '') }, env);
    assert.equal(res.status, 503, JSON.stringify(env));
    assert.match(await res.text(), /Falta configurar/);
  }
});

test('un secreto mal escrito también cierra el sitio, con un mensaje distinto', async () => {
  for (const env of [{ USUARIOS: 'no-es-json' }, { USUARIOS: '{}' }, { USUARIOS: '[]' }, { USUARIOS: '{"x":""}' }, { USUARIOS: "{'a':'b'}" }]) {
    const res = await llamar({ Authorization: basic('x', '') }, env);
    assert.equal(res.status, 503, JSON.stringify(env));
    assert.match(await res.text(), /no tiene el formato correcto/);
  }
});

test('leerUsuarios ignora entradas inválidas', () => {
  assert.deepEqual(leerUsuarios('{"a":"1","b":2,"":"x"}'), [['a', '1']]);
});

test('/api/yo devuelve el usuario de la sesión y exige login', async () => {
  assert.equal((await llamar({}, undefined, '/api/yo')).status, 401);
  const res = await llamar({ Authorization: basic('maria', 'clave-maria') }, undefined, '/api/yo');
  assert.deepEqual(await res.json(), { usuario: 'maria' });
});
