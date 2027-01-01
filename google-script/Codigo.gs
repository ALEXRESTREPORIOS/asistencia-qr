/**
 * Asistencia QR - servidor sobre Google Sheets.
 * Se pega en la hoja: Extensiones > Apps Script. Ver LEEME.md.
 */
var COLEGIO = 'Corporación Educativa Adventista'; // nombre que aparece en la aplicación y en los carnés

var HOJAS = {
  Estudiantes: ['Código', 'Nombre completo', 'Grupo'],
  Docentes: ['Usuario', 'Nombre', 'Clave', 'Rol'],
  Clases: ['Usuario', 'Materia', 'Grupo'],
  Registros: ['Fecha', 'Hora', 'Grupo', 'Materia', 'Código', 'Estudiante', 'Docente', 'Método', 'Recibido']
};
var R = { fecha: 0, hora: 1, grupo: 2, materia: 3, codigo: 4, recibido: 8 };
var MAX_FALLOS = 8;

/* ---------- Menú de la hoja ---------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Asistencia QR')
    .addItem('1. Preparar hojas', 'prepararHojas')
    .addItem('2. Generar códigos y claves faltantes', 'generarFaltantes')
    .addSeparator()
    .addItem('Actualizar resumen de asistencia', 'actualizarResumen')
    .addToUi();
}

function prepararHojas() {
  soloDesdeLaHoja_();
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HOJAS).forEach(function (nombre) {
    if (libro.getSheetByName(nombre)) return; // nunca toca una hoja que ya existe
    var hoja = libro.insertSheet(nombre);
    var titulos = HOJAS[nombre];
    hoja.getRange(1, 1, hoja.getMaxRows(), titulos.length).setNumberFormat('@');
    hoja.getRange(1, 1, 1, titulos.length).setValues([titulos]).setFontWeight('bold');
    hoja.setFrozenRows(1);
  });
}

/** Rellena solo las celdas vacías: un código ya impreso en un carné no cambia. */
function generarFaltantes() {
  soloDesdeLaHoja_();
  completar_('Estudiantes', 1, 2, 'E', 10);
  completar_('Docentes', 3, 1, '', 8);
}

function completar_(nombre, columna, columnaObligatoria, prefijo, largo) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  var filas = leer_(nombre);
  var usados = {};
  filas.forEach(function (f) { usados[f[columna - 1]] = true; });
  filas.forEach(function (f, i) {
    if (f[columna - 1] || !f[columnaObligatoria - 1]) return;
    var nuevo;
    do { nuevo = prefijo + aleatorio_(largo); } while (usados[nuevo]);
    usados[nuevo] = true;
    hoja.getRange(i + 2, columna).setNumberFormat('@').setValue(nuevo);
  });
}

/** Sin 0/O ni 1/I/L, para que se pueda dictar o copiar a mano. */
function aleatorio_(largo) {
  var letras = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', texto = '';
  while (texto.length < largo) {
    var hex = Utilities.getUuid().replace(/-/g, '');
    // Los caracteres 12 a 19 del UUID incluyen bits fijos; se usan los demás.
    hex = hex.slice(0, 12) + hex.slice(20);
    for (var i = 0; i < hex.length && texto.length < largo; i += 2) {
      var n = parseInt(hex.substr(i, 2), 16);
      if (n < 248) texto += letras.charAt(n % 31); // 248 = 31 x 8, sin sesgo
    }
  }
  return texto;
}

