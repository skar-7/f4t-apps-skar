import { gameSound } from './sound.mjs?v=3';
import { TEAMS, TARGET, duoPartner, parseClue, score, turnPlayers } from './game.mjs?v=log-1';
import { local, profile } from './free4talk.mjs?v=avatars-1';
import { startSession } from './session.mjs?v=matches-1';

const $ = id => document.getElementById(id);
const stage = $('stage');
const board = $('board');
const teams = $('teams');
const hostTools = $('host-tools');
const names = { blue: 'Blue', red: 'Red', relay: 'Relay', blank: 'Blank', black: 'Black' };
const symbols = { black: '?', blue: '◆', red: '●', relay: '↗', blank: '—' };
let rosterSignature = '';
const updateSound = gameSound(document.getElementById('sound'));
const music = new Audio();
music.preload = 'none';
music.src = new URL('./better-days.mp3', import.meta.url).href;
music.loop = true;
music.volume = 0.12;
let musicAllowed = false;
const musicButton = $('music');

function setMusic(enabled) {
  musicButton.setAttribute('aria-pressed', String(enabled));
  musicButton.textContent = enabled ? 'Music on' : 'Music off';
}

function syncMusic() {
  if (!musicAllowed || musicButton.getAttribute('aria-pressed') !== 'true') {
    music.pause();
    return;
  }
  music.play().catch(error => {
    if (error.name === 'AbortError') return;
    setMusic(false);
    musicButton.textContent = 'Retry music';
  });
}

musicButton.addEventListener('click', () => {
  setMusic(musicButton.getAttribute('aria-pressed') !== 'true');
  syncMusic();
});

let rendered;
let draft = { turn: '', word: '', count: '2' };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, callback, { focus, secondary = false, disabled = false } = {}) {
  const node = element('button', `button${secondary ? ' secondary' : ''}`, label);
  node.type = 'button';
  node.disabled = disabled;
  if (focus) node.dataset.focus = focus;
  node.addEventListener('click', callback);
  return node;
}

function heading(title, detail, parent = stage) {
  const headingNode = element('h2', '', title);
  headingNode.id = 'stage-title';
  parent.append(headingNode);
  if (detail) parent.append(element('p', 'detail', detail));
}

function roleName(role) {
  return role === 'giver' ? 'Clue giver' : 'Guesser';
}

function renderWaiting(status) {
  if (status === 'standalone') {
    heading('Ready to play?', 'Open CodeGames from a Free4Talk room’s App Store to play with the room.');
    if (local) {
      const link = element('a', 'button', 'Open local room');
      link.href = './dev/';
      stage.append(link);
    }
  } else if (status === 'ended') {
    heading('The host left', 'This match has ended. Wait for the host to reopen CodeGames.');
  } else if (status === 'connecting') {
    heading('Connecting to Free4Talk', 'Waiting for the room to connect.');
  } else {
    heading('Waiting for the host', 'The lobby will open when the host is ready.');
  }
}

function needsRole({ giver, guesser }) {
  if (!giver.length && !guesser.length) return 'Choose a clue giver and a guesser';
  if (!giver.length) return 'A clue giver is needed';
  if (!guesser.length) return 'A guesser is needed';
  return '';
}

function renderLobby({ state, host, minimized }) {
  const missing = needsRole(turnPlayers(state.players));
  heading('Choose a team', 'Two players can start. Pick one clue giver and one guesser, on either team.');
  const actions = element('div', 'actions');
  if (host) {
    actions.append(button('Start match', () => dispatch('start'), {
      focus: 'start', disabled: minimized || Boolean(missing),
    }));
  }
  if (host) {
    const online = state.players.filter(member => member.online);
    actions.append(
      button('Randomize teams', () => dispatch('randomizeTeams'), {
        focus: 'randomize', secondary: true, disabled: minimized || online.length < 2,
      }),
      button('Reset teams', () => dispatch('resetTeams'), {
        focus: 'reset', secondary: true, disabled: minimized || !online.some(member => member.team),
      }),
    );
  }
  actions.append(element('span', 'lobby-status', missing || (host ? 'Ready to play' : 'Waiting for the host to start')));
  stage.append(actions);
  if (host && !minimized) {
    stage.append(element('p', 'detail', 'Randomize includes everyone watching. Reset clears all seats.'));
  }
}

