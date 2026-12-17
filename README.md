# Calculadora de lentes

Página web para que los vendedores de la óptica coticen: lente, tratamientos que se suman por aparte, precio del aro y descuento en % o en dólares. Los precios incluyen IVA y la calculadora no lo muestra.

Los lentes se agrupan por categoría (visión sencilla, bifocales, multifocales) y cada uno trae su precio final. Si un lente tiene una condición en el precio, aparece un botón **i** con la nota (funciona con toque, mouse y teclado), y la nota del lente elegido también se ve en el resumen.

Todo corre gratis: un Worker de Cloudflare sirve la página y hace el login, y los precios vienen de una hoja de Google.

## Estructura

```
public/                 lo que se publica
  index.html            la calculadora
  data/precios.json     precios (se genera, no se edita a mano)
src/worker.js           login de todo el sitio y entrega de los archivos de public/
wrangler.jsonc          configuración del Worker
data/csv/               CSV descargados de la hoja de precios
scripts/build-precios.mjs   convierte los CSV en public/data/precios.json
test/                   pruebas del login y del script de precios
```

## Cambiar precios

La fuente es la hoja **Lista de precios - Calculadora de lentes** (la pestaña Instrucciones explica cada columna).

1. Edita los precios en la hoja.
2. En las pestañas Parametros, Categorias, Lentes y Tratamientos: Archivo, Descargar, Valores separados por comas (.csv).
3. Copia los cuatro archivos a `data/csv/`, reemplazando los anteriores.
4. Ejecuta `node scripts/build-precios.mjs`. Si hay un error en la hoja, el script dice en qué pestaña y renglón.
5. Haz commit y push. Cloudflare publica solo.

El descuento máximo sin autorización se cambia en la pestaña Parametros (`descuento_max_pct`). Si alguna vez la hoja tiene precios de prueba, pon `SI` en `precios_de_ejemplo` y la página muestra la etiqueta Precios de ejemplo.

En Tratamientos, `aplica_a` acepta id de lentes, id de categorías (por ejemplo `bifocal` incluye todos los bifocales, también los que agregues después) o `*` para todos.

Las notas son la columna `nota` de Lentes, Tratamientos y Categorias. Si está vacía, no aparece el botón.

## Publicar en Cloudflare

Usa un repositorio **privado**: `public/data/precios.json` y el historial de Git contienen los precios.

El proyecto es un Worker con archivos estáticos (`wrangler.jsonc`). En Cloudflare: Workers & Pages, Create, Import a repository, y elige este repo con el nombre `calculadora-precios-optica`. Cada push a `main` lo vuelve a publicar.

Después crea el secreto con los usuarios, en Settings, Variables and Secrets, tipo **Secret**, nombre `USUARIOS` (un usuario y una clave por vendedor):

```json
{"maria":"clave-larga-de-maria","juan":"clave-larga-de-juan"}
```

Guarda y despliega. Si el secreto falta o está mal escrito, el sitio responde 503 y queda cerrado. No se abre por error.

## Login

Los vendedores ven la ventana de usuario y contraseña del navegador (autenticación básica). El Worker revisa las credenciales antes de entregar cualquier archivo, incluidos los precios. Sin credenciales válidas no se descarga nada.

- Alta, baja o cambio de clave: edita el secreto `USUARIOS` en Cloudflare y vuelve a desplegar.
- El nombre del vendedor aparece arriba de la calculadora y como "Atendió: ..." en la cotización copiada.
- Para cerrar sesión hay que cerrar el navegador, o abrirlo en una ventana privada en equipos compartidos.
- Usa claves largas, distintas por persona. Si un vendedor se va, quita su usuario.
- Es un control básico. Sirve para que los precios no queden a la vista de cualquiera, pero un vendedor con acceso puede ver o compartir los precios. Si se necesita más (códigos por correo, registro de accesos), Cloudflare Access es gratis hasta 50 usuarios.

## Probar en local

```
cp .dev.vars.example .dev.vars    # y cambia las claves
npm run dev                       # abre http://localhost:8787
npm test                          # pruebas
```

`.dev.vars` está en `.gitignore`.
