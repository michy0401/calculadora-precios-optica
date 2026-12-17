// Login básico para todo el sitio (Cloudflare Pages Functions).
// Los usuarios viven en la variable secreta USUARIOS, por ejemplo:
//   {"maria":"clave-de-maria","juan":"clave-de-juan"}
// Si la variable no existe o está vacía, el sitio queda cerrado (no se abre por error).

const enc = new TextEncoder();

// Compara dos textos sin revelar por el tiempo de respuesta en qué posición difieren.
async function iguales(a, b) {
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const x = new Uint8Array(da), y = new Uint8Array(db);
  let dif = 0;
  for (let i = 0; i < x.length; i++) dif |= x[i] ^ y[i];
  return dif === 0;
}

export function leerUsuarios(raw) {
  try {
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const pares = Object.entries(o).filter(([u, p]) => u && typeof p === 'string' && p.length > 0);
    return pares.length ? pares : null;
  } catch {
    return null;
  }
}

function credenciales(request) {
  const m = (request.headers.get('Authorization') || '').match(/^Basic\s+(.+)$/i);
  if (!m) return null;
  try {
    const texto = new TextDecoder().decode(Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)));
    const i = texto.indexOf(':');
    return i > 0 ? { usuario: texto.slice(0, i), clave: texto.slice(i + 1) } : null;
  } catch {
    return null;
  }
}

const TEXTO = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };

export async function onRequest(context) {
  const { request, env, next, data } = context;

  const usuarios = leerUsuarios(env.USUARIOS);
  if (!usuarios) {
    return new Response('Falta configurar la variable USUARIOS en Cloudflare Pages.', { status: 503, headers: TEXTO });
  }

  const cred = credenciales(request);
  if (cred) {
    let encontrado = null;
    // Se revisan todos los usuarios siempre, para no filtrar cuáles existen.
    for (const [u, p] of usuarios) {
      const okU = await iguales(cred.usuario, u);
      const okP = await iguales(cred.clave, p);
      if (okU && okP) encontrado = u;
    }
    if (encontrado) {
      data.usuario = encontrado;
      const res = await next();
      const salida = new Response(res.body, res);
      salida.headers.set('Cache-Control', 'private, no-cache');
      salida.headers.set('X-Robots-Tag', 'noindex, nofollow');
      return salida;
    }
  }

  return new Response('Acceso restringido. Ingresa tu usuario y contraseña.', {
    status: 401,
    headers: { ...TEXTO, 'WWW-Authenticate': 'Basic realm="Calculadora de lentes", charset="UTF-8"' },
  });
}