function renderTeams({ state, player, host, owner, minimized }) {
  if (!state) {
    teams.hidden = true;
    return;
  }
  teams.hidden = minimized;
  const signature = JSON.stringify([state.phase, state.players, owner, player?.id, minimized]);
  if (signature === rosterSignature) return;
  rosterSignature = signature;
  teams.replaceChildren();

  const canChange = state.phase !== 'finished';
  for (const team of TEAMS) {
    const panel = element('section', `team-panel ${team}`);
    panel.append(element('h3', '', `${symbols[team]} ${names[team]}`));
    for (const role of ['giver', 'guesser']) {
      const group = element('div', 'role-group');
      const roster = state.players.filter(item => item.team === team && item.role === role);
      group.append(element('h4', '', role === 'giver' ? 'Clue giver' : 'Guessers'));
      for (const member of roster) {
        const row = element('div', 'person');
        row.append(profile(member.id, 'avatar'), profile(member.id));
        const tags = element('span', 'person-tags');
        if (member.id === player?.id) tags.append(element('span', 'person-tag', 'You'));
        if (member.id === owner) tags.append(element('span', 'person-tag', 'Host'));
        if (!member.online) tags.append(element('span', 'person-tag', 'Away'));
        if (tags.childElementCount) row.append(tags);
        group.append(row);
      }
      if (canChange) {
        const selected = player?.team === team && player?.role === role;
        const taken = role === 'giver' && roster.some(member => member.online);
        if (!taken || selected) {
          group.append(button(selected ? 'Your seat' : `Join as ${roleName(role).toLowerCase()}`,
            () => dispatch('seat', { team, role }), {
              focus: `${team}-${role}`, secondary: true, disabled: minimized || selected,
            }));
        }
      } else if (!roster.length) {
        group.append(element('p', 'detail', 'Seat empty'));
      }
      panel.append(group);
    }
    teams.append(panel);
  }
  const watchers = state.players.filter(item => item.online && !item.team).length;
  if (watchers || (player?.team && canChange)) {
    const footer = element('div', 'actions team-footer');
    const watching = !player?.team;
    const label = `${watchers} watching${watching ? ' including you' : ''}${watching && host ? ' · You’re hosting' : ''}`;
    if (watchers) footer.append(element('p', 'watchers', label));
    if (player?.team && canChange) {
      footer.append(button('Watch instead', () => dispatch('seat', { role: 'spectator', team: null }), {
        focus: 'watch', secondary: true, disabled: minimized,
      }));
    }
    teams.append(footer);
  }
}

