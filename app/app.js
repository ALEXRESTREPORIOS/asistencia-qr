'use strict';
/* Asistencia QR. Cada lectura se guarda primero en el teléfono y luego se envía,
   de modo que escanear nunca espera a la red ni se pierde si no hay señal. */

const SERVIDOR = (window.CONFIG.servidor || '').trim();
// Dentro de Google Apps Script la página habla con el servidor por google.script.run.
const EN_GOOGLE = !!(window.google && google.script && google.script.run);
// Agregar ?demo a la dirección abre la demostración aunque haya servidor.
const DEMO = !EN_GOOGLE && (!SERVIDOR || /[?&]demo\b/.test(location.search));
const COLEGIO = window.CONFIG.colegio || 'Asistencia QR';
const LOGOS = { iglesia: 'logos/iglesia.svg', iglesiaBlanco: 'logos/iglesia-blanco.svg', colegio: 'logos/colegio.png', ...window.CONFIG.logos };
const raiz = document.getElementById('app');

/* ---------- Utilidades ---------- */

function h(tipo, props, ...hijos) {
  const el = document.createElement(tipo);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && k !== 'style') el[k] = v;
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

/** Si el archivo del logo no existe, simplemente no aparece. */
function logo(cual, clase, p) {
  if (!LOGOS[cual]) return null;
  const img = h('img', { src: LOGOS[cual], alt: '', className: `logo ${clase}`, onerror() { img.remove(); } });
  if (p) img.dataset.p = p;
  return img;
}

/* ---------- Efecto parallax ----------
   Cada capa con data-p se desplaza a su propia velocidad al bajar la página o mover el ratón. */

const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const raton = { x: 0, y: 0 };
document.body.prepend(h('div', { id: 'fondo', 'aria-hidden': 'true' },
  logo('iglesia', 'f-iglesia', '-0.28'), logo('colegio', 'f-colegio', '-0.5'),
  h('i', { className: 'marca m1' }), h('i', { className: 'marca m2' })));
document.querySelector('.m1').dataset.p = '-0.75';
document.querySelector('.m2').dataset.p = '-0.15';
let cuadro = 0;
function moverCapas() {
  cuadro = 0;
  for (const el of document.querySelectorAll('[data-p]')) {
    const p = quieto.matches ? 0 : Number(el.dataset.p);
    el.style.transform = `translate3d(${(raton.x * p * 40).toFixed(1)}px, ${(scrollY * p + raton.y * p * 40).toFixed(1)}px, 0)`;
  }
}
const pedirCuadro = () => { cuadro = cuadro || requestAnimationFrame(moverCapas); };
addEventListener('scroll', pedirCuadro, { passive: true });
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  raton.x = e.clientX / innerWidth - 0.5; raton.y = e.clientY / innerHeight - 0.5;
  pedirCuadro();
}, { passive: true });

/* ---------- Datos guardados en el teléfono ---------- */

