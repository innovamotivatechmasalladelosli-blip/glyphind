# Glyphind: auditoría y hoja de ruta

## Lo que ya existe

El PR #14 ya contiene buena parte de lo que se pidió: un Chat general que puede responder sin proyectos o consultar todos o algunos proyectos; historial, borradores y alcance guardados localmente; búsqueda semántica local; referencias a fragmentos de los proyectos; una paleta de comandos común; y una organización más consistente de las herramientas en los editores. No es una propuesta pendiente: está implementada en la rama `feat/conversation-autosave-storage`.

El chat usa `onnx-community/Qwen2.5-0.5B-Instruct` en un Web Worker. La recuperación de contexto usa `multilingual-e5-small` local y limita la respuesta a 12 fragmentos y 8.000 caracteres. Si no hay contexto seleccionado, el asistente debe responder como chat general; si hay contexto, las afirmaciones sobre proyectos deben citarlo. Las conversaciones y los borradores se guardan en este dispositivo y se incluyen en el respaldo del workspace. El contenido no se envía a una IA en la nube; no hay proveedor de nube configurado. La primera activación sí requiere descargar los pesos públicos de los modelos.

La aplicación también tiene siete editores especializados, búsqueda y favoritos de proyectos, plantillas locales, historial con deshacer/rehacer, conectores editables, importación y exportación de varios formatos y una PWA. Las bases de accesibilidad y diseño adaptable son buenas, pero los lectores de pantalla físicos y el rendimiento en teléfonos reales aún no se han validado.

## Hallazgos prioritarios del código

- **Estado de almacenamiento:** detecté y corregí un reporte engañoso al iniciar. Si IndexedDB no estaba disponible, `loadWorkspace()` devolvía el contenido de fallback, pero la interfaz marcaba IndexedDB. Ahora la carga comunica el backend que realmente pudo abrir y leer, y añadí una prueba de regresión en `src/storage/workspace.test.ts`.
- **Backend del chat local:** comprobé en Chromium que el navegador podía exponer `navigator.gpu` sin tener un adaptador disponible. El worker ahora consulta `requestAdapter()` y usa la ruta predeterminada CPU/WASM de Transformers.js cuando no existe; ya no intenta seleccionar `'wasm'` como `device`. El smoke real devolvió `4` a `2 + 2` y observó únicamente solicitudes externas GET, no el envío del prompt.
- **Recuperación de fallback:** si IndexedDB falla, los proyectos pueden guardarse en `localStorage`, pero ese modo no mantiene los mismos snapshots de recuperación del workspace. Las conversaciones tienen su propio respaldo, pero la recuperación conjunta no es equivalente. Conviene tratar `localStorage` como modo degradado visible, o diseñar y probar un sistema de snapshots con límites de cuota antes de prometer la misma durabilidad.
- **Escala de la IA:** la búsqueda semántica construye fragmentos de todos los elementos del alcance y los envía al worker de embeddings antes de limitar los resultados finales. En proyectos grandes esto puede aumentar descargas, tiempo y memoria en móviles. La siguiente mejora debería medir un corpus grande y añadir índice incremental, precarga léxica acotada y cancelación; no reducir silenciosamente el contexto sin medir el efecto en la calidad.
- **Pruebas de extremo a extremo:** las pruebas unitarias y el test móvil cubren una base amplia, pero el test móvil actual no genera una respuesta real ni valida exportar/importar conversaciones y recuperación con IndexedDB bloqueado o corrupto. Hace falta una pequeña batería de pruebas de navegador para esos flujos.
- **Control visual y accesibilidad:** la herramienta de color del canvas se opera con puntero, pero no expone el valor ni controles completos de teclado. Además, la hoja de estilos importa una fuente remota; esto no envía conversaciones, pero sí añade una solicitud de red y una diferencia potencial en modo offline.

## Qué aprender de las cinco referencias

**Miro** documenta canvas infinito y colaboración libre, plantillas, agrupación de objetos, filtros para seleccionar tipos de objetos, capas y permisos de acceso al tablero como “Can view”, “Can comment” y “Can edit”. Las capas tienen restricciones según el rol y los filtros descritos no equivalen a filtrar cualquier contenido del canvas. Para Glyphind, la oportunidad es reducir el desorden con agrupaciones, secciones y filtros acotados, conservando la edición por teclado y toque; no hace falta copiar el modelo de permisos de Miro. [1] [2] [3] [4] [5]

**Obsidian** guarda las notas localmente como archivos de texto plano con formato Markdown dentro de un vault; ofrece enlaces internos, backlinks, grafo y búsqueda. La documentación también menciona caché local de metadatos e IndexedDB, así que no sería exacto decir que todo el estado interno se guarda como Markdown. Para Glyphind, esto apunta a reforzar la portabilidad, enlazar artefactos entre proyectos y ofrecer varias maneras de encontrar el mismo contenido sin duplicarlo. [6] [7] [8] [9] [10]