function renderMatch({ state, player, key, host, minimized }) {
  const finished = state.phase === 'finished';
  const eligible = turnPlayers(state.players, state.active);
  const missing = needsRole(eligible);
  const paused = !finished && Boolean(missing);
  const canClue = !finished && !paused && eligible.giver.includes(player) && !state.clue;
  const canGuess = !finished && !paused && eligible.guesser.includes(player) && Boolean(state.clue);
  const activeTeam = names[state.active];
  const turnKey = `${state.matchId}/${state.turn}`;
  if (draft.turn !== turnKey) draft = { turn: turnKey, word: '', count: '2' };

  const scores = element('div', 'scores');
  for (const team of TEAMS) {
    const chip = element('div', `score ${team}`);
    chip.append(element('span', 'score-name', `${symbols[team]} ${names[team]}`),
      element('span', 'score-count', `${score(state.cards, team)} / ${TARGET}`));
    scores.append(chip);
  }
  stage.append(scores);

  const turn = element('div', 'turn');
  let title = `${activeTeam}’s turn`;
  let detail = state.clue ? '' : 'Waiting for a clue.';
  if (finished) {
    title = `${names[state.winner]} wins`;
    detail = host ? 'Open the lobby for a fresh board.' : 'The host can open the lobby for a rematch.';
  } else if (paused) {
    title = 'Match paused';
    detail = `${missing}. Change seats or wait for a player to rejoin.`;
  } else if (canClue) {
    detail = key ? `Say your clue for ${activeTeam} aloud, then post it with a guess limit.` : 'Waiting for the board key.';
  } else if (canGuess) {
    detail = `Guess for ${activeTeam}. Discuss the clue, then choose a card or pass.`;
  }
  heading(title, detail, turn);
  if (state.clue && !finished) {
    const clue = element('div', 'clue-display');
    clue.setAttribute('role', 'status');
    clue.append(element('strong', '', state.clue.word),
      element('span', '', `${state.guesses} ${state.guesses === 1 ? 'guess' : 'guesses'} left`));
    turn.append(clue);
  }
  if (canClue && key && !minimized) turn.append(clueControls(state.cards));
  if (!finished && !minimized) {
    const actions = element('div', 'actions turn-actions');
    if (canGuess) actions.append(button('Pass turn', () => dispatch('pass'), { focus: 'pass', secondary: true }));
    const partner = duoPartner(state.players, player);
    if (partner) actions.append(button('Swap role', () => dispatch('swap', { partner: partner.id }), {
      focus: 'swap', secondary: true,
    }));
    actions.append(button('Change team/role', () => {
      teams.scrollIntoView({ block: 'nearest' });
      teams.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    }, { focus: 'change-seats', secondary: true }));
    const controls = turn.querySelector('.clue-form');
    if (controls) controls.append(...actions.children);
    else turn.append(actions);
  }
  if (state.lastMove && !minimized) turn.append(element('p', 'last-move', describeMove(state)));
  stage.append(turn);

  renderCards(state, key, canGuess && !minimized);
  if (host && !minimized) {
    hostTools.hidden = false;
    hostTools.append(finished
      ? button('Back to lobby', () => dispatch('lobby'), { focus: 'lobby' })
      : button('End match', () => $('end-dialog').showModal(), { focus: 'end', secondary: true }));
  }
}

function describeMove(state) {
  const { lastMove, cards } = state;
  if (lastMove.type === 'pass') return `${names[lastMove.team]} passed.`;
  const card = cards[lastMove.index];
  if (card.type === 'black') return `${names[lastMove.team]} picked the black card (${card.word}) and lost immediately.`;
  if (card.type === 'relay') return `${card.word} is a relay. Keep guessing.`;
  if (card.type === 'blank') return `${card.word} was blank.`;
  return `${card.word} counts for ${names[card.type]}.`;
}

function clueControls(cards) {
  const controls = element('div', 'clue-form');
  const word = element('input');
  word.id = 'clue-word';
  word.dataset.focus = 'clue-word';
  word.maxLength = 24;
  word.placeholder = 'One word';
  word.autocomplete = 'off';
  word.value = draft.word;
  word.setAttribute('aria-describedby', 'clue-error');
  const wordLabel = element('label', '', 'Clue');
  wordLabel.append(word);
  const count = element('select');
  count.dataset.focus = 'clue-count';
  for (const value of ['1', '2', '3']) {
    const option = element('option', '', value);
    option.value = value;
    count.append(option);
  }
  count.value = draft.count;
  count.addEventListener('change', () => { draft.count = count.value; });
  const countLabel = element('label', '', 'Guess limit');
  countLabel.append(count);

  const feedback = element('p', 'clue-error');
  feedback.id = 'clue-error';
  feedback.setAttribute('role', 'status');
  feedback.hidden = true;

  // The Free4Talk iframe can run scripts without allowing form submission.
  function postClue() {
    const { clue, error } = parseClue(cards, word.value, Number(count.value));
    if (error) {
      feedback.hidden = false;
      feedback.textContent = error;
      word.setAttribute('aria-invalid', 'true');
      word.focus();
      return;
    }
    dispatch('clue', clue);
  }

  word.addEventListener('input', () => {
    draft.word = word.value;
    feedback.hidden = true;
    word.removeAttribute('aria-invalid');
  });
  word.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    postClue();
  });
  controls.append(wordLabel, countLabel, button('Post clue', postClue, { focus: 'clue-submit' }), feedback);
  return controls;
}

