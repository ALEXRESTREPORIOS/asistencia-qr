'use strict';
/* Asistencia QR. Cada lectura se guarda primero en el teléfono y luego se envía,
   de modo que escanear nunca espera a la red ni se pierde si no hay señal. */

const SERVIDOR = (window.CONFIG.servidor || '').trim();
// Dentro de Google Apps Script la página habla con el servidor por google.script.run.
const EN_GOOGLE = !!(window.google && google.script && google.script.run);
const DEMO = !SERVIDOR && !EN_GOOGLE;
const raiz = document.getElementById('app');

/* ---------- Utilidades ---------- */

function h(tipo, props, ...hijos) {
  const el = document.createElement(tipo);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...hijos.flat().filter(x => x != null && x !== false));
  return el;
}
const dos = n => String(n).padStart(2, '0');
const hoy = (d = new Date()) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const horaAhora = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(dos).join(':'); };
function hora12(t) {
  const [hh, mm] = t.split(':');
  return `${hh % 12 || 12}:${mm} ${hh < 12 ? 'a. m.' : 'p. m.'}`;
}
function fechaLarga(f) {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
}
let relojAviso;
function aviso(texto) {
  const el = document.getElementById('aviso');
  el.textContent = texto;
  el.classList.add('ver');
  clearTimeout(relojAviso);
  relojAviso = setTimeout(() => el.classList.remove('ver'), 4500);
}

/* ---------- Datos guardados en el teléfono ---------- */

const PRE = DEMO ? 'asisqr-demo:' : 'asisqr:';
let sinDisco = false;
const guardado = {
  leer(k, defecto) {
    try { return JSON.parse(localStorage.getItem(PRE + k)) ?? defecto; } catch (_) { return defecto; }
  },
  // Si el navegador no deja guardar, la aplicación sigue funcionando en memoria.
  poner(k, v) { try { localStorage.setItem(PRE + k, JSON.stringify(v)); } catch (_) { sinDisco = true; } },
  quitar(k) { try { localStorage.removeItem(PRE + k); } catch (_) {} }
};
let sesion = guardado.leer('sesion', null); // {usuario, clave}
let datos = null;                           // {docente, clases, estudiantes}
let cola = [];                              // marcas por enviar
let marcas = {};                            // {"fecha|clase": {codigo: {hora, metodo}}}
let vista = { nombre: 'entrada' };

// Todo va separado por usuario: dos docentes pueden compartir un teléfono.
const deUsuario = k => `${k}:${sesion.usuario}`;
function cargarUsuario() {
  datos = guardado.leer(deUsuario('datos'), null);
  cola = guardado.leer(deUsuario('cola'), []);
  marcas = guardado.leer(deUsuario('marcas'), {});
  const limite = hoy(new Date(Date.now() - 30 * 864e5));
  const pendientes = new Set(cola.map(o => `${o.fecha}|${o.claseId}`));
  for (const k of Object.keys(marcas)) if (k.slice(0, 10) < limite && !pendientes.has(k)) delete marcas[k];
}
function guardarMarcas() {
  guardado.poner(deUsuario('cola'), cola);
  guardado.poner(deUsuario('marcas'), marcas);
}
// Cada carné escaneado con la cámara del teléfono abre otra pestaña: antes de cambiar algo
// se vuelve a leer lo guardado, para no pisar lo que anotó otra pestaña.
function recargar() {
  if (sinDisco) return;
  cola = guardado.leer(deUsuario('cola'), cola);
  marcas = guardado.leer(deUsuario('marcas'), marcas);
}
const marcasDe = (fecha, claseId) => marcas[`${fecha}|${claseId}`] || (marcas[`${fecha}|${claseId}`] = {});
const delGrupo = g => datos.estudiantes.filter(e => e.grupo === g).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

const DATOS_DEMO = () => {
  const n7a = ['Acosta Ruiz, Valentina', 'Bedoya Marín, Santiago', 'Cárdenas Gil, Mariana', 'Díaz Ospina, Samuel',
    'Escobar León, Isabella', 'Franco Mejía, Emiliano', 'Gómez Arias, Luciana', 'Herrera Peña, Matías'];
  const n7b = ['Jaramillo Soto, Antonia', 'López Cano, Nicolás', 'Muñoz Vera, Gabriela', 'Núñez Parra, Tomás'];
  const est = (l, g) => l.map((nombre, i) => ({ codigo: `EDEMO${g}${dos(i + 1)}`, nombre, grupo: g }));
  const cl = (materia, grupo) => ({ id: `${materia}|${grupo}`, materia, grupo });
  return {
    docente: { nombre: 'Docente de prueba', coordinador: false },
    clases: [cl('Inglés', '7A'), cl('Matemática', '7A'), cl('Español', '7A'), cl('Inglés', '7B')],
    estudiantes: [...est(n7a, '7A'), ...est(n7b, '7B')]
  };
};