/** Una clase cuenta como dictada el día en que tiene al menos un registro. */
function actualizarResumen() {
  soloDesdeLaHoja_();
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var dictadas = {}, asistio = {}, materias = {};
  leer_('Registros').forEach(function (r) {
    if (!r[R.fecha]) return;
    var clase = idClase_(r[R.materia], r[R.grupo]);
    (dictadas[clase] = dictadas[clase] || {})[r[R.fecha]] = true;
    (materias[r[R.grupo]] = materias[r[R.grupo]] || {})[r[R.materia]] = true;
    var k = clase + '|' + r[R.codigo];
    (asistio[k] = asistio[k] || {})[r[R.fecha]] = true;
  });
  var salida = [['Grupo', 'Estudiante', 'Materia', 'Clases dictadas', 'Asistió', 'Faltó', '% asistencia']];
  leer_('Estudiantes').forEach(function (e) {
    Object.keys(materias[e[2]] || {}).sort().forEach(function (m) {
      var clase = idClase_(m, e[2]);
      var total = Object.keys(dictadas[clase]).length;
      var si = Object.keys(asistio[clase + '|' + e[0]] || {}).length;
      salida.push([e[2], e[1], m, total, si, total - si, Math.round(100 * si / total)]);
    });
  });
  var hoja = libro.getSheetByName('Resumen') || libro.insertSheet('Resumen');
  hoja.clear();
  hoja.getRange(1, 1, salida.length, 7).setValues(salida);
  hoja.getRange(1, 1, 1, 7).setFontWeight('bold');
  hoja.setFrozenRows(1);
}

/* ---------- Peticiones de la aplicación ---------- */

