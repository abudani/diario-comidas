# Diario de comidas por voz

Página estática (GitHub Pages) + Google Apps Script que escribe en un Google Sheet.
Hablás desde el teléfono → se transcribe en el navegador → se guarda en el Sheet.

## Armado (una sola vez, ~10 min)

### 1. El Sheet y el script
1. Creá un Google Sheet nuevo (ej. "Diario de comidas").
2. **Extensiones → Apps Script**. Borrá lo que haya y pegá `apps-script/Code.gs`.
3. **Configuración del proyecto → Propiedades de la secuencia de comandos → Agregar**:
   - `TOKEN` = una clave inventada por vos (ej. `manzana-azul-82`).
   - `ANTHROPIC_API_KEY` = tu clave de Anthropic. Con ella cada audio se
     separa en alimentos, cantidades y categorías (hoja `Alimentos`). Sin ella solo se
     llena la hoja `Registro` con el texto y el momento (desayuno, almuerzo…) según la hora.
4. **Implementar → Nueva implementación → Aplicación web**: ejecutar como *Yo*,
   acceso *Cualquier persona*. Autorizá los permisos y copiá la URL que termina en `/exec`.

### 2. La página
1. Subí esta carpeta a un repo de GitHub.
2. **Settings → Pages → Deploy from a branch → main / (root)**.
3. Abrí `https://<tu-usuario>.github.io/<repo>/` en el teléfono (Chrome en Android).
4. ⚙️ → pegá la URL `/exec` y la clave → Guardar. Opcional: menú ⋮ → *Agregar a pantalla de inicio*.

## Uso
Tocá el micrófono, hablá ("almorcé dos milanesas con puré y agua"), tocá de nuevo,
revisá el texto y **Guardar**. Si no hay conexión queda en el teléfono y se reintenta.

## Notas
- El repo es público pero **no tiene secretos**: la URL y la clave se guardan solo en el
  navegador del teléfono; la clave de Anthropic vive en el Apps Script.
- Pensado para Android/Chrome. La transcripción usa el reconocimiento de voz del navegador (el audio lo procesa Google/Apple,
  no se guarda). No se almacenan archivos de audio.
- Si cambiás `Code.gs`, hay que volver a implementar (nueva versión) para que tome efecto.
- Con la clave de Anthropic, el texto de tus comidas se envía a Anthropic para ordenarlo.

## Armarlo con Claude Code

Cloná el repo, abrilo con Claude Code y pedile que te guíe: las instrucciones están en `CLAUDE.md`.

## Versión para nutricionistas (separada)

La carpeta `nutricionista/` tiene otra versión: un solo Sheet con varios pacientes, una clave por paciente y link de activación. No toca la versión personal de la raíz. Página: https://abudani.github.io/diario-comidas/nutricionista/ — el `Code.gs` de esa carpeta va en un Sheet/script aparte.
