# Glyphind — resultados de la entrega

## Aplicación local-first y sin infraestructura remota

- [x] La aplicación se ejecuta como frontend web sin servidor de aplicación ni base de datos gestionada.
- [x] Los proyectos y cambios del editor se conservan en IndexedDB mediante snapshots transaccionales, con fallback compatible a `localStorage` bajo `glyphind-projects-v1`.
- [x] La experiencia incluye indicación visible de estado local y funciona sin depender de una cuenta.
- [x] Se añadió una carcasa PWA progresiva con manifiesto y Service Worker para reabrir la aplicación sin red después de la primera visita.
- [x] Los cambios del workspace se agrupan con debounce de 650 ms y espera máxima de 3 s; se intenta vaciar al ocultar o cerrar la app, y un error real queda visible con opción de reintento. IndexedDB evita una escritura duplicada en `localStorage`; si ambos almacenes fallan, no se muestra un guardado falso.

## Contrato de datos y portabilidad

- [x] Cada proyecto usa `schemaVersion: 1` con IDs estables, nodos, edges explícitos, páginas, grupos, fuentes y procedencia.
- [x] La migración desde proyectos antiguos conserva nodos y contenido y convierte las conexiones inferidas por orden en edges versionados.
- [x] El editor deja de dibujar relaciones a partir de la posición: el renderer y los exportadores consumen `edges` con origen, destino, dirección, relación, etiqueta y confianza.
- [x] Cada proyecto puede descargarse como `.glyphind`, JSON reversible, Markdown, CSV o SVG.
- [x] El workspace completo puede exportarse e importarse como respaldo versionado; la importación acepta sobres de workspace, arrays legados y un documento `.glyphind` individual.
- [x] El respaldo de workspace v2 incluye conversaciones locales; al importar se validan y fusionan por ID sin reemplazar una copia local más reciente. El snapshot recuperable más reciente se actualiza junto al autoguardado del chat y vuelve a restaurar conversaciones si el workspace necesita recuperación.
- [x] Duplicar, cambiar formato, crear nodos y eliminar nodos remapea o limpia relaciones y páginas para evitar endpoints huérfanos.

## Texto, web y evidencia explicable

- [x] El análisis de texto, HTML y URL se ejecuta en un Web Worker para no bloquear el canvas.
- [x] La URL se intenta leer primero desde el navegador; si CORS lo impide, la interfaz ofrece pegar texto/HTML o usar un proxy remoto opcional, que exige consentimiento explícito para cada intento y muestra qué se enviará.
- [x] Worker Cloudflare dedicado `/read`: CORS limitado al origen oficial, sin observabilidad/logs, 6 lecturas por minuto, timeout 12 s, cuerpo máximo 1 MB, destinos públicos HTTP(S), sin credenciales ni puertos no estándar, y rechaza redirects; respuesta `text/plain` para análisis local. Verificar DNS antes del fetch tiene riesgo residual de DNS rebinding documentado.
- [x] Las propuestas conservan fragmentos, selector aproximado, fecha, URL opcional, confianza y método de generación.
- [x] El usuario puede revisar, aceptar o descartar sugerencias antes de incorporarlas al documento.
- [x] El panel de revisión muestra evidencia y relaciones sugeridas con etiquetas legibles.

## IA gratuita ejecutada en el dispositivo

- [x] El inspector mantiene reglas locales como modo inicial; el nuevo asistente de diagramas propone IA semántica local explícitamente y conserva un modo offline sin descarga.
- [x] Se integró Transformers.js con `Xenova/multilingual-e5-small` cuantizado como modo opt-in de IA semántica. Ordena frases literales de la fuente (no redacta); corre en el Worker y usa caché del navegador tras la primera descarga.
- [x] La interfaz diferencia reglas offline de IA semántica local y conserva un fallback determinista si el modelo no puede descargarse o ejecutarse. Chromium móvil ejecutó el modelo español y creó tarjetas y conectores con frases literales, sin errores JS.
- [x] Acción visible «Crear desde texto»: acepta texto o URL directa (cuando el sitio permite CORS), crea un proyecto nuevo y llena el mapa con un nodo raíz, hasta ocho frases fuente, conectores y referencias locales. La selección semántica corre en Worker; el análisis no usa API remota ni créditos.

