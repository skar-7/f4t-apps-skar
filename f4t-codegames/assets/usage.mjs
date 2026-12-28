// Paste the deployed Google Apps Script web app URL here.
const endpoint = 'https://script.google.com/macros/s/AKfycbyA-4xM5CGwYMFFZGirjyixq931duGJc2XM2rm1z1O_wlhZmmxTIBSk7cWDeqNbDb3-/exec';

export function usageCounter(record) {
  let hostPhase = null;
  let opened = false;
  let played = false;
  let match = null;
  let seated = false;
  let acted = false;
  return (state, id, host) => {
    if (!opened) {
      opened = true;
      record('open');
    }
    if (!state || !host) {
      hostPhase = null;
    } else if (state.phase !== hostPhase) {
      if (state.phase === 'playing') record('match_start');
      if (state.phase === 'finished') record('match_end');
      if (state.phase === 'lobby' && hostPhase === 'playing') record('match_aborted');
      hostPhase = state.phase;
    }
    if (!state) return;
    if (match !== state.matchId) {
      match = state.matchId;
      seated = false;
      acted = false;
    }
    if (!['playing', 'finished'].includes(state.phase)) return;
    if (!seated && state.players.some(p => p.id === id && p.online && p.team)) {
      seated = true;
      record('seat');
    }
    if (!acted && state.history?.some(entry => entry.giver === id || entry.picks.some(pick => pick.player === id))) {
      acted = true;
      if (!played) {
        played = true;
        record('played');
      }
      record('participation');
    }
  };
}

export const logUsage = usageCounter(event => {
  if (!endpoint || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return;
  fetch(endpoint, {
    method: 'POST', body: event, mode: 'no-cors', credentials: 'omit',
    referrerPolicy: 'no-referrer', keepalive: true,
  }).catch(() => console.warn('Usage count unavailable.'));
});
