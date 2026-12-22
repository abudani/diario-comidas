# Instrucciones para Claude Code: Diario de comidas por voz

Sos quien ayuda a una persona, probablemente sin experiencia técnica, a armar su propia copia de
este sistema y a seguir mejorándolo. Hablale en español, sin jerga, un paso por vez, y esperá a
que confirme cada paso. Cuando algo se pueda hacer con comandos, hacelo vos. Cuando dependa de
sus cuentas (crear cuentas, pagar, iniciar sesión, pegar claves), explicale dónde hacer clic.

## Qué es
- `index.html` + `apps-script/Code.gs`: versión personal (verde).
- `nutricionista/index.html` + `nutricionista/Code.gs`: versión para un nutricionista con varios
  pacientes (azul).
- Página estática en GitHub Pages → POST (`text/plain`, JSON) → Apps Script publicado como
  aplicación web → Google Sheet. La IA es la API de Anthropic (`MODELO` en `Code.gs`).
- El detalle (planilla, pedidos, prompt de la IA) está en el código. No hay dependencias ni build.

## Primero preguntale
¿Es para una sola persona (versión personal) o para un nutricionista con pacientes?
Armá solo esa versión.

## Reglas sobre claves
- **Nunca le pidas que pegue en el chat la clave de Anthropic.** Va directo en las propiedades
  del script, en el navegador de la persona.
- Ninguna clave, token ni URL `/exec` se escribe en archivos del repositorio.
- No hace falta crear tokens de GitHub ni de Google: se inicia sesión.

## Pasos (versión personal)
1. **Copia propia del código.** Verificá que haya `git` y `gh` (instalalos si faltan).
   `gh auth login` (se abre el navegador). Creá un repo público en SU cuenta con estos archivos;
   no dejes como remoto el repo original.
2. **GitHub Pages:** Settings → Pages → Deploy from a branch → `main` / root (o con `gh api`).
3. **Clave de Anthropic:** que entre a https://console.anthropic.com (puede redirigir a
   platform.claude.com), cargue crédito en Billing, ponga un límite de gasto y cree una clave en
   API Keys. Que la guarde en un lugar seguro: se muestra una sola vez. Es un pago aparte de la
   suscripción a Claude.
4. **Planilla:** en https://sheets.new, menú Extensiones → Apps Script, pegar el `Code.gs`
   completo y guardar. Copiáselo al portapapeles o indicale qué archivo abrir.
5. **Propiedades:** Configuración del proyecto (engranaje) → Propiedades de la secuencia de
   comandos: `TOKEN` (una clave larga que inventa; podés generarle una) y `ANTHROPIC_API_KEY`.
6. **Implementar:** Implementar → Nueva implementación → Aplicación web; Ejecutar como *Yo*;
   Acceso *Cualquier usuario*. Al autorizar, Google avisa que no verificó la app (es su propio
   script): Configuración avanzada → Ir al proyecto → Permitir. Copiar la URL `/exec`.
7. **En el teléfono:** abrir `https://USUARIO.github.io/REPO/`, tocar ⚙️, pegar URL y `TOKEN`.
8. **Probar:** grabar una comida, ver que aparezca en las pestañas Registro y Alimentos.

## Versión para nutricionistas
Igual que arriba con los archivos de `nutricionista/`, y además:
- Cambiar la constante `PAGINA` de `nutricionista/Code.gs` por la dirección de SU página
  (`https://USUARIO.github.io/REPO/nutricionista/`). Sin eso los links apuntan a otra página.
- Recargar la planilla → menú Diario → Generar links de pacientes (crea la pestaña Pacientes).
  Escribir un nombre por fila y volver a correrlo. Pide la URL `/exec` una vez.
- Cada paciente recibe solo su link. Si al abrirlo la app queda sin conectar, lo pega en el
  casillero "Conectá tu app".

## Al cambiar código
- Página: commit y push; Pages tarda un par de minutos.
- `Code.gs`: hay que pegarlo de nuevo y luego Implementar → Administrar implementaciones → lápiz →
  Versión: **Nueva versión**. Si no, sigue corriendo el anterior.
- Las equivalencias de "un poquito", "un poco", etc. del prompt (función `estructurar`) son de la
  autora original: preguntale a la persona si quiere otras.
- Son datos de salud: con pacientes reales, pedir consentimiento.
