import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createLobby, publicState, score, updateRoster } from '../assets/game.mjs';

const roles = [
  ['host', 'violet', 'giver'], ['v', 'violet', 'guesser'],
  ['a-giver', 'amber', 'giver'], ['a', 'amber', 'guesser'],
];

function match(seats = roles) {
  const state = createLobby('match');
  const ids = [...seats.map(([id]) => id), 'watcher'];
  updateRoster(state, new Set(ids));
  function act(id, type, fields = {}) {
    const { matchId, revision, turn } = state;
    return applyAction(state, id, 'host', { matchId, revision, turn, type, ...fields }, { random: () => 0 });
  }
  for (const [id, team, role] of seats) assert.equal(act(id, 'seat', { team, role }), null);
  assert.equal(act('host', 'start'), null);
  return { state, act, ids };
}

test('public state hides the key, including the unrevealed cards after a guess', () => {
  const { state, act } = match();
  assert.equal(new Set(state.cards.map(card => card.word)).size, 16);
  assert.deepEqual(Object.fromEntries(['violet', 'amber', 'blank', 'relay'].map(type => [
    type, state.cards.filter(card => card.type === type).length,
  ])), { violet: 5, amber: 5, blank: 4, relay: 2 });
  assert.ok(publicState(state).cards.every(card => card.type === null));
  assert.equal(act('host', 'clue', { word: 'woodland', count: 1 }), null);
  const relay = state.cards.findIndex(card => card.type === 'relay');
  assert.equal(act('v', 'guess', { index: relay }), null);
  assert.equal(state.guesses, 1);
  assert.equal(state.active, 'violet');
  assert.deepEqual(publicState(state).cards.filter(card => card.type).map(card => card.type), ['relay']);
});

test('wrong roles, stale guesses, and missing seats cannot change the board', () => {
  const { state, act, ids } = match();
  const index = state.cards.findIndex(card => card.type === 'violet');
  assert.match(act('host', 'clue', { word: state.cards[0].word, count: 2 }), /not on the board/);
  assert.match(act('a-giver', 'clue', { word: 'woodland', count: 2 }), /active clue giver/);
  assert.equal(act('host', 'clue', { word: 'woodland', count: 2 }), null);
  assert.match(act('watcher', 'guess', { index }), /guessing turn/);
  assert.match(act('host', 'guess', { index }), /guessing turn/);
  const revision = state.revision;
  updateRoster(state, new Set(ids.filter(id => id !== 'host' && id !== 'a-giver')));
  assert.match(act('v', 'guess', { index }), /paused/);
  assert.equal(state.cards[index].revealed, false);
  updateRoster(state, new Set(ids));
  assert.match(act('v', 'guess', { index, revision }), /board changed/);
  assert.equal(act('v', 'guess', { index }), null);
  assert.equal(state.guesses, 1);
  assert.equal(act('v', 'pass'), null);
  assert.equal(state.active, 'amber');
  assert.equal(state.clue, null);
});

test('a clue remains valid through roster updates but cannot apply to a later turn', () => {
  const { state, act, ids } = match([roles[0], roles[3]]);
  const { revision, turn } = state;
  updateRoster(state, new Set([...ids, 'new-spectator']));
  assert.match(act('host', 'clue', { word: 'two words', count: 2, revision }), /one word/);
  assert.equal(act('host', 'clue', { word: ' Woodland ', count: 2, revision }), null);
  assert.deepEqual(publicState(state).clue, { word: 'woodland', count: 2 });
  assert.equal(publicState(state).guesses, 2);
  assert.equal(act('a', 'pass'), null);
  assert.match(act('host', 'clue', { word: 'sunshine', count: 2, turn }), /board changed/);
  assert.equal(publicState(state).clue, null);
});

