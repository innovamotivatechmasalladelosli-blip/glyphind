# Plan de evolución de Glyphind

**Corte del análisis: 6 de diciembre de 2026.** Este plan se basa en el estado del repositorio y en los documentos enlazados al final. La meta no es copiar cinco productos completos, sino construir un espacio de trabajo propio: local-first, portable, con fuentes trazables y varias herramientas sobre los mismos artefactos.

## La recomendación central

La mayor oportunidad de Glyphind es pasar de una colección de editores relacionados a un **workspace de objetos enlazados**. Una tarea, decisión, fuente o página debería tener una identidad estable y poder verse como documento, tarjeta, fila, elemento del canvas o resultado del chat sin duplicar su contenido.

El chat general, el alcance por proyectos y el autoguardado local ya están implementados. La siguiente prioridad no es agregar más botones de IA: es demostrar que responde con fidelidad, se abstiene cuando falta evidencia y nunca mezcla el contexto de proyectos fuera del alcance. Después conviene invertir en el modelo de datos y la navegación compartida; así, las mejoras de documentos, tablero y canvas reforzarán el mismo producto.

## Estado actual

### Cimientos que ya existen

- Proyectos y conversaciones se guardan en el dispositivo; IndexedDB es el almacén principal y hay fallback local. Existen respaldos versionados y recuperación.
- El Chat general permite un modo sin contexto privado, todos los proyectos o una selección. Guarda conversaciones, borradores y alcance localmente.
- Qwen2.5-0.5B-Instruct genera en un Web Worker; la recuperación local combina búsqueda semántica y léxica. Las referencias a proyectos son visibles y la IA no modifica el proyecto silenciosamente.
- El workspace ya reúne distintas superficies —canvas, documentos, presentaciones, tablero, cronograma, matriz y conjuntos—, un dock, paleta de comandos, historial, undo/redo y exportaciones locales.

### Brechas que más importan

- El modelo pequeño puede producir respuestas lentas o plausibles pero inventadas; el smoke test de una suma no demuestra calidad en español.
- La recuperación vuelve a fragmentar y puntuar contenido en cada consulta; aún falta un índice local incremental compartido por el chat y la búsqueda global.
- Las herramientas comparten parte de la interfaz, pero todavía no una colección canónica con bloques, propiedades y referencias estables que varias vistas reutilicen.
- Faltan navegación profunda a artefactos, vistas guardadas y una experiencia de canvas más amplia y cohesionada. No hay paridad de lienzo infinito/diseño vectorial con Miro o Figma.
- No se han implementado colaboración multiusuario, automatizaciones generales ni código de plugins aportado por usuarios. Deben seguir fuera del camino crítico hasta resolver permisos, migraciones y seguridad.

## Qué conviene aprender de cada referente

| Referente | Adoptar en Glyphind | No perseguir todavía |
|---|---|---|
| Miro | Marcos/secciones con nombre, encuadre de selección, agrupación y transformaciones que creen objetos editables. | Suite de reuniones, ecosistema empresarial y colaboración masiva. |
| Obsidian | Enlaces estables, backlinks, búsqueda local, datos portables y separación entre datos y vistas. | Marketplace amplio de plugins o convertir todos los diagramas en notas Markdown. |
| Linear | Estado, prioridad, relaciones, búsqueda rápida y vistas guardadas de trabajo. | Réplica completa de operaciones de ingeniería, equipos y analítica empresarial. |
| Notion | Bloques editables y vistas distintas sobre una sola colección de páginas/tareas. | Un workspace generalista con marketplace y automatizaciones externas antes de validar el núcleo. |
| Figma | Tokens visuales compartidos, frames, componentes pequeños, preview e inspección/exportación. | Editor vectorial profesional completo o paridad con todo su ecosistema. |

## Hoja de ruta por etapas

### 1. Fiabilidad de IA y privacidad — primero

1. Completar un benchmark local de 30–50 preguntas en español, con fixtures sintéticos y revisión humana. Separar exactitud factual, citas visibles, abstención, coherencia, calidad de redacción y latencia.
2. Añadir escenarios adversariales para alcance general y selección de proyectos; revisar los fallos antes de cambiar de modelo o ampliar el contexto.
3. Hacer que la UI distinga entre una fuente enlazada, una coincidencia orientativa y una afirmación cuya evidencia no pudo comprobarse.
4. Medir preparación, primer token y respuesta completa en equipos representativos. Añadir cancelación, límites y estados claros para inferencias largas.
5. Mantener inferencia local por defecto. No habilitar proveedor de nube sin enseñar el contenido exacto de cada envío y solicitar aprobación explícita.

