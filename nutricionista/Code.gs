/**
 * Diario de comidas — backend en Google Apps Script.
 * Va pegado dentro del Google Sheet (Extensiones > Apps Script).
 *
 * Propiedades de la secuencia de comandos (Configuración del proyecto > Propiedades):
 *   TOKEN              clave de la dueña del Sheet (usa las pestañas Registro y Alimentos)
 *   ANTHROPIC_API_KEY  (obligatoria para ordenar y estimar calorías)
 *
 * VARIOS PACIENTES: en la pestaña "Pacientes" (se crea sola) escribí un nombre por fila
 * y corré el menú "Diario > Generar links de pacientes". Cada paciente recibe su clave
 * y un link de activación; sus datos quedan en pestañas propias ("Registro - Nombre",
 * "Alimentos - Nombre"). Para dar de baja a alguien: Activo = No.
 */

var PAGINA = 'https://abudani.github.io/diario-comidas/nutricionista/';
var HOJA_PACIENTES = 'Pacientes';
var COLS_PACIENTES = ['Nombre', 'Clave', 'Activo', 'Link de activación', 'Creado'];
// Se ajustan en cada pedido según quién escribe (dueña o paciente)
var HOJA_REGISTRO = 'Registro';   // una fila por audio
var HOJA_ALIMENTOS = 'Alimentos'; // una fila por alimento (la que conviene analizar)
var COLS_REGISTRO = ['ID', 'Fecha', 'Hora', 'Momento', 'Texto original', 'Resumen', 'Estructurado', 'Error IA', 'Kcal mín', 'Kcal máx'];
var COLS_ALIMENTOS = ['ID', 'Fecha', 'Hora', 'Momento', 'Alimento', 'Cantidad', 'Preparación', 'Categoría', 'Notas', 'Kcal mín', 'Kcal máx', 'Porción supuesta'];
var MODELO = 'claude-haiku-5-5';
var ULTIMO_ERROR = '';

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var quien = resolverClave(String(body.token || ''));
    if (!quien) return out({ ok: false, error: 'Clave incorrecta' });
    HOJA_REGISTRO = quien.registro;
    HOJA_ALIMENTOS = quien.alimentos;

    if (body.action === 'list') return out({ ok: true, rows: listar(String(body.fecha)) });
    if (body.action === 'resumen') return out({ ok: true, dias: resumen() });
    if (body.action === 'detalle') return out({ ok: true, datos: detalle() });
    if (body.action === 'delete') return out({ ok: true, borrados: borrar(String(body.id)) });
    if (body.action === 'save') return out(guardar(body));
    return out({ ok: false, error: 'Acción desconocida' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

/** Devuelve {registro, alimentos} según la clave, o null si no es válida ni está activa. */
function resolverClave(clave) {
  if (!clave) return null;
  var dueña = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (dueña && clave === dueña) return { registro: 'Registro', alimentos: 'Alimentos' };
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_PACIENTES);
  if (!sh || sh.getLastRow() < 2) return null;
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues();
  for (var i = 0; i < v.length; i++) {
    if (v[i][1] && v[i][1] === clave && String(v[i][2]).trim().toLowerCase() !== 'no') {
      var n = nombreSeguro(v[i][0]);
      if (!n) return null;
      return { registro: 'Registro - ' + n, alimentos: 'Alimentos - ' + n };
    }
  }
  return null;
}

/** Nombre apto para pestaña (sin caracteres que Sheets no permite). */
function nombreSeguro(nombre) {
  return String(nombre || '').replace(/[\[\]*?:\/\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** Menú en el Sheet. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Diario').addItem('Generar links de pacientes', 'generarLinks').addToUi();
}

/**
 * Lee la pestaña Pacientes: a cada nombre sin clave le crea una clave y su link de activación.
 * Las filas que ya tienen clave no se tocan.
 */
function generarLinks() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(HOJA_PACIENTES);
  if (!sh) {
    sh = ss.insertSheet(HOJA_PACIENTES);
    sh.appendRow(COLS_PACIENTES);
    sh.setFrozenRows(1);
    estiloEncabezado(sh, COLS_PACIENTES);
    sh.setColumnWidth(4, 500);
    aviso('Creé la pestaña "Pacientes". Escribí un nombre por fila en la columna A y volvé a correr "Generar links de pacientes".');
    return;
  }
  var url = urlApp();
  if (!url) return;
  var n = sh.getLastRow() - 1, hechos = 0, problemas = [];
  if (n < 1) { aviso('No hay nombres en la pestaña Pacientes.'); return; }
  var v = sh.getRange(2, 1, n, COLS_PACIENTES.length).getDisplayValues();
  var usados = {};
  v.forEach(function (r) { var s = nombreSeguro(r[0]).toLowerCase(); if (s && r[1]) usados[s] = 1; });
  v.forEach(function (r, k) {
    if (!r[0] || r[1]) return;
    var s = nombreSeguro(r[0]).toLowerCase();
    if (!s) { problemas.push('fila ' + (k + 2) + ': nombre inválido'); return; }
    if (usados[s]) { problemas.push('fila ' + (k + 2) + ': el nombre "' + r[0] + '" ya existe'); return; }
    usados[s] = 1;
    var clave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 28);
    var link = PAGINA + '#u=' + encodeURIComponent(url) + '&t=' + clave;
    sh.getRange(k + 2, 2, 1, 4).setValues([[clave, 'Sí', link, Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')]]);
    hoja('Registro - ' + nombreSeguro(r[0]), COLS_REGISTRO);
    hoja('Alimentos - ' + nombreSeguro(r[0]), COLS_ALIMENTOS);
    hechos++;
  });
  aviso('Listo: ' + hechos + ' link(s) nuevo(s) en la columna D.' + (problemas.length ? '\nRevisar: ' + problemas.join('; ') : ''));
}

/**
 * URL de la aplicación web (la que termina en /exec, de Implementar > Administrar implementaciones).
 * getUrl() no es confiable (a veces devuelve otra dirección), así que se pide una vez y se guarda.
 */
function urlApp() {
  var props = PropertiesService.getScriptProperties();
  var url = props.getProperty('URL_APP');
  if (url) return url;
  try {
    var r = SpreadsheetApp.getUi().prompt('URL de la aplicación web',
      'Pegá la URL de Implementar > Administrar implementaciones > Aplicación web (termina en /exec):', SpreadsheetApp.getUi().ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== SpreadsheetApp.getUi().Button.OK) return '';
    url = r.getResponseText().trim();
  } catch (e) { return ''; }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    aviso('Esa URL no parece válida. Tiene que ser como https://script.google.com/macros/s/…/exec (sin /a/dominio).');
    return '';
  }
  props.setProperty('URL_APP', url);
  return url;
}

function aviso(msg) {
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Devuelve la hoja; si no existe la crea, y si le faltan columnas nuevas agrega los encabezados. */
function hoja(nombre, cols) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.appendRow(cols);
    sh.setFrozenRows(1);
    sh.getRange(2, 2, sh.getMaxRows() - 1, 2).setNumberFormat('@'); // Fecha y Hora como texto
    estiloEncabezado(sh, cols);
  } else if (sh.getLastColumn() < cols.length) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    estiloEncabezado(sh, cols);
  }
  return sh;
}

function estiloEncabezado(sh, cols) {
  sh.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#e6f2ee');
}

function num(x) {
  var n = Number(x);
  return isFinite(n) && n >= 0 ? Math.round(n) : '';
}

function totales(items) {
  var mn = 0, mx = 0, ok = false;
  items.forEach(function (i) {
    if (i.kcal_min !== '' && i.kcal_max !== '') { mn += i.kcal_min; mx += i.kcal_max; ok = true; }
  });
  return ok ? [mn, mx] : ['', ''];
}

function filaAlimento(id, fecha, hora, momento, i) {
  return [id, fecha, hora, momento, i.alimento || '', i.cantidad || '', i.preparacion || '', i.categoria || '', i.notas || '', i.kcal_min, i.kcal_max, i.porcion_supuesta || ''];
}

function resumenDe(items) {
  return items.map(function (i) { return (i.cantidad ? i.cantidad + ' ' : '') + i.alimento; }).join(', ');
}

function guardar(b) {
  if (b.id) return editar(b); // viene con id: es una corrección de un registro existente
  var texto = String(b.texto || '').trim();
  if (!texto) return { ok: false, error: 'Texto vacío' };
  var fecha = String(b.fecha), hora = String(b.hora);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{1,2}:\d{2}$/.test(hora)) return { ok: false, error: 'Fecha u hora inválida' };
  // cid: id que genera la página; si el envío se repite (corte, reintento) no se duplica el registro
  var cid = /^[a-z0-9]{8,12}$/.test(String(b.cid || '')) ? String(b.cid) : '';
  if (cid && !b._id && existeRegistro(cid)) return { ok: true, id: cid, estructurado: true, aviso: '' };
  var id = b._id || cid || Utilities.getUuid().slice(0, 8);

  var est = estructurar(texto, hora); // null si falla
  var momento = est ? est.momento : momentoPorHora(hora);
  var tot = est ? totales(est.items) : ['', ''];

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (cid && !b._id && existeRegistro(cid)) return { ok: true, id: cid, estructurado: true, aviso: '' };
    hoja(HOJA_REGISTRO, COLS_REGISTRO).appendRow([id, fecha, hora, momento, texto, est ? resumenDe(est.items) : '', est ? 'sí' : 'no', est ? '' : ULTIMO_ERROR, tot[0], tot[1]]);
    if (est) {
      var sh = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS);
      est.items.forEach(function (i) { sh.appendRow(filaAlimento(id, fecha, hora, momento, i)); });
    }
  } finally {
    SpreadsheetApp.flush(); // que el otro pedido vea lo escrito antes de soltar el candado
    lock.releaseLock();
  }
  return { ok: true, id: id, estructurado: !!est, aviso: est ? '' : ULTIMO_ERROR };
}

