// Ejecuta servidor/Codigo.gs con una imitación mínima de Google Sheets y sirve la app.
const fs = require('fs'), path = require('path'), vm = require('vm'), http = require('http'), crypto = require('crypto');
class Rango {
  constructor(h, f, c, n = 1, m = 1) {
    if (f < 1 || c < 1 || n < 1 || m < 1 || f + n - 1 > h.max) throw new Error(`Rango fuera de la hoja ${f},${c},${n},${m}`);
    Object.assign(this, { h, f, c, n, m });
  }
  getDisplayValues() { return Array.from({ length: this.n }, (_, i) => Array.from({ length: this.m }, (_, j) => String((this.h.d[this.f - 1 + i] || [])[this.c - 1 + j] ?? ''))); }
  setValues(v) {
    if (v.length !== this.n || v.some(r => r.length !== this.m)) throw new Error('Tamaño distinto');
    v.forEach((r, i) => r.forEach((x, j) => { while (this.h.d.length < this.f + i) this.h.d.push([]); this.h.d[this.f - 1 + i][this.c - 1 + j] = x; }));
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat() { return this; } setFontWeight() { return this; }
}
class Hoja {
  constructor() { this.d = []; this.max = 1000; }
  getRange(...a) { return new Rango(this, ...a); }
  getLastRow() { let n = this.d.length; while (n && !this.d[n - 1].some(x => x !== '' && x != null)) n--; return n; }
  getMaxRows() { return this.max; } insertRowsAfter(_, n) { this.max += n; }
  deleteRow(n) { this.d.splice(n - 1, 1); this.max--; } setFrozenRows() {} clear() { this.d = []; }
}
function crear() {
  const hojas = {}, cache = {};
  const libro = { getSheetByName: n => hojas[n] || null, insertSheet: n => (hojas[n] = new Hoja()) };
  const fmt = (d, tz, f) => { const p = n => String(n).padStart(2, '0'); const dia = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; return f.length > 10 ? `${dia} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` : dia; };
  const g = {
    console, SpreadsheetApp: { getActiveSpreadsheet: () => libro, flush() {}, getUi() { if (g.enWeb) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); return {}; } },
    HtmlService: { createHtmlOutputFromFile(n) { return this.createHtmlOutput(fs.readFileSync(path.join(__dirname, `../google-script/${n}.html`), 'utf8')); },
      createHtmlOutput: t => ({ t, getContent() { return t; }, setTitle() { return this; }, addMetaTag(n, c) { this.meta = c; return this; } }) },
    ScriptApp: { getService: () => ({ getUrl: () => `https://script.google.com/macros/s/AKfycb${'xZ7q'.repeat(16)}Ab/exec` }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    Utilities: { getUuid: () => crypto.randomUUID(), formatDate: fmt }, Session: { getScriptTimeZone: () => 'x' },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ t, setMimeType() { return this; } }) }
  };
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../servidor/Codigo.gs'), 'utf8'), g);
  const post = o => JSON.parse(g.doPost({ postData: { contents: JSON.stringify(o) } }).t);
  return { g, hojas, post };
}
function sembrar(s) {
  s.g.prepararHojas();
  const pon = (n, filas) => s.hojas[n].getRange(2, 1, filas.length, filas[0].length).setValues(filas);
  pon('Estudiantes', [['', 'Pérez, Ana', '7A'], ['', 'Ñáñez, José', '7A '], ['', 'Zapata, Luz', '7B'], ['', 'Otro, Leo', '8C']]);
  pon('Docentes', [['marta', 'Marta Gil', '', ''], ['pedro', 'Pedro Paz', '', ''], ['coord', 'Coordinación', '', 'Coordinador']]);
  pon('Clases', [['marta', 'Inglés', '7A'], ['marta', 'Inglés', '7B'], ['pedro', 'Matemática', '7A']]);
  s.g.generarFaltantes();
  const clave = u => s.hojas.Docentes.d.find(f => f[0] === u)[2];
  const codigo = i => s.hojas.Estudiantes.d[i + 1][0];
  return { clave, codigo };
}
function servir(s, puerto) {
  const tipos = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
  const srv = http.createServer((q, r) => {
    if (q.url.startsWith('/google')) { // imita la página de Google: marcos aislados de otro origen y sin permiso de cámara
      r.setHeader('Content-Type', 'text/html');
      return r.end(`<meta name="viewport" content="width=device-width"><style>*{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe sandbox="allow-downloads allow-forms allow-modals allow-popups allow-same-origin allow-scripts" src="http://127.0.0.1:${puerto}/interior${new URL(q.url, 'http://x').search}"></iframe>`);
    }
    if (q.url.startsWith('/interior')) {
      const puente = `<script>window.google={script:{run:(()=>{const c=(ok,no)=>({withSuccessHandler:f=>c(f,no),withFailureHandler:f=>c(ok,f),atender:t=>{fetch('/exec',{method:'POST',body:t}).then(r=>r.text()).then(ok,no)}});return c()})()}}</script>`;
      r.setHeader('Content-Type', 'text/html; charset=utf-8');
      return r.end(s.g.doGet({ parameter: Object.fromEntries(new URL(q.url, 'http://x').searchParams) }).t.replace('<head>', () => '<head>' + puente));
    }
    if (q.method === 'POST') { let b = ''; q.on('data', x => b += x).on('end', () => { r.setHeader('Content-Type', 'application/json'); r.end(s.g.doPost({ postData: { contents: b } }).t); }); return; }
    const ruta = q.url.split('?')[0].replace(/^\/$/, '/index.html');
    if (ruta === '/config.js' && s) { r.setHeader('Content-Type', 'text/javascript'); return r.end(`window.CONFIG={servidor:${JSON.stringify(srv.demo ? '' : `http://localhost:${puerto}/exec`)},colegio:'Colegio de prueba'}`); }
    const f = path.join(__dirname, '../app', path.normalize(ruta));
    if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', tipos[f.split('.').pop()] || 'text/plain'); r.end(fs.readFileSync(f));
  });
  return new Promise(ok => srv.listen(puerto, () => ok(srv)));
}
module.exports = { crear, sembrar, servir };