/* ---------- Comunicación con el servidor ---------- */

function pedirEnGoogle(texto) {
  return new Promise((ok, no) => {
    if (!navigator.onLine) return no(new Error('sin red'));
    setTimeout(() => no(new Error('tiempo')), 40000);
    google.script.run.withSuccessHandler(t => ok(JSON.parse(t))).withFailureHandler(no).atender(texto);
  });
}
async function pedir(accion, extra) {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 40000);
  const cuerpo = JSON.stringify({ accion, usuario: sesion.usuario, clave: sesion.clave, ...extra });
  let r;
  try {
    if (EN_GOOGLE) r = await pedirEnGoogle(cuerpo);
    else {
    // text/plain evita la consulta previa CORS, que Apps Script no responde.
    const resp = await fetch(SERVIDOR, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: control.signal,
      body: cuerpo
    });
    r = await resp.json();
    }
  } catch (_) {
    throw Object.assign(new Error('No hay conexión con el servidor'), { codigo: 'red' });
  } finally { clearTimeout(reloj); }
  if (!r.ok) throw Object.assign(new Error(r.error), { codigo: r.codigo });
  return r.datos;
}

// Las peticiones van de una en una para que una consulta no pise un envío.
let turno = Promise.resolve();
const enTurno = fn => (turno = turno.then(fn, fn));

let ultimoFallo = '';
function sincronizar() {
  if (DEMO || !sesion) return Promise.resolve();
  const usuario = sesion.usuario;
  return enTurno(async () => {
    while (sesion && sesion.usuario === usuario && cola.length) {
      const lote = cola.slice(0, 200);
      let r;
      try { r = await pedir('sincronizar', { ops: lote }); ultimoFallo = ''; }
      catch (e) {
        ultimoFallo = e.codigo === 'red' ? '' : e.message;
        if (e.codigo === 'credenciales') claveVencida(usuario);
        break;
      }
      if (!sesion || sesion.usuario !== usuario) return; // se reenviará; el servidor no duplica
      recargar();
      const enviados = new Set(lote.map(o => o.id));
      cola = cola.filter(o => !enviados.has(o.id));
      const rechazos = r.resultados.filter(x => !x.ok);
      for (const x of rechazos) {
        const op = lote.find(o => o.id === x.id);
        if (op && op.op === 'marcar') delete marcasDe(op.fecha, op.claseId)[op.codigo];
      }
      guardarMarcas();
      if (rechazos.length) { aviso(`${rechazos.length} sin registrar: ${rechazos[0].error}`); refrescarLista(); }
    }
    pintarEstado();
  });
}
let relojEnvio;
function enviarPronto() { clearTimeout(relojEnvio); relojEnvio = setTimeout(sincronizar, 1200); }
addEventListener('online', sincronizar);
addEventListener('offline', () => pintarEstado());
setInterval(() => { if (cola.length) sincronizar(); }, 20000);

function claveVencida(usuario) {
  if (!sesion || sesion.usuario !== usuario) return;
  cerrarSesion();
  verEntrada(usuario, 'Su clave cambió. Entre de nuevo; las marcas pendientes siguen guardadas.');
}
function cerrarSesion() {
  guardado.quitar('sesion');
  sesion = null; datos = null; cola = []; marcas = {};
}

async function actualizarDatos() {
  const usuario = sesion.usuario;
  const nuevos = DEMO ? DATOS_DEMO() : await enTurno(() => pedir('entrar'));
  if (!sesion || sesion.usuario !== usuario) return;
  datos = nuevos;
  guardado.poner(deUsuario('datos'), datos);
}

/** Trae lo que ya está en la hoja y le aplica encima lo que falta por enviar. */
function consultar(fecha, clase) {
  if (DEMO) return Promise.resolve();
  const usuario = sesion.usuario;
  return enTurno(async () => {
    if (!sesion || sesion.usuario !== usuario) return;
    const r = await pedir('consultar', { fecha, claseId: clase.id });
    if (!sesion || sesion.usuario !== usuario) return;
    recargar();
    const m = r.marcas;
    for (const o of cola) {
      if (o.fecha !== fecha || o.claseId !== clase.id) continue;
      if (o.op === 'quitar') delete m[o.codigo];
      else if (!m[o.codigo]) m[o.codigo] = { hora: o.hora, metodo: o.metodo };
    }
    marcas[`${fecha}|${clase.id}`] = m;
    guardarMarcas();
  });
}