function listar(fecha) {
  var sh = hoja(HOJA_REGISTRO, COLS_REGISTRO);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, COLS_REGISTRO.length).getDisplayValues()
    .filter(function (r) { return r[1] === fecha; })
    .map(function (r) { return { id: r[0], fecha: r[1], hora: r[2], momento: r[3], texto: r[4], resumen: r[5], kcalMin: r[8], kcalMax: r[9] }; })
    .sort(function (a, b) { return a.hora < b.hora ? -1 : 1; });
}

function borrar(id) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var total = 0;
  try {
    [[HOJA_REGISTRO, COLS_REGISTRO], [HOJA_ALIMENTOS, COLS_ALIMENTOS]].forEach(function (p) {
      total += borrarFilas(hoja(p[0], p[1]), id);
    });
  } finally {
    lock.releaseLock();
  }
  return total;
}

/** Borra las filas de un registro. Lee la columna de IDs una sola vez y borra de a bloques. */
function borrarFilas(sh, id) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  var ids = sh.getRange(2, 1, n, 1).getDisplayValues();
  var total = 0, k = n - 1;
  while (k >= 0) { // de abajo hacia arriba, para que no se corran las filas
    if (ids[k][0] === id) {
      var fin = k;
      while (k > 0 && ids[k - 1][0] === id) k--; // las filas de un mismo registro van juntas
      sh.deleteRows(k + 2, fin - k + 1);
      total += fin - k + 1;
    }
    k--;
  }
  return total;
}

