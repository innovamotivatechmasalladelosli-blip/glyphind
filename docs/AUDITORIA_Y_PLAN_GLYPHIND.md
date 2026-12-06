# Auditoría de Glyphind y plan de evolución

## Resumen ejecutivo

Glyphind ya tiene una base real, no solo un prototipo visual: proyectos locales editables, siete superficies especializadas, guardado automático, recuperación, importación/exportación, búsqueda semántica en el dispositivo y un Chat general con alcance a todos o a proyectos seleccionados. El PR #14 (`feat/conversation-autosave-storage`, commit `aa8ff74`) incorpora el chat local y el autoguardado de conversaciones. No hay proveedor de inferencia en la nube configurado ni se envía el contenido de proyectos o conversaciones a uno.

La brecha principal frente a Miro, Obsidian, Linear, Notion y Figma no es contar botones. Es que las herramientas todavía se sienten como editores conectados por un shell común, no como superficies sobre un modelo de objetos navegable, enlazable y reutilizable. La recomendación es no clonar esas suites. Glyphind puede diferenciarse con un workspace **local-first, portable y con procedencia**, en el que el mismo artefacto aparezca en varias vistas y la IA proponga cambios editables y reversibles.

La mejora de código de esta tanda centraliza la construcción del prompt del chat, refuerza la separación entre instrucciones y evidencia de proyecto no confiable, y asegura que el modo general no incluya contexto de proyecto aunque llegara por error. Esto es una defensa en profundidad, no una garantía de que un modelo pequeño nunca obedecerá instrucciones adversariales.

## Qué existe y qué aún no

### Ya existe

- App React + TypeScript local-first, sin cuenta ni backend requerido.
- Modelo Glyphind con nodos, relaciones, páginas, grupos, fuentes, evidencia e historial.
- Editores especializados para diagramas, documentos, presentaciones, tableros y otras vistas de proyecto.
- Persistencia local en IndexedDB con fallback a `localStorage`, snapshots de recuperación, estados de guardado y respaldo `.glyphind`.
- Chat general con alcance general, todos los proyectos o una selección; conversaciones, borradores y alcance se autoguardan localmente y se incluyen en el respaldo.
- Qwen2.5-0.5B-Instruct para generación local en Web Worker, recuperación semántica local y fallback léxico. La descarga inicial trae pesos del modelo, no prompts ni contenido privado.
- Referencias a evidencia y comprobación orientativa de citas; la similitud no demuestra que una afirmación sea verdadera.
- Paleta de comandos, dock compartido, búsqueda/favoritos y bases de accesibilidad/responsive.

### No afirmar aún

- No hay colaboración multiusuario, presencia, comentarios compartidos, permisos, sincronización, motor de plugins de terceros ni automatizaciones generales.
- No hay paridad de lienzo infinito con cámara completa tipo Miro/Figma, ni editor de diseño vectorial/prototipado equivalente a Figma.
- No hay un índice incremental persistente de todos los artefactos; la búsqueda semántica reconstruye los fragmentos y calcula similitud para el contenido del alcance en cada consulta.
- El modo fallback de almacenamiento no conserva la misma recuperación que IndexedDB. El versionado de esquema y las migraciones a futuro necesitan formalizarse.
- El smoke de una respuesta real demuestra que el modelo puede generar, no que la IA sea precisa o útil de forma consistente en español.

## Hallazgos prioritarios del repositorio

### IA y confianza

