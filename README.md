# asistencia-qr

Toma de asistencia escaneando el carné QR de cada estudiante con el teléfono del docente.
Los registros se guardan en Google Sheets.

Hay dos versiones, con la misma hoja de cálculo:

| | Dónde vive | Cómo escanea |
|---|---|---|
| [Solo Google](google-script/LEEME.md) | Todo en Google Apps Script | Foto de uno o varios carnés (video en vivo si Google lo permite) |
| [Con GitHub Pages](LEEME.md) | La página en GitHub, los datos en Google | Video en vivo, y abre sin internet |

La carpeta `google-script` se genera con `construir.js`; los cambios se hacen en `app` y `servidor`.

<img src="pantalla-escaner.png" width="300" alt="Pantalla de escaneo">
