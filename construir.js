// Arma google-script/ a partir de app/ y servidor/.  Uso: npm i esbuild && node construir.js
const fs = require('fs'), { transformSync } = require('esbuild');
const leer = f => fs.readFileSync(`${__dirname}/${f}`, 'utf8');
const chico = f => transformSync(leer(f), { minify: true, charset: 'ascii', legalComments: 'none', target: 'es2020' }).code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const datosDe = (f, tipo) => fs.existsSync(`${__dirname}/app/logos/${f}`) ? `data:${tipo};base64,${fs.readFileSync(`${__dirname}/app/logos/${f}`).toString('base64')}` : '';
const logos = JSON.stringify({ iglesia: datosDe('iglesia.svg', 'image/svg+xml'), iglesiaBlanco: datosDe('iglesia-blanco.svg', 'image/svg+xml'), colegio: datosDe('colegio.png', 'image/png') });
const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<!-- Generado por construir.js. Incluye jsQR (Apache 2.0) y qrcode-generator (MIT, Kazuhiko Arase). -->
<style>
${leer('app/estilos.css')}</style>
</head>
<body>
<div id="app"></div>
<div id="aviso" role="status" aria-live="polite"></div>
<script>window.CONFIG = { servidor: "", colegio: "__COLEGIO__", logos: ${logos} };</script>
<script>${chico('app/lib/jsQR.js')}</script>
<script>${chico('app/lib/qrcode.js')}</script>
<script>${chico('app/app.js')}</script>
</body>
</html>
`;
fs.mkdirSync(`${__dirname}/google-script`, { recursive: true });
fs.writeFileSync(`${__dirname}/google-script/Index.html`, html);
fs.copyFileSync(`${__dirname}/servidor/Codigo.gs`, `${__dirname}/google-script/Codigo.gs`);
