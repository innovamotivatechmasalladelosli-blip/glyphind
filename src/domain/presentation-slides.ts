import type { Slide } from './model';

/**
 * Mantiene las diapositivas vinculadas que siguen teniendo proyecto de origen,
 * separa de forma no destructiva las que perdieron su proyecto y agrega vínculos nuevos.
 * El contenido del preview se obtiene del proyecto vivo, mientras que título y cuerpo
 * de la diapositiva siguen siendo editables por la persona.
 */
export function syncPresentationSlides(existing: Slide[], desiredDiagramSlides: Slide[]): Slide[] {
  const desiredProjectIds = new Set(desiredDiagramSlides.flatMap((slide) => slide.diagramProjectId ? [slide.diagramProjectId] : []));
  const retainedProjectIds = new Set<string>();
  const preserved = existing.map((slide) => {
    if (!slide.diagramProjectId) return slide;
    if (desiredProjectIds.has(slide.diagramProjectId)) {
      retainedProjectIds.add(slide.diagramProjectId);
      return slide;
    }
    const { diagramProjectId: _removed, ...detached } = slide;
    return detached;
  });
  const additions = desiredDiagramSlides.filter((slide) => slide.diagramProjectId && !retainedProjectIds.has(slide.diagramProjectId));
  return [...preserved, ...additions];
}