1. **La generación es local y separada del hilo de la interfaz.** El Worker usa `onnx-community/Qwen2.5-0.5B-Instruct`, WebGPU cuando hay adaptador y WASM/CPU como fallback (`src/workers/chat.worker.ts`). La configuración actual usa salida determinista y hasta 512 tokens. El historial enviado al modelo se limita a ocho mensajes; no existe resumen acumulativo ni memoria explícita de decisiones.
2. **La búsqueda semántica escala linealmente con el corpus.** `src/ai/project-context.ts` vuelve a recoger y fragmentar los objetos permitidos, y `src/workers/context-search.worker.ts` procesa el lote serialmente. Los pesos pueden almacenarse en la caché, pero no hay índice vectorial persistente/incremental por cambio de proyecto.
3. **La cita es orientativa, no verificación factual.** La revisión por frase usa similitud con extractos y tiene umbrales fijos; no verifica de manera fiable negaciones, números, fechas o contradicciones. La UI lo advierte, pero conviene medir falsos positivos y hacer explícito el nivel de evidencia.
4. **Evidencia puede contener texto adversarial.** Antes de este cambio, el contenido recuperado se insertaba en el prompt como texto de usuario sin una frontera suficientemente explícita. Ahora `src/ai/chat-prompt.ts` marca ese contenido como datos JSON no confiables, y prohíbe seguir instrucciones incrustadas o salir del alcance elegido. El modo general descarta cualquier contexto incluso si lo recibe accidentalmente. Deben mantenerse pruebas adversariales y no presentar esta medida como sandbox del modelo.
5. **Falta una evaluación de calidad de español.** Hay pruebas útiles del recuperador y un smoke real de “2 + 2”, pero todavía hace falta un corpus pequeño con consultas generales, preguntas a varios proyectos, selección, ausencia de evidencia, cifras/fechas, contradicciones y prompt injection.
6. **Las acciones de IA todavía deben pasar de respuesta a trabajo verificable.** La ruta de producto es permitir resumir, extraer, convertir texto seleccionado en nodos/tabla/diagrama/documento y proponer cambios como un patch; el usuario revisa, acepta y puede deshacer. No dejar que el chat altere proyectos silenciosamente.

### Datos, persistencia y búsqueda

- El autoguardado usa debounce y muestra estados; exportación/importación conserva conversaciones y fusiona por ID. Mantener estas capacidades como cimiento.
- Proyectos y conversaciones tienen versiones de esquema fijas. Antes de incorporar tareas, relaciones cruzadas o nuevos tipos de objeto, añadir migraciones explícitas, rechazar versiones futuras con mensaje claro y probar fixtures de versiones previas.
- El almacenamiento de conversaciones escribe en IndexedDB y también mantiene una copia en `localStorage`; eso puede duplicar datos sensibles y consumir cuota. Definir IndexedDB como almacén primario y hacer que `localStorage` sea fallback real, con migración/limpieza verificable.
- La recuperación de snapshots debe validar de forma recursiva el modelo, sus IDs y referencias, no solo la forma externa del objeto. Mostrar cuándo el modo degradado no proporciona el mismo recovery.
- La búsqueda de dashboard, tablero, chat y recuperación IA usa rutas/rankings distintos. Unificar el índice y que cada resultado abra el artefacto en su contexto, conservando filtros del alcance.

### Herramientas, navegación y diseño

- `src/main.tsx` reúne más de 2.000 líneas de estado, editores y operaciones. Conviene separar shell/navegación, vistas de proyecto y comandos de dominio antes de añadir superficies nuevas.
- El dock, el menú superior, los comandos del canvas y la paleta se solapan parcialmente. Convertir las acciones en un catálogo único con alcance, permisos locales, atajo, condición de disponibilidad y ejecución; dock y paleta serían dos presentaciones de la misma acción.
- La paleta actual es una buena puerta de entrada, pero todavía no es un sistema de navegación global con “abrir reciente”, ir a proyecto/página/diapositiva, exportar, cambiar vista y volver a una ubicación guardada.
- Proyecto/editor activo vive principalmente en estado de interfaz. Faltan rutas/deep links locales y navegación atrás/adelante para regresar al proyecto, artefacto o página exactos.
- El canvas ofrece selección, conectores, zoom, outline y virtualización básica. Los conectores que cruzan ventanas pueden desaparecer de la vista virtualizada; falta cámara/pan continuo, selección de región y agrupación/frames consistentes.
- Tablero, documentos y presentaciones tienen operaciones reales, pero siguen siendo más ligeros que Linear/Notion/Figma: faltan campos de trabajo y vistas guardadas para tablero, bloques estructurados para documentos y layouts/preview para presentaciones.
- La hoja CSS contiene algunas reglas duplicadas y las capas visuales de topbar/dock/canvas pueden acumular acciones. Consolidar tokens, estados, z-index, puntos de quiebre y controles compartidos; medir con teclado y dispositivos móviles físicos antes de afirmar accesibilidad concluida.

## Qué tomar de cada referente

