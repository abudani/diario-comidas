/**
 * Diario de comidas — backend en Google Apps Script.
 * Va pegado dentro del Google Sheet (Extensiones > Apps Script).
 *
 * Propiedades de la secuencia de comandos (Configuración del proyecto > Propiedades):
 *   TOKEN              (obligatoria) clave que escribís en la app
 *   ANTHROPIC_API_KEY  (opcional)    si está, cada audio se ordena en alimentos/cantidades/categorías
 */

var HOJA_REGISTRO = 'Registro';   // una fila por audio
var HOJA_ALIMENTOS = 'Alimentos'; // una fila por alimento (la que conviene analizar)
var COLS_REGISTRO = ['ID', 'Fecha', 'Hora', 'Momento', 'Texto original', 'Resumen', 'Estructurado', 'Error IA'];
var COLS_ALIMENTOS = ['ID', 'Fecha', 'Hora', 'Momento', 'Alimento', 'Cantidad', 'Preparación', 'Categoría', 'Notas'];
var MODELO = 'claude-haiku-5-5';
var ULTIMO_ERROR = '';

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token || body.token !== token) return out({ ok: false, error: 'Clave incorrecta' });

    if (body.action === 'list') return out({ ok: true, rows: listar(String(body.fecha)) });
    if (body.action === 'delete') return out({ ok: true, borrados: borrar(String(body.id)) });
    if (body.action === 'save') return out(guardar(body));
    return out({ ok: false, error: 'Acción desconocida' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hoja(nombre, cols) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.appendRow(cols);
    sh.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#e6f2ee');
    sh.setFrozenRows(1);
    sh.getRange(2, 2, sh.getMaxRows() - 1, 2).setNumberFormat('@'); // Fecha y Hora como texto
  }
  return sh;
}

function guardar(b) {
  var texto = String(b.texto || '').trim();
  if (!texto) return { ok: false, error: 'Texto vacío' };
  var fecha = String(b.fecha), hora = String(b.hora);
  var id = Utilities.getUuid().slice(0, 8);

  var est = estructurar(texto, hora); // null si no hay API key o falla
  var momento = est ? est.momento : momentoPorHora(hora);
  var resumen = est ? est.items.map(function (i) {
    return (i.cantidad ? i.cantidad + ' ' : '') + i.alimento;
  }).join(', ') : '';

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    hoja(HOJA_REGISTRO, COLS_REGISTRO).appendRow([id, fecha, hora, momento, texto, resumen, est ? 'sí' : 'no', est ? '' : ULTIMO_ERROR]);
    if (est) {
      var sh = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS);
      est.items.forEach(function (i) {
        sh.appendRow([id, fecha, hora, momento, i.alimento || '', i.cantidad || '', i.preparacion || '', i.categoria || '', i.notas || '']);
      });
    }
  } finally {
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
    .map(function (r) { return { id: r[0], fecha: r[1], hora: r[2], momento: r[3], texto: r[4], resumen: r[5] }; })
    .sort(function (a, b) { return a.hora < b.hora ? -1 : 1; });
}

function borrar(id) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var total = 0;
  try {
    [[HOJA_REGISTRO, COLS_REGISTRO], [HOJA_ALIMENTOS, COLS_ALIMENTOS]].forEach(function (p) {
      var sh = hoja(p[0], p[1]);
      for (var r = sh.getLastRow(); r >= 2; r--) {
        if (String(sh.getRange(r, 1).getValue()) === id) { sh.deleteRow(r); total++; }
      }
    });
  } finally {
    lock.releaseLock();
  }
  return total;
}

function momentoPorHora(hora) {
  var h = parseInt(String(hora).split(':')[0], 10);
  if (h >= 5 && h < 11) return 'Desayuno';
  if (h >= 11 && h < 15) return 'Almuerzo';
  if (h >= 15 && h < 19) return 'Merienda';
  if (h >= 19 && h < 24) return 'Cena';
  return 'Colación';
}

/** Ordena el texto hablado con Claude. Devuelve {momento, items[]} o null. */
function estructurar(texto, hora) {
  ULTIMO_ERROR = '';
  var key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) { ULTIMO_ERROR = 'Falta la propiedad ANTHROPIC_API_KEY'; return null; }
  var sistema =
    'Sos un asistente que ordena el relato oral de lo que una persona comió o tomó. ' +
    'Respondé SOLO con JSON válido, sin texto extra, con esta forma: ' +
    '{"momento":"Desayuno|Almuerzo|Merienda|Cena|Colación|Bebida|Otro",' +
    '"items":[{"alimento":"","cantidad":"","preparacion":"","categoria":"Proteína|Verdura|Fruta|Cereal/harina|Lácteo|Dulce/postre|Grasa|Bebida|Ultraprocesado|Otro","notas":""}]}. ' +
    'Un ítem por alimento o bebida. Usá las palabras de la persona; no inventes cantidades que no dijo (dejá "" si no las dijo). ' +
    'Si no aclara el momento, deducilo por lo que dice o por la hora (' + hora + '). ' +
    '"notas" sirve para contexto relevante (con quién, dónde, hambre, ansiedad, etc.) si lo menciona.';
  try {
    var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      payload: JSON.stringify({ model: MODELO, max_tokens: 1024, system: sistema, messages: [{ role: 'user', content: texto }] }),
      muteHttpExceptions: true
    });
    if (r.getResponseCode() !== 200) { ULTIMO_ERROR = 'HTTP ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300); return null; }
    var t = JSON.parse(r.getContentText()).content
      .filter(function (b) { return b.type === 'text'; })
      .map(function (b) { return b.text; }).join('');
    if (!t) { ULTIMO_ERROR = 'Respuesta sin texto: ' + r.getContentText().slice(0, 300); return null; }
    var j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    if (!j.items || !j.items.length) { ULTIMO_ERROR = 'La IA no devolvió alimentos'; return null; }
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

/** Vuelve a ordenar los audios que quedaron con Estructurado = "no". Correr desde el editor. */
function reprocesar() {
  var reg = hoja(HOJA_REGISTRO, COLS_REGISTRO);
  var ali = hoja(HOJA_ALIMENTOS, COLS_ALIMENTOS);
  var n = reg.getLastRow() - 1;
  if (n < 1) return;
  var datos = reg.getRange(2, 1, n, COLS_REGISTRO.length).getDisplayValues();
  datos.forEach(function (r, k) {
    if (r[6] !== 'no') return;
    var est = estructurar(r[4], r[2]);
    var fila = k + 2;
    if (!est) { reg.getRange(fila, 8).setValue(ULTIMO_ERROR); return; }
    est.items.forEach(function (i) {
      ali.appendRow([r[0], r[1], r[2], est.momento, i.alimento || '', i.cantidad || '', i.preparacion || '', i.categoria || '', i.notas || '']);
    });
    reg.getRange(fila, 4).setValue(est.momento);
    reg.getRange(fila, 6).setValue(est.items.map(function (i) { return (i.cantidad ? i.cantidad + ' ' : '') + i.alimento; }).join(', '));
    reg.getRange(fila, 7).setValue('sí');
    reg.getRange(fila, 8).setValue('');
  });
}