test('an opponent can reveal the last card for the winning team', () => {
  const { state, act } = match();
  const amber = state.cards.flatMap((card, index) => card.type === 'amber' ? [index] : []);
  assert.equal(act('host', 'clue', { word: 'woodland', count: 1 }), null);
  assert.equal(act('v', 'guess', { index: amber[0] }), null);
  assert.equal(state.active, 'amber');
  assert.equal(act('a-giver', 'clue', { word: 'sunshine', count: 3 }), null);
  amber.slice(1, 4).forEach(index => assert.equal(act('a', 'guess', { index }), null));
  assert.equal(state.active, 'violet');
  assert.equal(act('host', 'clue', { word: 'warmth', count: 1 }), null);
  assert.equal(act('v', 'guess', { index: amber[4] }), null);
  assert.equal(state.winner, 'amber');
  assert.equal(state.phase, 'finished');
  assert.ok(publicState(state).cards.every(card => card.type));
});

test('two players can start on opposite teams and fill both roles on either turn', () => {
  const { state, act } = match([roles[0], roles[3]]);
  const violet = state.cards.findIndex(card => card.type === 'violet');
  const amber = state.cards.findIndex(card => card.type === 'amber');
  assert.equal(act('host', 'clue', { word: 'woodland', count: 1 }), null);
  assert.equal(act('a', 'guess', { index: violet }), null);
  assert.equal(state.active, 'amber');
  assert.equal(act('host', 'clue', { word: 'sunshine', count: 1 }), null);
  assert.equal(act('a', 'guess', { index: amber }), null);
  assert.equal(score(state.cards, 'violet'), 1);
  assert.equal(score(state.cards, 'amber'), 1);
});

test('role swaps work within a team and across teams without exposing the old key', () => {
  const { state, act } = match(roles.slice(0, 2));
  const index = state.cards.findIndex(card => card.type === 'violet');
  assert.equal(act('host', 'clue', { word: 'woodland', count: 2 }), null);
  assert.equal(act('v', 'guess', { index }), null);
  const { keyVersion, matchId, revision, turn } = state;
  const originalCards = state.cards.map(card => ({ ...card }));

  assert.equal(act('host', 'swap', { partner: 'v' }), null);
  assert.equal(state.keyVersion, keyVersion + 1);
  assert.equal(state.turn, turn + 1);
  assert.equal(state.matchId, matchId);
  assert.equal(state.clue, null);
  assert.equal(state.guesses, 0);
  assert.equal(state.active, 'violet');
  assert.deepEqual(state.cards[index], originalCards[index]);
  assert.notDeepEqual(state.cards.map(card => card.type), originalCards.map(card => card.type));
  assert.deepEqual(state.cards.map(card => card.type).sort(), originalCards.map(card => card.type).sort());
  assert.equal(state.players.get('host').role, 'guesser');
  assert.equal(state.players.get('v').role, 'giver');
  assert.match(act('v', 'swap', { partner: 'host', revision }), /seats changed/);
  assert.ok(publicState(state).cards.every(card => card.revealed === Boolean(card.type)));

  assert.equal(act('host', 'seat', { team: 'amber', role: 'guesser' }), null);
  assert.equal(state.keyVersion, keyVersion + 1);
  assert.equal(act('v', 'swap', { partner: 'host' }), null);
  assert.equal(state.players.get('host').team, 'amber');
  assert.equal(state.players.get('host').role, 'giver');
  assert.equal(state.players.get('v').team, 'violet');
  assert.equal(state.players.get('v').role, 'guesser');
  assert.equal(act('host', 'clue', { word: 'sunshine', count: 1 }), null);
  assert.equal(act('v', 'pass'), null);
});

test('a late joiner can claim an offline clue giver seat without inheriting an exposed key', () => {
  const { state, act, ids } = match();
  const startedVersion = state.keyVersion;
  assert.match(act('watcher', 'seat', { team: 'amber', role: 'giver' }), /already has/);
  updateRoster(state, new Set(ids.filter(id => id !== 'a-giver')));
  assert.equal(act('watcher', 'seat', { team: 'amber', role: 'giver' }), null);
  assert.equal(state.keyVersion, startedVersion + 1);
  updateRoster(state, new Set(ids));
  assert.equal(state.players.get('a-giver').role, 'spectator');
  assert.equal(state.players.get('watcher').role, 'giver');
});
