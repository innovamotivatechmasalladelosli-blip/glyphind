import assert from 'node:assert/strict';
import test from 'node:test';
import { filterBoardCards } from './board-search';

const cards = [
  { id: '1', title: 'Preparar reunión', detail: 'Revisar acuerdos del equipo', priority: 'high' as const, dueDate: '2026-01-14', assignee: 'Ana', labels: ['cliente', 'cierre'] },
  { id: '2', title: 'Actualizar diseño', detail: 'Pantalla de inicio', priority: 'low' as const, dueDate: '2026-01-15', assignee: 'Luis', labels: ['producto'] },
  { id: '3', title: 'Enviar propuesta', detail: 'Reunión con cliente', priority: 'medium' as const, dueDate: '2026-01-21', assignee: 'Ana', labels: ['cliente'] },
  { id: '4', title: 'Revisar contrato', detail: 'Pendiente de asignar' },
];
const today = new Date(2026, 0, 15, 12);

test('filtra por título o detalle ignorando acentos y sin cambiar la lista original', () => {
  assert.deepEqual(filterBoardCards(cards, 'reunion'), [cards[0], cards[2]]);
  assert.deepEqual(filterBoardCards(cards, 'diseño inicio'), [cards[1]]);
  assert.deepEqual(filterBoardCards(cards, ''), cards);
});

test('busca por responsable y etiquetas, ignorando acentos y mayúsculas', () => {
  assert.deepEqual(filterBoardCards(cards, 'ANA CLIENTE'), [cards[0], cards[2]]);
});

test('busca por el nombre del canvas o documento de origen', () => {
  const linked = { id: 'linked', title: 'Revisar idea', detail: '', sourceLabel: 'Canvas · Plan de lanzamiento · Revisar idea' };
  assert.deepEqual(filterBoardCards([linked], 'lanzamiento'), [linked]);
});

test('filtra por prioridad alta y por tareas sin prioridad', () => {
  assert.deepEqual(filterBoardCards(cards, '', { priority: 'high' }, today), [cards[0]]);
  assert.deepEqual(filterBoardCards(cards, '', { priority: 'none' }, today), [cards[3]]);
});

test('filtra fechas vencidas, de hoy y de los próximos siete días', () => {
  assert.deepEqual(filterBoardCards(cards, '', { dueDate: 'overdue' }, today), [cards[0]]);
  assert.deepEqual(filterBoardCards(cards, '', { dueDate: 'today' }, today), [cards[1]]);
  assert.deepEqual(filterBoardCards(cards, '', { dueDate: 'next-7-days' }, today), [cards[1], cards[2]]);
  assert.deepEqual(filterBoardCards(cards, '', { dueDate: 'none' }, today), [cards[3]]);
});

test('combina texto, prioridad y fecha en un solo filtro', () => {
  assert.deepEqual(filterBoardCards(cards, 'ana', { priority: 'medium', dueDate: 'next-7-days' }, today), [cards[2]]);
});

test('ignora fechas importadas inválidas al calcular vencimientos', () => {
  const invalid = { id: 'bad', title: 'Tarea importada', detail: '', dueDate: '2026-02-31' };
  assert.deepEqual(filterBoardCards([invalid], '', { dueDate: 'overdue' }, today), []);
  assert.deepEqual(filterBoardCards([invalid], '', { dueDate: 'none' }, today), [invalid]);
});