**Criterio de salida:** benchmark reproducible, cero fragmentos ajenos al alcance en las pruebas y fallos de abstención/citas conocidos y corregidos o descritos con precisión.

### 2. Modelo común del workspace y navegación — siguiente

1. Formalizar IDs y referencias tipadas para proyectos, páginas, bloques, nodos, fuentes, tareas, tarjetas, diapositivas y conversaciones; versionar esquemas y migraciones.
2. Crear un índice local incremental y compartido por búsqueda global, comandos y recuperación del chat. Empezar con búsqueda léxica fiable y sumar embeddings como reordenamiento medido.
3. Añadir enlaces internos y backlinks que sobrevivan a renombrar o mover contenido.
4. Unificar navegación a recientes, favoritos y ubicaciones exactas; agregar rutas/deep links locales, atrás/adelante y reapertura del último contexto.
5. Hacer visibles los filtros de alcance y permitir que cada resultado abra el objeto en su herramienta y ubicación original.

**Criterio de salida:** un mismo artefacto se encuentra y abre desde varias herramientas sin duplicarlo; importar/exportar conserva IDs, relaciones e historial.

### 3. Vistas, organización y diseño — después de la base

1. Añadir propiedades tipadas y vistas tabla/lista/kanban/timeline sobre la misma colección de tareas, decisiones y fuentes; guardar filtros y orden localmente.
2. Enriquecer documentos con bloques básicos —título, texto, checklist, callout, tabla, código y referencia— manteniendo Markdown portable.
3. Consolidar tokens de color, tipografía, espaciado, foco, estados y capas de interfaz; usar los mismos patrones visuales y táctiles en todas las herramientas.
4. Mejorar el canvas con marcos/secciones, agrupación, selección de región, navegación/encuadre, alineación y distribución reversibles. Preservar conectores y relaciones al reorganizar.
5. Completar exportación PNG fiel para las vistas especializadas y explicar cualquier pérdida al convertir formatos.

**Criterio de salida:** la misma información se puede leer o editar desde varias vistas; las acciones principales se descubren y completan con mouse, teclado y toque.

### 4. IA que ayuda a terminar trabajo; colaboración opt-in — cuando el núcleo esté firme

1. Convertir una selección o conversación en una propuesta de cambio estructurada —nodos, bloques, tarjetas o diapositivas— con vista previa, aceptación parcial, historial y deshacer.
2. Incorporar componentes/temas visuales pequeños y preview sobre frames existentes antes de intentar construir un editor de diseño general.
3. Explorar comentarios anclados e historial restaurable.
4. Diseñar sincronización por proyecto sólo con consentimiento explícito, identidad, permisos, cifrado, revocación, resolución de conflictos y experiencia offline definida.
5. Si se necesitan plugins, empezar por adaptadores restringidos con esquema declarativo y aislamiento; nunca ejecutar código arbitrario en el contexto principal.

**Criterio de salida:** ninguna mutación de IA ocurre sin revisión; cualquier dato que salga del dispositivo es visible y autorizado; el proyecto sigue exportable y editable offline.

## Métricas para decidir si avanzar

- **Recuperación:** Recall@5 de al menos 85% sobre un conjunto de evidencia revisado; cero fragmentos de proyectos no seleccionados.
- **Respuestas:** fidelidad de datos, citas correctas y abstención cuando falta evidencia, medidos por respuesta y revisados por una persona. La similitud semántica sola no demuestra verdad.
- **Rendimiento:** p50/p95 de preparación, primer token, búsqueda y respuesta completa; memoria pico, dispositivo y tamaño del workspace registrados.
- **Privacidad:** cero cuerpos/URLs externos con contenido de conversaciones o proyectos; cada llamada futura a nube debe ser opt-in y por solicitud.
- **Cambios:** 100% de propuestas de IA con vista previa, aceptación y rollback.
- **Portabilidad:** rondas de importación/exportación versionadas sin pérdida de IDs, relaciones, fuentes ni conversaciones.
- **Usabilidad:** tiempo para encontrar un artefacto y completar los flujos fuente → evidencia → documento/diagrama, en escritorio y móvil.

## Referencias y detalle técnico