function existeRegistro(id) {
  var sh = hoja(HOJA_REGISTRO, COLS_REGISTRO), n = sh.getLastRow() - 1;
  if (n < 1) return false;
  var ids = sh.getRange(2, 1, n, 1).getDisplayValues();
  for (var k = 0; k < n; k++) if (ids[k][0] === id) return true;
  return false;
}

function momentoPorHora(hora) {
  var h = parseInt(String(hora).split(':')[0], 10);
  if (h >= 5 && h < 11) return 'Desayuno';
  if (h >= 11 && h < 15) return 'Almuerzo';
  if (h >= 15 && h < 19) return 'Merienda';
  if (h >= 19 && h < 24) return 'Cena';
  return 'Colación';
}

/** Ordena el texto hablado con Claude y estima calorías. Devuelve {momento, items[]} o null. */
function estructurar(texto, hora) {
  ULTIMO_ERROR = '';
  var key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) { ULTIMO_ERROR = 'Falta la propiedad ANTHROPIC_API_KEY'; return null; }
  var sistema =
    'Sos un asistente que ordena el relato oral de lo que una persona comió o tomó, y estima calorías. ' +
    'Respondé SOLO con JSON válido, sin texto extra, con esta forma: ' +
    '{"momento":"Desayuno|Almuerzo|Merienda|Cena|Colación|Bebida|Otro",' +
    '"items":[{"alimento":"","cantidad":"","preparacion":"","categoria":"Proteína|Verdura|Fruta|Cereal/harina|Lácteo|Dulce/postre|Grasa|Bebida|Ultraprocesado|Otro","notas":"","kcal_min":0,"kcal_max":0,"porcion_supuesta":""}]}. ' +
    'Un ítem por alimento o bebida. En "cantidad" usá las palabras de la persona; no inventes cantidades que no dijo (dejá "" si no las dijo). ' +
    'Si no aclara el momento, deducilo por lo que dice o por la hora (' + hora + '). ' +
    '"notas" sirve para contexto relevante (con quién, dónde, hambre, ansiedad, etc.) si lo menciona. ' +
    'Calorías: primero decidí la porción MÁS PROBABLE (si la persona no dio cantidad, asumí una porción típica de un adulto, ni la más chica ni la más grande) ' +
    'y estimá las kcal de esa porción. Después devolvé un rango ESTRECHO alrededor de esa estimación (kcal_min y kcal_max, números enteros): ' +
    'kcal_max no debe superar kcal_min x 1.3 (más o menos 15%), incluso si la cantidad es vaga; la duda se refleja en "porcion_supuesta", no ensanchando el rango. ' +
    'Excepción: alimentos de muy pocas calorías (menos de 30 kcal), donde alcanza con un rango de hasta 10 kcal. ' +
    'Equivalencias de la persona para cantidades vagas (usalas siempre, tienen prioridad sobre cualquier porción "típica"): ' +
    '"un poquito" o "una pizca" = 1 cucharada sopera rasa (~10 g) en alimentos secos o densos como avena, chía, semillas o frutos secos, y 1 cucharadita en condimentos, azúcar, aceite o miel; ' +
    '"un poco" = 2 cucharadas soperas (~20 g) en alimentos secos o densos, y media porción chica (~100 g) en acompañamientos como arroz, puré o papa; ' +
    '"unas rodajas" = 2 rodajas. ' +
    'En "porcion_supuesta" escribí en pocas palabras qué porción asumiste (ej. "2 milanesas medianas al horno, ~150 g c/u"). ' +
    'Si no hay forma razonable de estimar, poné 0 en ambos.';
  try {
    var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({ model: MODELO, max_tokens: 2000, system: sistema, messages: [{ role: 'user', content: texto }] }),
      muteHttpExceptions: true
    });
    if (r.getResponseCode() !== 200) { ULTIMO_ERROR = 'HTTP ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300); return null; }
    var t = JSON.parse(r.getContentText()).content
      .filter(function (b) { return b.type === 'text'; })
      .map(function (b) { return b.text; }).join('');
    if (!t) { ULTIMO_ERROR = 'Respuesta sin texto: ' + r.getContentText().slice(0, 300); return null; }
    var j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    if (!j.items || !j.items.length) { ULTIMO_ERROR = 'La IA no devolvió alimentos'; return null; }
    j.items.forEach(function (i) {
      i.kcal_min = num(i.kcal_min);
      i.kcal_max = num(i.kcal_max);
      if (i.kcal_min !== '' && i.kcal_max !== '' && i.kcal_min > i.kcal_max) { var x = i.kcal_min; i.kcal_min = i.kcal_max; i.kcal_max = x; }
      if (i.kcal_min === 0 && i.kcal_max === 0) { i.kcal_min = ''; i.kcal_max = ''; }
    });
    return { momento: j.momento || momentoPorHora(hora), items: j.items };
  } catch (err) {
    ULTIMO_ERROR = String(err).slice(0, 300);
    return null;
  }
}

