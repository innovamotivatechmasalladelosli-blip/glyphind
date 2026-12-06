# Glyphind

Glyphind es un espacio local-first para convertir texto, páginas web y notas en diagramas editables, revisables y exportables. La fuente canónica permanece en el dispositivo: no requiere cuenta, backend ni base de datos remota para crear, editar, abrir o exportar proyectos.

## Qué incluye la base actual

El documento Glyphind v1 conserva nodos, relaciones explícitas, páginas, grupos, fuentes, evidencia e historial opcional. Los proyectos creados con la versión anterior (`glyphind-projects-v1`) se migran al abrirse; las conexiones antiguas se convierten en `edges` sin borrar los nodos ni el contenido existente.

La persistencia intenta IndexedDB con snapshots transaccionales y mantiene localStorage como fallback de compatibilidad. El workspace completo se puede descargar como `.glyphind` (respaldo v2), incluidos los chats locales del asistente; los snapshots de recuperación también conservan la copia más reciente de las conversaciones. Al importar, los proyectos se restauran y las conversaciones se fusionan por ID: una copia local más reciente no se reemplaza. Los respaldos anteriores y archivos `.glyphind` de proyecto siguen siendo importables. Cada proyecto admite JSON editable, Markdown, CSV y SVG.

El análisis de fuentes se ejecuta en un Web Worker para no bloquear el canvas. El modo predeterminado usa reglas locales para detectar título, secciones, párrafos, palabras clave, nodos sugeridos y fragmentos de evidencia. Las sugerencias se muestran antes de modificar el documento y el usuario puede aceptarlas o descartarlas.

El asistente general del espacio puede consultar todos los proyectos, proyectos seleccionados o responder sin contexto privado. Las conversaciones, el alcance y los borradores se autoguardan localmente (debounce de 500 ms y espera máxima de 3 s, incluso mientras se escribe). Se pueden retomar entre proyectos y se incluyen en los respaldos portables; si la sesión se interrumpe durante una respuesta, al volver se conserva el texto parcial que alcanzó a guardarse y la respuesta queda marcada como interrumpida. El Chat general también se abre desde la paleta de comandos en cualquier editor (Ctrl/Cmd+K), buscando «chat», «proyectos» o «autoguardado». El modelo de chat `onnx-community/Qwen2.5-0.5B-Instruct` se ejecuta en un Web Worker del dispositivo. Para buscar contenido por significado y comparar cada frase con sus referencias, la aplicación descarga bajo demanda los pesos cuantizados de `Xenova/multilingual-e5-small`; si ese modelo no está disponible, usa coincidencias léxicas y marca las citas como pendientes de revisión. La similitud semántica es orientativa y no constituye una verificación factual. El contenido de conversaciones y proyectos no se envía con esas descargas de pesos; no hay proveedor de inferencia en la nube configurado ni se envía contenido a uno.

El análisis de fuentes también se procesa localmente: las reglas extraen estructura sin descarga y el modo semántico opcional reutiliza `Xenova/multilingual-e5-small` junto con `Xenova/paraphrase-multilingual-MiniLM-L12-v2` para priorizar relevancia y diversidad. La primera activación descarga los pesos desde Hugging Face; después se reutilizan desde la caché del navegador y se ejecutan en Workers.

El editor incorpora una **Vista de esquema** navegable por teclado y lector de pantalla, con relaciones y procedencia legibles sin depender del color. La aplicación incluye Service Worker y manifiesto PWA progresivos para reabrir la carcasa estática sin red después de la primera visita.

La segunda ampliación de herramientas hace más completos los editores especializados. Documentos permite importar `.txt` y `.md`, aplicar formato Markdown, insertar tablas y código, buscar y reemplazar, consultar un esquema navegable, abrir una vista previa, copiar el contenido y revisar métricas de lectura. Presentaciones permite vincular diapositivas con diagramas, duplicarlas y reordenarlas. Tableros permite filtrar tarjetas y administrar columnas. Todos los editores incluyen un dock común organizado en grupos de edición y organización; la paleta busca herramientas, acciones y el Chat general. También permite copiar el JSON editable, descargar `.glyphind` y consultar atajos. El canvas permite crear conexiones manuales entre nodos, además de las relaciones iniciales de plantilla.

## Desarrollo local

```bash
npm ci
npm run dev
```

La aplicación se sirve en `http://localhost:3000`. Para typecheck y pruebas del modelo:

```bash
npm run typecheck
npm test
```

Para comprobar el chat y el encabezado del editor en tamaños móviles, instala Chromium o Chrome y ejecuta `npm run test:mobile`. Si el navegador está en otra ruta, usa `CHROME_PATH=/ruta/al/navegador npm run test:mobile`. La prueba usa un servidor y almacenamiento aislados; no descarga el modelo de IA.

Para comprobar una generación real del chat local, ejecuta `npm run test:chat-live`. Requiere Chromium o Chrome y conexión para descargar los pesos públicos si aún no están en caché; usa sólo una pregunta fija de prueba y falla si observa solicitudes externas distintas de GET/HEAD. Es optativo y no se ejecuta en CI. Si el navegador está en otra ruta, define `CHROME_PATH` antes del comando.

Para medir respuestas en español con proyectos ficticios, ejecuta `npm run evaluate:chat-spanish`. El benchmark prepara un navegador aislado, mide ocho escenarios de respuesta general, consultas entre proyectos, citas, falta de evidencia, contradicciones y límites de contexto. Sólo permite GET/HEAD externos para descargar recursos; rechaza solicitudes externas con los datos sintéticos del corpus y falla si detecta una fuga entre alcances. Requiere Chromium o Chrome y conexión inicial para descargar los modelos locales. No se ejecuta en CI ni lee proyectos reales. Puedes limitarlo con `CHAT_EVAL_CASES=general-math,selected-scope-no-leak` y guardar el informe local con `EVAL_REPORT=/ruta/informe.json`.

Para generar una compilación de producción, incluyendo los artefactos estáticos de GitHub Pages:

```bash
npm run build
```

## Privacidad y límites deliberados

No hay telemetría del contenido del usuario. La lectura directa de una URL usa `fetch` desde el navegador y puede fallar por CORS; en ese caso Glyphind explica el límite y permite pegar HTML o texto, en lugar de ocultar un proxy remoto detrás de una experiencia local-first.
