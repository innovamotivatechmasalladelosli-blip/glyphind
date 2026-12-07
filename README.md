# Glyphind

Glyphind es un espacio local-first para convertir texto, páginas web y notas en diagramas editables, revisables y exportables. La fuente canónica permanece en el dispositivo: no requiere cuenta, backend ni base de datos remota para crear, editar, abrir o exportar proyectos.

## Qué incluye la base actual

El documento Glyphind v1 conserva nodos, relaciones explícitas, páginas, grupos, fuentes, evidencia e historial opcional. Los proyectos creados con la versión anterior (`glyphind-projects-v1`) se migran al abrirse; las conexiones antiguas se convierten en `edges` sin borrar los nodos ni el contenido existente.

La persistencia intenta IndexedDB con snapshots transaccionales y mantiene localStorage como fallback de compatibilidad. El workspace completo se puede descargar como `.glyphind` (respaldo v2), incluidos los chats locales del asistente; los snapshots de recuperación también conservan la copia más reciente de las conversaciones. Al importar, los proyectos se restauran y las conversaciones se fusionan por ID: una copia local más reciente no se reemplaza. Los respaldos anteriores y archivos `.glyphind` de proyecto siguen siendo importables. Cada proyecto admite JSON editable, Markdown, CSV y SVG.

El análisis de fuentes se ejecuta en un Web Worker para no bloquear el canvas. El modo predeterminado usa reglas locales para detectar título, secciones, párrafos, palabras clave, nodos sugeridos y fragmentos de evidencia. Las sugerencias se muestran antes de modificar el documento y el usuario puede aceptarlas o descartarlas.

El asistente general del espacio puede consultar todos los proyectos, proyectos seleccionados o responder sin contexto privado. Las conversaciones, el alcance y los borradores se autoguardan localmente (debounce de 500 ms y espera máxima de 3 s, incluso mientras se escribe). Se pueden retomar entre proyectos y se incluyen en los respaldos portables; si la sesión se interrumpe durante una respuesta, al volver se conserva el texto parcial que alcanzó a guardarse y la respuesta queda marcada como interrumpida. El Chat general también se abre desde la paleta de comandos en cualquier editor (Ctrl/Cmd+K), buscando «chat», «proyectos» o «autoguardado». El modelo de chat `onnx-community/Qwen2.5-0.5B-Instruct` se ejecuta en un Web Worker del dispositivo. Para buscar contenido por significado y comparar cada frase con sus referencias, la aplicación descarga bajo demanda los pesos cuantizados de `Xenova/multilingual-e5-small`; si ese modelo no está disponible, usa coincidencias léxicas y marca las citas como pendientes de revisión. La similitud semántica es orientativa y no constituye una verificación factual. El contenido de conversaciones y proyectos no se envía con las descargas de pesos. La inferencia en la nube es optativa: en este checkout el Worker de Cloudflare aún no está configurado ni desplegado; al activarlo manualmente, sólo se envía el prompt completo que se muestra y se aprueba para ese intento.

