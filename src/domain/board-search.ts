import type { BoardCard, BoardPriority } from './model';

export type BoardDueDateFilter = 'all' | 'overdue' | 'today' | 'next-7-days' | 'none';
export type BoardCardFilters = {
  priority?: BoardPriority | 'all' | 'none';
  dueDate?: BoardDueDateFilter;
};

export function normalizeBoardSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX').trim();
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function validDateKey(value: string | undefined): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) || localDateKey(date) !== value ? '' : value;
}

export function isValidBoardDate(value: string | undefined): value is string {
  return Boolean(validDateKey(value));
}

export function filterBoardCards(
  cards: BoardCard[],
  query: string,
  filters: BoardCardFilters = {},
  now = new Date(),
): BoardCard[] {
  const terms = normalizeBoardSearch(query).split(/\s+/).filter(Boolean);
  const today = localDateKey(now);
  const weekEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
  const weekEndKey = localDateKey(weekEnd);
  return cards.filter((card) => {
    const searchable = normalizeBoardSearch([
      card.title,
      card.detail,
      card.assignee,
      card.sourceLabel,
      ...(card.labels ?? []),
      card.priority === 'high' ? 'alta prioridad urgente' : card.priority === 'medium' ? 'prioridad media normal' : card.priority === 'low' ? 'prioridad baja' : '',
      card.dueDate,
    ].filter(Boolean).join(' '));
    if (!terms.every((term) => searchable.includes(term))) return false;
    if (filters.priority && filters.priority !== 'all' && filters.priority !== card.priority && !(filters.priority === 'none' && !card.priority)) return false;
    const dueDate = validDateKey(card.dueDate);
    switch (filters.dueDate ?? 'all') {
      case 'overdue': if (!dueDate || dueDate >= today) return false; break;
      case 'today': if (dueDate !== today) return false; break;
      case 'next-7-days': if (!dueDate || dueDate < today || dueDate >= weekEndKey) return false; break;
      case 'none': if (dueDate) return false; break;
      default: break;
    }
    return true;
  });
}