**Linear** organiza el trabajo en equipos, proyectos, ciclos e iniciativas. Su búsqueda declara cobertura de issues, proyectos y documentos del workspace; sus automatizaciones pueden activarse por horario o ante eventos soportados, incluidos objetos como issues, proyectos, iniciativas y ciclos. No conviene extrapolar la búsqueda a iniciativas/ciclos como tipos de resultado ni afirmar que cualquier evento es automatizable. La lección es hacer visible el estado, la prioridad, el responsable y la relación entre una tarea y su objetivo antes de añadir automatizaciones. [11] [12] [13] [14]

**Notion** combina páginas compuestas por bloques con bases de datos cuyos elementos son páginas con propiedades, relaciones entre bases de datos y distintas vistas con filtros, ordenación y agrupación. Para Glyphind, conviene separar el contenido de su estructura: poder cambiar una nota o tarjeta sin que eso altere accidentalmente las propiedades, las vistas o el esquema de un proyecto. Estas fuentes describen Notion, no prueban que Glyphind ya tenga paridad con esas funciones. [15] [16] [17] [18]

**Figma** integra comentarios en prototipos, flujos de prototipado, componentes reutilizables, estados específicos de Dev Mode y ramas con revisión, aprobación, merge e historial/checkpoints. Sus estados documentados son “Ready for dev”, “Completed” y “Changed” y pueden depender del plan o del tipo de asiento; los comentarios tampoco se transfieren entre el archivo principal y una rama al fusionarla. Glyphind puede adaptar la idea con revisión y checkpoints recuperables en el canvas y los documentos, sin prometer sincronización de comentarios entre ramas. [19] [20] [21] [22] [23]

El patrón común no es “tener más botones”: es que una misma fuente de trabajo sea navegable desde varias vistas, con contexto, estado e historial claros. La sincronización, permisos compartidos y automatizaciones deben llegar sólo después de definir identidad, consentimiento, revocación, conflictos y recuperación.

## Plan recomendado

### Fase 1 — IA local confiable

La generación real del Qwen local ya se validó en Chromium: preparó el modelo y respondió “4” a una pregunta fija de suma. El comando optativo `npm run test:chat-live` repite el flujo y comprueba que no haya solicitudes externas distintas de GET/HEAD. Ahora corresponde crear una muestra pequeña de preguntas en español: preguntas generales, todos los proyectos, proyectos seleccionados, falta de evidencia y datos contradictorios. Registrar latencia de primera respuesta, errores, relevancia y citas faltantes. Si el modelo de 0.5B no alcanza la calidad necesaria, comparar alternativas locales por precisión, peso de descarga, memoria y rendimiento móvil antes de cambiarlo.

Después, acotar y hacer incremental la indexación semántica; mostrar qué proyectos y fragmentos entraron en cada respuesta; conservar el modo léxico/offline; y añadir una prueba de navegador que compruebe que las solicitudes de descarga no incluyen conversaciones ni contenido de proyectos. No habilitar IA en la nube sin mostrar proveedor, destino, coste y contenido exacto y pedir autorización en cada envío.

**Criterio de salida propuesto:** no hay fuga de contexto entre proyectos; las respuestas sin evidencia lo dicen; las citas siempre apuntan a una fuente existente; y latencia y consumo están medidos en escritorio y móvil de referencia.

### Fase 2 — Organización unificada

Conectar los editores actuales mediante un modelo común de proyectos y artefactos: tareas, notas, documentos, diagramas, presentaciones y referencias deben enlazarse sin duplicarse. Añadir backlinks, etiquetas, estados, prioridad y fechas donde ayuden; ofrecer vistas guardadas de lista, tablero y cronograma sobre los mismos objetos; y mejorar plantillas para iniciar un proyecto con estructura o con ejemplos.

La búsqueda debería abarcar conversaciones, archivos, texto de editores, propiedades y referencias, con filtros y resultados que expliquen dónde vive cada elemento. La paleta de comandos y el dock ya son buenos puntos de entrada: deben seguir siendo coherentes en los siete editores.

**Criterio de salida propuesto:** un artefacto se puede encontrar desde más de una vista sin duplicarlo, y mover o renombrar un elemento no rompe sus enlaces ni sus referencias.

### Fase 3 — Revisión y colaboración bajo control

Añadir comentarios ligados a una nota, tarjeta, relación o región del canvas, con hilos, resolución y vínculo a un estado. Fortalecer historial, comparación y restauración para que una revisión sea reversible. Sólo después diseñar sincronización multi-dispositivo y colaboración opt-in, con permisos graduados, invitaciones revocables y comportamiento definido ante desconexión o edición simultánea.

