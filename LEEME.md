# Asistencia QR (página en GitHub Pages)

> ¿Prefiere tener todo en Google? Vea [google-script/LEEME.md](google-script/LEEME.md).

El docente abre la aplicación en su teléfono, elige la clase y escanea el carné de cada
estudiante. Queda guardada la hora de entrada. El mismo carné sirve en todas las clases del día.

## Probarla ya (sin instalar nada)

Agregue `?demo` al final de la dirección de la aplicación. Entra en modo demostración,
con estudiantes inventados, sin tocar sus datos. En "Ver e imprimir carnés QR" hay códigos:
tómeles una foto con el teléfono y muéstrela a la cámara.

## Instalación (una sola vez)

### 1. La hoja de cálculo, donde se guarda todo

1. Cree una hoja nueva en Google Sheets con la cuenta que administrará la información.
2. Menú **Extensiones > Apps Script**. Borre lo que aparece, pegue todo el contenido de
   `servidor/Codigo.gs`, cambie `COLEGIO` por el nombre de su colegio y guarde.
3. En **Configuración del proyecto** (el engranaje), revise que la zona horaria sea la suya.
4. Recargue la hoja. Aparece el menú **Asistencia QR**. Elija **1. Preparar hojas** y acepte
   los permisos. Es su propio programa, por eso Google avisa que no está verificado:
   Configuración avanzada > Ir al proyecto.
5. Llene las hojas (puede pegar desde Excel):

| Hoja | Qué escribir |
|---|---|
| Estudiantes | Nombre completo y Grupo. Deje vacío el Código. |
| Docentes | Usuario (corto, sin espacios) y Nombre. Deje vacía la Clave. En Rol escriba `administrador` solo a quien deba ver todas las clases y el informe mensual. |
| Clases | Una fila por cada clase: Usuario del docente, Materia y Grupo. |

6. Menú **Asistencia QR > 2. Generar códigos y claves faltantes**.

El grupo debe escribirse igual en Estudiantes y en Clases (`7A` y `7-A` son distintos).

### 2. Publicar el servidor

1. En Apps Script: **Implementar > Nueva implementación > Aplicación web**.
2. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**.
   (Los datos solo se entregan con usuario y clave.)
3. Copie la dirección que termina en `/exec` y péguela en `app/config.js`:

```js
servidor: 'https://script.google.com/macros/s/.../exec',
```

Si después cambia `Codigo.gs`, use **Administrar implementaciones > Editar > Nueva versión**;
así la dirección no cambia.

### 3. Publicar la aplicación

Los teléfonos solo permiten usar la cámara en páginas `https`. GitHub Pages la da gratis:

1. En una cuenta gratuita el repositorio debe ser público: **Settings > General > Danger Zone >
   Change visibility**. Aquí no hay datos de estudiantes ni claves; están solo en su hoja.
2. **Settings > Pages**. En Source elija **Deploy from a branch**, rama `main`, carpeta
   `/ (root)`, y guarde.
3. En unos minutos esa misma página muestra la dirección de la aplicación.

`app/config.js` se puede editar en GitHub (el lápiz); al guardar, la página se actualiza sola.

Envíe la dirección a los docentes. Cada uno la abre, entra con su usuario y clave y elige
**Agregar a pantalla de inicio** en el menú del navegador.

### 4. Los carnés

Desde un computador, entre como administrador, abra **Ver e imprimir carnés QR**, elija el
grupo e imprima. Cada carné tiene el tamaño de una tarjeta bancaria.

## Uso diario

- Elija la clase y pase los carnés uno tras otro. Verde: registrado. Amarillo: ya estaba.
  Rojo: es de otro grupo o el código no se reconoce, y no se registra.
- La pestaña **Faltan** muestra a los ausentes. Si alguien olvidó el carné, toque **Marcar**.
- Sin internet se sigue escaneando. Las marcas se envían al recuperar la señal, con la
  aplicación abierta.
- **Ver otro día** consulta fechas anteriores. **Descargar lista** la guarda para Excel.
- En la hoja, **Actualizar resumen de asistencia** calcula clases dictadas, asistencias, faltas
  y porcentaje por estudiante y materia.

## Informes

- **Informe mensual** (solo administrador): porcentaje general, por grado y por grupo, y los
  estudiantes que más asisten. Se puede imprimir o descargar para Excel.
- **Mejor asistencia** (todos los docentes): los 10 primeros de cada una de sus clases.
- El grado sale del nombre del grupo: `7A`, `7-1` y `701` son de grado 7; `1101`, de 11.
- El porcentaje compara las asistencias con las posibles (días en que se pasó lista por los
  estudiantes del grupo). A quien ingresó a mitad de mes le cuentan todos los días del mes.

## Logos

Están en `app/logos`. El del colegio debe llamarse `colegio.png` (cuadrado, fondo transparente,
unos 500 x 500 píxeles): con **Add file > Upload files** en GitHub aparece solo en la
aplicación y los carnés. El símbolo de la Iglesia proviene de `alps-library`, la biblioteca de
diseño de adventistchurch; es una marca registrada y su uso sigue las normas de
identity.adventist.org.

## Conviene saber

- Hay un registro por estudiante, materia y día. Si una materia se dicta en dos bloques
  separados el mismo día y necesita contar ambos, escríbalos como dos materias
  (`Inglés bloque 1`, `Inglés bloque 2`).
- Un día cuenta como clase dictada si hubo al menos un registro.
- Si un estudiante pierde el carné, borre su Código y genere uno nuevo: el anterior deja de
  servir. Hágalo pronto, porque el resumen cuenta por código y los registros previos quedan con el viejo.
  Si solo quiere reponer el carné, vuelva a imprimir el mismo.
- No ordene la hoja Registros; para analizar, use una copia o una vista de filtro.
- El QR contiene un código al azar, sin datos personales. Aun así, alguien podría mostrar la foto
  del carné de un compañero: el nombre aparece en grande para que el docente lo compruebe.
- La hoja tiene las claves y datos de menores: compártala solo con quien la administra.

## Pruebas (para programadores)

`node --test pruebas/servidor.test.js` y `node pruebas/app.e2e.js <carpeta temporal>`.
La versión de Google se prueba con `node pruebas/google.e2e.js <carpeta temporal>`.
Usan una imitación de Google Sheets. Librerías incluidas: jsQR (Apache 2.0) y qrcode-generator (MIT).
