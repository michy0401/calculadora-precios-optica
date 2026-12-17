import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest, leerUsuarios } from '../functions/_middleware.js';
import { onRequest as yo } from '../functions/api/yo.js';

const USUARIOS = JSON.stringify({ maria: 'clave-maria', juan: 'clave-juan' });
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');

async function llamar(headers = {}, env = { USUARIOS }) {
  const data = {};
  const request = new Request('https://calc.example/', { headers });
  const res = await onRequest({ request, env, data, next: async () => new Response('<html>ok</html>', { headers: { 'content-type': 'text/html' } }) });
  return { res, data };
}

test('sin credenciales responde 401 con desafío', async () => {
  const { res } = await llamar();
  assert.equal(res.status, 401);
  assert.match(res.headers.get('www-authenticate'), /^Basic realm=/);
});

test('contraseña incorrecta responde 401', async () => {
  const { res } = await llamar({ Authorization: basic('maria', 'mala') });
  assert.equal(res.status, 401);
});

test('usuario inexistente responde 401', async () => {
  const { res } = await llamar({ Authorization: basic('pedro', 'clave-maria') });
  assert.equal(res.status, 401);
});

test('la clave de otro usuario no sirve', async () => {
  const { res } = await llamar({ Authorization: basic('maria', 'clave-juan') });
  assert.equal(res.status, 401);
});

test('credenciales correctas dejan pasar y guardan el usuario', async () => {
  const { res, data } = await llamar({ Authorization: basic('juan', 'clave-juan') });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '<html>ok</html>');
  assert.equal(data.usuario, 'juan');
  assert.equal(res.headers.get('cache-control'), 'private, no-cache');
});

test('la clave puede tener dos puntos', async () => {
  const env = { USUARIOS: JSON.stringify({ ana: 'a:b:c' }) };
  const { res } = await llamar({ Authorization: basic('ana', 'a:b:c') }, env);
  assert.equal(res.status, 200);
});

test('Authorization mal formado responde 401', async () => {
  const { res } = await llamar({ Authorization: 'Basic %%%no-base64%%%' });
  assert.equal(res.status, 401);
});

test('sin la variable USUARIOS el sitio queda cerrado', async () => {
  for (const env of [{}, { USUARIOS: '' }, { USUARIOS: 'no-es-json' }, { USUARIOS: '{}' }, { USUARIOS: '[]' }, { USUARIOS: '{"x":""}' }]) {
    const { res } = await llamar({ Authorization: basic('x', '') }, env);
    assert.equal(res.status, 503, JSON.stringify(env));
  }
});

test('leerUsuarios ignora entradas inválidas', () => {
  assert.deepEqual(leerUsuarios('{"a":"1","b":2,"":"x"}'), [['a', '1']]);
});

test('api/yo devuelve el usuario de la sesión', async () => {
  const res = yo({ data: { usuario: 'maria' } });
  assert.deepEqual(await res.json(), { usuario: 'maria' });
});