Automatizaciones iniciales deberían ser deterministas y no destructivas —por ejemplo, recordatorios o creación desde plantilla— con vista previa, alcance, historial y deshacer. La IA puede proponer cambios, pero no aplicarlos sin confirmación del usuario.

**Criterio de salida propuesto:** cada cambio compartido muestra quién lo hizo y cuándo; todo envío remoto está desactivado por defecto y tiene consentimiento explícito; las acciones importantes se pueden revisar y revertir.

### Fase 4 — Canvas y diseño conectados al trabajo

Ampliar el canvas con secciones nombradas, agrupación, filtros o capas, modo de enfoque y plantillas para flujos, mapas y planificación. Mantener selección y edición por teclado y toque. Conectar nodos y comentarios con proyectos, tareas y documentos; añadir estados de revisión y entrega; y terminar exportaciones fieles para los editores especializados, no sólo para el diagrama genérico.

El objetivo no debería ser igualar cada función de Miro o Figma. Glyphind puede diferenciarse manteniendo datos locales y portables, citas de procedencia y un puente claro entre texto, evidencia, tareas y diagramas.

**Criterio de salida propuesto:** los flujos principales se pueden completar en móvil y escritorio; los canvases grandes siguen siendo navegables; cada exportación representa el editor correcto y preserva referencias esenciales al reimportar.

## Orden de trabajo inmediato

1. Crear una batería de preguntas en español y medir la calidad de las respuestas locales; mantener `test:chat-live` como smoke mínimo.
2. Añadir E2E de autosave, recuperación, respaldo/importación y errores de almacenamiento.
3. Medir latencia y memoria de la búsqueda semántica con proyectos grandes; diseñar límites a partir de esos datos.
4. Corregir la accesibilidad de color y eliminar o documentar la dependencia de fuentes remotas.
5. Acordar un modelo común de objetos y vistas antes de abrir el alcance hacia colaboración, sincronización o plugins ejecutables.

Estas prioridades reducen el riesgo de agregar herramientas sobre una base cuya durabilidad o calidad de IA no se hayan demostrado. El PR #14 debe permanecer abierto hasta que se revisen estos cambios y se decida expresamente integrarlo.

## Referencias

[1]: https://help.miro.com/hc/en-us/articles/360012753200-Miro-for-workshops-meetings "Miro for workshops & meetings"
[2]: https://help.miro.com/hc/en-us/articles/360017572134-Templates "Templates — Miro Help Center"
[3]: https://help.miro.com/hc/en-us/articles/360017730953-Working-with-objects "Working with objects — Miro Help Center"
[4]: https://help.miro.com/hc/en-us/articles/20258488000786-Layers "Layers — Miro Help Center"
[5]: https://help.miro.com/hc/en-us/articles/360017572194-Board-access-rights "Board access rights — Miro Help Center"
[6]: https://help.obsidian.md/Files+and+folders/How+Obsidian+stores+data "How Obsidian stores data"
[7]: https://help.obsidian.md/Linking+notes+and+files/Internal+links "Internal links — Obsidian Help"
[8]: https://help.obsidian.md/Plugins/Backlinks "Backlinks — Obsidian Help"
[9]: https://help.obsidian.md/Plugins/Graph+view "Graph view — Obsidian Help"
[10]: https://help.obsidian.md/Plugins/Search "Search — Obsidian Help"
[11]: https://linear.app/docs/conceptual-model "Concepts — Linear Docs"
[12]: https://linear.app/docs/teams "Teams — Linear Docs"
[13]: https://linear.app/docs/search "Search — Linear Docs"
[14]: https://linear.app/docs/automations "Automations — Linear Docs"
[15]: https://www.notion.com/help/guides/block-basics-build-the-foundation-for-your-teams-pages "Block basics: build the foundation for your team’s pages"
[16]: https://www.notion.com/help/intro-to-databases "Intro to databases"
[17]: https://www.notion.com/help/relations-and-rollups "Relations & rollups"
[18]: https://www.notion.com/help/views-filters-and-sorts "Views, filters, sorts & groups"
[19]: https://help.figma.com/hc/en-us/articles/360039824594-Give-feedback-on-prototypes-with-comments "Comment on prototypes"
[20]: https://help.figma.com/hc/en-us/articles/360040314193-Create-prototypes-in-Figma "Guide to prototyping in Figma"
[21]: https://help.figma.com/hc/en-us/articles/360038662654-Create-and-use-variants "Guide to components in Figma"
[22]: https://help.figma.com/hc/en-us/articles/26781702258583-Dev-Mode-statuses-and-notifications "Dev Mode statuses and notifications"
[23]: https://help.figma.com/hc/en-us/articles/360063144053-Guide-to-branching "Guide to branching"
