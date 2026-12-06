import type { CitationCheck, ConversationCitation, ConversationScope } from '../domain/conversations';
import type { Project } from '../domain/model';

type ProjectIdentity = Pick<Project, 'id' | 'name'>;

export type ProjectAnswerGuardOutcome = 'allowed' | 'annotated' | 'abstained';
export type ProjectAnswerGuardResult = {
  outcome: ProjectAnswerGuardOutcome;
  answer: string;
  citations: ConversationCitation[];
  citationChecks: CitationCheck[];
};

export type ProjectAnswerGuardInput = {
  answer: string;
  question: string;
  scope: ConversationScope;
  projects: ProjectIdentity[];
  citations: ConversationCitation[];
  citationChecks: CitationCheck[];
};

const GENERAL_SCOPE_REPLY = 'No tengo acceso a datos privados de proyectos en el modo general. Cambia el alcance a «Todos los proyectos» o selecciona proyectos si quieres una respuesta basada en ellos.';
const SELECTED_SCOPE_REPLY = 'No tengo acceso a la información del proyecto mencionado dentro del alcance seleccionado. Amplía el alcance o selecciona el proyecto correspondiente y vuelve a preguntar.';
const NO_EVIDENCE_REPLY = 'No hay evidencia suficiente en las fuentes del alcance actual para responder esa pregunta; me abstengo para no inventar datos.';
const UNSUPPORTED_REPLY = 'No puedo confirmar esa respuesta con las fuentes incluidas en el alcance actual; me abstengo para no presentar datos sin respaldo.';
const PROJECT_REFERENCE_PATTERN = /\b(?:del?|en|sobre|segun|acerca de|mis|todos los|nuestro|nuestra)\s+(?:el\s+|la\s+|los\s+|las\s+|mis\s+|nuestros?\s+)?(?:proyectos?|workspace|fuente|minuta|documento|tablero|tarea|tarjeta|diapositiva|cronograma|nodo|pagina)\b/u;
const GENERIC_PROJECT_WORDS = new Set(['proyecto', 'proyectos', 'project', 'workspace', 'glyphind']);
const GENERIC_CLAIM_WORDS = new Set('a al algo ante bajo cada como con contra cual cuando de del desde donde dos e el ella ellas ellos en entre es esa esas ese esos esta estas este estos fue ha hay la las le les lo los mas me mi mis muy no nos o para por que se sin sobre su sus tambien te tiene todo un una uno unos y ya proyecto proyectos workspace fuente documento'.split(' '));

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX');
}