function renderHistory(state, minimized) {
  const history = state?.history || [];
  $('history').hidden = minimized || !history.length;
  const list = $('history-list');
  if (!history.length) {
    list.replaceChildren();
    return;
  }
  if (minimized || list.dataset.revision === state.matchId + ':' + state.revision) return;
  list.dataset.revision = state.matchId + ':' + state.revision;
  $('history-count').textContent = String(history.length);
  const rows = [];
  for (const entry of [...history].reverse()) {
    const row = element('div', 'log-row ' + entry.team);
    const avatar = profile(entry.giver, 'avatar');
    avatar.title = names[entry.team] + ' clue giver';
    row.append(avatar, element('strong', '', names[entry.team]),
      element('b', 'log-clue', entry.word), element('span', 'log-limit', String(entry.count)));
    for (const pick of entry.picks) {
      const card = state.cards[pick.index];
      const chip = element('span', 'log-pick ' + card.type);
      chip.append(profile(pick.player, 'avatar'), element('span', '', card.word));
      chip.title = names[card.type];
      row.append(chip);
    }
    if (entry.passed) row.append(element('span', 'detail', 'Passed'));
    rows.push(row);
  }
  list.replaceChildren(...rows);
}

function renderCards(state, key, canGuess) {
  board.hidden = false;
  const grid = element('div', 'word-grid');
  state.cards.forEach((card, index) => {
    const type = card.type || key?.[index];
    const playable = canGuess && !card.revealed;
    const tile = element(playable ? 'button' : 'div', `word-card ${type || 'hidden-card'}`);
    if (playable) {
      tile.type = 'button';
      tile.dataset.focus = `card-${index}`;
      tile.title = `Guess ${card.word}`;
      tile.addEventListener('click', () => dispatch('guess', { index }));
    }
    const label = element('span', 'word');
    label.append(element('span', '', card.word));
    tile.append(label);
    if (type) tile.append(element('span', 'card-label', `${symbols[type]} ${names[type]}`));
    if (card.revealed) {
      tile.classList.add('revealed');
      const check = element('span', 'check', '✓');
      check.setAttribute('aria-label', 'Revealed');
      tile.append(check);
    }
    grid.append(tile);
  });
  board.replaceChildren(grid);
}

function render(view) {
  if (rendered && Object.keys(view).every(name => view[name] === rendered[name])) return;
  const allowMusic = !view.minimized && view.state?.phase === "playing";
  if (musicAllowed !== allowMusic) {
    musicAllowed = allowMusic;
    syncMusic();
  }
  updateSound(rendered, view);
  rendered = view;
  const focus = document.activeElement?.dataset.focus;
  const range = document.activeElement instanceof HTMLInputElement
    ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  const { state, minimized, status, error } = view;
  $('app').classList.toggle('compact', minimized);
  $('help').hidden = minimized;
  if (minimized) {
    for (const id of ['rules', 'end-dialog']) $(id).close();
  }
  $('notice').hidden = !error || minimized;
  $('notice').textContent = error;
  renderHistory(state, minimized);
  stage.replaceChildren();
  board.hidden = true;
  hostTools.hidden = true;
  hostTools.replaceChildren();

  if (!state) renderWaiting(status);
  else if (state.phase === 'lobby') renderLobby(view);
  else renderMatch(view);
  renderTeams(view);

  if (focus) {
    const target = document.querySelector(`[data-focus="${focus}"]:not(:disabled)`);
    target?.focus({ preventScroll: true });
    if (range && target instanceof HTMLInputElement) target.setSelectionRange(...range);
    if (!target && focus.startsWith('card-')) {
      board.querySelector('button')?.focus({ preventScroll: true });
    }
  }
}

$('help').addEventListener('click', () => $('rules').showModal());
$('rules-ok').addEventListener('click', () => $('rules').close());
$('end-keep').addEventListener('click', () => $('end-dialog').close());
$('end-confirm').addEventListener('click', () => $('end-dialog').close('end'));
$('end-dialog').addEventListener('close', event => {
  if (event.target.returnValue === 'end') dispatch('lobby');
  event.target.returnValue = '';
});
const dispatch = startSession(render);
