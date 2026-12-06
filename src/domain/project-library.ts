import type { Project } from './model';
import { extractWorkspaceText } from './workspace-tools';

export type ProjectSort = 'recent' | 'oldest' | 'name';
export type ProjectLibraryOptions = {
  query?: string;
  type?: string;
  favoritesOnly?: boolean;
  favoriteIds?: readonly string[];
  sort?: ProjectSort;
};

type FavoriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readFavoriteProjectIds(storage: Pick<Storage, 'getItem'>, key = 'glyphind-favorites-v1'): string[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))];
  } catch {
    return [];
  }
}

export function writeFavoriteProjectIds(ids: readonly string[], storage: FavoriteStorage, key = 'glyphind-favorites-v1'): boolean {
  try {
    storage.setItem(key, JSON.stringify([...new Set(ids.filter((id) => id.trim().length > 0))]));
    return true;
  } catch {
    return false;
  }
}

export function toggleFavoriteProject(ids: readonly string[], projectId: string): string[] {
  return ids.includes(projectId) ? ids.filter((id) => id !== projectId) : [...ids, projectId];
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

export function selectLibraryProjects(projects: readonly Project[], options: ProjectLibraryOptions = {}): Project[] {
  const query = normalizeSearchText((options.query ?? '').trim());
  const terms = query.split(/\s+/).filter(Boolean);
  const favorites = new Set(options.favoriteIds ?? []);
  const selected = projects.filter((project) => {
    if (options.type && options.type !== 'all' && project.type !== options.type) return false;
    if (options.favoritesOnly && !favorites.has(project.id)) return false;
    if (!terms.length) return true;
    const searchable = normalizeSearchText(extractWorkspaceText(project));
    return terms.every((term) => searchable.includes(term));
  });

  const compareName = (a: Project, b: Project) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  if (options.sort === 'name') return selected.sort(compareName);
  if (options.sort === 'oldest') return selected.sort((a, b) => a.updated - b.updated || compareName(a, b));
  return selected.sort((a, b) => b.updated - a.updated || compareName(a, b));
}