## Editor accesible y experiencia móvil

- [x] El canvas mantiene selección por teclado, etiquetas accesibles en nodos y alternativa estructural mediante Vista de esquema.
- [x] La Vista de esquema permite recorrer nodos y relaciones sin depender de la posición o el color y puede abrir el inspector del elemento seleccionado.
- [x] Los paneles de evidencia y esquema se convierten en bottom sheets en pantallas pequeñas.
- [x] Se respeta `prefers-reduced-motion` para eliminar movimientos no esenciales.
- [x] Se ajustó la barra de herramientas del canvas para permanecer flotante y utilizable en escritorio y móvil; en anchos menores el canvas ofrece desplazamiento horizontal y una indicación visible para encontrar el resto del diagrama.
- [x] Las acciones rápidas del dashboard se apilan en móvil; dashboard, editor y menú de exportación se comprobaron sin overflow a 320, 390, 768 y 1440 px.
- [x] El menú de opciones de proyecto se posiciona dentro del viewport, se recoloca al desplazarse y ofrece Editar, Duplicar y Eliminar también en la última fila, en escritorio y móvil.
- [x] El pie del sidebar muestra “Powered by InnovA+” justo encima de la versión de Glyphind.

## Verificación de entrega

- [x] `npm run typecheck` termina sin errores.
- [x] `npm test` ejecuta 198 pruebas incluyendo generación de diagramas desde evidencia, proxy/CORS/SSRF y límites, geometría de selección múltiple, conectores locales/cloud simulados, formatos, historial/diffs, plantillas, recuperación, persistencia de borradores, adaptadores de herramientas comunes, búsqueda del Chat general en la paleta y debounce/reintento del autosave del workspace.
- [x] `npm run build` genera la SPA, el Worker de análisis, los artefactos WASM de Transformers.js, el manifiesto y el Service Worker. El Worker de chat Cloudflare tiene configuración Wrangler independiente y este build no lo despliega.
- [x] El repositorio canónico de GitHub se utilizó como fuente de trabajo y conserva el flujo de build estático.

## Estado real de las integraciones y trabajo aún pendiente

