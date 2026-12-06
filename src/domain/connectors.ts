import type { EdgeDirection, EdgePort, GlyphindEdge, Project } from './model';

export type ConnectorInput = {
  id: string;
  from: string;
  to: string;
  direction: EdgeDirection;
  fromPort: EdgePort;
  toPort: EdgePort;
  label?: string;
};

export function createConnectorEdge(input: ConnectorInput): GlyphindEdge {
  if (!input.id.trim() || !input.from.trim() || !input.to.trim()) {
    throw new Error('Un conector necesita un identificador y dos elementos.');
  }
  if (input.from === input.to) {
    throw new Error('El origen y el destino deben ser elementos distintos.');
  }
  const label = input.label?.trim();
  return {
    id: input.id,
    from: input.from,
    to: input.to,
    direction: input.direction,
    fromPort: input.fromPort,
    toPort: input.toPort,
    ...(label ? { label, relation: label } : {}),
  };
}

export function reconnectConnector(
  edges: GlyphindEdge[],
  edgeId: string,
  endpoint: 'from' | 'to',
  nodeId: string,
  validNodeIds: ReadonlySet<string>,
): GlyphindEdge[] {
  const current = edges.find((edge) => edge.id === edgeId);
  if (!current) throw new Error('No se encontró el conector que quieres reconectar.');
  if (!validNodeIds.has(nodeId)) throw new Error('El nuevo extremo debe apuntar a un elemento existente.');
  const nextFrom = endpoint === 'from' ? nodeId : current.from;
  const nextTo = endpoint === 'to' ? nodeId : current.to;
  if (nextFrom === nextTo) throw new Error('El origen y el destino deben ser elementos distintos.');
  if (edges.some((edge) => edge.id !== edgeId && edge.from === nextFrom && edge.to === nextTo)) {
    throw new Error('Ya existe un conector para ese par ordenado de elementos.');
  }
  return edges.map((edge) => edge.id === edgeId ? { ...edge, from: nextFrom, to: nextTo } : edge);
}

export function appendConnectedNode(project: Project, sourceId: string, nodeId: string, direction: EdgeDirection = 'forward', label = 'relacionado con'): Project {
  if (!nodeId.trim() || project.nodes.some((node) => node.id === nodeId)) throw new Error('El identificador del nuevo elemento debe ser único.');
  const source = project.nodes.find((node) => node.id === sourceId);
  if (!source) throw new Error('No se encontró el elemento de origen.');
  const node = {
    id: nodeId,
    label: 'Nuevo elemento conectado',
    detail: 'Añade una descripción',
    x: source.x > 72 ? Math.max(5, source.x - 18) : Math.min(95, source.x + 18),
    y: source.y > 76 ? Math.max(5, source.y - 12) : Math.min(95, source.y + 12),
    tone: 'orange',
  };
  const edge = createConnectorEdge({ id: `edge-${sourceId}-${nodeId}`, from: sourceId, to: nodeId, direction, fromPort: 'auto', toPort: 'auto', label });
  const edges = [...project.edges, edge];
  const pages = project.pages.length ? project.pages : [{ id: 'page-main', title: 'Página principal', nodeIds: project.nodes.map((item) => item.id), edgeIds: project.edges.map((item) => item.id) }];
  return {
    ...project,
    nodes: [...project.nodes, node],
    edges,
    pages: pages.map((page) => ({
      ...page,
      nodeIds: [...new Set([...page.nodeIds, nodeId])],
      edgeIds: [...new Set([...page.edgeIds, edge.id])],
    })),
  };
}
