// Devuelve el usuario con sesión iniciada. Lo usa la calculadora para escribir "Atendió: ..." en la cotización.
export function onRequest({ data }) {
  return Response.json({ usuario: data.usuario || '' }, { headers: { 'Cache-Control': 'no-store' } });
}
