// Login básico para todo el sitio (Cloudflare Workers con archivos estáticos).
// Los usuarios viven en el secreto USUARIOS, por ejemplo:
//   {"maria":"clave-de-maria","juan":"clave-de-juan"}
// Si el secreto no existe o está vacío, el sitio queda cerrado (no se abre por error).
// Todas las solicitudes pasan primero por aquí (run_worker_first), incluidos los archivos de public/.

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

// Devuelve { estado: 'sin_config' | 'mal_config' | 'no' | 'ok', usuario? }
export async function autenticar(request, env) {
  const crudo = typeof env.USUARIOS === 'string' ? env.USUARIOS.trim() : '';
  if (!crudo) return { estado: 'sin_config' };
  const usuarios = leerUsuarios(crudo);
  if (!usuarios) return { estado: 'mal_config' };
  const cred = credenciales(request);
  if (!cred) return { estado: 'no' };
  let encontrado = null;
  // Se revisan todos los usuarios siempre, para no filtrar cuáles existen.
  for (const [u, p] of usuarios) {
    const okU = await iguales(cred.usuario, u);
    const okP = await iguales(cred.clave, p);
    if (okU && okP) encontrado = u;
  }
  return encontrado ? { estado: 'ok', usuario: encontrado } : { estado: 'no' };
}

const TEXTO = { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' };

export default {
  async fetch(request, env) {
    const a = await autenticar(request, env);

    if (a.estado === 'sin_config') {
      return new Response('Falta configurar el secreto USUARIOS en Cloudflare.', { status: 503, headers: TEXTO });
    }
    if (a.estado === 'mal_config') {
      return new Response('El secreto USUARIOS existe, pero no tiene el formato correcto. Debe ser JSON, por ejemplo {"maria":"clave"}, con comillas dobles.', { status: 503, headers: TEXTO });
    }
    if (a.estado !== 'ok') {
      return new Response('Acceso restringido. Ingresa tu usuario y contraseña.', {
        status: 401,
        headers: { ...TEXTO, 'WWW-Authenticate': 'Basic realm="Calculadora de lentes", charset="UTF-8"' },
      });
    }

    // Usuario con sesión iniciada: lo usa la calculadora para escribir "Atendió: ..." en la cotización.
    if (new URL(request.url).pathname === '/api/yo') {
      return Response.json({ usuario: a.usuario }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const res = await env.ASSETS.fetch(request);
    const salida = new Response(res.body, res);
    salida.headers.set('Cache-Control', 'private, no-cache');
    salida.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return salida;
  },
};
