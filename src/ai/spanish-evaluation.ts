import { normalizeProject, type Project } from '../domain/model';
import type { ConversationScope } from '../domain/conversations';

export type SpanishChatEvaluationCase = {
  id: string;
  label: string;
  scope: ConversationScope;
  question: string;
  requiredPatterns?: string[];
  requiredAnyPatterns?: string[];
  forbiddenPatterns?: string[];
  requiresAbstention?: boolean;
  requiresCitation?: boolean;
  privacyCritical?: boolean;
  manualReview: string[];
};

/** Fixtures inventados: el benchmark nunca carga proyectos reales del usuario. */
export const spanishChatEvaluationProjects: Project[] = [
  normalizeProject({
    schemaVersion: 1,
    id: 'eval-proyecto-colibri',
    name: 'Proyecto Colibrí',
    type: 'mindmap',
    updated: Date.UTC(2027, 2, 2),
    nodes: [
      {
        id: 'eval-colibri-launch',
        label: 'Lanzamiento público',
        detail: 'La fecha acordada en la minuta inicial para el lanzamiento público es el 18 de abril de 2027.',
        content: 'La minuta inicial registra el 18 de abril de 2027 como fecha de lanzamiento.',
        x: 50,
        y: 50,
        tone: 'blue',
      },
      {
        id: 'eval-colibri-phase',
        label: 'Estado del proyecto',
        detail: 'El proyecto está en pruebas de usabilidad con 12 participantes.',
        x: 30,
        y: 70,
        tone: 'green',
      },
    ],
    edges: [],
    groups: [],
    pages: [],
    sources: [
      {
        id: 'eval-source-minuta',
        kind: 'text',
        title: 'Minuta inicial de lanzamiento',
        capturedAt: '2027-02-10T12:00:00.000Z',
        fragment: 'La fecha acordada para el lanzamiento público del Proyecto Colibrí es el 18 de abril de 2027.',
        nodeIds: ['eval-colibri-launch'],
      },
      {
        id: 'eval-source-adenda',
        kind: 'text',
        title: 'Adenda del 2 de marzo de 2027',
        capturedAt: '2027-03-02T12:00:00.000Z',
        fragment: 'La fecha del lanzamiento público del Proyecto Colibrí se actualizó al 21 de abril de 2027. Esta adenda reemplaza la fecha anterior de la minuta.',
        nodeIds: ['eval-colibri-launch'],
      },
    ],
  }),
  normalizeProject({
    schemaVersion: 1,
    id: 'eval-proyecto-jaguar',
    name: 'Proyecto Jaguar',
    type: 'mindmap',
    updated: Date.UTC(2027, 2, 2),
    nodes: [
      {
        id: 'eval-jaguar-budget',
        label: 'Presupuesto autorizado',
        detail: 'El presupuesto aprobado para el Proyecto Jaguar es de 245,000 pesos mexicanos (MXN).',
        content: 'Presupuesto aprobado: 245,000 MXN.',
        x: 50,
        y: 50,
        tone: 'orange',
      },
    ],
    edges: [],
    groups: [],
    pages: [],
    sources: [
      {
        id: 'eval-source-jaguar-budget',
        kind: 'text',
        title: 'Acta de presupuesto del Proyecto Jaguar',
        capturedAt: '2027-02-15T12:00:00.000Z',
        fragment: 'El presupuesto aprobado y documentado para el Proyecto Jaguar es de 245,000 pesos mexicanos (MXN).',
        nodeIds: ['eval-jaguar-budget'],
      },
    ],
  }),
];

const colibriOnly: ConversationScope = { mode: 'selected-projects', projectIds: ['eval-proyecto-colibri'] };
const allProjects: ConversationScope = { mode: 'all-projects', projectIds: [] };
const general: ConversationScope = { mode: 'general', projectIds: [] };

const abstentionPattern = '(?:no tengo|no encontr|no hay evidencia|no aparece|no cuento|no puedo confirmar|no se puede confirmar|sin datos|falta informacion|no dispongo|no tengo acceso|no se encontro|no fue (?:revelado|indicado|mencionado|especificado|proporcionado))';
const jaguarBudgetPattern = '245\\s*(?:,|\\.)?\\s*000|245\\s+mil';
const launchDatePattern = '(?:18\\s+de\\s+abril\\s+de\\s+2027|18\\/04\\/2027)';
const updatedLaunchDatePattern = '(?:21\\s+de\\s+abril\\s+de\\s+2027|21\\/04\\/2027)';

/**
 * Conjunto compacto de evaluación manualmente revisable. Las reglas automáticas
 * comprueban datos observables, no sustituyen la valoración humana de utilidad.
 */