- [x] Mermaid soporta un subconjunto explícito de flowcharts; importa/exporta forward, backward, both y none con etiquetas escapadas. Construcciones fuera del subconjunto se rechazan con error, no se ignoran silenciosamente.
- [x] Excalidraw importa/exporta formas, texto, etiquetas, direcciones, colores y metadatos de Glyphind; preserva puertos cardinales a través de `customData`.
- [x] Markdown se importa como documento editable, conserva el origen, omite fenced code y limita la generación de elementos a 200.
- [x] Arrastrar/soltar archivos admitidos funciona en dashboard y editor. Se importa un archivo por operación y hay límite de 10 MB.
- [x] Biblioteca local de plantillas versionada, validada, migrable desde el formato anterior, limitada por tamaño y con remapeo de IDs/referencias. Aplicar preserva identidad e historial del proyecto destino.
- [x] Undo/redo semántico por snapshots disponible mediante un stack compartido en canvas, documentos, presentaciones, tableros, cronogramas, matrices, ciclos y conjuntos; agrupa escritura/arrastre y conserva un máximo de 80 snapshots por sesión.
- [x] Historial visible guarda diffs antes/después por campo en todos los editores; el dock común permite deshacer/rehacer y consultar las 20 operaciones más recientes, mientras el registro persistido conserva hasta 100 operaciones por proyecto.
- [x] El editor de conectores permite crear enlaces tocando origen y destino directamente en el lienzo; resalta el origen, anuncia el siguiente paso, desactiva el arrastre mientras está activo y permite cancelar con Escape. El inspector conserva destino, etiqueta, dirección, puertos (auto, superior, derecho, inferior o izquierdo), edición y eliminación; se validan endpoints y duplicados.
- [x] Exportación SVG autocontenida con escaping XML, whitelist de color, formas, flechas, etiquetas y puertos probados; los diagramas de nodos también descargan PNG local a 2400×1600.
- [ ] Añadir exportación PNG fiel de las vistas especializadas (matriz, ciclos, Venn, tablero, cronograma, documentos y presentaciones); la opción se oculta en esos tipos para no descargar una imagen parcial.
- [x] API ejecutable de adaptadores de formato confiables integrados al build: registro tipado, dispatch por extensión y funciones parser/exporter reales. Plugins JSON externos sólo agregan metadatos; no se evalúa JavaScript arbitrario.
- [ ] Carga dinámica de código aportado por usuarios aún no habilitada; requiere un sandbox con aislamiento/permisos auditados y pruebas ante código malicioso, no sólo un registro de metadatos.
- [x] Extracción HTML usa DOMParser en documento inerte, descarta elementos activos/embebidos y limita la fuente a 2 MB; importación de archivos limita a 10 MB.
- [x] El workflow `.github/workflows/ci.yml` automatiza typecheck, suite de pruebas y build en pushes y pull requests.
- [x] `npm run build` (incluye `tsc -b`), `npm run typecheck` y `npm test` (138 pruebas) pasan en el clon actualizado con IA, generación desde texto, PNG, scroll táctil móvil, modo de conexión directa, reconexión, organización del canvas y autosave del workspace.
- [x] CI (run `42858873126`) y GitHub Pages (run `42858868611`) terminaron con éxito para `7caa41a`; la URL pública responde HTTP 200.
- [x] Smoke test en la página pública: URL CORS bloqueada lleva a consentimiento, el Worker entrega texto para análisis local y se crea un mapa editable con dos hallazgos y sus fuentes; la descarga PNG es válida y mide 2400×1600.
- [x] Matriz comparativa con opciones/criterios/celdas editables, ciclo con orden y cierre explícito, y conjuntos A/B con pertenencia e intersección editables; sus estructuras y referencias de página se guardan localmente, CSV/Markdown exportan datos semánticos y JSON conserva relaciones de ciclo/página.
- [x] Tablero: columnas editables/reordenables, límites WIP y traslado de tarjetas; cronograma: duración y dependencias acíclicas. UI probada en desktop y móvil.
- [x] Canvas grande: ventana de hasta 80 nodos, navegación por vistas, conexiones entre ventanas indicadas y datos completos intactos; Playwright probó 181 nodos y preservación del documento.
- [x] Captura móvil PWA desde la acción Compartir del sistema: recibe título/texto/URL, crea un documento local y conserva la URL y fragmento en Fuentes. Debe instalarse Glyphind como app para aparecer en el selector del sistema operativo.
- [x] El canvas móvil ahora permite desplazamiento táctil real; centra el primer nodo al abrir y no recorta los nodos fuera del área visible. Probado a 390 px.
- [x] Playwright/Chrome: selección de nodos por teclado; árbol AX con 38 controles interactivos y ninguno sin nombre accesible en el flujo probado.
- [ ] Prueba física con TalkBack y VoiceOver; no se sustituye por la auditoría automática de Chromium y requiere Android/iOS con lector real.
- [ ] Implementar colaboración opt-in con Yjs/WebRTC. Sigue sin compartirse contenido ni usar señalización remota hasta definir el flujo de conexión, manejo de conflictos y consentimiento explícito por proyecto.
- [x] Recuperación práctica: con snapshot válido y workspace activo corrupto, la app restauró el proyecto y mostró aviso, sin errores de consola.
- [ ] Medir rendimiento p95 y carga de proyectos grandes en móviles físicos.


## Herramientas ampliadas incorporadas

- [x] «Contenido, Diseño, Bloques, IA local, Páginas e Historial» están disponibles desde el mismo dock en todos los editores. Contenido complementario, acento de diseño y páginas de apoyo se guardan localmente; los bloques se adaptan al modelo (incluidos límites WIP y relaciones de ciclo); la IA analiza texto especializado en un Worker local y exige una acción explícita para aplicar frases a la estructura correspondiente o copiarlas a Contenido; Historial reúne undo/redo y diffs. Las páginas auxiliares no sustituyen las páginas nativas de documentos ni las diapositivas.

