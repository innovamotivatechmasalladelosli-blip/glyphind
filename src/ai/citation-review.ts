import type { ConversationCitation, CitationCheck } from '../domain/conversations';
import { embedLocalContext, type ContextEmbeddingProgress } from './context-embeddings';
const MATCH_THRESHOLD = 0.52;
function normalizeCitationMarker(text: string): string {
  return text.replace(/\[(\d+)\]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
}
function claimSegments(answer: string): { source: string; claim: string }[] {
  return answer.split(/(?<=[.!?])\s+|\n+|;\s+/u).map((source) => ({
    source: source.trim(),
    claim: normalizeCitationMarker(source).replace(/^[\s>*•\-–—\d.)]+/, '').trim(),
  })).filter(({ claim }) => /[\p{L}\p{N}]{3,}/u.test(claim));
}
function citationNumbers(answer: string): number[] {
  return [...answer.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])).filter((value) => Number.isInteger(value) && value > 0);
}
function cosine(left: number[], right: number[]): number {
  if (!left.length || left.length !== right.length) return Number.NEGATIVE_INFINITY;
  const dot = left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);
  const normLeft = Math.sqrt(left.reduce((sum, value) => sum + value * value, 0));
  const normRight = Math.sqrt(right.reduce((sum, value) => sum + value * value, 0));
  return normLeft && normRight ? dot / (normLeft * normRight) : Number.NEGATIVE_INFINITY;
}
/** Deterministic formatter for semantic comparison results; numbers are one-based citation IDs. */
export function buildCitationChecks(
  answer: string,
  citations: ConversationCitation[],
  similarities?: number[][],
  threshold = MATCH_THRESHOLD,
): CitationCheck[] {
  const segments = claimSegments(answer);
  const checks: CitationCheck[] = [];
  for (let claimIndex = 0; claimIndex < segments.length; claimIndex += 1) {
    const segment = segments[claimIndex];
    if (!segment) continue;
    const { claim } = segment;
    const referenced = citationNumbers(segment.source);
    if (referenced.length) {
      const valid = referenced.filter((number) => number <= citations.length);
      const matches = Boolean(similarities && valid.length === referenced.length && valid.length > 0 && valid.every((number) => (similarities[claimIndex]?.[number - 1] ?? Number.NEGATIVE_INFINITY) >= threshold));
      checks.push({ claim, citations: [...new Set(referenced)], status: matches ? 'matched' : similarities ? 'review' : 'unavailable' });
      continue;
    }
    if (!similarities?.[claimIndex]?.length || !citations.length) continue;
    const best = similarities[claimIndex] ?? [];
    const bestIndex = best.reduce((current, score, index) => score > (best[current] ?? Number.NEGATIVE_INFINITY) ? index : current, 0);
    if ((best[bestIndex] ?? Number.NEGATIVE_INFINITY) >= threshold) {
      checks.push({ claim, citations: [bestIndex + 1], status: 'missing' });
    }
  }
  return checks;
}
export async function reviewAnswerCitations(
  answer: string,
  citations: ConversationCitation[],
  onProgress?: (progress: ContextEmbeddingProgress) => void,
): Promise<CitationCheck[]> {
  if (!citations.length) return [];
  const segments = claimSegments(answer);
  if (!segments.length) return [];
  const passages = citations.map((citation) => `${citation.label}. ${citation.excerpt ?? ''}`.slice(0, 1800));
  const texts = [...segments.map(({ claim }) => `query: ${claim.slice(0, 1200)}`), ...passages.map((passage) => `passage: ${passage}`)];
  const vectors = await embedLocalContext(texts, onProgress);
  if (vectors.length !== texts.length) throw new Error('La revisión local recibió un resultado incompleto.');
  const claimVectors = vectors.slice(0, segments.length);
  const evidenceVectors = vectors.slice(segments.length);
  const similarities = claimVectors.map((claim) => evidenceVectors.map((passage) => cosine(claim ?? [], passage ?? [])));
  return buildCitationChecks(answer, citations, similarities);
}
/** Conservador: si embeddings no están disponibles, cualquier frase con cita queda marcada para revisión manual. */
export function citationChecksUnavailable(answer: string, citations: ConversationCitation[]): CitationCheck[] {
  return buildCitationChecks(answer, citations);
}
