// node pruebas/google.e2e.js <carpeta temporal>  Versión solo Google, dentro de un marco como el de Google.
const { chromium } = require('playwright'), A = require('node:assert/strict');
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const { crear, sembrar, servir } = require('./simulador');
const qrcode = require('../app/lib/qrcode.js'), T = path.resolve(process.argv[2]);
(async () => {
  const s = crear(), { clave } = sembrar(s), N = 12;
  s.hojas.Estudiantes.getRange(6, 1, N, 3).setValues(Array.from({ length: N }, (_, i) => ['', `Alumno ${i + 1}`, '9A']));
  s.hojas.Clases.getRange(5, 1, 1, 3).setValues([['marta', 'Inglés', '9A']]);
  s.g.generarFaltantes(); s.g.enWeb = true;
  const cods = s.hojas.Estudiantes.d.slice(5).map(f => f[0]), luz = s.hojas.Estudiantes.d[3][0];
  const matriz = t => { const q = qrcode(0, 'M'); q.addData(t); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +q.isDark(i, j))); };
  fs.writeFileSync(`${T}/m.json`, JSON.stringify([...cods, luz].map(c => `${s.g.ScriptApp.getService().getUrl()}?c=${c}`).map(matriz)));
  execFileSync('python3', ['-c', `
import json,sys,random
from PIL import Image,ImageFilter
T=sys.argv[1];Q=json.load(open(T+'/m.json'));random.seed(4)
def foto(ids,cols,lado,nombre,W=3000,H=4000):
    f=Image.new('RGB',(W,H),(150,120,95))
    for k,i in enumerate(ids):
        q=Q[i];n=len(q);im=Image.new('L',(n+8,n+8),255)
        for a in range(n):
            for b in range(n):
                if q[a][b]: im.putpixel((b+4,a+4),25)
        carne=Image.new('L',(int(lado*1.6),lado),245);carne.paste(im.resize((lado,lado),0),(0,0))
        carne=carne.convert('RGBA').rotate(random.uniform(-14,14),expand=True,resample=3)
        f.paste(carne,(80+(k%cols)*(W//cols),120+(k//cols)*(H//(-(-len(ids)//cols)))),carne)
    f.filter(ImageFilter.GaussianBlur(2)).save(T+'/'+nombre,quality=80)
foto([0],1,1400,'uno.jpg');foto(range(6),2,760,'seis.jpg');foto(range(12),3,540,'doce.jpg');foto([12,0],1,1100,'mezcla.jpg');foto([],1,1,'nada.jpg')
`, T]);
  const srv = await servir(s, 8125), nav = await chromium.launch();
  const c = await nav.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'es-CO' }), p = await c.newPage(), errores = [];
  p.on('pageerror', e => errores.push(e.message));
  await p.goto('http://localhost:8125/google'); const f = p.frameLocator('iframe');
  await f.getByLabel('Usuario').fill('marta'); await f.getByLabel('Clave').fill(clave('marta')); await f.getByRole('button', { name: 'Entrar' }).click();
  await f.getByRole('button', { name: /9A/ }).click(); await f.getByRole('button', { name: 'Tomar foto de los carnés' }).waitFor();
  const reg = () => s.hojas.Registros.d.slice(1).length;
  const foto = async (n, texto) => {
    const [sel] = await Promise.all([p.waitForEvent('filechooser'), f.getByRole('button', { name: 'Tomar foto de los carnés' }).click()]);
    const t = Date.now(); await sel.setFiles(`${T}/${n}.jpg`); await f.locator('#resultado').getByText('Leyendo').waitFor({ timeout: 2000 }).catch(() => {});
    await f.locator('#resultado').filter({ hasNotText: 'Leyendo' }).waitFor({ timeout: 60000 });
    const r = await f.locator('#resultado').innerText(); console.log(n, `${Date.now() - t} ms`, JSON.stringify(r)); A.match(r, texto);
  };
  await foto('nada', /ningún código/); await foto('uno', /Alumno 1\nPresente/); await foto('uno', /Ya estaba/);
  await foto('seis', /Registrados: 5 de 6/); await foto('doce', /Registrados: 6 de 12/); await foto('mezcla', /Es del grupo 7B/);
  await p.screenshot({ path: `${T}/g-clase.png` });
  for (let i = 0; i < 60 && reg() < N; i++) await p.waitForTimeout(150);
  A.equal(reg(), N); A.equal(await f.getByText('Presentes (12)').count(), 1);
  const [d] = await Promise.all([p.waitForEvent('download'), f.getByRole('button', { name: 'Descargar lista' }).click()]); A.ok(await d.path());
  await p.reload(); await f.getByText('12 de 12').waitFor(); A.deepEqual(errores, []);
  console.log('ok foto');

  // El carné es un enlace: cada lectura con la cámara del teléfono abre otra pestaña
  const quien = i => s.hojas.Estudiantes.d[i + 1][0], filas = () => s.hojas.Registros.d.slice(1).map(x => `${x[3]}/${x[5]}`);
  const hasta = async (ok, m) => { for (let i = 0; i < 80; i++) { if (ok()) return; await p.waitForTimeout(150); } throw new Error(m + filas()); };
  const abrir = async (cod, ctx = c) => { const t = await ctx.newPage(); t.on('pageerror', e => errores.push(e.message)); await t.goto(`http://localhost:8125/google?c=${cod}`); return [t, t.frameLocator('iframe')]; };
  const ajeno = await nav.newContext(), [x1, x] = await abrir(quien(0), ajeno); // el propio estudiante
  await x.getByText('Solo el docente puede registrarlo').waitFor(); A.equal(reg(), N); await x1.close();
  let [t1, t] = await abrir(quien(0)); // es de 7A y la clase abierta es 9A: pregunta
  await t.getByText('¿A qué clase entra Pérez, Ana?').waitFor(); await t1.screenshot({ path: `${T}/g-pregunta.png` });
  await t.getByRole('button', { name: /Inglés.*7A/ }).click(); await t.getByText('Presente en Inglés').waitFor(); await t1.screenshot({ path: `${T}/g-enlace.png` });
  const [t2, v] = await abrir(quien(1)); await v.getByText('Presente en Inglés').waitFor(); // ya no pregunta
  await v.getByText('Presentes (2)').waitFor(); await hasta(() => filas().length === N + 2, 'enlace ');
  await t2.reload(); await v.getByText('¿Qué clase empieza?').waitFor(); // recargar no repite
  const [t3, w] = await abrir('NOEXISTE'); await w.getByText('Código no reconocido').waitFor(); A.equal(reg(), N + 2);
  // Dos lecturas seguidas sin red no se pisan
  await t.getByRole('button', { name: /Presentes/ }).click(); await v.getByRole('button', { name: /Inglés.*7B/ }).click(); await v.getByText('Faltan (1)').waitFor();
  await c.setOffline(true);
  await t.getByRole('button', { name: /Quitar a Pérez/ }).click(); await v.getByRole('button', { name: /Marcar presente a Zapata/ }).click();
  await c.setOffline(false); await hasta(() => filas().includes('Inglés/Zapata, Luz') && !filas().includes('Inglés/Pérez, Ana'), 'pestañas ');
  A.deepEqual(errores, []); console.log('ok carné como enlace'); await nav.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