/** Entrega la aplicación si el proyecto tiene el archivo Index (versión solo Google). */
function doGet() {
  var html;
  try { html = HtmlService.createHtmlOutputFromFile('Index').getContent(); }
  catch (e) { return json_({ ok: true, mensaje: 'Servidor de Asistencia QR funcionando' }); }
  var nombre = JSON.stringify(COLEGIO).replace(/</g, '\\u003c');
  return HtmlService.createHtmlOutput(html.replace('"__COLEGIO__"', function () { return nombre; }))
    .setTitle(COLEGIO)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Peticiones desde la aplicación alojada en otra dirección. */
function doPost(e) {
  return ContentService.createTextOutput(atender(e.postData.contents)).setMimeType(ContentService.MimeType.JSON);
}

/** Peticiones desde la aplicación alojada aquí mismo (google.script.run). */
function atender(texto) {
  try {
    var p = JSON.parse(texto);
    var docente = autenticar_(p.usuario, p.clave);
    var acciones = { entrar: entrar_, sincronizar: sincronizar_, consultar: consultar_, informe: informe_ };
    if (!Object.prototype.hasOwnProperty.call(acciones, p.accion)) throw falla_('peticion', 'Acción desconocida');
    return JSON.stringify({ ok: true, datos: acciones[p.accion](docente, p) });
  } catch (error) {
    if (!error.codigo) console.error(error);
    return JSON.stringify({
      ok: false,
      codigo: error.codigo || 'interno',
      error: error.codigo ? error.message : 'Error del servidor. Intente de nuevo.'
    });
  }
}

function autenticar_(usuario, clave) {
  usuario = String(usuario || '').trim().toLowerCase();
  clave = String(clave || '');
  var cache = CacheService.getScriptCache();
  var llave = 'fallos_' + usuario.slice(0, 100);
  var fallos = Number(cache.get(llave) || 0);
  if (fallos >= MAX_FALLOS) throw falla_('bloqueado', 'Demasiados intentos. Espere 15 minutos.');
  var fila = leer_('Docentes').filter(function (d) {
    return usuario && d[2] && d[0].toLowerCase() === usuario && d[2] === clave;
  })[0];
  if (!fila) {
    cache.put(llave, String(fallos + 1), 900);
    throw falla_('credenciales', 'Usuario o clave incorrectos');
  }
  if (fallos) cache.remove(llave);
  return { usuario: usuario, nombre: fila[1] || fila[0], coordinador: /^(coordinador|admin)/i.test(fila[3]) };
}

/** El administrador (o coordinador) ve todas las clases; el docente, solo las suyas. */
function clasesDe_(docente) {
  var vistas = {};
  return leer_('Clases').filter(function (c) {
    if (!c[1] || !c[2]) return false;
    if (!docente.coordinador && c[0].toLowerCase() !== docente.usuario) return false;
    var id = idClase_(c[1], c[2]);
    if (vistas[id]) return false;
    return (vistas[id] = true);
  }).map(function (c) {
    return { id: idClase_(c[1], c[2]), materia: c[1], grupo: c[2] };
  });
}

function entrar_(docente) {
  var clases = clasesDe_(docente), grupos = {};
  clases.forEach(function (c) { grupos[c.grupo] = true; });
  return {
    docente: { nombre: docente.nombre, coordinador: docente.coordinador },
    clases: clases,
    estudiantes: leer_('Estudiantes').filter(function (e) {
      return e[0] && (docente.coordinador || grupos[e[2]]);
    }).map(function (e) { return { codigo: e[0], nombre: e[1], grupo: e[2] }; })
  };
}

/**
 * Aplica en orden las marcas del teléfono. Es seguro recibir dos veces lo mismo:
 * hay como máximo un registro por estudiante, clase y día.
 */
function sincronizar_(docente, p) {
  var ops = Array.isArray(p.ops) ? p.ops.slice(0, 300) : [];
  if (!ops.length) return { resultados: [] };
  var clases = {}, estudiantes = {};
  clasesDe_(docente).forEach(function (c) { clases[c.id] = c; });
  leer_('Estudiantes').forEach(function (e) { if (e[0]) estudiantes[e[0]] = { nombre: e[1], grupo: e[2] }; });

  var limite = dia_(new Date(Date.now() + 864e5));
  var validas = [], desde = null;
  var resultados = ops.map(function (op) {
    op = op || {};
    var clase = clases[op.claseId], est = estudiantes[op.codigo], error = null;
    if (!clase) error = 'La clase ya no está asignada a este docente';
    else if (!est) error = 'El estudiante ya no está en la lista';
    else if (est.grupo !== clase.grupo) error = 'El estudiante no es de este grupo';
    else if (!/^\d{4}-\d\d-\d\d$/.test(op.fecha) || !/^\d\d:\d\d:\d\d$/.test(op.hora)) error = 'Fecha u hora no válida';
    else if (op.fecha > limite) error = 'La fecha del teléfono está adelantada';
    if (!error) {
      validas.push(op);
      if (!desde || op.fecha < desde) desde = op.fecha;
    }
    return { id: op.id, ok: !error, error: error };
  });
  if (!validas.length) return { resultados: resultados };

  var candado = LockService.getScriptLock();
  candado.waitLock(20000);
  try {
    var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Registros');
    var existentes = {}, nuevas = {}, borrar = {};
    registrosDesde_(desde).forEach(function (r) {
      var k = llave_(r.datos[R.fecha], idClase_(r.datos[R.materia], r.datos[R.grupo]), r.datos[R.codigo]);
      (existentes[k] = existentes[k] || []).push(r.fila);
    });
    validas.forEach(function (op) {
      var k = llave_(op.fecha, op.claseId, op.codigo);
      if (op.op === 'quitar') {
        delete nuevas[k];
        if (existentes[k]) borrar[k] = true;
      } else if (existentes[k]) {
        delete borrar[k];
      } else if (!nuevas[k]) {
        var c = clases[op.claseId];
        nuevas[k] = [op.fecha, op.hora, c.grupo, c.materia, op.codigo, estudiantes[op.codigo].nombre,
          docente.nombre, op.metodo === 'manual' ? 'Manual' : 'QR', ahora_()];
      }
    });
    var filas = Object.keys(nuevas).map(function (k) { return nuevas[k]; });
    if (filas.length) {
      var inicio = hoja.getLastRow() + 1;
      var faltan = inicio + filas.length - 1 - hoja.getMaxRows();
      if (faltan > 0) hoja.insertRowsAfter(hoja.getMaxRows(), faltan + 500);
      hoja.getRange(inicio, 1, filas.length, filas[0].length).setNumberFormat('@').setValues(filas);
    }
    var aBorrar = [];
    Object.keys(borrar).forEach(function (k) { aBorrar = aBorrar.concat(existentes[k]); });
    aBorrar.sort(function (a, b) { return b - a; }).forEach(function (n) { hoja.deleteRow(n); });
    SpreadsheetApp.flush();
  } finally {
    candado.releaseLock();
  }
  return { resultados: resultados };
}

function consultar_(docente, p) {
  if (!clasesDe_(docente).some(function (c) { return c.id === p.claseId; })) {
    throw falla_('permiso', 'Esta clase no está asignada a este docente');
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(p.fecha)) throw falla_('peticion', 'Fecha no válida');
  var marcas = {};
  registrosDesde_(p.fecha).forEach(function (r) {
    var d = r.datos;
    if (d[R.fecha] === p.fecha && idClase_(d[R.materia], d[R.grupo]) === p.claseId) {
      marcas[d[R.codigo]] = { hora: d[R.hora], metodo: d[7] === 'Manual' ? 'manual' : 'qr' };
    }
  });
  return { marcas: marcas };
}

/**
 * Cuenta las asistencias de un mes. El docente recibe solo sus clases; el administrador, todas.
 * Un día cuenta como clase dictada si tuvo al menos un registro.
 */
function informe_(docente, p) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.mes)) throw falla_('peticion', 'Mes no válido');
  var mias = {}, clases = {};
  clasesDe_(docente).forEach(function (c) { mias[c.id] = true; });
  registrosDesde_(p.mes + '-01').forEach(function (r) {
    var d = r.datos, id = idClase_(d[R.materia], d[R.grupo]);
    if (d[R.fecha].slice(0, 7) !== p.mes || !(docente.coordinador || mias[id])) return;
    var c = clases[id] = clases[id] || { materia: d[R.materia], grupo: d[R.grupo], dias: {}, vistos: {}, asistencias: {} };
    c.dias[d[R.fecha]] = true;
    var k = d[R.fecha] + '|' + d[R.codigo];
    if (c.vistos[k]) return;
    c.vistos[k] = true;
    c.asistencias[d[R.codigo]] = (c.asistencias[d[R.codigo]] || 0) + 1;
  });
  return {
    clases: Object.keys(clases).map(function (id) {
      var c = clases[id];
      return { id: id, materia: c.materia, grupo: c.grupo, dias: Object.keys(c.dias).length, asistencias: c.asistencias };
    })
  };
}

