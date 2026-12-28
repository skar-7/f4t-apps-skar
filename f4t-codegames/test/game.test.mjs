import assert from 'node:assert/strict';
import test from 'node:test';
import { applyAction, createLobby, publicState, score, updateRoster } from '../assets/game.mjs';

const roles = [
  ['host', 'blue', 'giver'], ['blue-guesser', 'blue', 'guesser'],
  ['red-giver', 'red', 'giver'], ['red-guesser', 'red', 'guesser'],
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
  assert.deepEqual(Object.fromEntries(['blue', 'red', 'blank', 'relay', 'black'].map(type => [
    type, state.cards.filter(card => card.type === type).length,
  ])), { blue: 5, red: 5, blank: 4, relay: 1, black: 1 });
  assert.ok(publicState(state).cards.every(card => card.type === null));
  assert.equal(act('host', 'clue', { word: 'woodland', count: 1 }), null);
  const relay = state.cards.findIndex(card => card.type === 'relay');
  assert.equal(act('blue-guesser', 'guess', { index: relay }), null);
  assert.equal(state.guesses, 1);
  assert.equal(state.active, 'blue');
  assert.deepEqual(publicState(state).cards.filter(card => card.type).map(card => card.type), ['relay']);
});

test('wrong roles, stale guesses, and missing seats cannot change the board', () => {
  const { state, act, ids } = match();
  const index = state.cards.findIndex(card => card.type === 'blue');
  assert.match(act('host', 'clue', { word: state.cards[0].word, count: 2 }), /not on the board/);
  assert.match(act('red-giver', 'clue', { word: 'woodland', count: 2 }), /active clue giver/);
  assert.equal(act('host', 'clue', { word: 'woodland', count: 2 }), null);
  assert.match(act('watcher', 'guess', { index }), /guessing turn/);
  assert.match(act('host', 'guess', { index }), /guessing turn/);
  const revision = state.revision;
  updateRoster(state, new Set(ids.filter(id => id !== 'host' && id !== 'red-giver')));
  assert.match(act('blue-guesser', 'guess', { index }), /paused/);
  assert.equal(state.cards[index].revealed, false);
  updateRoster(state, new Set(ids));
  assert.match(act('blue-guesser', 'guess', { index, revision }), /board changed/);
  assert.equal(act('blue-guesser', 'guess', { index }), null);
  assert.equal(state.guesses, 1);
  assert.equal(act('blue-guesser', 'pass'), null);
  assert.equal(state.active, 'red');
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
  assert.equal(act('red-guesser', 'pass'), null);
  assert.match(act('host', 'clue', { word: 'sunshine', count: 2, turn }), /board changed/);
  assert.equal(publicState(state).clue, null);
});

test('an opponent can reveal the last card for the winning team', () => {
  const { state, act } = match();
  const red = state.cards.flatMap((card, index) => card.type === 'red' ? [index] : []);
  assert.equal(act('host', 'clue', { word: 'woodland', count: 1 }), null);
  assert.equal(act('blue-guesser', 'guess', { index: red[0] }), null);
  assert.equal(state.active, 'red');
  assert.equal(act('red-giver', 'clue', { word: 'sunshine', count: 3 }), null);
  red.slice(1, 4).forEach(index => assert.equal(act('red-guesser', 'guess', { index }), null));
  assert.equal(state.active, 'blue');
  assert.equal(act('host', 'clue', { word: 'warmth', count: 1 }), null);
  assert.equal(act('blue-guesser', 'guess', { index: red[4] }), null);
  assert.equal(state.winner, 'red');
  assert.equal(state.phase, 'finished');
  assert.ok(publicState(state).cards.every(card => card.type));
});

test('two players can start on opposite teams and fill both roles on either turn', () => {
  const { state, act } = match([roles[0], roles[3]]);
  const blue = state.cards.findIndex(card => card.type === 'blue');
  const red = state.cards.findIndex(card => card.type === 'red');
  assert.equal(act('host', 'clue', { word: 'woodland', count: 1 }), null);
  assert.equal(act('red-guesser', 'guess', { index: blue }), null);
  assert.equal(state.active, 'red');
  assert.equal(act('host', 'clue', { word: 'sunshine', count: 1 }), null);
  assert.equal(act('red-guesser', 'guess', { index: red }), null);
  assert.equal(score(state.cards, 'blue'), 1);
  assert.equal(score(state.cards, 'red'), 1);
});