/* ---------- Registrar asistencia ---------- */

function anotar(op, clase, codigo, metodo) {
  recargar();
  const fecha = hoy(), hora = horaAhora(), m = marcasDe(fecha, clase.id);
  if (op === 'quitar') delete m[codigo]; else m[codigo] = { hora, metodo };
  if (!DEMO) {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    cola.push({ id, op, fecha, hora, claseId: clase.id, codigo, metodo });
  }
  guardarMarcas();
  recordarClase(clase);
  pintarEstado();
  enviarPronto();
}

/* El carné puede traer solo el código o un enlace a esta aplicación con el código (?c=...). */
function codigoDe(texto) {
  const m = /^https?:\/\/\S+[?&]c=([^&#\s]+)/.exec(texto.trim());
  try { return m ? decodeURIComponent(m[1]) : texto.trim(); } catch (_) { return texto.trim(); }
}

let ultimaLectura = { codigo: '', t: 0 };
function alLeer(texto) {
  if (vista.nombre !== 'clase') return;
  if (vista.fecha !== hoy()) return verClase(vista.clase); // pasó la medianoche
  const codigo = codigoDe(texto), t = Date.now();
  // Mientras el mismo carné siga frente a la cámara no se vuelve a anunciar.
  const repetido = codigo === ultimaLectura.codigo && t - ultimaLectura.t < 2500;
  ultimaLectura = { codigo, t };
  if (repetido) return;

  const r = registrar(codigo);
  mostrar(r.tipo, r.titulo, r.detalle); tono(r.tipo !== 'no');
  if (r.tipo === 'si') refrescarLista();
}
function registrar(codigo) {
  const est = datos.estudiantes.find(e => e.codigo === codigo);
  if (!est) return { tipo: 'no', titulo: 'Código no reconocido', detalle: 'No está en las listas de sus grupos' };
  if (est.grupo !== vista.clase.grupo) return { tipo: 'no', titulo: est.nombre, detalle: `Es del grupo ${est.grupo}. No se registró.` };
  const previa = marcasDe(vista.fecha, vista.clase.id)[codigo];
  if (previa) return { tipo: 'ya', titulo: est.nombre, detalle: `Ya estaba registrado a las ${hora12(previa.hora)}` };
  anotar('marcar', vista.clase, codigo, 'qr');
  return { tipo: 'si', titulo: est.nombre, detalle: `Presente, ${hora12(horaAhora())}` };
}
function mostrar(tipo, titulo, detalle) {
  const el = document.getElementById('resultado');
  if (!el) return;
  el.className = `resultado ${tipo}`;
  el.replaceChildren(h('b', {}, titulo), h('span', {}, detalle));
}

let audio;
function prepararAudio() { // el navegador exige que nazca de un toque
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (_) {}
}
function tono(bien) {
  if (navigator.vibrate) navigator.vibrate(bien ? 80 : [120, 80, 120]);
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.value = bien ? 1050 : 260;
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + (bien ? 0.15 : 0.4));
  o.connect(g).connect(audio.destination);
  o.start(t); o.stop(t + 0.4);
}

/* ---------- Leer desde una foto ----------
   Para cuando no se permite el video en vivo, como ocurre dentro de Google Apps Script.
   Una foto puede traer varios carnés. */

const selectorFoto = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: alTomarFoto });
selectorFoto.setAttribute('capture', 'environment');
document.body.append(selectorFoto);

async function alTomarFoto() {
  const archivo = selectorFoto.files[0];
  selectorFoto.value = '';
  if (!archivo || vista.nombre !== 'clase' || !vista.enVivo) return;
  if (vista.fecha !== hoy()) return verClase(vista.clase);
  const estaVista = vista;
  mostrar('', 'Leyendo la foto…', '');
  await new Promise(ok => setTimeout(ok, 50)); // deja pintar el mensaje
  let codigos = [];
  try { codigos = await codigosEnFoto(archivo); } catch (_) {}
  if (vista !== estaVista) return;
  if (!codigos.length) {
    mostrar('no', 'No se vio ningún código', 'Tome la foto más cerca, con buena luz y sin que se mueva.');
    return tono(false);
  }
  const rs = codigos.map(registrar);
  if (rs.length === 1) mostrar(rs[0].tipo, rs[0].titulo, rs[0].detalle);
  else {
    const n = t => rs.filter(x => x.tipo === t).length, malos = rs.filter(x => x.tipo === 'no');
    mostrar(malos.length ? 'no' : n('si') ? 'si' : 'ya', `Registrados: ${n('si')} de ${rs.length} carnés`,
      [n('ya') && `Ya estaban: ${n('ya')}`, ...malos.map(x => `${x.titulo}: ${x.detalle}`)].filter(Boolean).join('. '));
  }
  tono(!rs.some(x => x.tipo === 'no'));
  refrescarLista();
}

