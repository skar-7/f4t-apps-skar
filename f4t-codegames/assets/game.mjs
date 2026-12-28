import { WORDS } from './words.mjs?v=words-1';

export const TEAMS = ['blue', 'red'];
export const TARGET = 5;
const ROLES = ['giver', 'guesser'];

const BOARD_TYPES = [
  ...Array(TARGET).fill('blue'), ...Array(TARGET).fill('red'),
  ...Array(4).fill('blank'), 'relay', 'black',
];

function shuffle(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function createLobby(matchId, revision = 0) {
  return {
    matchId, revision, keyVersion: 0, phase: 'lobby', players: new Map(), cards: [],
    active: null, turn: 0, clue: null, guesses: 0, winner: null, lastMove: null, history: [],
  };
}

export function updateRoster(state, ids) {
  let changed = false;
  for (const [id, player] of state.players) {
    const online = ids.has(id);
    if (!online && (state.phase === 'lobby' || !player.team)) {
      state.players.delete(id);
      changed = true;
    } else if (player.online !== online) {
      player.online = online;
      changed = true;
    }
  }
  for (const id of ids) {
    if (state.players.has(id)) continue;
    state.players.set(id, { id, online: true, team: null, role: 'spectator' });
    changed = true;
  }
  if (changed) state.revision += 1;
  return changed;
}

export function turnPlayers(players, team) {
  const online = [...players].filter(player => player.online && player.team);
  return Object.fromEntries(ROLES.map(role => {
    const eligible = online.filter(player => player.role === role);
    const teammates = eligible.filter(player => player.team === team);
    return [role, teammates.length ? teammates : eligible];
  }));
}

export function duoPartner(players, player) {
  const seated = [...players].filter(member => member.online && member.team);
  if (!player?.team || seated.length !== 2) return null;
  return seated.find(member => member.id !== player.id && member.role !== player.role) ?? null;
}

function resetClue(state) {
  state.turn += 1;
  state.clue = null;
  state.guesses = 0;
}

function nextTurn(state) {
  state.active = TEAMS.find(team => team !== state.active);
  resetClue(state);
}

function rotateKey(state, random) {
  const hidden = state.cards.filter(card => !card.revealed);
  const types = shuffle(hidden.map(card => card.type), random);
  hidden.forEach((card, index) => { card.type = types[index]; });
  state.keyVersion += 1;
  state.lastMove = null;
  resetClue(state);
}

function moveSeat(state, player, action) {
  if (action.role === 'spectator' && action.team === null) {
    Object.assign(player, { team: null, role: 'spectator' });
    return null;
  }
  if (!TEAMS.includes(action.team) || !ROLES.includes(action.role)) return 'Choose a valid team and role.';

  if (action.role === 'giver') {
    const occupant = [...state.players.values()].find(other =>
      other.id !== player.id && other.team === action.team && other.role === 'giver');
    if (occupant?.online) return 'That team already has a clue giver.';
    if (occupant) state.players.delete(occupant.id);
  }
  Object.assign(player, { team: action.team, role: action.role });
  return null;
}

function swapRoles(state, player, action) {
  const partner = duoPartner(state.players.values(), player);
  if (!partner || partner.id !== action.partner) return 'Your seats changed. Try swapping again.';
  const giver = player.role === 'giver' ? player : partner;
  const guesser = player.role === 'guesser' ? player : partner;
  if (giver.team !== guesser.team) {
    const error = moveSeat(state, guesser, { team: guesser.team, role: 'giver' });
    if (error) return error;
  }
  giver.role = 'guesser';
  guesser.role = 'giver';
  return null;
}

export function applyAction(state, actor, owner, action, { random = Math.random } = {}) {
  const player = state.players.get(actor);
  if (!player?.online) return 'You are not in the app session.';
  if (action.matchId !== state.matchId) return 'The match has changed. Try again.';

  if (action.type === 'seat' || action.type === 'swap') {
    if (state.phase === 'finished') return 'Choose a seat when the lobby reopens.';
    if (action.type === 'swap' && action.revision !== state.revision) return 'Your seats changed. Try swapping again.';
    const previousGivers = [...state.players.values()].filter(member => member.role === 'giver').map(member => member.id);
    const error = action.type === 'seat' ? moveSeat(state, player, action) : swapRoles(state, player, action);
    if (error) return error;
    if (state.phase === 'playing' && previousGivers.some(id => state.players.get(id)?.role !== 'giver')) {
      rotateKey(state, random);
    }
  } else {
    // A roster update can bump the revision while the same clue is still valid.
    if (action.turn !== state.turn || (action.type !== 'clue' && action.revision !== state.revision)) {
      return 'The board changed. Try again.';
    }
    if (action.type === 'resetTeams' || action.type === 'randomizeTeams') {
      if (actor !== owner || state.phase !== 'lobby') return 'Only the host can arrange teams in the lobby.';
      const online = [...state.players.values()].filter(member => member.online);
      if (action.type === 'resetTeams') {
        for (const member of online) Object.assign(member, { team: null, role: 'spectator' });
      } else {
        if (online.length < 2) return 'Two players are needed to randomize teams.';
        const teams = shuffle(TEAMS, random);
        shuffle(online, random).forEach((member, index) => {
          member.team = teams[index % teams.length];
          const giver = online.length >= 4 ? index < 2 : index === 0;
          member.role = giver ? 'giver' : 'guesser';
        });
      }
    } else if (action.type === 'start') {
      if (actor !== owner || state.phase !== 'lobby') return 'Only the host can start a match.';
      const { giver, guesser } = turnPlayers(state.players.values());
      if (!giver.length || !guesser.length) return 'Choose a clue giver and a guesser before starting.';
      const types = shuffle(BOARD_TYPES, random);
      state.cards = shuffle(WORDS, random).slice(0, types.length).map((word, index) => ({
        word, type: types[index], revealed: false,
      }));
      state.active = TEAMS[Math.floor(random() * TEAMS.length)];
      state.phase = 'playing';
      state.turn = 1;
      state.keyVersion = 1;
    } else {
      const error = playTurn(state, player, action);
      if (error) return error;
    }
  }
  state.revision += 1;
  return null;
}

function playTurn(state, player, action) {
  if (state.phase !== 'playing') return 'There is no active match.';
  const { giver, guesser } = turnPlayers(state.players.values(), state.active);
  if (!giver.length || !guesser.length) return 'The match is paused.';

  if (action.type === 'clue') {
    if (!giver.includes(player) || state.clue) return 'The active clue giver posts one clue per turn.';
    const { clue, error } = parseClue(state.cards, action.word, action.count);
    if (error) return error;
    state.history.push({ ...clue, team: state.active, giver: player.id, picks: [] });
    state.clue = clue;
    state.guesses = clue.count;
    state.lastMove = null;
    return null;
  }

  if (!guesser.includes(player) || !state.clue) return 'Wait for the clue and your guessing turn.';
  if (action.type === 'pass') {
    state.history.at(-1).passed = true;
    state.lastMove = { type: 'pass', team: state.active };
    nextTurn(state);
    return null;
  }
  if (action.type !== 'guess' || !Number.isInteger(action.index)) return 'Invalid action.';
  const card = state.cards[action.index];
  if (!card || card.revealed) return 'Choose an unrevealed card.';

  state.history.at(-1).picks.push({ index: action.index, player: player.id });
  card.revealed = true;
  state.lastMove = { type: 'guess', team: state.active, index: action.index };
  if (card.type === 'relay') return null;
  if (card.type === 'black') {
    state.winner = TEAMS.find(team => team !== state.active);
  } else if (TEAMS.includes(card.type) && score(state.cards, card.type) === TARGET) {
    state.winner = card.type;
  }
  if (state.winner) {
    state.phase = 'finished';
    state.guesses = 0;
  } else if (card.type !== state.active || --state.guesses === 0) {
    nextTurn(state);
  }
  return null;
}

export function parseClue(cards, text, count) {
  const word = typeof text === 'string' ? text.trim().toLowerCase() : '';
  if (!/^[a-z]{1,24}$/.test(word)) return { error: 'Enter one word using letters A–Z.' };
  if (cards.some(card => card.word === word)) return { error: 'Choose a clue that is not on the board.' };
  if (![1, 2, 3].includes(count)) return { error: 'Choose one to three guesses.' };
  return { clue: { word, count } };
}

export function score(cards, team) {
  return cards.filter(card => card.revealed && card.type === team).length;
}

export function publicState(state) {
  const { matchId, revision, keyVersion, phase, players, cards, active, turn, clue, guesses, winner, lastMove } = state;
  return {
    matchId, revision, keyVersion, phase, active, turn, clue, guesses, winner, lastMove,
    history: state.history.map(entry => ({ ...entry, picks: [...entry.picks] })),
    players: [...players.values()].map(player => ({ ...player })),
    cards: cards.map(({ word, type, revealed }) => ({
      word, revealed, type: revealed || winner ? type : null,
    })),
  };
}
