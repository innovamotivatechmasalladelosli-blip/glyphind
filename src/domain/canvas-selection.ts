import type { DiagramNode } from './model';

export type CanvasPoint = Readonly<{ x: number; y: number }>;
export type CanvasRect = Readonly<{ minX: number; minY: number; maxX: number; maxY: number }>;
export type CanvasSelectionMode = 'replace' | 'add' | 'toggle';

const CANVAS_MIN = 0;
const CANVAS_MAX = 100;

function clampCanvasCoordinate(value: number): number {
  return Math.min(CANVAS_MAX, Math.max(CANVAS_MIN, value));
}

function validCanvasPoint(point: CanvasPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/** Normaliza dos puntos de arrastre y limita sus coordenadas al canvas 0..100. */
export function normalizeCanvasRect(start: CanvasPoint, end: CanvasPoint): CanvasRect {
  if (!validCanvasPoint(start) || !validCanvasPoint(end)) {
    throw new Error('Los puntos del rectángulo deben tener coordenadas finitas.');
  }

  const x1 = clampCanvasCoordinate(start.x);
  const x2 = clampCanvasCoordinate(end.x);
  const y1 = clampCanvasCoordinate(start.y);
  const y2 = clampCanvasCoordinate(end.y);

  return {
    minX: Math.min(x1, x2),
    minY: Math.min(y1, y2),
    maxX: Math.max(x1, x2),
    maxY: Math.max(y1, y2),
  };
}

function validNodeId(node: DiagramNode): boolean {
  return typeof node.id === 'string' && node.id.trim().length > 0;
}

function selectedByRectangle(node: DiagramNode, rect: CanvasRect): boolean {
  return Number.isFinite(node.x)
    && Number.isFinite(node.y)
    && node.x >= rect.minX
    && node.x <= rect.maxX
    && node.y >= rect.minY
    && node.y <= rect.maxY;
}

function uniqueValidIds(ids: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || id.trim().length === 0 || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/**
 * Selecciona nodos dentro de un rectángulo espacial y combina el resultado con
 * la selección actual. El orden de salida es estable: primero la selección
 * existente conservada y después los nodos nuevos en el orden de `nodes`.
 */
export function selectNodesInRectangle(
  nodes: readonly DiagramNode[],
  start: CanvasPoint,
  end: CanvasPoint,
  existingSelection: readonly string[] = [],
  mode: CanvasSelectionMode = 'replace',
): string[] {
  const rect = normalizeCanvasRect(start, end);
  const existing = uniqueValidIds(existingSelection);
  const hitIds: string[] = [];
  const hitSet = new Set<string>();

  for (const node of nodes) {
    if (!validNodeId(node) || hitSet.has(node.id) || !selectedByRectangle(node, rect)) continue;
    hitSet.add(node.id);
    hitIds.push(node.id);
  }

  if (mode === 'replace') return hitIds;

  if (mode === 'add') {
    const result = [...existing];
    const resultSet = new Set(result);
    for (const id of hitIds) {
      if (!resultSet.has(id)) {
        resultSet.add(id);
        result.push(id);
      }
    }
    return result;
  }

  const toggled = new Set(hitIds);
  const result = existing.filter((id) => !toggled.has(id));
  const resultSet = new Set(result);
  for (const id of hitIds) {
    if (!existing.includes(id) && !resultSet.has(id)) result.push(id);
  }
  return result;
}

export const selectNodesInRect = selectNodesInRectangle;
