// node pruebas/app.e2e.js <carpeta temporal>   (requiere Playwright, ffmpeg y Python con Pillow)
const { chromium } = require('playwright'), A = require('node:assert/strict');
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const { crear, sembrar, servir } = require('./simulador');
const qrcode = require('../app/lib/qrcode.js'), T = path.resolve(process.argv[2]);
(async () => {
  const s = crear(), { clave, codigo } = sembrar(s), srv = await servir(s, 8123);
  const matriz = t => { const q = qrcode(0, 'M'); q.addData(t); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +q.isDark(i, j))); };
  fs.writeFileSync(`${T}/qr.json`, JSON.stringify([codigo(0), codigo(1), codigo(2), 'https://otra.cosa'].map(matriz)));
  execFileSync('python3', ['-c', `
import json,sys
from PIL import Image,ImageFilter
T=sys.argv[1];k=0
for q in json.load(open(T+'/qr.json')):
    n=len(q);im=Image.new('L',(n+8,n+8),255)
    [im.putpixel((j+4,i+4),0) for i in range(n) for j in range(n) if q[i][j]]
    im=im.resize((300,300),0).convert('RGBA').rotate(9+k*4,expand=True,resample=3)
    f=Image.new('RGB',(1280,720),(120,110,100));f.paste(im,(470,180),im);f.filter(ImageFilter.GaussianBlur(1.2)).save(f'{T}/f{k}.png');k+=1
`, T]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1/2', '-i', `${T}/f%d.png`, '-r', '10', '-pix_fmt', 'yuvj420p', `${T}/cam.mjpeg`]);
  const nav = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${T}/cam.mjpeg`] });
  const nuevo = async () => { const c = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['camera'], locale: 'es-CO' }); const p = await c.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); return [c, p]; };
  const entrar = async (p, u) => { await p.goto('http://localhost:8123/'); await p.getByLabel('Usuario').fill(u); await p.getByLabel('Clave').fill(clave(u)); await p.getByRole('button', { name: 'Entrar' }).click(); await p.getByText('¿Qué clase empieza?').waitFor(); };
  const reg = () => s.hojas.Registros.d.slice(1).map(r => `${r[3]}/${r[5]}/${r[7]}`).sort();
  const hasta = async (f, m) => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise(r => setTimeout(r, 150)); } throw new Error('No ocurrió: ' + m + ' ' + reg()); };

  const [c1, p] = await nuevo();
  await p.goto('http://localhost:8123/'); await p.screenshot({ path: `${T}/1-entrada.png` });
  await p.getByLabel('Usuario').fill('marta'); await p.getByLabel('Clave').fill('mala'); await p.getByRole('button', { name: 'Entrar' }).click();
  await p.getByText('Usuario o clave incorrectos').waitFor();
  await entrar(p, 'marta'); await p.screenshot({ path: `${T}/2-clases.png` });
  await p.getByRole('button', { name: /Inglés.*7A/ }).click();
  await p.getByText('Es del grupo 7B. No se registró.').waitFor(); await p.getByText('Código no reconocido').waitFor();
  await p.getByText(/Ya estaba registrado/).waitFor();
  await hasta(() => reg().length === 2, 'dos registros de inglés');
  A.deepEqual(reg(), ['Inglés/Pérez, Ana/QR', 'Inglés/Ñáñez, José/QR']);
  await p.getByRole('button', { name: 'Presentes (2)' }).click();
  await p.locator('.resultado b').filter({ hasText: 'Pérez' }).waitFor(); await p.screenshot({ path: `${T}/3-escaner.png` });
  console.log('ok escanear, otro grupo, desconocido, repetido');

  // El mismo carné en la clase de otro docente
  const [c2, q] = await nuevo(); await entrar(q, 'pedro'); await q.getByRole('button', { name: /Matemática/ }).click();
  await hasta(() => reg().length === 4, 'registros de matemática'); console.log('ok mismo carné en otra clase'); await c2.close();

  // Día sin registros y lista descargada
  await p.getByLabel('Ver otro día').fill('2026-01-15'); await p.getByText('Faltan (2)').waitFor(); A.equal(await p.locator('video').count(), 0);
  const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Descargar lista' }).click()]);
  A.match(fs.readFileSync(await d.path(), 'utf8'), /"Pérez, Ana";"Ausente";""/); console.log('ok otro día y descarga');

  // Sin internet: marcar a mano, recargar sin red, y enviar al volver
  await p.getByRole('button', { name: 'Volver' }).click();
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500);
  await c1.setOffline(true);
  await p.getByRole('button', { name: /Inglés.*7B/ }).click(); await p.getByText('Sin internet').waitFor();
  await p.getByText('Presentes (1)').waitFor(); await p.waitForTimeout(1500); A.equal(reg().length, 4);
  await p.reload(); await p.getByText('Sin internet').waitFor(); await p.getByText('1 de 1').waitFor();
  await c1.setOffline(false); await hasta(() => reg().includes('Inglés/Zapata, Luz/QR'), 'envío al volver la red'); console.log('ok sin internet');

  // Marca a mano y corrección (con la cámara tapada para que no vuelva a leer)
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError')); });
  await p.getByRole('button', { name: /Inglés.*7B/ }).click(); await p.getByText('El video en vivo está bloqueado').waitFor();
  await p.getByRole('button', { name: /Presentes/ }).click(); await p.getByRole('button', { name: /Quitar a Zapata/ }).click();
  await hasta(() => !reg().some(r => r.includes('Zapata')), 'quitar');
  await p.getByRole('button', { name: /Faltan/ }).click(); await p.getByRole('button', { name: /Marcar presente a Zapata/ }).click();
  await hasta(() => reg().includes('Inglés/Zapata, Luz/Manual'), 'marca manual'); console.log('ok a mano y quitar');

  // Clave cambiada: pide entrar y conserva lo pendiente
  s.hojas.Docentes.d[1][2] = 'NUEVA234';
  await p.getByRole('button', { name: /Presentes/ }).click(); await p.getByRole('button', { name: /Quitar a Zapata/ }).click();
  await p.getByText('Su clave cambió').waitFor(); await p.getByLabel('Clave').fill('NUEVA234'); await p.getByRole('button', { name: 'Entrar' }).click();
  await hasta(() => !reg().some(r => r.includes('Zapata')), 'pendiente tras cambio de clave'); console.log('ok cambio de clave');

  await p.getByRole('button', { name: /carnés/ }).click(); await p.screenshot({ path: `${T}/4-carnes.png` });
  await p.pdf({ path: `${T}/carnes.pdf`, preferCSSPageSize: true });
  A.deepEqual(p.errores, []);

  // Demostración, abierta como archivo
  const [c3, z] = await nuevo(); await z.goto('file://' + path.resolve(__dirname, '../app/index.html'));
  await z.getByRole('button', { name: 'Entrar a la demostración' }).click(); await z.screenshot({ path: `${T}/5-demo.png` });
  await z.getByRole('button', { name: /Español/ }).click(); await z.getByRole('button', { name: /Marcar presente a Acosta/ }).click(); await z.getByText('Presentes (1)').waitFor();
  await z.screenshot({ path: `${T}/6-demo-clase.png` }); A.deepEqual(z.errores, []); console.log('ok demostración'); await c3.close();
  await nav.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