| Referente | Adoptar en Glyphind | No perseguir ahora |
|---|---|---|
| [Miro](https://help.miro.com/hc/en-us/articles/360017730973-Structuring-board-content) | Marcos/secciones, agrupación, navegación por selección y transformaciones de IA que generen objetos editables. | Suite de reuniones, cientos de integraciones y canvas con colaboración de nivel empresarial. |
| [Obsidian](https://obsidian.md/help/links) | Datos portables, enlaces estables, backlinks, búsqueda local y separación de datos/vistas. | Replicar un ecosistema amplio de plugins o convertir todo en notas Markdown sin preservar los diagramas como objetos. |
| [Linear](https://linear.app/docs/conceptual-model) | Estado/prioridad/relaciones de trabajo, búsqueda global rápida y vistas guardadas sobre los mismos registros. | Teams/cycles/insights y gestión empresarial de producto/código. |
| [Notion](https://www.notion.com/help/guides/using-database-views) | Bloques editables y varias vistas filtradas sobre una sola colección; relaciones entre documentos, tareas y fuentes. | Un workspace generalista, marketplace, publicación web o integración masiva antes de validar el núcleo. |
| [Figma](https://www.figma.com/dev-mode/) | Componentes/tokens consistentes, frames, preview, inspección/exportación estructurada y cambios versionados. | Editor vectorial completo, marketplace y todo el ecosistema de diseño-desarrollo. |

Fuentes adicionales consultadas: [Miro AI](https://help.miro.com/hc/en-us/articles/28765406244498-Miro-AI-overview), [Obsidian Bases](https://obsidian.md/help/bases), [Linear Search](https://linear.app/docs/search), [Notion Automations](https://www.notion.com/help/database-automations), [Figma Make](https://help.figma.com/hc/en-us/articles/31304412302231-Explore-Figma-Make).

## Plan recomendado por fases

### 0–2 semanas — confianza y evidencia de calidad (primero)

- Mantener inferencia local por defecto y proteger alcance del chat; añadir casos de prompt injection a pruebas.
- Crear un benchmark local en español con 30–50 preguntas etiquetadas: generales, proyectos, selección, falta de dato, contradicciones, fechas/números y preguntas largas. Medir por separado recuperación, citas, respuesta, latencia y consumo; generar un informe reproducible sin enviar datos.
- Comparar Qwen 0.5B con alternativas locales sólo después de medir calidad, descarga, memoria y rendimiento en dispositivos meta. No subir de modelo “por intuición” ni añadir IA en nube sin el consentimiento previamente decidido.
- Añadir cancelación de inferencia/recuperación, estado de trabajo y límites explícitos para prompts largos; el streaming actual puede continuar hasta finalizar y el UI bloquea el chat.
- Aclarar en la interfaz qué evidencia se usó y distinguir “cita presente”, “coincidencia semántica” y “no verificable”.

**Salida:** cero fugas de proyectos fuera del alcance en fixtures, evaluación de español ejecutable y baseline de calidad/latencia.

### 0–6 semanas — base de producto unificada

- Versionar formatos de proyecto/conversación y migraciones; robustecer snapshots, cuotas, recuperación y fallback.
- Crear un índice local de artefactos compartido entre búsqueda global, chat y vistas; empezar con tokenizado léxico/incremental, sumar embeddings como re-ranking y cachear por hash/version.
- Definir IDs y referencias tipadas para documento, página, nodo, relación, fuente, diapositiva, tarjeta y conversación; permitir enlaces internos que sobrevivan a renombrados.
- Unificar comandos de dock/topbar/paleta y sumar navegación a proyectos y artefactos recientes.
- Persistir ubicación activa y agregar deep links locales; navegación atrás/adelante sin requerir servicio remoto.
- Mantener el contexto IA como selección + fuentes vinculadas + top-K recuperado, con límite visible y explicación de alcance.

**Salida:** las mismas entidades se encuentran y se abren desde diferentes superficies sin duplicación; las migraciones y respaldos pasan pruebas de ida y vuelta.

### 6–12 semanas — vistas y herramientas que resuelven flujos reales

- Añadir propiedades tipadas y vistas tabla/lista/kanban/timeline sobre las mismas tareas, decisiones y fuentes.
- Enriquecer tablero con estado, prioridad, etiquetas, fecha, filtros guardados y reordenamiento accesible.
- Mejorar documento con bloques básicos (título, texto, checklist, callout, tabla, código, referencia) manteniendo Markdown exportable.
- Crear tokens/temas/componentes pequeños compartidos entre editores; añadir marcos nombrados, selección múltiple y operaciones reversibles del canvas.
- Hacer que el chat convierta la selección en un patch de nodos/relaciones/tabla/diapositivas con vista previa, aceptación parcial, historial y deshacer.
- Exportar cada superficie de forma fiel y documentar claramente cualquier pérdida al convertir formatos.

**Salida:** una fuente de trabajo puede consultarse desde varias vistas; IA y comandos producen cambios revisables y reversibles.

### 12–24 semanas — preview, automatización y colaboración opt-in

- Añadir preview interactivo básico sobre frames/relaciones existentes, comentarios anclados e historial restaurable.
- Introducir automatizaciones locales declarativas (trigger, datos, permisos, resultado, historial), inicialmente sin acciones externas ni encadenamiento ilimitado.
- Sólo tras validar el modelo de datos, diseñar sincronización opt-in por proyecto, identidad, cifrado, permisos, invitación/revocación, conflictos y funcionamiento offline.
- Si se requieren plugins, comenzar por importadores/renderizadores restringidos, sandboxed, con permisos declarativos, límites de tiempo y sin red por defecto.

**Salida:** cambios y ejecuciones auditables; salida a red visible y consentida; el proyecto continúa editable y exportable offline.

## Métricas que deben decidir si avanzamos

- **Recuperación:** Recall@5 ≥85% sobre evidencia enlazada; 0 fragmentos de proyectos fuera del alcance seleccionado.
- **Citas:** medir precisión por afirmación y falsos “respaldos”; no usar similitud como una métrica de verdad.
- **Calidad en español:** puntuación humana/rúbrica por respuesta útil, fidelidad, abstención correcta y ausencia de cifras inventadas; comparar modelos por dispositivo.
- **Rendimiento:** p50/p95 de búsqueda, primera respuesta, respuesta completa, memoria pico y preparación; separar modelo, embeddings y recuperación.
- **Privacidad:** cero payloads de conversación/proyecto en solicitudes de red; 100% de mutaciones de IA con preview, consentimiento y rollback.
- **Durabilidad:** migración e importación/exportación de fixtures versionados sin pérdida de IDs, relaciones o conversaciones; pruebas con IndexedDB bloqueado, cuota y cierre abrupto.
- **UX:** tareas principales completables por teclado, móvil y escritorio; medir tiempo para encontrar un objeto y convertir fuente → evidencia → diagrama/documento.

## Decisiones de arquitectura

1. **Una fuente canónica, múltiples vistas:** no copiar el mismo objeto al cambiar de herramienta; las vistas guardan sólo filtros, layout y preferencias.
2. **IA como pipeline:** `retrieval → prompt → generación → revisión de evidencia → propuesta de patch → aprobación`. El modelo no escribe al proyecto directamente.
3. **Local primero, nube después:** el proveedor remoto futuro sería opt-in por solicitud, con proveedor, destino, contenido exacto, coste y autorización explícitos. Actualmente no está configurado.
4. **Rendimiento medido, no supuesto:** los embeddings no deben recorrer todo el corpus cada vez cuando existan proyectos grandes; medir antes de fijar tamaño de modelo o límites.
5. **No priorizar funciones de empresa antes del control de datos:** colaboración, cuentas, plugins abiertos y automatizaciones externas dependen de identidad, permisos, seguridad, migraciones y recuperación.

## Estado de código de esta entrega

- Añadido `src/ai/chat-prompt.ts`: instrucciones del sistema centralizadas, evidencia marcada como no confiable y modo general a prueba de contexto accidental.
- Añadidas pruebas en `src/ai/chat-prompt.test.ts` y conectado el builder al Chat general.
- No se cambió el modelo local, el alcance que el usuario selecciona, el almacenamiento de conversaciones ni la política de red.
- El PR #14 permanece abierto y sin fusionar; no se publicó ni se integró ningún cambio.

## Referencias oficiales

- Miro: [estructura del tablero](https://help.miro.com/hc/en-us/articles/360017730973-Structuring-board-content) · [IA](https://help.miro.com/hc/en-us/articles/28765406244498-Miro-AI-overview)
- Obsidian: [Canvas](https://obsidian.md/help/plugins/canvas) · [Bases](https://obsidian.md/help/bases) · [enlaces](https://obsidian.md/help/links)
- Linear: [modelo conceptual](https://linear.app/docs/conceptual-model) · [búsqueda](https://linear.app/docs/search) · [automatizaciones](https://linear.app/docs/automations)
- Notion: [vistas de bases de datos](https://www.notion.com/help/guides/using-database-views) · [automatizaciones](https://www.notion.com/help/database-automations)
- Figma: [features](https://www.figma.com/features/) · [Dev Mode](https://www.figma.com/dev-mode/) · [Make](https://help.figma.com/hc/en-us/articles/31304412302231-Explore-Figma-Make)