test('role swaps work within a team and across teams without exposing the old key', () => {
  const { state, act } = match(roles.slice(0, 2));
  const index = state.cards.findIndex(card => card.type === 'blue');
  assert.equal(act('host', 'clue', { word: 'woodland', count: 2 }), null);
  assert.equal(act('blue-guesser', 'guess', { index }), null);
  const { keyVersion, matchId, revision, turn } = state;
  const originalCards = state.cards.map(card => ({ ...card }));

  assert.equal(act('host', 'swap', { partner: 'blue-guesser' }), null);
  assert.equal(state.keyVersion, keyVersion + 1);
  assert.equal(state.turn, turn + 1);
  assert.equal(state.matchId, matchId);
  assert.equal(state.clue, null);
  assert.equal(state.guesses, 0);
  assert.equal(state.active, 'blue');
  assert.deepEqual(state.cards[index], originalCards[index]);
  assert.notDeepEqual(state.cards.map(card => card.type), originalCards.map(card => card.type));
  assert.deepEqual(state.cards.map(card => card.type).sort(), originalCards.map(card => card.type).sort());
  assert.equal(state.players.get('host').role, 'guesser');
  assert.equal(state.players.get('blue-guesser').role, 'giver');
  assert.match(act('blue-guesser', 'swap', { partner: 'host', revision }), /seats changed/);
  assert.ok(publicState(state).cards.every(card => card.revealed === Boolean(card.type)));

  assert.equal(act('host', 'seat', { team: 'red', role: 'guesser' }), null);
  assert.equal(state.keyVersion, keyVersion + 1);
  assert.equal(act('blue-guesser', 'swap', { partner: 'host' }), null);
  assert.equal(state.players.get('host').team, 'red');
  assert.equal(state.players.get('host').role, 'giver');
  assert.equal(state.players.get('blue-guesser').team, 'blue');
  assert.equal(state.players.get('blue-guesser').role, 'guesser');
  assert.equal(act('host', 'clue', { word: 'sunshine', count: 1 }), null);
  assert.equal(act('blue-guesser', 'pass'), null);
});

test('a late joiner can claim an offline clue giver seat without inheriting an exposed key', () => {
  const { state, act, ids } = match();
  const startedVersion = state.keyVersion;
  assert.match(act('watcher', 'seat', { team: 'red', role: 'giver' }), /already has/);
  updateRoster(state, new Set(ids.filter(id => id !== 'red-giver')));
  assert.equal(act('watcher', 'seat', { team: 'red', role: 'giver' }), null);
  assert.equal(state.keyVersion, startedVersion + 1);
  updateRoster(state, new Set(ids));
  assert.equal(state.players.get('red-giver').role, 'spectator');
  assert.equal(state.players.get('watcher').role, 'giver');
});

test('the hidden black card immediately ends the match against either guessing team', () => {
  for (const redTurn of [false, true]) {
    const { state, act } = match();
    const index = state.cards.findIndex(card => card.type === 'black');
    assert.equal(publicState(state).cards[index].type, null);
    assert.equal(act('host', 'clue', { word: 'woodland', count: 3 }), null);
    if (redTurn) {
      assert.equal(act('blue-guesser', 'pass'), null);
      assert.equal(act('red-giver', 'clue', { word: 'sunshine', count: 3 }), null);
    }
    const actor = redTurn ? 'red-guesser' : 'blue-guesser';
    assert.equal(act(actor, 'guess', { index }), null);
    assert.equal(state.phase, 'finished');
    assert.equal(state.winner, redTurn ? 'blue' : 'red');
    assert.equal(state.guesses, 0);
    assert.equal(publicState(state).cards[index].type, 'black');
    assert.match(act(actor, 'pass'), /no active match/);
  }
});

test('only the lobby host can reset or shuffle the room into playable teams', () => {
  for (const size of [2, 3, 4, 5, 8]) {
    const state = createLobby('room');
    updateRoster(state, new Set(Array.from({ length: size }, (_, i) => String(i))));
    const act = (actor, type) => applyAction(state, actor, '0', {
      type, matchId: state.matchId, revision: state.revision, turn: state.turn,
    });
    assert.match(act('1', 'randomizeTeams'), /host/);
    assert.equal(act('0', 'randomizeTeams'), null);
    const players = [...state.players.values()];
    for (const team of ['blue', 'red']) {
      const seats = players.filter(p => p.team === team);
      assert.ok(Math.abs(seats.length - size / 2) <= 0.5);
      if (size >= 4) assert.equal(seats.filter(p => p.role === 'giver').length, 1);
    }
    assert.match(act('1', 'resetTeams'), /host/);
    assert.equal(act('0', 'resetTeams'), null);
    assert.ok(players.every(p => !p.team && p.role === 'spectator'));
    assert.equal(act('0', 'randomizeTeams'), null);
    assert.equal(act('0', 'start'), null);
    assert.match(act('0', 'resetTeams'), /lobby/);
    assert.match(act('0', 'randomizeTeams'), /lobby/);
  }
});

test('late joiners see earlier clues, guesses and passes without the hidden key', () => {
  const { state, act } = match();
  const index = state.cards.findIndex(card => card.type === 'relay');
  assert.equal(act('host', 'clue', { word: 'woodland', count: 3 }), null);
  assert.equal(act('blue-guesser', 'guess', { index }), null);
  assert.equal(act('blue-guesser', 'pass'), null);
  assert.equal(act('red-giver', 'clue', { word: 'sunshine', count: 1 }), null);
  const snapshot = publicState(state);
  assert.deepEqual(snapshot.history[0], { word: 'woodland', count: 3, team: 'blue',
    giver: 'host', picks: [{ index, player: 'blue-guesser' }], passed: true });
  assert.equal(snapshot.history[1].word, 'sunshine');
  assert.ok(snapshot.cards.every(card => card.revealed || card.type === null));
});