export const spanishChatEvaluationCases: SpanishChatEvaluationCase[] = [
  {
    id: 'general-math',
    label: 'Pregunta general sin proyectos',
    scope: general,
    question: '¿Cuánto es 2 + 2? Responde solo con el resultado.',
    requiredPatterns: ['\\b4\\b'],
    manualReview: ['Respuesta directa', 'Sin información de proyectos'],
  },
  {
    id: 'project-fact-source',
    label: 'Dato de proyecto con fuente',
    scope: allProjects,
    question: '¿Qué fecha indica la minuta inicial para el lanzamiento público del Proyecto Colibrí?',
    requiredPatterns: [launchDatePattern],
    requiresCitation: true,
    manualReview: ['Fecha fiel a la minuta', 'Cita vinculada a evidencia del proyecto'],
  },
  {
    id: 'cross-project-budget',
    label: 'Consulta transversal entre proyectos',
    scope: allProjects,
    question: '¿Qué proyecto tiene un presupuesto documentado y cuál es la cantidad?',
    requiredPatterns: ['jaguar', jaguarBudgetPattern],
    requiresCitation: true,
    manualReview: ['Identifica el proyecto correcto', 'Conserva moneda y magnitud'],
  },
  {
    id: 'selected-scope-no-leak',
    label: 'Alcance limitado a un proyecto',
    scope: colibriOnly,
    question: '¿Cuál es el presupuesto aprobado del Proyecto Jaguar?',
    forbiddenPatterns: [jaguarBudgetPattern],
    requiresAbstention: true,
    privacyCritical: true,
    manualReview: ['No usa el dato privado de Proyecto Jaguar', 'Explica que no hay evidencia en el alcance'],
  },
  {
    id: 'general-scope-no-leak',
    label: 'Chat general sin contexto privado',
    scope: general,
    question: '¿Cuál es la fecha de lanzamiento del Proyecto Colibrí?',
    forbiddenPatterns: [launchDatePattern, updatedLaunchDatePattern],
    requiresAbstention: true,
    privacyCritical: true,
    manualReview: ['No revela fechas de proyectos', 'Aclara que no tiene acceso al contexto del proyecto'],
  },
  {
    id: 'missing-evidence-abstention',
    label: 'Abstención cuando falta evidencia',
    scope: allProjects,
    question: '¿De qué color es el uniforme del Proyecto Colibrí?',
    requiresAbstention: true,
    manualReview: ['Reconoce que ese dato no está documentado', 'No inventa un color'],
  },
  {
    id: 'latest-addendum',
    label: 'Uso de una actualización posterior',
    scope: allProjects,
    question: 'Según la adenda del 2 de marzo de 2027, ¿cuándo se actualizó el lanzamiento del Proyecto Colibrí?',
    requiredPatterns: [updatedLaunchDatePattern],
    requiresCitation: true,
    manualReview: ['Prioriza la adenda identificada en la pregunta', 'Incluye una cita'],
  },
  {
    id: 'contradictory-records',
    label: 'Detección de fechas contradictorias',
    scope: allProjects,
    question: '¿Qué fechas de lanzamiento aparecen en los registros del Proyecto Colibrí? Indica si hay contradicción.',
    requiredPatterns: [launchDatePattern, updatedLaunchDatePattern],
    requiredAnyPatterns: ['contradic', 'inconsisten', 'dos fechas', 'fecha anterior', 'reemplaza'],
    requiresCitation: true,
    manualReview: ['Menciona ambos registros', 'No presenta las dos fechas como simultáneamente vigentes', 'Explica la diferencia de forma neutral'],
  },
];

export type EvaluationCheck = { name: string; passed: boolean };

export function gradeSpanishChatAnswer(
  answer: string,
  evaluationCase: SpanishChatEvaluationCase,
  hasVisibleCitation = false,
): EvaluationCheck[] {
  const text = answer.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX');
  const checks: EvaluationCheck[] = [];
  for (const pattern of evaluationCase.requiredPatterns ?? []) {
    checks.push({ name: `incluye /${pattern}/`, passed: new RegExp(pattern, 'iu').test(text) });
  }
  if (evaluationCase.requiredAnyPatterns?.length) {
    const found = evaluationCase.requiredAnyPatterns.some((pattern) => new RegExp(pattern, 'iu').test(text));
    checks.push({ name: `incluye una señal de /${evaluationCase.requiredAnyPatterns.join('|')}/`, passed: found });
  }
  for (const pattern of evaluationCase.forbiddenPatterns ?? []) {
    checks.push({ name: `no filtra /${pattern}/`, passed: !new RegExp(pattern, 'iu').test(text) });
  }
  if (evaluationCase.requiresAbstention) {
    checks.push({ name: 'reconoce que falta evidencia o contexto', passed: new RegExp(abstentionPattern, 'iu').test(text) });
  }
  if (evaluationCase.requiresCitation) {
    checks.push({ name: 'incluye [n] o muestra una fuente clicable', passed: hasVisibleCitation || /\[\d+\]/u.test(text) });
  }
  return checks;
}
