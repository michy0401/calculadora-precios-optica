# Calculadora de lentes

Página web para que los vendedores de la óptica coticen: tipo de lente, tratamientos, precio del aro y descuento en % o en dólares. Los precios incluyen IVA y la calculadora no lo muestra.

Todo corre gratis: página estática en Cloudflare Pages, login con Pages Functions y precios en una hoja de Google.

## Estructura

```
public/                 lo que se publica
  index.html            la calculadora
  data/precios.json     precios (se genera, no se edita a mano)
functions/
  _middleware.js        login de todo el sitio
  api/yo.js             devuelve el usuario con sesión
data/csv/               CSV descargados de la hoja de precios
scripts/build-precios.mjs   convierte los CSV en public/data/precios.json
test/                   pruebas del login
```

## Cambiar precios

La fuente es la hoja **Lista de precios - Calculadora de lentes** (la pestaña Instrucciones explica cada columna).

1. Edita los precios en la hoja.
2. En las pestañas Parametros, Lentes y Tratamientos: Archivo, Descargar, Valores separados por comas (.csv).
3. Copia los tres archivos a `data/csv/`, reemplazando los anteriores.
4. Ejecuta `node scripts/build-precios.mjs`. Si hay un error en la hoja, el script dice en qué pestaña y renglón.
5. Haz commit y push. Cloudflare publica solo.

El descuento máximo sin autorización se cambia en la pestaña Parametros (`descuento_max_pct`). Cuando cargues los precios reales, pon `NO` en `precios_de_ejemplo` para quitar la etiqueta de ejemplo.

## Publicar en Cloudflare Pages

Usa un repositorio **privado**: `public/data/precios.json` y el historial de Git contienen los precios.

1. En Cloudflare: Workers & Pages, Create, Pages, Connect to Git, y elige este repo.
2. Framework preset: None. Build command: vacío. Build output directory: `public`.
3. En Settings, Variables and Secrets, crea el secreto `USUARIOS` con este formato (un usuario y una clave por vendedor):

```json
{"maria":"clave-larga-de-maria","juan":"clave-larga-de-juan"}
```

4. Vuelve a desplegar para que tome la variable.

Si `USUARIOS` falta o está mal escrita, el sitio responde 503 y queda cerrado. No se abre por error.

## Login

Los vendedores ven la ventana de usuario y contraseña del navegador (autenticación básica). El servidor revisa las credenciales antes de entregar cualquier archivo, incluidos los precios. Sin credenciales válidas no se descarga nada.

- Alta, baja o cambio de clave: edita `USUARIOS` en Cloudflare y vuelve a desplegar.
- El nombre del vendedor aparece arriba de la calculadora y como "Atendió: ..." en la cotización copiada.
- Para cerrar sesión hay que cerrar el navegador, o abrirlo en una ventana privada en equipos compartidos.
- Usa claves largas, distintas por persona. Si un vendedor se va, quita su usuario.
- Es un control básico. Sirve para que los precios no queden a la vista de cualquiera, pero un vendedor con acceso puede ver o compartir los precios. Si se necesita más (códigos por correo, registro de accesos), Cloudflare Access es gratis hasta 50 usuarios.

## Probar en local

```
cp .dev.vars.example .dev.vars    # y cambia las claves
npm run dev                       # abre http://localhost:8788
npm test                          # pruebas del login
```

`.dev.vars` está en `.gitignore`.