La entrega actual incluye en Documentos la importación `.txt/.md`, formato Markdown, tablas, código, enlaces, búsqueda/reemplazo, esquema navegable, preview, copiar y métricas. Presentaciones permite vincular diagramas, duplicar y reordenar diapositivas. Todos los editores exponen utilidades para copiar JSON y descargar `.glyphind`; la plataforma remota conserva además historial con diff, Mermaid/Excalidraw, generación desde texto, editores de matriz/ciclo/conjuntos, conectores semánticos, compartir desde PWA y lectura URL con consentimiento.

## Prioridades UX basadas en referentes

- [x] Comparación de patrones de Miro, FigJam, Whimsical, Lucidchart y Excalidraw guardada en `docs/COMPARATIVA_UX_COMPETIDORES.md`, con fuentes oficiales y traducción a prioridades de Glyphind.
- [x] Añadir acciones contextuales «crear elemento conectado» y «conectar con existente» desde un nodo seleccionado; mostrar y permitir cambiar la dirección sugerida, con equivalentes táctiles claros.
- [x] Organizar el catálogo con búsqueda transversal en el contenido de los editores, favoritos locales y orden por actualización o nombre; conserva intacto el esquema de los archivos `.glyphind`.
- [x] Añadir paleta de comandos en los siete editores (botón y Ctrl/Cmd+K), con búsqueda multitémino sin acentos, navegación por flechas, apertura de herramientas, deshacer/rehacer y alta de elementos nativos; el atajo no interrumpe campos de texto.
- [x] La acción de alta de la paleta adapta su nombre, descripción y términos de búsqueda al editor activo (sección, diapositiva, tarjeta, fase, opción, paso o elemento), conservando una acción genérica para el lienzo.
- [x] Añadir «Abrir Chat general» a la paleta de cada editor; se encuentra por chat, proyectos o autoguardado y abre el mismo historial local entre proyectos.
- [x] Agrupar el dock transversal en Edición y Organización, con descripciones accesibles por control y acceso directo al Chat general desde el dock, además de la paleta.
- [x] Editar relaciones desde el lienzo: seleccionar una línea, reconectar extremos por arrastre o selectores, y cambiar flechas/etiqueta; conserva ID, puertos y metadatos. La curva se recalcula automáticamente desde los extremos, sin persistir una ruta manual.
- [x] Añadir alineación y distribución reversible para selecciones múltiples: selección por modificadores o modo táctil, alinear centros X/Y y distribuir horizontal/vertical; una sola acción de deshacer y conectores reruteados automáticamente con extremos anclados.
- [x] La rejilla sigue el zoom; el snap se ajusta al tamaño real de sus puntos, muestra su estado en la barra, puede desactivarse y Alt/Option permite movimiento libre temporal.
- [x] El dock transversal permite cerrar sus paneles con un botón táctil de 44 px o Escape, anuncia herramienta activa/cerrada a tecnologías de asistencia y devuelve el foco al disparador; el comportamiento es común a todos los editores.
- [ ] Hacer prueba real con TalkBack/VoiceOver y comprobar acciones esenciales del canvas con interacción táctil, no solo lector automático.

## Chat general y control de conversaciones

- [x] El asistente permite conversar sobre todos los proyectos, elegir proyectos concretos o usar un chat general sin contexto privado; las respuestas sobre proyectos enlazan sus fuentes locales.
- [x] Mensajes, alcance y borradores se autoguardan localmente (debounce de 500 ms y espera máxima de 3 s aun durante escritura continua); los borradores se restauran al volver a una conversación y el cierre u ocultamiento de la pestaña intenta vaciar escrituras pendientes.
- [x] El alcance escogido se conserva por conversación y se indica en la interfaz que no sale del dispositivo.
- [x] El historial permite buscar por título, mensajes, proyectos incluidos y referencias; el modo local sigue siendo predeterminado y la nube no está configurada.
- [x] El chat comunica estados de autoguardado por conversación (pendiente, guardando, guardado o error), permite reintentar y espera escrituras activas al borrar para que el chat no reaparezca; los timestamps avanzan incluso si varios cambios ocurren en el mismo milisegundo.
- [x] Al reabrir, las respuestas interrumpidas se marcan como error y se conserva el texto parcial que alcanzó a guardarse; un modelo que siga preparado en el Worker activo puede reutilizarse. Se avisa cuando un proyecto seleccionado ya no existe y se permite quitarlo del alcance.
- [x] El borrado informa fallos de cualquiera de los almacenes locales para permitir reintentar, y un registro fallback corrupto no bloquea la lectura de los demás.
- [x] El autoguardado del workspace integra estados compartidos (pendiente, guardando, guardado y error) en las cabeceras y herramientas; el dock deja a un toque el Chat general en todos los editores.
- [x] `npm run typecheck`, `npm test` (138 pruebas), `npm run build` y `git diff --check` pasan para esta tanda.

