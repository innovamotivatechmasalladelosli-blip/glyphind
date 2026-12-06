import type { BoardCard, Project } from './model';

export type BoardSourceType = 'canvas-node' | 'document-task';
export type TaskCandidate = {
  key: string;
  title: string;
  detail: string;
  sourceType: BoardSourceType;
  sourceProjectId: string;
  sourceRefId: string;
  sourceLabel: string;
};

export function taskCandidateSourceKey(sourceType: BoardSourceType, projectId: string, referenceId: string): string {
  return `${sourceType}:${projectId}:${referenceId}`;
}

export function boardCardSourceKey(card: Pick<BoardCard, 'sourceType' | 'sourceProjectId' | 'sourceRefId'>): string | null {
  if (!card.sourceType || !card.sourceProjectId || !card.sourceRefId) return null;
  return taskCandidateSourceKey(card.sourceType, card.sourceProjectId, card.sourceRefId);
}

export function collectTaskCandidates(project: Project): TaskCandidate[] {
  const candidates: TaskCandidate[] = [];

  if (!['board', 'timeline', 'document', 'presentation'].includes(project.type)) {
    for (const node of project.nodes) {
      const title = node.label.trim();
      if (!title) continue;
      const sourceType = 'canvas-node' as const;
      candidates.push({
        key: taskCandidateSourceKey(sourceType, project.id, node.id),
        title,
        detail: node.detail.trim() || node.content?.trim() || `Elemento de trabajo tomado de «${project.name}».`,
        sourceType,
        sourceProjectId: project.id,
        sourceRefId: node.id,
        sourceLabel: `Canvas · ${project.name} · ${title}`,
      });
    }
  }

  if (project.type === 'document' || project.data?.documentPages?.length || project.data?.document) {
    const pages = project.data?.documentPages?.length
      ? project.data.documentPages
      : [{ id: 'document-main', title: 'Documento', content: project.data?.document ?? '' }];
    for (const [pageIndex, page] of pages.entries()) {
      const taskPattern = /^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$/gm;
      for (const match of page.content.matchAll(taskPattern)) {
        if (match[1].toLowerCase() === 'x') continue;
        const title = match[2].trim();
        if (!title) continue;
        const lineNumber = page.content.slice(0, match.index ?? 0).split('\n').length;
        const pageTitle = page.title.trim() || `Página ${pageIndex + 1}`;
        const sourceType = 'document-task' as const;
        const sourceRefId = `${page.id}:line-${lineNumber}`;
        candidates.push({
          key: taskCandidateSourceKey(sourceType, project.id, sourceRefId),
          title,
          detail: `Pendiente extraído de «${pageTitle}» en «${project.name}».`,
          sourceType,
          sourceProjectId: project.id,
          sourceRefId,
          sourceLabel: `Documento · ${project.name} · ${pageTitle} · línea ${lineNumber}`,
        });
      }
    }
  }

  return candidates;
}

export function filterNewTaskCandidates(candidates: TaskCandidate[], cards: BoardCard[]): TaskCandidate[] {
  const existing = new Set(cards.map(boardCardSourceKey).filter((key): key is string => Boolean(key)));
  return candidates.filter((candidate) => !existing.has(candidate.key));
}