function lienzoDe(img, x, y, w, a, lw, la) {
  const lienzo = document.createElement('canvas');
  lienzo.width = lw; lienzo.height = la;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, x, y, w, a, 0, 0, lw, la);
  return { ctx };
}

/** Busca manchas compactas con mucho blanco y negro mezclado, que es como se ve un QR de lejos. */
function zonasConQR(img) {
  const W = img.naturalWidth, H = img.naturalHeight, e = Math.min(1, 1400 / Math.max(W, H)), C = 10;
  const w = Math.round(W * e), a = Math.round(H * e), cols = Math.floor(w / C), filas = Math.floor(a / C);
  const px = lienzoDe(img, 0, 0, W, H, w, a).ctx.getImageData(0, 0, w, a).data;
  const mezcla = new Uint8Array(cols * filas);
  for (let f = 0; f < filas; f++) for (let c = 0; c < cols; c++) {
    let min = 255, max = 0;
    for (let y = f * C; y < f * C + C; y++) for (let x = c * C; x < c * C + C; x++) {
      const v = px[(y * w + x) * 4 + 1];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    mezcla[f * cols + c] = max - min > 60 ? 1 : 0;
  }
  // Exigir vecinas iguales borra líneas delgadas: bordes del carné, letras, vetas de la mesa.
  const firme = new Uint8Array(cols * filas);
  for (let f = 1; f < filas - 1; f++) for (let c = 1; c < cols - 1; c++) {
    let n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += mezcla[(f + i) * cols + c + j];
    firme[f * cols + c] = n >= 7 ? 1 : 0;
  }
  const zonas = [];
  for (let k = 0; k < firme.length; k++) {
    if (firme[k] !== 1) continue;
    let x0 = cols, x1 = 0, y0 = filas, y1 = 0, n = 0;
    const pila = [k];
    firme[k] = 2;
    while (pila.length) {
      const q = pila.pop(), c = q % cols, f = (q - c) / cols;
      n++;
      x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, f); y1 = Math.max(y1, f);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const v = (f + i) * cols + c + j;
        if (firme[v] === 1) { firme[v] = 2; pila.push(v); }
      }
    }
    const an = x1 - x0 + 1, al = y1 - y0 + 1;
    if (n < 12 || Math.max(an, al) > 2.5 * Math.min(an, al)) continue;
    zonas.push({ n, x: (x0 - 1) * C / e, y: (y0 - 1) * C / e, w: (an + 2) * C / e, h: (al + 2) * C / e });
  }
  return zonas.sort((p, q) => q.n - p.n).slice(0, 60);
}

