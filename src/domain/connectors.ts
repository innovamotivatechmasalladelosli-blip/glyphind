import type { EdgeDirection, EdgePort, GlyphindEdge } from './model';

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
