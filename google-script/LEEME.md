# Asistencia QR, todo en Google

No necesita GitHub ni otro alojamiento: son dos archivos que se pegan en Apps Script.

## Instalación

1. Cree una hoja nueva en Google Sheets y abra **Extensiones > Apps Script**.
2. En el archivo que aparece (`Código.gs`), borre todo y pegue el contenido de `Codigo.gs`.
   En la línea `var COLEGIO`, escriba el nombre de su colegio.
3. Toque **+ > HTML** y llame al archivo `Index` (con I mayúscula, sin `.html`). Borre lo que
   trae y pegue el contenido de `Index.html`. Es largo: use Ctrl+A y Ctrl+C para copiarlo completo.
4. Guarde. En **Configuración del proyecto** (el engranaje), revise la zona horaria.
5. Recargue la hoja de cálculo. En el menú **Asistencia QR** elija **1. Preparar hojas** y
   acepte los permisos. Google avisa que no está verificado porque el programa es suyo:
   Configuración avanzada > Ir al proyecto.
6. Llene las hojas:

| Hoja | Qué escribir |
|---|---|
| Estudiantes | Nombre completo y Grupo. Deje vacío el Código. |
| Docentes | Usuario (corto, sin espacios) y Nombre. Deje vacía la Clave. En Rol, `administrador` solo para quien deba ver todas las clases y el informe mensual. |
| Clases | Una fila por clase: Usuario del docente, Materia y Grupo (escrito igual que en Estudiantes). |

7. Menú **Asistencia QR > 2. Generar códigos y claves faltantes**.
8. En Apps Script: **Implementar > Nueva implementación > Aplicación web**. Ejecutar como **Yo**;
   acceso **Cualquier usuario**. Copie la dirección que termina en `/exec`: esa es la aplicación.
9. Envíela a los docentes con su usuario y clave.

Si después cambia un archivo: **Implementar > Administrar implementaciones > Editar > Nueva
versión**. Así la dirección no cambia.

## Uso

- Elija la clase y toque **Tomar foto de los carnés**. En una foto caben varios: por ejemplo,
  los de una fila de puestos sobre una mesa, sin que se tapen y con buena luz.
- Compruebe en **Faltan** quién no quedó. Repita la foto o toque **Marcar**; nada se duplica.
- Si Google permite el video en vivo en su teléfono, aparecerá la cámara y bastará con pasar
  los carnés uno tras otro.
- Los carnés se imprimen desde un computador, en **Ver e imprimir carnés QR**.
- Las faltas y porcentajes se calculan en la hoja: **Asistencia QR > Actualizar resumen de asistencia**.

## Diferencias con la versión de GitHub Pages

- Google restringe la cámara en vivo dentro de sus páginas, por eso se usa la foto.
- Para abrirla hace falta internet. Si la señal se cae con la clase ya abierta, puede seguir
  marcando, pero no cierre la página hasta que desaparezca el aviso "por enviar".
- Google muestra arriba un aviso de que la aplicación la creó otro usuario. Es normal.
- Si el teléfono tiene varias cuentas de Google y la página da error, ábrala en una ventana de incógnito.

Lo demás (un registro por materia y día, carnés perdidos, privacidad) está en
"Conviene saber" del [LEEME principal](../LEEME.md).
