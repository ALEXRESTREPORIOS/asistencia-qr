// node --test pruebas/servidor.test.js
const test = require('node:test'), A = require('node:assert/strict');
const { crear, sembrar } = require('./simulador');
const d = new Date(), p = n => String(n).padStart(2, '0');
const HOY = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
let n = 0;
const op = (claseId, codigo, extra) => ({ id: 'x' + ++n, op: 'marcar', fecha: HOY, hora: '08:01:02', claseId, codigo, metodo: 'qr', ...extra });
function armar() {
  const s = crear(), x = sembrar(s);
  const como = (u, accion, e) => s.post({ accion, usuario: u, clave: x.clave(u), ...e });
  return { s, ...x, como, reg: () => s.hojas.Registros.d.slice(1, s.hojas.Registros.getLastRow()) };
}
test('códigos únicos y estables', () => {
  const { s, codigo } = armar(), antes = [0, 1, 2, 3].map(codigo);
  A.equal(new Set(antes).size, 4); antes.forEach(c => A.match(c, /^E[A-Z2-9]{10}$/));
  s.g.generarFaltantes(); A.deepEqual([0, 1, 2, 3].map(codigo), antes);
});
test('cada docente ve solo sus grupos; coordinación ve todo', () => {
  const { como } = armar();
  A.equal(como('marta', 'entrar').datos.estudiantes.length, 3);
  A.equal(como('pedro', 'entrar').datos.estudiantes.length, 2);
  const c = como('coord', 'entrar').datos; A.equal(c.estudiantes.length, 4); A.equal(c.clases.length, 3);
});
test('el mismo código sirve en varias clases del día y no se duplica', () => {
  const { como, codigo, reg } = armar(), ana = codigo(0);
  const o = op('Inglés|7A', ana);
  como('marta', 'sincronizar', { ops: [o] }); como('marta', 'sincronizar', { ops: [o, op('Inglés|7A', ana)] });
  como('pedro', 'sincronizar', { ops: [op('Matemática|7A', ana)] });
  A.deepEqual(reg().map(r => [r[0], r[1], r[3], r[5], r[6]]), [[HOY, '08:01:02', 'Inglés', 'Pérez, Ana', 'Marta Gil'], [HOY, '08:01:02', 'Matemática', 'Pérez, Ana', 'Pedro Paz']]);
  A.deepEqual(Object.keys(como('marta', 'consultar', { claseId: 'Inglés|7A', fecha: HOY }).datos.marcas), [ana]);
});
test('quitar y volver a marcar', () => {
  const { como, codigo, reg } = armar(), a = codigo(0), b = codigo(1), c = 'Inglés|7A';
  como('marta', 'sincronizar', { ops: [op(c, a), op(c, b)] });
  como('marta', 'sincronizar', { ops: [op(c, a, { op: 'quitar' })] }); A.deepEqual(reg().map(r => r[4]), [b]);
  como('marta', 'sincronizar', { ops: [op(c, b, { op: 'quitar' }), op(c, b), op(c, a), op(c, a, { op: 'quitar' })] });
  A.deepEqual(reg().map(r => r[4]), [b]);
});
test('rechaza clase ajena, otro grupo, código desconocido y fecha futura', () => {
  const { como, codigo, reg } = armar();
  const r = como('marta', 'sincronizar', { ops: [op('Matemática|7A', codigo(0)), op('Inglés|7A', codigo(2)), op('Inglés|7A', 'NADA'), op('Inglés|7A', codigo(0), { fecha: '2999-01-01' })] });
  A.deepEqual(r.datos.resultados.map(x => x.ok), [false, false, false, false]); A.equal(reg().length, 0);
  A.equal(como('marta', 'consultar', { claseId: 'Matemática|7A', fecha: HOY }).codigo, 'permiso');
});
test('clave errada y bloqueo', () => {
  const { s, como } = armar();
  for (let i = 0; i < 8; i++) A.equal(s.post({ accion: 'entrar', usuario: 'marta', clave: 'no' }).codigo, 'credenciales');
  A.equal(como('marta', 'entrar').codigo, 'bloqueado'); A.equal(como('pedro', 'entrar').ok, true);
  A.equal(s.post({ accion: 'constructor', usuario: 'pedro', clave: s.hojas.Docentes.d[2][2] }).codigo, 'peticion');
});
test('hoja con miles de filas: crece y no duplica', () => {
  const { s, como, codigo, reg } = armar(), h = s.hojas.Registros; h.max = 12001;
  h.getRange(2, 1, 12000, 9).setValues(Array.from({ length: 12000 }, (_, i) => ['2020-01-01', '08:00:00', '7A', 'Inglés', 'v' + i, 'x', 'y', 'QR', '2020-01-01 08:00:00']));
  const o = op('Inglés|7A', codigo(0));
  como('marta', 'sincronizar', { ops: [o] }); como('marta', 'sincronizar', { ops: [o] }); A.equal(reg().length, 12001);
  A.equal(Object.keys(como('marta', 'consultar', { claseId: 'Inglés|7A', fecha: '2020-01-01' }).datos.marcas).length, 12000);
});
test('resumen de asistencia', () => {
  const { s, como, codigo } = armar();
  como('marta', 'sincronizar', { ops: [op('Inglés|7A', codigo(0)), op('Inglés|7A', codigo(1), { fecha: '2026-01-15' }), op('Inglés|7A', codigo(0), { fecha: '2026-01-15' })] });
  s.g.actualizarResumen();
  A.deepEqual(s.hojas.Resumen.d.slice(1), [['7A', 'Pérez, Ana', 'Inglés', 2, 2, 0, 100], ['7A', 'Ñáñez, José', 'Inglés', 2, 1, 1, 50]]);
});
test('desde la web no se pueden ejecutar las funciones del menú', () => {
  const { s, como } = armar(); s.g.enWeb = true;
  for (const f of ['prepararHojas', 'generarFaltantes', 'actualizarResumen']) A.throws(() => s.g[f](), /getUi/);
  A.equal(como('marta', 'entrar').ok, true);
});
test('la página lleva el nombre del colegio', () => {
  const { s } = armar(); s.g.COLEGIO = 'I. E. "La Paz" $& </script>';
  const t = s.g.doGet().t; A.ok(t.includes('"I. E. \\"La Paz\\" $& \\u003c/script>"')); A.ok(!t.includes('__COLEGIO__'));
});
test('informe mensual: días, alcance por docente y duplicados', () => {
  const { s, como, codigo } = armar(), h = s.hojas.Registros, a = codigo(0), b = codigo(1);
  const f = (fecha, m, c) => [fecha, '08:00:00', '7A', m, c, 'x', 'y', 'QR', fecha + ' 08:00:00'];
  const filas = [f('2026-02-27', 'Inglés', a), f('2026-03-02', 'Inglés', a), f('2026-03-02', 'Inglés', a), f('2026-03-02', 'Inglés', b), f('2026-03-09', 'Inglés', a), f('2026-03-09', 'Matemática', b), f('2026-04-01', 'Inglés', b)];
  h.getRange(2, 1, filas.length, 9).setValues(filas);
  A.deepEqual(como('marta', 'informe', { mes: '2026-03' }).datos.clases, [{ id: 'Inglés|7A', materia: 'Inglés', grupo: '7A', dias: 2, asistencias: { [a]: 2, [b]: 1 } }]);
  A.equal(como('coord', 'informe', { mes: '2026-03' }).datos.clases.length, 2);
  A.equal(como('marta', 'informe', { mes: '2026-13' }).codigo, 'peticion');
  s.hojas.Docentes.d[3][3] = 'Administrador'; A.equal(como('coord', 'entrar').datos.docente.coordinador, true);
});