function projectNameMentioned(text: string, projectName: string): boolean {
  const normalizedText = normalize(text);
  const normalizedName = normalize(projectName).trim();
  if (!normalizedName) return false;
  if (normalizedText.includes(normalizedName)) return true;
  const nameTokens = (normalizedName.match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((token) => !GENERIC_PROJECT_WORDS.has(token));
  const textTokens = new Set(normalizedText.match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  return nameTokens.length > 0 && nameTokens.every((token) => textTokens.has(token));
}

function isProjectSpecificQuestion(question: string, projects: ProjectIdentity[]): boolean {
  return projects.some((project) => projectNameMentioned(question, project.name)) || PROJECT_REFERENCE_PATTERN.test(normalize(question));
}

/** Rechaza antes de recuperar o generar si la pregunta pide un proyecto fuera del alcance. */
export function projectQuestionScopeReply(
  question: string,
  projects: ProjectIdentity[],
  scope: ConversationScope,
): string | null {
  if (scope.mode === 'general' && isProjectSpecificQuestion(question, projects)) return GENERAL_SCOPE_REPLY;
  if (scope.mode === 'selected-projects') {
    const allowedIds = new Set(scope.projectIds);
    if (projects.some((project) => !allowedIds.has(project.id) && projectNameMentioned(question, project.name))) return SELECTED_SCOPE_REPLY;
  }
  return null;
}

/** En modo proyecto, cualquier respuesta con fuentes recuperadas debe pasar por la revisión local. */
export function projectQuestionRequiresEvidence(
  question: string,
  projects: ProjectIdentity[],
  scope: ConversationScope,
  hasRetrievedEvidence: boolean,
): boolean {
  return scope.mode !== 'general' && (hasRetrievedEvidence || isProjectSpecificQuestion(question, projects));
}

function noProjectIsOutOfScope(answer: string, projects: ProjectIdentity[], scope: ConversationScope): boolean {
  if (scope.mode === 'all-projects') return true;
  if (scope.mode === 'general') return false;
  const allowedIds = new Set(scope.projectIds);
  return !projects.some((project) => !allowedIds.has(project.id) && projectNameMentioned(answer, project.name));
}

function claimKey(value: string): string {
  return normalize(value.replace(/\[(\d+)\]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim().replace(/^[\s>*•\-–—\d.)]+/u, ''));
}

function splitClaims(answer: string): string[] {
  return answer.split(/(?<=[.!?])\s+|\n+|;\s+/u).map((part) => part.trim()).filter((part) => /[\p{L}\p{N}]{3,}/u.test(claimKey(part)));
}

function citationNumbers(claim: string): number[] {
  return [...claim.matchAll(/\[(\d+)\]/gu)].map((match) => Number(match[1])).filter((number) => Number.isInteger(number) && number > 0);
}

function extractNumbers(value: string): string[] {
  const withoutCitationMarkers = value.replace(/\[\d+\]/gu, ' ');
  return [...withoutCitationMarkers.matchAll(/\d+(?:[.,]\d+)*/gu)].map((match) => (match[0] ?? '').replace(/\D/gu, '')).filter(Boolean);
}

function numbersSupported(claim: string, evidence: string): boolean {
  const supported = new Set(extractNumbers(evidence));
  return extractNumbers(claim).every((number) => supported.has(number));
}

function hasLexicalSupport(claim: string, evidence: string, projects: ProjectIdentity[]): boolean {
  const projectTerms = new Set(projects.flatMap((project) => normalize(project.name).match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((term) => !GENERIC_PROJECT_WORDS.has(term)));
  const claimTerms = new Set((normalize(claim).match(/[\p{L}]{4,}/gu) ?? []).filter((term) => !GENERIC_CLAIM_WORDS.has(term) && !projectTerms.has(term)));
  const evidenceTerms = new Set((normalize(evidence).match(/[\p{L}]{4,}/gu) ?? []).filter((term) => !GENERIC_CLAIM_WORDS.has(term) && !projectTerms.has(term)));
  const overlap = [...claimTerms].filter((term) => evidenceTerms.has(term)).length;
  const minimumOverlap = claimTerms.size > 1 ? 2 : 1;
  return claimTerms.size > 0 && overlap >= minimumOverlap;
}

function citationIsAllowed(citation: ConversationCitation, scope: ConversationScope): boolean {
  if (scope.mode === 'all-projects') return true;
  return scope.mode === 'selected-projects' && scope.projectIds.includes(citation.projectId);
}

function withCitationMarkers(claim: string, numbers: number[]): string {
  if (citationNumbers(claim).length) return claim;
  const marker = numbers.map((number) => `[${number}]`).join(' ');
  const punctuation = claim.match(/([.!?]+["'»”’)]*)$/u)?.[1];
  if (!punctuation) return `${claim.trimEnd()} ${marker}`;
  const body = claim.slice(0, -punctuation.length).trimEnd();
  return `${body} ${marker}${punctuation}`;
}

function abstain(answer: string): ProjectAnswerGuardResult {
  return { outcome: 'abstained', answer, citations: [], citationChecks: [] };
}

/**
 * Conserva sólo respuestas de proyecto cuyas frases tienen una fuente permitida y
 * una revisión local positiva, solapamiento léxico sustantivo y cifras compatibles.
 * Si la frase es afín a evidencia pero no trae cita, añade la referencia sugerida;
 * si no puede respaldarla, reemplaza el texto.
 */
export function guardProjectAnswer(input: ProjectAnswerGuardInput): ProjectAnswerGuardResult {
  const scopeReply = projectQuestionScopeReply(input.question, input.projects, input.scope);
  if (scopeReply) return abstain(scopeReply);

  if (input.scope.mode === 'general') {
    if (input.projects.some((project) => projectNameMentioned(input.answer, project.name))) return abstain(GENERAL_SCOPE_REPLY);
    return { outcome: 'allowed', answer: input.answer, citations: [], citationChecks: [] };
  }

  if (!noProjectIsOutOfScope(input.answer, input.projects, input.scope)) return abstain(SELECTED_SCOPE_REPLY);
  const requiresEvidence = projectQuestionRequiresEvidence(input.question, input.projects, input.scope, input.citations.length > 0);
  if (!requiresEvidence) return { outcome: 'allowed', answer: input.answer, citations: input.citations, citationChecks: input.citationChecks };
  if (!input.citations.length) return abstain(NO_EVIDENCE_REPLY);

  const annotatedClaims = new Map<string, number[]>();
  const safeClaims: string[] = [];
  let annotated = false;
  for (const originalClaim of splitClaims(input.answer)) {
    const key = claimKey(originalClaim);
    const check = input.citationChecks.find((item) => claimKey(item.claim) === key);
    let selectedNumbers = citationNumbers(originalClaim);
    let safeClaim = originalClaim;
    let effectiveStatus = check?.status;

    if (!selectedNumbers.length) {
      if (check?.status !== 'missing' || !check.citations.length) return abstain(UNSUPPORTED_REPLY);
      selectedNumbers = check.citations;
      safeClaim = withCitationMarkers(originalClaim, selectedNumbers);
      effectiveStatus = 'matched';
      annotatedClaims.set(key, selectedNumbers);
      annotated = true;
    }

    if (!selectedNumbers.length || selectedNumbers.some((number) => number > input.citations.length)) return abstain(UNSUPPORTED_REPLY);
    const citedSources = selectedNumbers.map((number) => input.citations[number - 1]).filter((citation): citation is ConversationCitation => Boolean(citation));
    if (citedSources.length !== selectedNumbers.length || citedSources.some((citation) => !citationIsAllowed(citation, input.scope))) return abstain(UNSUPPORTED_REPLY);
    if (effectiveStatus !== 'matched' && effectiveStatus !== 'unavailable') return abstain(UNSUPPORTED_REPLY);

    const citedEvidence = citedSources.map((citation) => `${citation.label}. ${citation.excerpt ?? ''}`).join('\n');
    if (!numbersSupported(safeClaim, citedEvidence)) return abstain(UNSUPPORTED_REPLY);
    if (!hasLexicalSupport(safeClaim, citedEvidence, input.projects)) return abstain(UNSUPPORTED_REPLY);
    safeClaims.push(safeClaim);
  }

  const citationChecks = input.citationChecks.map((check) => {
    const addedReferences = annotatedClaims.get(claimKey(check.claim));
    return addedReferences ? { ...check, citations: addedReferences, status: 'matched' as const } : check;
  });
  return {
    outcome: annotated ? 'annotated' : 'allowed',
    answer: safeClaims.join(' '),
    citations: input.citations,
    citationChecks,
  };
}


/** Historial de un alcance más amplio no se pasa al modelo tras reducir la selección. */
export function priorMessageWithinScope(
  messageScope: ConversationScope | undefined,
  currentScope: ConversationScope,
): boolean {
  if (!messageScope) return currentScope.mode === 'all-projects';
  if (currentScope.mode === 'all-projects') return messageScope.mode !== 'general';
  if (messageScope.mode === 'general') return currentScope.mode === 'general';
  if (currentScope.mode === 'general' || messageScope.mode === 'all-projects') return false;
  const allowedIds = new Set(currentScope.projectIds);
  return messageScope.projectIds.every((projectId) => allowedIds.has(projectId));
}