- [Auditoría técnica y hoja de ruta anterior](AUDITORIA_Y_PLAN_GLYPHIND.md), con hallazgos del repositorio, decisiones de arquitectura y métricas.
- [Comparativa UX de herramientas visuales](COMPARATIVA_UX_COMPETIDORES.md), con fuentes oficiales y patrones de interacción.
- [Continuidad de IA y pendientes](ESPECIFICACION_CONTINUIDAD_IA_Y_PENDIENTES.md), con restricciones de privacidad, exportación, colaboración y accesibilidad.
- Referencias oficiales: [Miro AI](https://help.miro.com/hc/en-us/articles/28765406244498-Miro-AI-overview), [Obsidian Links](https://obsidian.md/help/links), [Linear Search](https://linear.app/docs/search), [Notion database views](https://www.notion.com/help/guides/using-database-views) y [Figma Dev Mode](https://www.figma.com/dev-mode/).

## Resultado medido de IA en español

Una muestra local de cuatro escenarios ficticios obtuvo **7/8 comprobaciones automáticas (88%)** con Qwen2.5-0.5B-Instruct. Preparar el modelo tomó **30,2 s**; la latencia p50 de respuesta fue **60,7 s**. Se midió en un entorno virtual Intel Xeon a 2,50 GHz, 8 vCPU y 23,6 GiB de RAM; no representa el rendimiento de un teléfono físico.

El caso de consulta a una fuente devolvió correctamente la fecha del 18 de abril de 2027 y mostró nueve fuentes clicables. En modo general, la respuesta no reveló las fechas del proyecto y la rúbrica reconoció la abstención. El fallo crítico ocurrió con un alcance seleccionado: ante una pregunta por el presupuesto de Jaguar, el modelo inventó **$10 millones** pese a que la fuente sintética registra **$245.000**; no se detectó el monto real ni marcadores privados en la salida. La revisión de red sólo observó solicitudes GET de recursos estáticos/modelo y no encontró envíos de conversación.

La puntuación es preliminar: cubre cuatro de los ocho casos, incluye una pregunta matemática sencilla y las comprobaciones automáticas no sustituyen la revisión humana de relevancia de las citas, fidelidad o tono. La prioridad inmediata es impedir respuestas de proyecto sin apoyo pertinente y medir de nuevo tras esa barrera local.

## Mitigación local de respuestas de proyecto (2026-12-06)

La prioridad inmediata ya está implementada en `ChatAssistant`: si se pregunta por un proyecto fuera de la selección o desde el chat general, la app corta antes de recuperar datos. En el alcance de proyectos, la respuesta no se muestra mientras se genera: primero se comprueban las citas, que pertenezcan al alcance, que las cifras aparezcan en los fragmentos citados y que exista respaldo léxico sustantivo además de similitud semántica. Si alguna frase no pasa la comprobación local, el chat reemplaza la respuesta completa por una abstención; sólo añade una cita faltante cuando la revisión local propone evidencia y las comprobaciones pasan.

El guard de historial conserva el alcance por mensaje y filtra mensajes escritos bajo un alcance más amplio al estrechar la selección. Los mensajes antiguos sin esa metadata no se reutilizan al cambiar a un alcance más acotado. El modo general no recibe contexto del proyecto; las conversaciones se mantienen en el dispositivo.

La prueba más útil expuso una limitación real de la revisión semántica: Qwen respondió que el uniforme era «verde» y el embedding dio similitud 0,91 con una fuente sobre la fecha de lanzamiento. Antes del cambio esa coincidencia bastaba. La barrera ahora excluye tokens del nombre del proyecto y exige coincidencia léxica de contenido, además de revisar números; el mismo escenario pasó a mostrar «No puedo confirmar…» y a retirar las fuentes no pertinentes. Es una heurística conservadora, no una prueba formal de verdad: citas y similitud pueden seguir siendo imperfectas, por lo que hay que ampliar la validación.

En Chromium con datos sintéticos, una pregunta fuera del alcance se detuvo determinísticamente en 0,012 s y una respuesta con dato/cita obtuvo 2/2 comprobaciones automáticas. Tras endurecer la regresión, el caso sin evidencia obtuvo 1/1 al abstenerse; como la búsqueda aún había devuelto fragmentos semánticamente cercanos, el modelo se ejecutó y la respuesta completa tardó 91,1 s después de una preparación de 30,2 s en la VM Intel Xeon. La latencia no representa un teléfono. No hubo marcadores privados ni solicitudes externas de escritura; sólo GET de recursos y pesos del modelo. La muestra posterior al cambio es de un caso, no un benchmark completo.

**Siguiente paso:** completar los ocho escenarios y ampliar a 30–50 preguntas sintéticas revisadas, incluyendo paráfrasis, follow-ups y citas engañosas. Medir fidelidad, precisión de abstención, Recall@5, p50/p95 de preparación y respuesta y memoria en dispositivos representativos; optimizar la recuperación o dar una abstención previa más rápida sin sacrificar recall. Mantener la política de no enviar prompts ni proyectos a nube sin mostrar el contenido exacto y pedir aprobación por envío.
