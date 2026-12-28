import { logUsage } from './usage.mjs?v=matches-1';
import { applyAction, createLobby, publicState, updateRoster } from './game.mjs?v=log-1';
import { connect } from './free4talk.mjs?v=avatars-1';

const CHANNEL = 'word-relay-v2';
const validId = id => typeof id === 'string' && id.length > 0 && !id.includes('|');

export function startSession(render) {
  let me = null;
  let participants = [];
  let owner = null;
  let sawOwner = false;
  let ready = false;
  let minimized = false;
  let hosted = null;
  let sessionId = null;
  let state = null;
  let key = null;
  let syncToken = null;
  let error = '';
  const recent = new Map();
  const bridge = connect(receive);

  function update() {
    if (ready && me && bridge) logUsage(state, me.id, isHost());
    const player = state?.players.find(item => item.id === me?.id);
    const visibleKey = player?.role === 'giver' && state?.phase === 'playing' ? key : null;
    const status = !bridge ? 'standalone' : !ready ? 'connecting' : !owner && sawOwner ? 'ended' : 'waiting';
    render({ state, player, key: visibleKey, host: isHost(), minimized, status, error, owner });
  }

  function isHost() {
    return Boolean(owner && owner === me?.id);
  }

  function send(ids, kind, fields = {}) {
    bridge.send(ids, { channel: CHANNEL, kind, ...fields });
  }

  function sendSnapshot(ids, token = null) {
    send(ids, 'snapshot', { sessionId, state, token });
  }

  function sendKey(ids) {
    if (hosted.phase !== 'playing') return;
    const recipients = ids.filter(id => {
      const player = hosted.players.get(id);
      return player?.online && player.role === 'giver';
    });
    send(recipients, 'key', {
      sessionId, matchId: state.matchId, keyVersion: state.keyVersion,
      types: hosted.cards.map(card => card.type),
    });
  }

  function publish(includeKey = false) {
    state = publicState(hosted);
    key = hosted.phase === 'playing' ? hosted.cards.map(card => card.type) : null;
    const guests = state.players.filter(player => player.online && player.id !== owner).map(player => player.id);
    sendSnapshot(guests);
    if (includeKey) sendKey(guests);
  }

  function sync() {
    if (!owner || isHost() || state) return;
    syncToken ??= crypto.randomUUID();
    send([owner], 'sync', { token: syncToken });
  }

  function refreshRoster() {
    if (!ready || !me) return;
    const nextOwner = me.role === 'OWNER' ? me.id : participants.find(item => item.role === 'OWNER')?.id ?? null;
    if (owner !== nextOwner) {
      owner = nextOwner;
      sawOwner ||= Boolean(owner);
      hosted = null;
      sessionId = null;
      syncToken = null;
      state = null;
      key = null;
      error = '';
      recent.clear();
    }
    if (isHost()) {
      if (!hosted) {
        sessionId = crypto.randomUUID();
        hosted = createLobby(crypto.randomUUID());
      }
      if (updateRoster(hosted, new Set([me.id, ...participants.map(item => item.id)]))) publish();
    } else {
      sync();
    }
  }

  function hostAction(from, action) {
    if (!hosted.players.get(from)?.online || !action || typeof action !== 'object') return;
    if (typeof action.id !== 'string' || action.id.length > 64) return;
    const actionKey = `${from}\n${action.id}`;
    if (recent.has(actionKey)) return;
    recent.set(actionKey, true);
    if (recent.size > 256) recent.delete(recent.keys().next().value);

    let rejected;
    if (action.type === 'lobby') {
      if (from === owner && hosted.phase !== 'lobby' && action.matchId === hosted.matchId) {
        const previous = [...hosted.players.values()].filter(player => player.online);
        hosted = createLobby(crypto.randomUUID(), hosted.revision + 1);
        hosted.players = new Map(previous.map(player => [player.id, player]));
      } else {
        rejected = 'Only the host can return the current match to the lobby.';
      }
    } else {
      rejected = applyAction(hosted, from, owner, action);
    }
    if (rejected && from !== owner) {
      sendSnapshot([from]);
      send([from], 'error', { sessionId, matchId: hosted.matchId, message: rejected });
    } else if (rejected) {
      error = rejected;
    } else {
      error = '';
      publish(['start', 'seat', 'swap'].includes(action.type));
    }
  }

  function acceptOwnerMessage(data) {
    if (data.kind === 'snapshot') {
      if (!data.state || !Number.isInteger(data.state.revision)) return;
      if (state) {
        if (data.sessionId !== sessionId || data.state.revision <= state.revision) return;
      } else {
        if (!syncToken || data.token !== syncToken) return;
        sessionId = data.sessionId;
        syncToken = null;
      }
      const isGiver = data.state.players.some(player => player.id === me.id && player.role === 'giver');
      if (!isGiver || state?.matchId !== data.state.matchId ||
          state?.keyVersion !== data.state.keyVersion || data.state.phase !== 'playing') key = null;
      state = data.state;
      error = '';
    } else if (data.sessionId === sessionId && state?.matchId === data.matchId) {
      if (data.kind === 'key' && data.keyVersion === state.keyVersion && state.phase === 'playing' &&
          Array.isArray(data.types) &&
          state.players.some(player => player.id === me.id && player.role === 'giver')) {
        key = data.types;
      } else if (data.kind === 'error' && typeof data.message === 'string') {
        error = data.message;
      }
    }
  }

  function receive({ cmd, from, data }) {
    if (cmd === 'ME' && validId(data?.id)) {
      me = data;
      refreshRoster();
    } else if (cmd === 'PARTICIPANT_LIST' && Array.isArray(data)) {
      participants = data.filter(item => validId(item?.id));
      refreshRoster();
    } else if (cmd === 'DISPLAY_MODE') {
      minimized = data === 'MINIMIZED';
    } else if (cmd === 'READY' && !ready) {
      ready = true;
      refreshRoster();
    } else if (cmd === 'MESSAGE' && ready && data?.channel === CHANNEL && validId(from)) {
      if (isHost() && hosted?.players.get(from)?.online && from !== owner) {
        if (data.kind === 'sync' && typeof data.token === 'string' && data.token.length <= 64) {
          sendSnapshot([from], data.token);
          sendKey([from]);
        } else if (data.kind === 'action' && data.sessionId === sessionId) {
          hostAction(from, data.action);
        }
      } else if (!isHost() && from === owner) {
        acceptOwnerMessage(data);
      }
    }
    update();
  }

  function dispatch(type, fields = {}) {
    if (!state || !owner || minimized) return;
    const { matchId, revision, turn } = state;
    const action = { ...fields, type, id: crypto.randomUUID(), matchId, revision, turn };
    if (isHost()) {
      hostAction(me.id, action);
      update();
    } else {
      send([owner], 'action', { sessionId, action });
    }
  }

  if (bridge) window.setInterval(sync, 2500);
  update();
  return dispatch;
}