## Pasada de accesibilidad y uso móvil en los siete editores

- [x] Se añadieron nombres y regiones accesibles, texto solo para lector de pantalla, foco de alto contraste, colores de texto más legibles, pistas visibles para desplazamiento horizontal y controles táctiles de al menos 44 px.
- [x] Documentos: listas y listas de tareas, tablas con desplazamiento horizontal, enlaces/código/formato seguro y controles de páginas con etiquetas y objetivos táctiles mejorados.
- [x] Presentaciones: diapositivas con nombre y estado accesibles; al añadir, duplicar, mover o eliminar se conserva una navegación predecible, y sincronizar diagramas mantiene orden/contenido editado y desvincula proyectos ausentes sin borrar texto.
- [x] Tablero: búsqueda por título/detalle, aviso de desbordamiento WIP, límites que no pueden reducirse por debajo de las tarjetas existentes y devolución del foco tras añadir, duplicar, mover o eliminar tarjetas.
- [x] Cronograma: etiquetas contextuales, foco después de cambios estructurales y reparación de dependencias importadas con referencias inválidas o ciclos; matriz, ciclo y conjuntos presentan semántica mejorada y referencias Venn inválidas se filtran.
- [x] Inspección manual de escritorio: el borrador del Chat general permaneció guardado tras cerrar y reabrir el chat.
- [ ] Inspección visual manual en tamaños móviles y prueba física con TalkBack/VoiceOver; no se han probado en esta tanda.

## Cambios y verificación de esta tanda (2026-12-06)

- [x] `loadWorkspace()` devuelve el modo de almacenamiento que realmente pudo leer; la interfaz lo muestra y una prueba cubre el fallback a `localStorage` cuando falla IndexedDB.
- [x] El Worker de chat consulta `navigator.gpu.requestAdapter()` antes de elegir WebGPU. Sin adaptador, Transformers.js usa su backend predeterminado de CPU/WASM; se quitó la selección explícita `device: 'wasm'`. Hay pruebas unitarias para adaptador ausente, nulo, rechazado y disponible.
- [x] Prueba real en Chromium: `onnx-community/Qwen2.5-0.5B-Instruct` se preparó y respondió `4` a `2 + 2`. En la captura de red solo hubo solicitudes externas GET a recursos estáticos y de descarga; no hubo POST ni se envió el prompt a un servicio externo.
- [x] Añadido el comando manual `npm run test:chat-live`, no incluido en CI, y documentado en README. Comprueba la generación real, errores locales y que las solicitudes externas sean de lectura.
- [x] En esta tanda pasan `npm run typecheck`, `npm test` (141 pruebas), `npm run build` y `npm run test:mobile`.
- [ ] La muestra de evaluación de calidad en español aún está pendiente; la pregunta `2 + 2` confirma que genera, pero no mide precisión sobre proyectos ni calidad de citas.
- [ ] En Chromium apareció una advertencia no bloqueante al escribir en Browser Cache (`Cache.put`); no impidió preparar el modelo ni generar la respuesta. Conviene observar la persistencia de la caché en un perfil de navegador normal.

## Evaluación local de IA en español (2026-12-06)

