import type { DiagramNode } from './model';

export type CanvasLayoutAxis = 'x' | 'y';
export type CanvasAlignmentStrategy = 'min' | 'max' | 'average';

const MIN_POSITION = 5;
const MAX_POSITION = 95;

function clampPosition(value: number): number {
  return Math.min(MAX_POSITION, Math.max(MIN_POSITION, value));
}

/** Redondea una coordenada al múltiplo más cercano sin alterar la escala del canvas. */
export function snapCanvasCoordinate(value: number, gridStep = 2.5): number {
  if (!Number.isFinite(value)) throw new Error('La coordenada debe ser un número finito.');
  if (!Number.isFinite(gridStep) || gridStep <= 0) throw new Error('El tamaño de la cuadrícula debe ser positivo.');
  return Number((Math.round(value / gridStep) * gridStep).toFixed(6));
}

function selectedIndexes(nodes: readonly DiagramNode[], selectedIds: readonly string[]): number[] {
  const ids = new Set(selectedIds);
  return nodes.reduce<number[]>((indexes, node, index) => {
    if (ids.has(node.id)) indexes.push(index);
    return indexes;
  }, []);
}

/**
 * Alinea los centros de los nodos seleccionados en un eje.
 * La referencia puede ser el mínimo, el máximo o el promedio de sus coordenadas.
 */
export function alignSelectedNodes(
  nodes: readonly DiagramNode[],
  selectedIds: readonly string[],
  axis: CanvasLayoutAxis,
  strategy: CanvasAlignmentStrategy = 'average',
): DiagramNode[] {
  const indexes = selectedIndexes(nodes, selectedIds);
  if (indexes.length === 0) return [...nodes];

  const target = indexes.reduce((sum, index) => sum + nodes[index][axis], 0);
  const coordinate = strategy === 'min'
    ? Math.min(...indexes.map((index) => nodes[index][axis]))
    : strategy === 'max'
      ? Math.max(...indexes.map((index) => nodes[index][axis]))
      : target / indexes.length;
  const aligned = clampPosition(coordinate);
  const selected = new Set(indexes);

  return nodes.map((node, index) => selected.has(index) ? { ...node, [axis]: aligned } : node);
}

/**
 * Distribuye al menos tres nodos seleccionados uniformemente en un eje.
 * Se ordenan por coordenada y, en empate, por su índice original.
 */
export function distributeSelectedNodes(
  nodes: readonly DiagramNode[],
  selectedIds: readonly string[],
  axis: CanvasLayoutAxis,
): DiagramNode[] {
  const indexes = selectedIndexes(nodes, selectedIds);
  if (indexes.length < 3) return [...nodes];

  const ordered = [...indexes].sort((left, right) => {
    const difference = nodes[left][axis] - nodes[right][axis];
    return difference === 0 ? left - right : difference;
  });
  const first = clampPosition(nodes[ordered[0]][axis]);
  const last = clampPosition(nodes[ordered[ordered.length - 1]][axis]);
  const positions = new Map(ordered.map((index, order) => [
    index,
    first + ((last - first) * order) / (ordered.length - 1),
  ]));

  return nodes.map((node, index) => {
    const position = positions.get(index);
    return position === undefined ? node : { ...node, [axis]: position };
  });
}

export const alignNodes = alignSelectedNodes;
export const distributeNodes = distributeSelectedNodes;