const PRE = DEMO ? 'asisqr-demo:' : 'asisqr:';
const guardado = {
  leer(k, defecto) {
    try { return JSON.parse(localStorage.getItem(PRE + k)) ?? defecto; } catch (_) { return defecto; }
  },
  // Si el navegador no deja guardar, la aplicación sigue funcionando en memoria.
  poner(k, v) { try { localStorage.setItem(PRE + k, JSON.stringify(v)); } catch (_) {} },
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
const marcasDe = (fecha, claseId) => marcas[`${fecha}|${claseId}`] || (marcas[`${fecha}|${claseId}`] = {});
const delGrupo = g => datos.estudiantes.filter(e => e.grupo === g).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

const DATOS_DEMO = () => {
  const n7a = ['Acosta Ruiz, Valentina', 'Bedoya Marín, Santiago', 'Cárdenas Gil, Mariana', 'Díaz Ospina, Samuel',
    'Escobar León, Isabella', 'Franco Mejía, Emiliano', 'Gómez Arias, Luciana', 'Herrera Peña, Matías'];
  const n7b = ['Jaramillo Soto, Antonia', 'López Cano, Nicolás', 'Muñoz Vera, Gabriela', 'Núñez Parra, Tomás'];
  const est = (l, g) => l.map((nombre, i) => ({ codigo: `EDEMO${g}${dos(i + 1)}`, nombre, grupo: g }));
  const cl = (materia, grupo) => ({ id: `${materia}|${grupo}`, materia, grupo });
  return {
    docente: { nombre: 'Docente de prueba', coordinador: true },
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
  const fecha = hoy(), hora = horaAhora(), m = marcasDe(fecha, clase.id);
  if (op === 'quitar') delete m[codigo]; else m[codigo] = { hora, metodo };
  if (!DEMO) {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    cola.push({ id, op, fecha, hora, claseId: clase.id, codigo, metodo });
  }
  guardarMarcas();
  pintarEstado();
  enviarPronto();
}

let ultimaLectura = { codigo: '', t: 0 };
function alLeer(texto) {
  if (vista.nombre !== 'clase') return;
  if (vista.fecha !== hoy()) return verClase(vista.clase); // pasó la medianoche
  const codigo = texto.trim(), t = Date.now();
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

async function codigosEnFoto(archivo) {
  const url = URL.createObjectURL(archivo), img = new Image(), hallados = new Set();
  try {
    img.src = url;
    await img.decode();
    if (window.BarcodeDetector) {
      try { for (const c of await new BarcodeDetector({ formats: ['qr_code'] }).detect(img)) hallados.add(c.rawValue.trim()); } catch (_) {}
      if (hallados.size) return [...hallados];
    }
    const lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
    // jsQR ve un código a la vez: se busca en la foto entera y luego por zonas que se
    // traslapan, tapando cada código encontrado para dar con el siguiente.
    for (const partes of [1, 2, 3, 4]) {
      const lado = Math.max(img.naturalWidth, img.naturalHeight), escala = Math.min(1, (partes === 1 ? 900 : 620 * partes) / lado);
      const w = Math.round(img.naturalWidth * escala), a = Math.round(img.naturalHeight * escala);
      if (partes > 1 && lado < 620 * (partes - 1)) break;
      lienzo.width = w; lienzo.height = a;
      ctx.drawImage(img, 0, 0, w, a);
      const pasos = partes === 1 ? 1 : partes * 2 - 1;
      const zw = Math.ceil(w / partes), za = Math.ceil(a / partes);
      for (let i = 0; i < pasos; i++) for (let j = 0; j < pasos; j++) {
        const x = Math.min(w - zw, Math.floor(j * zw / 2)), y = Math.min(a - za, Math.floor(i * za / 2));
        for (let k = 0; k < 8; k++) {
          const d = ctx.getImageData(x, y, zw, za), c = jsQR(d.data, zw, za, { inversionAttempts: 'dontInvert' });
          if (!c) break;
          if (c.data) hallados.add(c.data.trim());
          const l = c.location, esquinas = [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner];
          ctx.fillStyle = '#fff'; ctx.beginPath();
          esquinas.forEach(q => ctx.lineTo(x + q.x, y + q.y));
          ctx.fill();
        }
        await new Promise(ok => setTimeout(ok));
      }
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
  sincronizar();
  if (vista.nombre !== 'clase' || !vista.enVivo) return;
  if (vista.fecha !== hoy()) verClase(vista.clase); else encenderCamara();
});

/* ---------- Pantallas ---------- */

const PROFUNDIDAD = { entrada: 0, clases: 1, clase: 2, carnes: 2, informes: 2, top: 2 };
function pantalla(nueva, ...contenido) {
  apagarCamara();
  const salto = PROFUNDIDAD[nueva.nombre] - PROFUNDIDAD[vista.nombre];
  raiz.className = salto > 0 ? 'entra' : salto < 0 ? 'vuelve' : '';
  vista = nueva;
  raiz.replaceChildren(...contenido.filter(Boolean));
  scrollTo(0, 0);
  moverCapas();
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

function portada(titulo, sub, clase, accion) {
  return h('section', { className: `portada ${clase || ''}` },
    logo('iglesiaBlanco', 'p-iglesia', '0.45'), h('i', { className: 'marca m3', 'data-p': '0.7' }), h('i', { className: 'marca m4', 'data-p': '0.25' }),
    h('div', { className: 'texto', 'data-p': '0.18' }, logo('colegio', 'p-colegio'),
      h('h1', {}, titulo), h('p', {}, sub)), accion);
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
      verClases();
      sincronizar();
    } catch (e) {
      sesion = null; datos = null; cola = []; marcas = {};
      error.textContent = e.message;
      boton.disabled = false;
    }
  }
  pantalla({ nombre: 'entrada' }, portada(COLEGIO, 'Registro de asistencia', 'alta'), h('main', { className: 'entrada' },
    h('div', {}, h('h2', {}, 'Bienvenido'),
      h('p', {}, DEMO ? 'Pruebe la aplicación con un grupo inventado.' : 'Tome la asistencia escaneando el carné de cada estudiante.')),
    h('form', { onsubmit: entrar }, !DEMO && [h('label', {}, 'Usuario', u), h('label', {}, 'Clave', c)], error, boton)));
}

function verClases() {
  const f = hoy();
  const filas = datos.clases.map(clase => {
    const m = marcasDe(f, clase.id), lista = delGrupo(clase.grupo);
    const n = lista.filter(e => m[e.codigo]).length;
    return h('button', { className: 'clase', onclick() { prepararAudio(); verClase(clase); } },
      h('span', {}, h('b', {}, clase.materia), h('small', {}, `Grupo ${clase.grupo}`)),
      h('span', { className: 'cuenta' }, n ? `${n} de ${lista.length}` : `${lista.length} ${lista.length === 1 ? "estudiante" : "estudiantes"}`));
  });
  pantalla({ nombre: 'clases' },
    portada(datos.docente.nombre, `${COLEGIO}\n${fechaLarga(f).replace(/^./, l => l.toUpperCase())}`, '', h('button', { className: 'salir', onclick: salir }, 'Salir')),
    h('main', { className: 'cuerpo hoja' }, lineaEstado(), h('h2', {}, '¿Qué clase empieza?'), filas,
      !filas.length && h('p', { className: 'vacio' }, 'No tiene clases asignadas. Pida que las agreguen en la hoja “Clases”.'),
      h('h2', {}, 'Consultar'),
      datos.docente.coordinador && h('button', { className: 'clase', onclick: () => verInforme('informes') },
        h('span', {}, h('b', {}, 'Informe mensual'), h('small', {}, 'Porcentaje de asistencia por grado'))),
      h('button', { className: 'clase', onclick: () => verInforme('top') },
        h('span', {}, h('b', {}, 'Mejor asistencia'), h('small', {}, 'Los estudiantes que más asisten a cada clase'))),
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
  if (enVivo) encenderCamara();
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
  const filas = [['Fecha', 'Materia', 'Grupo', 'Estudiante', 'Asistencia', 'Hora de entrada'],
    ...delGrupo(clase.grupo).map(e => [fecha, clase.materia, clase.grupo, e.nombre,
      m[e.codigo] ? 'Presente' : 'Ausente', m[e.codigo] ? m[e.codigo].hora : ''])];
  guardarCSV(`asistencia ${clase.materia} ${clase.grupo} ${fecha}.csv`, filas);
}
function guardarCSV(nombre, filas) {
  const celda = v => `"${String(v).replace(/"/g, '""')}"`;
  // Punto y coma y BOM: así lo abre bien Excel en español.
  const url = URL.createObjectURL(new Blob(['\ufeff' + filas.map(f => f.map(celda).join(';')).join('\r\n')], { type: 'text/csv' }));
  const a = h('a', { href: url, download: nombre });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function verCarnes(grupo) {
  const grupos = [...new Set(datos.estudiantes.map(e => e.grupo))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  grupo = grupo || grupos[0];
  const elegir = h('select', { onchange: () => verCarnes(elegir.value) }, grupos.map(g => h('option', { value: g, selected: g === grupo }, g)));
  const carnes = delGrupo(grupo).map(e => {
    const qr = qrcode(0, 'M');
    qr.addData(e.codigo); qr.make();
    const codigo = h('div', { className: 'qr' });
    codigo.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); // solo contiene el dibujo del QR
    return h('div', { className: 'carne' },
      h('div', { className: 'franja' }, logo('colegio', 'c-colegio'), h('span', {}, COLEGIO), logo('iglesiaBlanco', 'c-iglesia')),
      h('div', { className: 'datos' }, codigo, h('div', {}, h('b', {}, e.nombre), h('span', {}, `Grupo ${e.grupo}`), h('small', {}, 'Carné de asistencia')),
        logo('iglesia', 'c-agua')));
  });
  pantalla({ nombre: 'carnes' },
    barra('Carnés QR', `${carnes.length} estudiantes`, verClases),
    h('main', { className: 'cuerpo' },
      h('div', { className: 'dos no-imprimir' }, h('label', {}, 'Grupo', elegir),
        h('button', { className: 'fuerte', onclick: () => print() }, 'Imprimir')),
      h('div', { className: 'carnes' }, carnes)));
}

/* ---------- Informes ---------- */

/** 7A, 7-1, 7°B y 701 son de 7; 1101 es de 11; "Sexto A" es de Sexto. */
function gradoDe(grupo) {
  const g = grupo.trim();
  if (/^\d{3,4}$/.test(g)) return String(Number(g.slice(0, -2)));
  const n = /^(\d+)/.exec(g);
  if (n) return String(Number(n[1]));
  return g.replace(/[\s-]+([A-Za-z]|\d{1,2})$/, '') || g;
}
const porciento = (a, b) => b ? Math.round(100 * a / b) : 0;
const enOrden = (a, b) => a.localeCompare(b, 'es', { numeric: true });
function nombreMes(mes) {
  const [a, m] = mes.split('-').map(Number), t = new Date(a, m - 1, 1).toLocaleDateString('es', { month: 'long', year: 'numeric' });
  return t[0].toUpperCase() + t.slice(1);
}
function ultimosMeses() {
  const d = new Date();
  return Array.from({ length: 12 }, (_, i) => hoy(new Date(d.getFullYear(), d.getMonth() - i, 1)).slice(0, 7));
}
function informeDemo() {
  return { clases: datos.clases.map((c, i) => ({ ...c, dias: 12 - i,
    asistencias: Object.fromEntries(delGrupo(c.grupo).map((e, j) => [e.codigo, Math.max(3, 12 - i - (j * 7 + i * 3) % 6)])) })) };
}
/** Une los conteos del servidor con la lista actual: quien ya no está en la lista no cuenta. */
function calcular(clases) {
  return clases.map(c => {
    const alumnos = delGrupo(c.grupo).map(e => ({ ...e, n: c.asistencias[e.codigo] || 0 }));
    return { ...c, alumnos, asistio: alumnos.reduce((t, e) => t + e.n, 0), posibles: alumnos.length * c.dias };
  }).filter(c => c.alumnos.length).sort((a, b) => enOrden(a.grupo, b.grupo) || enOrden(a.materia, b.materia));
}
function sumar(clases, clave) {
  const r = new Map();
  for (const c of clases) {
    const k = clave(c), t = r.get(k) || { nombre: k, asistio: 0, posibles: 0 };
    t.asistio += c.asistio; t.posibles += c.posibles;
    r.set(k, t);
  }
  return [...r.values()].sort((a, b) => enOrden(a.nombre, b.nombre));
}

async function verInforme(tipo, mes = hoy().slice(0, 7)) {
  const admin = tipo === 'informes';
  const elegirMes = h('select', { onchange: () => verInforme(tipo, elegirMes.value) },
    ultimosMeses().map(m => h('option', { value: m, selected: m === mes }, nombreMes(m))));
  const zona = h('div', { className: 'informe', role: 'status' }, h('p', { className: 'vacio' }, 'Calculando el informe…'));
  const estaVista = { nombre: tipo };
  pantalla(estaVista,
    barra(admin ? 'Informe mensual' : 'Mejor asistencia', COLEGIO, verClases), lineaEstado(),
    h('main', { className: 'cuerpo' },
      h('div', { className: 'solo-imprimir' }, h('h1', {}, COLEGIO), h('p', {}, `${admin ? 'Informe de asistencia' : 'Mejor asistencia'}, ${nombreMes(mes)}`)),
      h('label', { className: 'no-imprimir' }, 'Mes', elegirMes), zona));
  let clases;
  try {
    await sincronizar(); // que el informe incluya lo que falta por enviar
    clases = calcular((DEMO ? informeDemo() : await enTurno(() => pedir('informe', { mes }))).clases);
  } catch (e) {
    if (e.codigo === 'credenciales') return claveVencida(sesion && sesion.usuario);
    if (vista !== estaVista) return;
    const viejo = e.codigo === 'peticion';
    return zona.replaceChildren(h('p', { className: 'vacio' }, viejo
      ? 'Falta actualizar el programa en Google: pegue el nuevo Codigo.gs en Apps Script y publique una nueva versión.' : `${e.message}.`),
      h('button', { onclick: () => verInforme(tipo, mes) }, 'Intentar de nuevo'));
  }
  if (vista !== estaVista) return;
  if (!clases.length) return zona.replaceChildren(h('p', { className: 'vacio' }, `No hay asistencias registradas en ${nombreMes(mes).toLowerCase()}.`));
  zona.replaceChildren(...(admin ? partesInforme(clases, mes) : [bloqueTop(clases, false)]));
}

function barraPorciento(t, clase) {
  const v = porciento(t.asistio, t.posibles);
  return h('div', { className: `dato ${clase}`, title: `${t.nombre}: ${t.asistio} asistencias de ${t.posibles} posibles` },
    h('span', { className: 'nombre' }, t.nombre),
    h('span', { className: 'riel' }, h('span', { className: 'relleno', style: `width:${v}%` })),
    h('b', {}, `${v} %`));
}
const rotuloGrado = g => /^\d+$/.test(g) ? `Grado ${g}` : g;

function partesInforme(clases, mes) {
  const total = sumar(clases, () => 'total')[0], grados = sumar(clases, c => gradoDe(c.grupo));
  const dictadas = clases.reduce((t, c) => t + c.dias, 0);
  return [
    h('section', { className: 'resumen' },
      h('strong', {}, `${porciento(total.asistio, total.posibles)} %`),
      h('p', {}, `de asistencia en ${nombreMes(mes).toLowerCase()}`),
      h('p', {}, `${dictadas} ${dictadas === 1 ? 'clase dictada' : 'clases dictadas'}, ${new Set(clases.flatMap(c => c.alumnos.map(e => e.codigo))).size} estudiantes`)),
    h('section', { className: 'tarjeta' }, h('h2', {}, 'Asistencia por grado'),
      grados.map(g => {
        const grupos = sumar(clases.filter(c => gradoDe(c.grupo) === g.nombre), c => c.grupo);
        return h('div', { className: 'grado' }, barraPorciento({ ...g, nombre: rotuloGrado(g.nombre) }, 'principal'),
          (grupos.length > 1 || grupos[0].nombre !== g.nombre) && grupos.map(x => barraPorciento(x, 'menor')));
      })),
    bloqueTop(clases, true),
    h('div', { className: 'dos no-imprimir' }, h('button', { onclick: () => print() }, 'Imprimir'),
      h('button', { onclick: () => descargarInforme(clases, mes) }, 'Descargar detalle')),
    h('p', { className: 'nota' }, 'El porcentaje compara las asistencias registradas con las posibles: los días en que se pasó lista en cada clase por los estudiantes del grupo.')
  ];
}

function bloqueTop(clases, conTodas) {
  const lista = h('ol', { className: 'top' }), resto = h('p', { className: 'nota' });
  const elegir = h('select', { onchange: pintar }, conTodas && h('option', { value: '' }, 'Todas las clases'),
    clases.map(c => h('option', { value: c.id }, `${c.materia}, ${c.grupo}`)));
  function pintar() {
    const mias = elegir.value ? clases.filter(c => c.id === elegir.value) : clases, suma = new Map();
    for (const c of mias) for (const e of c.alumnos) {
      const t = suma.get(e.codigo) || { nombre: e.nombre, grupo: e.grupo, n: 0, de: 0 };
      t.n += e.n; t.de += c.dias;
      suma.set(e.codigo, t);
    }
    // Entre grupos distintos lo justo es el porcentaje: no todos tienen las mismas clases.
    const orden = [...suma.values()].filter(e => e.n).sort((a, b) => b.n / b.de - a.n / a.de || b.n - a.n || enOrden(a.nombre, b.nombre));
    const igual = (a, b) => a.n * b.de === b.n * a.de;
    let puesto = 0;
    const filas = orden.slice(0, 10).map((e, i) => {
      if (!i || !igual(e, orden[i - 1])) puesto = i + 1;
      return h('li', { className: puesto <= 3 ? 'oro' : '' }, h('span', { className: 'puesto' }, String(puesto)),
        h('span', { className: 'quien' }, e.nombre, h('small', {}, `${e.grupo}, ${e.n} de ${e.de} clases`)),
        h('b', {}, `${porciento(e.n, e.de)} %`));
    });
    lista.replaceChildren(...filas);
    const empatados = orden.length > 10 ? orden.slice(10).filter(e => igual(e, orden[9])).length : 0;
    resto.textContent = empatados ? `Hay ${empatados} más con la misma asistencia que el último de la lista.` : '';
    resto.hidden = !empatados;
  }
  pintar();
  return h('section', { className: 'tarjeta' }, h('h2', {}, 'Los que más asisten'), h('label', {}, 'Clase', elegir), lista, resto);
}

function descargarInforme(clases, mes) {
  guardarCSV(`informe de asistencia ${mes}.csv`, [['Mes', 'Grado', 'Grupo', 'Materia', 'Estudiante', 'Clases dictadas', 'Asistió', 'Faltó', '% asistencia'],
    ...clases.flatMap(c => c.alumnos.map(e => [mes, gradoDe(c.grupo), c.grupo, c.materia, e.nombre, c.dias, e.n, c.dias - e.n, porciento(e.n, c.dias)]))]);
}

/* ---------- Inicio ---------- */

if (!EN_GOOGLE && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if (sesion) cargarUsuario();
if (sesion && datos) {
  verClases();
  sincronizar();
  const usuario = sesion.usuario;
  actualizarDatos().then(() => { if (vista.nombre === 'clases') verClases(); else refrescarLista(); },
    e => { if (e.codigo === 'credenciales') claveVencida(usuario); });
} else { sesion = null; verEntrada(); }