/** Para probar desde el editor sin la app. */
function prueba() {
  Logger.log(JSON.stringify(guardar({ texto: 'Almorcé dos milanesas de pollo con puré y un vaso de agua', fecha: '2026-11-26', hora: '13:10' })));
}

/**
 * Vuelve a ordenar y estimar calorías de los audios que no se ordenaron
 * o que todavía no tienen calorías. Correr desde el editor.
 */
function reprocesar() { procesarPendientes(false); }

/** Recalcula TODOS los audios (útil cuando se cambia el criterio de calorías). Correr desde el editor. */
function recalcularTodo() { procesarPendientes(true); }

function procesarPendientes(todo) {
  var reg = hoja(HOJA_REGISTRO, COLS_REGISTRO);
  var ali = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS);
  var n = reg.getLastRow() - 1;
  if (n < 1) return;
  var datos = reg.getRange(2, 1, n, COLS_REGISTRO.length).getDisplayValues();
  datos.forEach(function (r, k) {
    if (!todo && r[6] === 'sí' && r[8] !== '') return; // ya está completo
    var est = estructurar(r[4], r[2]);
    var fila = k + 2;
    if (!est) { reg.getRange(fila, 8).setValue(ULTIMO_ERROR); return; }
    borrarFilas(ali, r[0]); // por si había alimentos viejos de este audio
    est.items.forEach(function (i) { ali.appendRow(filaAlimento(r[0], r[1], r[2], est.momento, i)); });
    var tot = totales(est.items);
    reg.getRange(fila, 4).setValue(est.momento);
    reg.getRange(fila, 6).setValue(resumenDe(est.items));
    reg.getRange(fila, 7).setValue('sí');
    reg.getRange(fila, 8).setValue('');
    reg.getRange(fila, 9, 1, 2).setValues([tot]);
  });
}