async function codigosEnFoto(archivo) {
  const url = URL.createObjectURL(archivo), img = new Image(), hallados = new Set();
  try {
    img.src = url;
    await img.decode();
    if (window.BarcodeDetector) {
      try { for (const c of await new BarcodeDetector({ formats: ['qr_code'] }).detect(img)) hallados.add(codigoDe(c.rawValue)); } catch (_) {}
      if (hallados.size) return [...hallados];
    }
    // jsQR lee un código a la vez: se ubica cada QR en la foto y se lee su recorte.
    const W = img.naturalWidth, H = img.naturalHeight;
    const leerZona = (x, y, w, a, lado) => {
      const e = Math.min(1.5, lado / Math.max(w, a)), lw = Math.round(w * e), la = Math.round(a * e);
      const { ctx } = lienzoDe(img, x, y, w, a, lw, la);
      const c = jsQR(ctx.getImageData(0, 0, lw, la).data, lw, la, { inversionAttempts: 'dontInvert' });
      if (c && c.data) hallados.add(codigoDe(c.data));
      return !!(c && c.data);
    };
    for (const z of zonasConQR(img)) {
      for (const [margen, lado] of [[0.12, 500], [0.3, 800], [0.05, 360]]) {
        const m = Math.max(z.w, z.h) * margen, x = Math.max(0, z.x - m), y = Math.max(0, z.y - m);
        if (leerZona(x, y, Math.min(W, z.x + z.w + m) - x, Math.min(H, z.y + z.h + m) - y, lado)) break;
      }
      await new Promise(ok => setTimeout(ok));
    }
    // Repaso por cuadrantes, por si alguno no se pudo ubicar.
    if (!hallados.size) {
      leerZona(0, 0, W, H, 900);
      for (const f of [0, 0.25, 0.5]) for (const c of [0, 0.25, 0.5]) leerZona(W * c, H * f, W / 2, H / 2, 800);
    }
    return [...hallados];
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- Cámara ---------- */

const camara = { flujo: null, ronda: 0, pantalla: null, foto: false };
function apagarCamara() {
  camara.ronda++;
  if (camara.flujo) camara.flujo.getTracks().forEach(p => p.stop());
  camara.flujo = null;
  if (camara.pantalla) { camara.pantalla.release().catch(() => {}); camara.pantalla = null; }
}
async function encenderCamara() {
  apagarCamara();
  const ronda = camara.ronda, caja = document.getElementById('camara');
  if (!caja) return;
  const vigente = () => ronda === camara.ronda;
  const mensaje = texto => caja.replaceChildren(h('div', { className: 'mensaje' }, h('p', {}, texto)));
  const modoFoto = (texto, reintento) => {
    camara.foto = true;
    caja.classList.add('foto');
    caja.replaceChildren(h('div', { className: 'mensaje' },
      h('button', { className: 'tomar', onclick() { prepararAudio(); selectorFoto.click(); } }, 'Tomar foto de los carnés'),
      h('p', {}, texto), reintento && h('button', { className: 'video', onclick() { camara.foto = false; encenderCamara(); } }, 'Probar con video')));
    const res = document.getElementById('resultado');
    if (!res.className.includes(' ')) res.replaceChildren(h('span', {}, 'Puede poner varios carnés juntos sobre una mesa.'));
  };
  if (camara.foto) return modoFoto('En una sola foto caben varios carnés.', true);
  caja.classList.remove('foto');
  const politica = document.permissionsPolicy || document.featurePolicy;
  if (!navigator.mediaDevices || (politica && politica.allowsFeature && !politica.allowsFeature('camera'))) {
    return modoFoto('Aquí no se permite el video en vivo. En una sola foto caben varios carnés.');
  }
  mensaje('Abriendo la cámara. Si el teléfono pide permiso, toque Permitir.');
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
  } catch (e) {
    if (vigente()) modoFoto(e.name === 'NotAllowedError'
      ? 'El video en vivo está bloqueado. En una sola foto caben varios carnés.'
      : 'No se pudo abrir el video. En una sola foto caben varios carnés.', true);
    return;
  }
  if (!vigente()) return flujo.getTracks().forEach(p => p.stop());
  camara.flujo = flujo;
  const video = h('video', { muted: true, playsInline: true, srcObject: flujo });
  video.setAttribute('playsinline', '');
  caja.replaceChildren(video, h('div', { className: 'mira' }));
  const pista = flujo.getVideoTracks()[0];
  if (pista.getCapabilities && pista.getCapabilities().torch) {
    let luz = false;
    caja.append(h('button', { className: 'luz', onclick() {
      luz = !luz;
      pista.applyConstraints({ advanced: [{ torch: luz }] }).catch(() => aviso('No se pudo encender la luz'));
    } }, 'Luz'));
  }
  await video.play().catch(() => {});
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(b => {
    if (vigente()) camara.pantalla = b; else b.release();
  }).catch(() => {});

  let nativo = null;
  try {
    if (window.BarcodeDetector && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      nativo = new BarcodeDetector({ formats: ['qr_code'] });
    }
  } catch (_) {}
  const lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
  async function leer() {
    if (!video.videoWidth) return null;
    if (nativo) {
      try { const [c] = await nativo.detect(video); return c ? c.rawValue : null; }
      catch (_) { nativo = null; }
    }
    const escala = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    lienzo.width = Math.round(video.videoWidth * escala);
    lienzo.height = Math.round(video.videoHeight * escala);
    ctx.drawImage(video, 0, 0, lienzo.width, lienzo.height);
    const img = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
    const c = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    return c ? c.data : null;
  }
  while (vigente()) {
    const texto = await leer();
    if (vigente() && texto) alLeer(texto);
    await new Promise(ok => setTimeout(ok, 90));
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { apagarCamara(); return; }
  if (sesion) { recargar(); refrescarLista(); }
  sincronizar();
  if (vista.nombre !== 'clase' || !vista.enVivo) return;
  if (vista.fecha !== hoy()) verClase(vista.clase); else encenderCamara();
});

/* ---------- Carné abierto con la cámara del teléfono ----------
   El QR es un enlace. Por sí solo no registra nada: hace falta que en este teléfono haya
   entrado un docente. Se usa la clase que tenía abierta; si pasó una hora, se pregunta. */

let pendiente = (EN_GOOGLE && window.CONFIG.codigo) || '';
const yaUsado = {
  // Al recargar o restaurar una pestaña vieja no se debe registrar otra vez.
  leer() { try { return sessionStorage.getItem(PRE + 'usado') === pendiente; } catch (_) { return false; } },
  poner(c) { try { sessionStorage.setItem(PRE + 'usado', c); } catch (_) {} }
};
if (pendiente && yaUsado.leer()) pendiente = '';

function recordarClase(clase) { guardado.poner(deUsuario('activa'), { id: clase.id, t: Date.now() }); }
function soltarPendiente() { yaUsado.poner(pendiente); pendiente = ''; }
const buscarPendiente = () => datos.estudiantes.find(e => e.codigo === pendiente);

async function abrirInicio() {
  if (!pendiente) return verClases();
  if (!buscarPendiente()) { try { await actualizarDatos(); } catch (_) {} } // quizá es un estudiante nuevo
  if (!sesion) return;
  const est = buscarPendiente();
  if (!est) {
    soltarPendiente(); verClases();
    return aviso('Código no reconocido: no está en las listas de sus grupos.');
  }
  const activa = guardado.leer(deUsuario('activa'), null);
  const clase = activa && Date.now() - activa.t < 36e5 && hoy(new Date(activa.t)) === hoy() && datos.clases.find(c => c.id === activa.id);
  if (clase && clase.grupo === est.grupo) registrarPendiente(clase); else verClases();
}
function registrarPendiente(clase) {
  const codigo = pendiente;
  soltarPendiente();
  verClase(clase);
  const r = registrar(codigo);
  mostrar(r.tipo, r.titulo, r.detalle.replace(/^Presente/, `Presente en ${clase.materia}`));
  tono(r.tipo !== 'no');
  refrescarLista();
}

/* ---------- Pantallas ---------- */

function pantalla(nueva, ...contenido) {
  apagarCamara();
  vista = nueva;
  raiz.replaceChildren(...contenido.filter(Boolean));
  scrollTo(0, 0);
}
function barra(titulo, sub, volver, accion) {
  return h('header', { className: 'no-imprimir' },
    volver && h('button', { onclick: volver, 'aria-label': 'Volver a mis clases' }, 'Volver'),
    h('div', {}, h('h1', {}, titulo), h('p', {}, sub)), accion);
}
function lineaEstado() {
  queueMicrotask(pintarEstado);
  return h('div', { id: 'estado', className: 'estado no-imprimir', role: 'status', hidden: true });
}
function pintarEstado() {
  const el = document.getElementById('estado');
  if (!el) return;
  const n = cola.length;
  let t = '';
  if (DEMO) t = 'Demostración: los datos son inventados y quedan solo en este dispositivo.';
  else if (n && ultimoFallo) t = `${n} por enviar. ${ultimoFallo}`;
  else if (!navigator.onLine) t = `Sin internet. Siga escaneando${n ? `; ${n} por enviar.` : ', se enviará después.'}`;
  else if (n) t = `${n} por enviar…`;
  el.textContent = t;
  el.hidden = !t;
}

function verEntrada(usuario = '', texto = '') {
  const error = h('p', { className: 'error', role: 'alert' }, texto);
  const u = h('input', { value: usuario, autocomplete: 'username', autocapitalize: 'none', spellcheck: false, required: true });
  const c = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const boton = h('button', { className: 'fuerte' }, DEMO ? 'Entrar a la demostración' : 'Entrar');
  async function entrar(ev) {
    ev.preventDefault();
    boton.disabled = true; error.textContent = '';
    sesion = DEMO ? { usuario: 'demo', clave: '' } : { usuario: u.value.trim().toLowerCase(), clave: c.value.trim() };
    cargarUsuario();
    try {
      await actualizarDatos();
      guardado.poner('sesion', sesion);
      abrirInicio();
      sincronizar();
    } catch (e) {
      sesion = null; datos = null; cola = []; marcas = {};
      error.textContent = e.message;
      boton.disabled = false;
    }
  }
  pantalla({ nombre: 'entrada' }, h('main', { className: 'entrada' },
    h('div', {}, h('h1', {}, window.CONFIG.colegio || 'Asistencia QR'),
      h('p', {}, DEMO ? 'Pruebe la aplicación con un grupo inventado.' : pendiente ? 'Este es un carné de asistencia. Solo el docente puede registrarlo: entre para hacerlo.' : 'Tome la asistencia escaneando el carné de cada estudiante.')),
    h('form', { onsubmit: entrar }, !DEMO && [h('label', {}, 'Usuario', u), h('label', {}, 'Clave', c)], error, boton)));
}

function verClases() {
  const f = hoy(), est = pendiente && buscarPendiente();
  const filas = datos.clases.filter(c => !est || c.grupo === est.grupo).map(clase => {
    const m = marcasDe(f, clase.id), lista = delGrupo(clase.grupo);
    const n = lista.filter(e => m[e.codigo]).length;
    return h('button', { className: 'clase', onclick() { prepararAudio(); if (est) registrarPendiente(clase); else verClase(clase); } },
      h('span', {}, h('b', {}, clase.materia), h('small', {}, `Grupo ${clase.grupo}`)),
      h('span', { className: 'cuenta' }, n ? `${n} de ${lista.length}` : `${lista.length} ${lista.length === 1 ? "estudiante" : "estudiantes"}`));
  });
  pantalla({ nombre: 'clases' },
    barra(datos.docente.nombre, fechaLarga(f), null, h('button', { onclick: salir }, 'Salir')),
    lineaEstado(),
    h('main', { className: 'cuerpo' }, h('h2', {}, est ? `¿A qué clase entra ${est.nombre}?` : '¿Qué clase empieza?'), filas,
      est && h('button', { onclick() { soltarPendiente(); verClases(); } }, 'No registrar'),
      !filas.length && h('p', { className: 'vacio' }, 'No tiene clases asignadas. Pida que las agreguen en la hoja “Clases”.'),
      datos.estudiantes.length > 0 && h('button', { onclick: () => verCarnes() }, 'Ver e imprimir carnés QR')));
}
// Sin confirm(): algunos navegadores lo bloquean dentro de la página de Google.
let avisoSalida = 0;
function salir() {
  if (cola.length && Date.now() - avisoSalida > 6000) {
    avisoSalida = Date.now();
    sincronizar();
    return aviso(`Hay ${cola.length} marcas por enviar. Espere un momento, o toque Salir otra vez.`);
  }
  cerrarSesion();
  verEntrada();
}

function verClase(clase, fecha = hoy()) {
  const enVivo = fecha === hoy();
  const pestana = nombre => h('button', { id: `p-${nombre}`, onclick() { vista.pestana = nombre; refrescarLista(); } });
  const dia = h('input', { type: 'date', value: fecha, max: hoy(), onchange() { if (dia.value && dia.value <= hoy()) verClase(clase, dia.value); } });
  ultimaLectura = { codigo: '', t: 0 };
  const estaVista = { nombre: 'clase', clase, fecha, enVivo, pestana: 'faltan' };
  pantalla(estaVista,
    barra(`${clase.materia}, ${clase.grupo}`, enVivo ? 'Hoy' : fechaLarga(fecha), verClases),
    lineaEstado(),
    h('main', {},
      enVivo && [h('div', { id: 'camara', className: 'camara' }),
        h('div', { id: 'resultado', className: 'resultado', role: 'status', 'aria-live': 'assertive' }, h('span', {}, 'Acerque el código QR del estudiante a la cámara.'))],
      h('div', { className: 'cuerpo' },
        h('div', { className: 'pestanas' }, pestana('faltan'), pestana('presentes')),
        h('ul', { id: 'lista', className: 'lista' }),
        h('div', { className: 'dos' }, h('label', {}, 'Ver otro día', dia),
          h('button', { style: 'min-height:48px', onclick: descargar }, 'Descargar lista')))));
  refrescarLista();
  if (enVivo) { recordarClase(clase); encenderCamara(); }
  consultar(fecha, clase).then(() => { if (vista === estaVista) refrescarLista(); }, e => {
    if (e.codigo === 'credenciales') return claveVencida(sesion && sesion.usuario);
    if (vista === estaVista && (!enVivo || e.codigo !== 'red')) aviso(`${e.message}. Se muestra lo guardado en este teléfono.`);
  });
}
function refrescarLista() {
  const ul = document.getElementById('lista');
  if (!ul || vista.nombre !== 'clase') return;
  const { clase, fecha, enVivo } = vista, m = marcasDe(fecha, clase.id), todos = delGrupo(clase.grupo);
  const grupos = { faltan: todos.filter(e => !m[e.codigo]), presentes: todos.filter(e => m[e.codigo]) };
  for (const [k, rotulo] of [['faltan', 'Faltan'], ['presentes', 'Presentes']]) {
    const b = document.getElementById(`p-${k}`);
    b.textContent = `${rotulo} (${grupos[k].length})`;
    b.setAttribute('aria-pressed', vista.pestana === k);
  }
  const falta = vista.pestana === 'faltan';
  const cambiar = e => () => {
    if (vista.fecha !== hoy()) return verClase(clase);
    anotar(falta ? 'marcar' : 'quitar', clase, e.codigo, 'manual');
    aviso(falta ? `${e.nombre}: presente` : `${e.nombre}: se quitó la marca`);
    refrescarLista();
  };
  ul.replaceChildren(...grupos[vista.pestana].map(e => h('li', { className: 'fila' },
    h('div', {}, e.nombre, !falta && h('small', {}, hora12(m[e.codigo].hora) + (m[e.codigo].metodo === 'manual' ? ', a mano' : ''))),
    enVivo && h('button', { onclick: cambiar(e), 'aria-label': `${falta ? 'Marcar presente a' : 'Quitar a'} ${e.nombre}` }, falta ? 'Marcar' : 'Quitar'))));
  if (!ul.children.length) ul.append(h('li', { className: 'vacio' },
    !todos.length ? 'Este grupo no tiene estudiantes en la hoja.' : falta ? 'Están todos presentes.' : 'Todavía no hay registros.'));
}
function descargar() {
  const { clase, fecha } = vista, m = marcasDe(fecha, clase.id);
  const celda = v => `"${String(v).replace(/"/g, '""')}"`;
  const filas = [['Fecha', 'Materia', 'Grupo', 'Estudiante', 'Asistencia', 'Hora de entrada'],
    ...delGrupo(clase.grupo).map(e => [fecha, clase.materia, clase.grupo, e.nombre,
      m[e.codigo] ? 'Presente' : 'Ausente', m[e.codigo] ? m[e.codigo].hora : ''])];
  // Punto y coma y BOM: así lo abre bien Excel en español.
  const url = URL.createObjectURL(new Blob(['\ufeff' + filas.map(f => f.map(celda).join(';')).join('\r\n')], { type: 'text/csv' }));
  const a = h('a', { href: url, download: `asistencia ${clase.materia} ${clase.grupo} ${fecha}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function verCarnes(grupo) {
  const grupos = [...new Set(datos.estudiantes.map(e => e.grupo))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  grupo = grupo || grupos[0];
  const elegir = h('select', { onchange: () => verCarnes(elegir.value) }, grupos.map(g => h('option', { value: g, selected: g === grupo }, g)));
  const enlace = EN_GOOGLE && /^https:\/\/\S+\/exec$/.test(window.CONFIG.direccion) ? window.CONFIG.direccion : '';
  const carnes = delGrupo(grupo).map(e => {
    const qr = qrcode(0, 'M');
    qr.addData(enlace ? `${enlace}?c=${encodeURIComponent(e.codigo)}` : e.codigo); qr.make();
    const caja = h('div', { className: 'carne' });
    caja.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); // solo contiene el dibujo del QR
    caja.append(h('div', {}, h('b', {}, e.nombre), `Grupo ${e.grupo}`, h('br'), window.CONFIG.colegio || ''));
    return caja;
  });
  pantalla({ nombre: 'carnes' },
    barra('Carnés QR', `${carnes.length} estudiantes`, verClases),
    h('main', { className: 'cuerpo' },
      h('div', { className: 'dos no-imprimir' }, h('label', {}, 'Grupo', elegir),
        h('button', { className: 'fuerte', onclick: () => print() }, 'Imprimir')),
      h('div', { className: 'carnes' }, carnes)));
}

/* ---------- Inicio ---------- */

if (!EN_GOOGLE && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if (sesion) cargarUsuario();
if (sesion && datos) {
  abrirInicio();
  sincronizar();
  const usuario = sesion.usuario;
  actualizarDatos().then(() => { if (vista.nombre === 'clases') verClases(); else refrescarLista(); },
    e => { if (e.codigo === 'credenciales') claveVencida(usuario); });
} else { sesion = null; verEntrada(); }