Para reducir la descarga del chat integrado, WebGPU usa el archivo cuantizado `q4f16` de aproximadamente 483 MB; si WebGPU no está disponible o no logra iniciar, el fallback local WASM mantiene `q4` (aprox. 786 MB). Los pesos se descargan sólo al preparar el modelo y se reutilizan desde la caché. Son variantes de 4 bits disponibles en [el repositorio ONNX del modelo](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/tree/main/onnx); [Transformers.js documenta los dtypes cuantizados](https://huggingface.co/docs/transformers.js/guides/dtypes).

La inferencia avanzada opcional de Cloudflare está **implementada en el código, pero todavía no configurada ni desplegada**. Usa un Worker independiente en `workers/chat-ai/`; el Worker existente `workers/url-reader` sigue separado y dedicado a leer páginas URL. El modelo queda fijado en el servidor como `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, con binding `AI`, autenticación bearer, CORS por origen permitido, límite de solicitudes, validación y límites de tamaño del prompt, y observabilidad desactivada. El endpoint de salud no ejecuta inferencia. La clave se configura como secreto del Worker, nunca se incluye en el bundle del navegador; en la aplicación la URL se guarda en `localStorage` y el token sólo durante la sesión en `sessionStorage`.

El modelo local del navegador sigue siendo la opción inicial. Si eliges Cloudflare, Glyphind prepara el contexto en el dispositivo y muestra el prompt completo antes de cada intento; sólo al aprobarlo se envía. Cancelar no hace una solicitud y conserva el borrador. Un error no activa un fallback automático a otro proveedor. La integración no despliega el Worker ni ejecuta inferencias cloud por sí misma.

**Activación manual (no realizada):** requiere una cuenta y autorización de Cloudflare, configurar `ALLOWED_ORIGINS` en `workers/chat-ai/wrangler.toml` para el origen exacto de la aplicación, cargar un secreto `GLYPHIND_GATEWAY_TOKEN` con `npx wrangler secret put GLYPHIND_GATEWAY_TOKEN --config workers/chat-ai/wrangler.toml` y desplegar con `npx wrangler deploy --config workers/chat-ai/wrangler.toml`. Después, en Glyphind se elige Cloudflare, se introduce la URL HTTPS del Worker y el mismo token, y se comprueba la conexión; `/healthz` no envía prompts ni consume inferencia. **No ejecutes estos pasos hasta que el usuario autorice activar y desplegar la integración.**

Como candidato avanzado, Cloudflare ofrece `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (ventana de 24.000 tokens, precio publicado de US$0,293 por millón de tokens de entrada y US$2,253 por millón de salida). Workers AI publica una asignación gratuita de 10.000 Neurons por día; sobre esa cuota, en el plan Workers Paid cobra US$0,011 por cada 1.000 Neurons, y alcanzar límites puede detener solicitudes. Consulta los [precios vigentes](https://developers.cloudflare.com/workers-ai/platform/pricing/), la [ficha del modelo](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) y la guía de [bindings Workers AI](https://developers.cloudflare.com/workers-ai/configuration/bindings/).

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


## Modelos locales de mayor capacidad, también desde el teléfono

El modelo integrado en el navegador sigue siendo la opción inicial. Como alternativa, el chat puede conectarse a Ollama o LM Studio en este dispositivo o en una computadora remota, sin activar inferencia cloud. Las conversaciones y borradores se autoguardan en el dispositivo donde se usa Glyphind; conectarse al modelo de otra computadora no sincroniza el historial con ella.

### Conexión desde otra computadora

Como Glyphind se sirve por HTTPS, los navegadores pueden bloquear una llamada `fetch()` por HTTP a una IP privada por reglas de contenido mixto; la configuración CORS por sí sola no elimina ese bloqueo. Para una conexión fiable desde un teléfono, usa un endpoint HTTPS que tenga un certificado confiable. La app acepta direcciones HTTPS privadas y nombres `*.ts.net` de Tailscale, además de loopback para uso en la misma computadora.

Una opción privada es [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve): instala Tailscale tanto en el teléfono como en la computadora del modelo, únelos al mismo tailnet y habilita HTTPS en el tailnet. En la computadora que ejecuta el modelo, inicia el proxy local:

```bash
# Si Ollama escucha en su puerto local predeterminado:
tailscale serve 11434
# O, si LM Studio escucha en el puerto local predeterminado:
tailscale serve 1234
```

Tailscale muestra un nombre HTTPS como `https://mi-equipo.mi-tailnet.ts.net`. En Glyphind selecciona **Ollama / LM Studio en este equipo o en la red** e introduce ese nombre con `/v1`, por ejemplo `https://mi-equipo.mi-tailnet.ts.net/v1`. El cliente de Serve reenvía al servicio local dentro del tailnet; no es necesario abrir el puerto del modelo a toda la Wi-Fi. Mantén el servicio accesible sólo por el tailnet y no actives Tailscale Funnel ni reenvío de puertos en el router.

### Configurar Ollama o LM Studio

Descarga y carga manualmente un modelo en la computadora anfitriona. Ollama documenta [cómo exponer su API](https://docs.ollama.com/faq) y cómo permitir orígenes del navegador con `OLLAMA_ORIGINS`; agrega únicamente el origen exacto que muestra Glyphind y reinicia Ollama. La guía [API compatible con OpenAI](https://docs.ollama.com/api/openai-compatibility) describe el endpoint usado. Para LM Studio, activa **Enable CORS** en [ajustes del servidor](https://lmstudio.ai/docs/developer/core/server/settings); el [servidor de API](https://lmstudio.ai/docs/developer/core/server) usa el puerto indicado por la app.

La URL `http://localhost:11434/v1` de Ollama (o `http://localhost:1234/v1` de LM Studio) sigue siendo válida en la misma computadora. Para otra computadora, Glyphind rechaza HTTP y requiere HTTPS, incluso en IP privadas; el certificado debe ser confiable para el teléfono. En Chrome puede aparecer un permiso para acceder a la red local. Consulta la explicación de [Mixed Content de MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content) y el anuncio de [Local Network Access de Chrome](https://developer.chrome.com/blog/local-network-access).

### Qué datos se envían

Al usar el servidor remoto, Glyphind envía la consulta y el contexto seleccionado directamente por HTTPS a la URL configurada para que el modelo responda; no hay proxy de inferencia de Glyphind ni proveedor cloud configurado. El historial, el alcance y los borradores permanecen autoguardados localmente en el teléfono. El selector oculta IDs que contienen un marcador `cloud`, pero la app no puede verificar la configuración interna del servidor ni demostrar que un modelo personalizado no reenvíe consultas; comprueba que la inferencia realmente use pesos locales. El cliente admite respuestas de hasta 4.096 tokens; calidad, velocidad y memoria dependen del modelo y del hardware.


## Prueba de selección del canvas

Con Chromium o Chrome disponible, ejecuta `npm run test:canvas`. El test abre un proyecto sintético aislado y verifica selección por área, adición con Shift y salida con Escape en un viewport móvil de 320 px y en escritorio; no usa proyectos ni conversaciones reales.