/** Totales por día (desde la hoja Alimentos): kcal, comidas, y desglose por categoría y por momento. */
function resumen() {
  var sh = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  var v = sh.getRange(2, 1, n, COLS_ALIMENTOS.length).getDisplayValues();
  var dias = {};
  v.forEach(function (r) {
    var f = r[1];
    if (!f) return;
    var d = dias[f] || (dias[f] = { fecha: f, min: 0, max: 0, ids: {}, cat: {}, mom: {} });
    d.ids[r[0]] = 1;
    var mn = Number(r[9]), mx = Number(r[10]);
    if (r[9] === '' || r[10] === '' || !isFinite(mn) || !isFinite(mx)) return;
    d.min += mn; d.max += mx;
    var c = r[7] || 'Otro', m = r[3] || 'Otro';
    var ac = d.cat[c] || (d.cat[c] = [0, 0]); ac[0] += mn; ac[1] += mx;
    var am = d.mom[m] || (d.mom[m] = [0, 0]); am[0] += mn; am[1] += mx;
  });
  return Object.keys(dias).sort().map(function (f) {
    var d = dias[f];
    return { fecha: d.fecha, min: d.min, max: d.max, comidas: Object.keys(d.ids).length, cat: d.cat, mom: d.mom };
  });
}

/** Registros (una fila por audio) y alimentos, para armar el cuadro semanal y el día típico en la página. */
function detalle() {
  var reg = hoja(HOJA_REGISTRO, COLS_REGISTRO), ali = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS);
  var nr = reg.getLastRow() - 1, na = ali.getLastRow() - 1;
  var registros = nr < 1 ? [] : reg.getRange(2, 1, nr, COLS_REGISTRO.length).getDisplayValues().map(function (r) {
    return { id: r[0], fecha: r[1], hora: r[2], momento: r[3], resumen: String(r[5] || r[4]).slice(0, 140), kmin: r[8], kmax: r[9] };
  });
  var alimentos = na < 1 ? [] : ali.getRange(2, 1, na, COLS_ALIMENTOS.length).getDisplayValues().map(function (r) {
    return { id: r[0], fecha: r[1], hora: r[2], momento: r[3], alimento: r[4], cantidad: r[5], kmin: r[9], kmax: r[10] };
  });
  return { registros: registros, alimentos: alimentos };
}

/**
 * Corrige un registro: puede cambiar el texto, el día o la hora de la comida.
 * Si solo cambia el día o la hora, no se vuelve a estimar (las calorías quedan igual).
 * Si cambia el texto, se vuelve a ordenar y estimar con Claude.
 */
function editar(b) {
  var id = String(b.id), texto = String(b.texto || '').trim();
  var fecha = String(b.fecha), hora = String(b.hora);
  if (!texto) return { ok: false, error: 'Texto vacío' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{1,2}:\d{2}$/.test(hora)) return { ok: false, error: 'Fecha u hora inválida' };

  var reg = hoja(HOJA_REGISTRO, COLS_REGISTRO);
  var n = reg.getLastRow() - 1, fila = -1, viejo = '';
  if (n >= 1) {
    var v = reg.getRange(2, 1, n, 5).getDisplayValues();
    for (var k = 0; k < n; k++) {
      if (v[k][0] === id) { fila = k + 2; viejo = String(v[k][4]).trim(); break; }
    }
  }
  if (fila < 0) return { ok: false, error: 'No encontré ese registro (¿ya lo borraste?)' };

  if (viejo === texto) { // solo cambió el día o la hora
    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      reg.getRange(fila, 2, 1, 2).setNumberFormat('@').setValues([[fecha, hora]]);
      var ali = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS), m = ali.getLastRow() - 1;
      if (m >= 1) {
        var ids = ali.getRange(2, 1, m, 1).getDisplayValues();
        for (var j = 0; j < m; j++) {
          if (ids[j][0] === id) ali.getRange(j + 2, 2, 1, 2).setNumberFormat('@').setValues([[fecha, hora]]);
        }
      }
    } finally {
      lock.releaseLock();
    }
    return { ok: true, id: id, estructurado: true, aviso: '' };
  }

  borrar(id);
  return guardar({ texto: texto, fecha: fecha, hora: hora, _id: id });
}
