import test from 'node:test';
import assert from 'node:assert/strict';
import type { Project } from './model';
import { readFavoriteProjectIds, selectLibraryProjects, toggleFavoriteProject, writeFavoriteProjectIds } from './project-library';

function makeProject(id: string, name: string, updated: number, type = 'flow', content = ''): Project {
  return {
    schemaVersion: 1, id, name, type, updated, nodes: [{ id: `${id}-node`, label: content || name, detail: '', x: 50, y: 50, tone: 'blue' }],
    edges: [], groups: [], pages: [{ id: 'page-main', title: 'Principal', nodeIds: [`${id}-node`], edgeIds: [] }], sources: [],
    ...(type === 'document' ? { data: { document: content } } : {}),
  };
}

test('la búsqueda encuentra contenido en distintos editores e ignora acentos', () => {
  const projects = [
    makeProject('map', 'Mapa', 1, 'flow', 'Energía solar'),
    makeProject('doc', 'Notas', 2, 'document', 'Costos de iluminación'),
  ];
  assert.deepEqual(selectLibraryProjects(projects, { query: 'ENERGIA solar' }).map((project) => project.id), ['map']);
  assert.deepEqual(selectLibraryProjects(projects, { query: 'iluminacion' }).map((project) => project.id), ['doc']);
});

test('combina filtros de tipo y favoritos y ordena por fecha o nombre', () => {
  const projects = [makeProject('older', 'Beta', 10), makeProject('newer', 'alfa', 30), makeProject('other', 'Gamma', 20, 'document')];
  const favorites = ['older', 'newer'];
  assert.deepEqual(selectLibraryProjects(projects, { favoritesOnly: true, favoriteIds: favorites, sort: 'name' }).map((project) => project.id), ['newer', 'older']);
  assert.deepEqual(selectLibraryProjects(projects, { type: 'flow', sort: 'recent' }).map((project) => project.id), ['newer', 'older']);
  assert.deepEqual(selectLibraryProjects(projects, { sort: 'oldest' }).map((project) => project.id), ['older', 'other', 'newer']);
});

test('gestiona favoritos como metadatos locales aislados del proyecto', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  let ids = toggleFavoriteProject([], 'p1');
  ids = toggleFavoriteProject(ids, 'p2');
  assert.equal(writeFavoriteProjectIds(ids, storage), true);
  assert.deepEqual(readFavoriteProjectIds(storage), ['p1', 'p2']);
  assert.deepEqual(toggleFavoriteProject(ids, 'p1'), ['p2']);
});

test('recupera de datos corruptos o almacenamiento no disponible', () => {
  assert.deepEqual(readFavoriteProjectIds({ getItem: () => '{' }), []);
  assert.equal(writeFavoriteProjectIds(['p1'], { getItem: () => null, setItem: () => { throw new Error('quota'); } }), false);
});
