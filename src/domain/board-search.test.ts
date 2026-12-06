import assert from 'node:assert/strict';
import test from 'node:test';
import { filterBoardCards } from './board-search';

const cards = [
  { id: '1', title: 'Preparar reunión', detail: 'Revisar acuerdos del equipo' },
  { id: '2', title: 'Actualizar diseño', detail: 'Pantalla de inicio' },
  { id: '3', title: 'Enviar propuesta', detail: 'Reunión con cliente' },
];

test('filtra por título o detalle ignorando acentos y sin cambiar la lista original', () => {
  assert.deepEqual(filterBoardCards(cards, 'reunion'), [cards[0], cards[2]]);
  assert.deepEqual(filterBoardCards(cards, 'diseño inicio'), [cards[1]]);
  assert.deepEqual(filterBoardCards(cards, ''), cards);
});
