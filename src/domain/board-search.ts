import type { BoardCard } from './model';

export function normalizeBoardSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX').trim();
}

export function filterBoardCards(cards: BoardCard[], query: string): BoardCard[] {
  const terms = normalizeBoardSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return cards;
  return cards.filter((card) => {
    const searchable = normalizeBoardSearch(`${card.title} ${card.detail}`);
    return terms.every((term) => searchable.includes(term));
  });
}