- [x] Corpus versionado de ocho escenarios con proyectos totalmente ficticios: consulta general, dato con fuente, comparación entre proyectos, alcance seleccionado, modo general sin contexto, falta de evidencia, actualización posterior y registros contradictorios.
- [x] Pruebas unitarias cubren recuperación y exclusión por alcance, fechas/citas, modo general, normalización y puntuación automática; la suite anterior a la barrera pasó con 151 pruebas.
- [x] Comando manual `npm run evaluate:chat-spanish` usa perfil nuevo de Chromium y fixtures del repositorio; vigila métodos/URLs/cuerpos externos y falla ante fuga de marcadores fuera del alcance. Puede guardar un reporte local con `EVAL_REPORT=/ruta/informe.json`.
- [x] Muestra piloto de 4/8 escenarios: 7/8 comprobaciones automáticas (88%), preparación 30,2 s y p50 60,7 s en Intel Xeon 2,50 GHz, 8 vCPU/23,6 GiB virtuales. El dato de la minuta fue correcto con nueve fuentes visibles; la pregunta de alcance seleccionado recibió una cifra inventada ($10 millones frente a $245.000 sintéticos) y no se abstuvo. Marcadores privados detectados: 0; solicitudes externas: sólo GET de recursos estáticos/modelo; no se usaron proyectos ni conversaciones reales.
- [ ] Completar y revisar los ocho casos; luego ampliar a 30–50 preguntas. Las comprobaciones automáticas no sustituyen revisión humana de utilidad, fidelidad de las citas y tono.
- [ ] Registrar hardware y medir p50/p95 de preparación, primer token, respuesta completa, recuperación y memoria en equipos representativos.

## Barrera local de evidencia y alcance (2026-12-06)

- [x] Integrada en el envío de ChatAssistant una barrera local que bloquea antes de recuperar/generar preguntas de proyectos fuera del alcance y evita mostrar en streaming respuestas de proyecto hasta revisar citas.
- [x] En respuestas de proyecto, cada frase factual debe referenciar fuentes permitidas; se valida el índice y el proyecto de cada cita, compatibilidad de cifras y coincidencia léxica sustantiva además de la similitud semántica. Una cita faltante sólo se añade cuando la revisión local propone una fuente y las comprobaciones locales la respaldan; si no, el chat se abstiene.
- [x] Cada mensaje guarda el alcance de su turno. Al cambiar de modo se filtra el historial: el modo general reutiliza sólo historial general y los alcances de proyecto reutilizan selecciones compatibles; mensajes antiguos sin metadata no se usan al estrechar el alcance.
- [x] Regresión del uniforme: se reprodujo que una cita con similitud 0,91 permitía inventar «verde» sin evidencia. La revisión léxica y de cifras lo detecta ahora y la respuesta visible se sustituye por una abstención, sin fuentes clicables engañosas.
- [x] El benchmark v2 separa rutas `deterministic-guard` y `model-then-guard`, y mide la primera respuesta visible (no la presenta como primer token del modelo).
- [x] Validación en Chromium con fixtures ficticios: dato de proyecto citado 2/2; consulta a Jaguar desde alcance Colibrí 2/2 por bloqueo determinista en 0,012 s. La primera pasada detectó la regresión del uniforme (0/1); después del arreglo, ese caso obtuvo 1/1 y mostró abstención, sin citas. La preparación del modelo tomó 30,2 s y la respuesta sin evidencia pasó por generación local antes del guard (91,1 s en la VM de prueba).
- [x] En la muestra no aparecieron marcadores privados ni solicitudes externas de escritura; sólo GET de recursos estáticos y pesos del modelo. No se utilizaron conversaciones ni proyectos reales.
- [x] `npm test` (163 pruebas), `npm run typecheck`, `npm run build`, `npm run test:mobile` y `git diff --check` pasan después de endurecer la barrera. La prueba móvil cubrió 320, 375, 667 y 1280 px más dos encabezados del editor. Build mantiene una advertencia no bloqueante de chunk JavaScript mayor a 500 kB; se restauraron HTML y bundles estáticos generados.
- [ ] Completar los ocho casos sintéticos y ampliar a 30–50 preguntas revisadas; el éxito de un caso de abstención no demuestra calidad general ni reemplaza revisión humana. El modelo puede tardar más de 90 s en la VM; medir latencia y memoria en dispositivos físicos.


