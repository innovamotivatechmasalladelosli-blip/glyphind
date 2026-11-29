# Comparativa UX para Glyphind

**Fecha:** 29 de noviembre de 2026

**Alcance:** patrones de interacción, conectores, organización del lienzo y experiencia táctil, revisados en documentación pública oficial. Las ideas para Glyphind son recomendaciones de producto, no funciones atribuidas a los competidores.

## Qué destaca en cada herramienta

- **Miro:** ayuda a construir diagramas por expansión desde el nodo y permite refinar conectores (extremos, recorrido, estilo y etiquetas) después de crearlos. Las señales de anclaje y los controles contextuales mantienen el trabajo en el lienzo. Su documentación advierte que la edición móvil de conectores es limitada y que algunas funciones avanzadas dependen del plan. [Líneas de conexión](https://help.miro.com/hc/en-us/articles/360017730733-Connection-lines) · [Barras de herramientas](https://help.miro.com/hc/en-us/articles/360017730553-Toolbars) · [Diagramación](https://help.miro.com/hc/en-us/articles/4403634496402-Miro-for-mapping-diagramming)
- **FigJam:** conecta objetos por arrastre, ofrece edición de extremos/recorridos/etiquetas y organiza selecciones con Tidy up o secciones. Tidy up no ordena conectores, así que la limpieza visual no debe presentarse como si garantizara que las relaciones quedarán mejor enrutadas. [Conectores](https://help.figma.com/hc/en-us/articles/1500004414542-Create-diagrams-and-flows-with-connectors-in-FigJam) · [Selección y Tidy up](https://help.figma.com/hc/en-us/articles/1500004292221-Select-move-and-order-objects-in-FigJam)
- **Whimsical:** quick-add direccional y auto-layout ayudan a continuar una secuencia sin volver constantemente a la paleta. Las secciones con nombre organizan el tablero y el destino de un conector se resalta al acercarlo a un objeto válido. [Flowcharts](https://whimsical.com/learn/get-started/flowcharts) · [Conectores](https://whimsical.com/learn/boards/connectors) · [Secciones](https://whimsical.com/learn/boards/sections)
- **Lucidchart:** combina guías de alineación, snap separado a objetos/cuadrícula, medidas y acciones de ordenación. Algunas operaciones dependen del tipo y cantidad de objetos seleccionados, y su navegación por teclado requiere un modo explícito. [Organizar objetos](https://help.lucid.co/hc/en-us/articles/14589107304468-Organize-and-arrange-objects) · [Formas y conectores](https://help.lucid.co/hc/en-us/articles/16390096079764-Add-and-customize-shapes-in-Lucidchart) · [Navegación por teclado](https://help.lucid.co/hc/en-us/articles/30939569926164-Navigate-objects-in-Lucid-with-a-keyboard)
- **Excalidraw:** su guía presenta flujos rápidos de teclado, paleta de comandos, búsqueda en escena y bibliotecas reutilizables. La documentación distingue el guardado local del producto básico de características asociadas al workspace Excalidraw+; no conviene inferir que son el mismo modo ni que sus atajos se trasladan directamente a móvil. [Cómo empezar](https://plus.excalidraw.com/how-to-start) · [Changelog](https://plus.excalidraw.com/changelog)

## Aplicación a Glyphind

**Ya implementado en esta iteración:** el modo «Conectar» crea una relación tocando primero el origen y luego el destino; el origen queda resaltado, el lienzo anuncia el paso actual, Escape cancela y el modo no arrastra accidentalmente el nodo. Se conservan en el inspector los ajustes avanzados de dirección, puertos y etiqueta. La creación está cubierta por pruebas de dominio.

**Siguiente prioridad — expansión rápida:** con un nodo seleccionado, mostrar acciones para añadir un nuevo elemento conectado o enlazar con uno existente. La dirección debe ser visible y editable; en teléfono la acción ha de tener un control táctil claro, sin exigir hover, precisión de arrastre o atajos.

**Después — edición contextual:** al seleccionar una relación, permitir ajustar etiqueta, flechas, puertos y extremos cerca del lienzo; al seleccionar varios elementos, mostrar únicamente acciones compatibles. Evitar que etiquetas o extremos se pierdan durante una reconexión.

**Luego — organización segura:** añadir alineación/distribución con resultado reversible y una política explícita para las relaciones (conservar anclajes y actualizar rutas, o dejar el trazado intacto). Ofrecer rejilla y snap con estado visible y una anulación temporal para mover libremente.

**Para escalar el uso:** explorar secciones o agrupaciones semánticas, navegación/encuadre de selección y auditoría con TalkBack/VoiceOver en dispositivos reales. Mantener el guardado local como comportamiento por defecto; la colaboración o cualquier transmisión remota debe seguir siendo opt-in.

La comparación favorece una regla de diseño transversal: las funciones esenciales deben descubrirse en el lienzo y poder completarse con teclado o toque; las rutas expertas pueden complementar, no sustituir, una alternativa táctil accesible. Las funciones de organización también deben explicar qué harán a las relaciones antes de mover contenido.

## Fuentes

- [1]: https://help.miro.com/hc/en-us/articles/360017730733-Connection-lines "Miro: Connection lines"
- [2]: https://help.miro.com/hc/en-us/articles/360017730553-Toolbars "Miro: Toolbars"
- [3]: https://help.miro.com/hc/en-us/articles/4403634496402-Miro-for-mapping-diagramming "Miro: Mapping and diagramming"
- [4]: https://help.figma.com/hc/en-us/articles/1500004414542-Create-diagrams-and-flows-with-connectors-in-FigJam "FigJam: Create diagrams and flows with connectors"
- [5]: https://help.figma.com/hc/en-us/articles/1500004292221-Select-move-and-order-objects-in-FigJam "FigJam: Select, move and order objects"
- [6]: https://whimsical.com/learn/get-started/flowcharts "Whimsical: Flowcharts"
- [7]: https://whimsical.com/learn/boards/connectors "Whimsical: Connectors"
- [8]: https://whimsical.com/learn/boards/sections "Whimsical: Sections"
- [9]: https://help.lucid.co/hc/en-us/articles/14589107304468-Organize-and-arrange-objects "Lucidchart: Organize and arrange objects"
- [10]: https://help.lucid.co/hc/en-us/articles/16390096079764-Add-and-customize-shapes-in-Lucidchart "Lucidchart: Add and customize shapes"
- [11]: https://help.lucid.co/hc/en-us/articles/30939569926164-Navigate-objects-in-Lucid-with-a-keyboard "Lucidchart: Navigate objects with a keyboard"
- [12]: https://plus.excalidraw.com/how-to-start "Excalidraw+: How to start"
- [13]: https://plus.excalidraw.com/changelog "Excalidraw+: Changelog"