/* ---------- Utilidades ---------- */

/** Las funciones del menú no deben poder llamarse desde la página web: ahí getUi() falla. */
function soloDesdeLaHoja_() { SpreadsheetApp.getUi(); }

/** Lee como texto y sin espacios sobrantes, para que "7A " y "7A" sean el mismo grupo. */
function leer_(nombre) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) throw falla_('configuracion', 'Falta la hoja "' + nombre + '". Use el menú Asistencia QR > Preparar hojas.');
  var ultima = hoja.getLastRow();
  if (ultima < 2) return [];
  return limpiar_(hoja.getRange(2, 1, ultima - 1, HOJAS[nombre].length).getDisplayValues());
}

function limpiar_(filas) {
  return filas.map(function (f) { return f.map(function (v) { return String(v).trim(); }); });
}

/**
 * Lee Registros de abajo hacia arriba y se detiene al llegar a filas recibidas
 * antes de la fecha pedida: así no se vuelve lento cuando el año avanza.
 */
function registrosDesde_(fecha) {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Registros');
  if (!hoja) throw falla_('configuracion', 'Falta la hoja "Registros"');
  var fin = hoja.getLastRow(), salida = [];
  var p = fecha.split('-');
  var tope = new Date(Date.UTC(p[0], p[1] - 1, p[2]) - 2 * 864e5).toISOString().slice(0, 10);
  while (fin >= 2) {
    var inicio = Math.max(2, fin - 4999);
    var filas = limpiar_(hoja.getRange(inicio, 1, fin - inicio + 1, HOJAS.Registros.length).getDisplayValues());
    for (var i = 0; i < filas.length; i++) {
      if (filas[i][R.fecha] >= fecha) salida.push({ fila: inicio + i, datos: filas[i] });
    }
    if (filas[0][R.recibido] && filas[0][R.recibido] < tope) break;
    fin = inicio - 1;
  }
  return salida;
}

function idClase_(materia, grupo) { return materia + '|' + grupo; }
function llave_(fecha, claseId, codigo) { return fecha + '|' + claseId + '|' + codigo; }
function dia_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function ahora_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'); }
function falla_(codigo, mensaje) { var e = new Error(mensaje); e.codigo = codigo; return e; }
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