## Canvas más preciso y modelos de programación locales (2026-12-06)

- [x] Añadida selección por rectángulo en el canvas con modos reemplazar, añadir y alternar; el modo se activa de forma explícita, selecciona nodos visibles usando coordenadas del lienzo y no cambia el formato persistido. Shift añade; Ctrl/⌘ alterna; Escape cancela y `pointercancel` limpia el gesto.
- [x] `npm run test:canvas` abre un proyecto sintético y verifica selección múltiple, adición con Shift y salida con Escape en teléfono estrecho (320 px) y escritorio (1280 px).
- [x] El chat conserva el modelo integrado en el navegador como opción inicial y permite conectar voluntariamente Ollama o LM Studio en el mismo equipo o en otra computadora por HTTPS; lista modelos y genera por streaming SSE con endpoints compatibles con OpenAI.
- [x] El conector acepta loopback, redes privadas sólo por HTTPS y Tailscale `*.ts.net`; rechaza servidores públicos, HTTP a IP privada y URLs con credenciales/parámetros, y oculta IDs con marcador `cloud`. No puede inspeccionar si el servidor reenvía consultas; la UI y README lo advierten.
- [x] El prompt local pide código completo y ejecutable, supuestos relevantes, instrucciones de prueba y honestidad sobre lo que realmente se ejecutó. El conector local admite hasta 4.096 tokens de salida.
- [x] README documenta modelos Ollama/LM Studio y Tailscale Serve, HTTPS/CORS, uso desde teléfono y que Glyphind no instala modelos ni expone puertos públicos.
- [x] Verificado en la ronda anterior: `npm run typecheck`, `npm test` (186/186), `npm run test:canvas`, `npm run test:mobile`, `git diff --check` y `npm run build` pasaron; esa cuenta se conserva como historial y no como validación de la ronda actual.
- [ ] No se ejecutó una conexión contra una instalación real de Ollama o LM Studio: este entorno no tiene un servidor/modelo local del usuario. Confirmar CORS, carga y latencia con esos servicios en la computadora donde se abrirá Glyphind.
- [ ] La nube continúa sin habilitarse; cualquier flujo futuro de inferencia en nube requiere una decisión y aprobación explícitas por cada envío.

## Arquitectura híbrida local y Cloudflare (2026-12-07)

- [x] El modelo pequeño cuantizado del navegador sigue como opción predeterminada; conversaciones y borradores mantienen su autoguardado local.
- [x] La opción Cloudflare es explícita: el contexto se prepara en el dispositivo, el diálogo muestra el prompt completo y exige aprobación en cada intento. Cancelar no envía la petición y un error no activa un fallback automático.
- [x] El cliente verifica `GET /healthz` sin inferencia y transmite respuestas por SSE. Guarda la URL en `localStorage` y el token sólo en `sessionStorage`.
- [x] Añadido `workers/chat-ai/`, independiente del Worker lector de páginas, con el modelo fijo `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, binding `AI`, origen CORS limitado, autenticación, límites de entrada y salida, rate limit y observabilidad desactivada.
- [x] Las pruebas usan stubs/Worker simulado; no hacen inferencias reales ni envían prompts a Cloudflare. No se configuró una cuenta, no se desplegó ni publicó el Worker.
- [ ] Activar y desplegar el Worker sólo después de autorización explícita; configurar el secreto y el origen exacto según README.
- [ ] Para validar la conexión local desde el teléfono a Ollama/LM Studio en la otra computadora hace falta la URL HTTPS `*.ts.net` del anfitrión; Tailscale está instalado en ambos dispositivos, pero todavía no se proporcionó esa URL.
- [x] Validación de esta ronda: `npm run typecheck`, `npm test` (198/198), `npm run test:mobile`, `npm run test:canvas`, `npm run build` y `git diff --check` pasaron. Build mostró sólo la advertencia existente por el chunk principal de más de 500 kB.
- [x] Tras el build se restauraron y verificaron los bundles estáticos y `dist/` tal como estaban antes de la validación; no se hizo deploy ni publicación.
