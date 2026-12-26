const room = document.getElementById('room');
const players = ['Remy', 'Morgan', 'Ari', 'Casey', 'Sky'].map((name, i) => ({
  name, id: `local-${i + 1}`, role: i === 0 ? 'OWNER' : 'GUEST', frame: null, ready: false, minimized: false,
}));

function post(player, message) {
  player.frame?.contentWindow?.postMessage(message, location.origin);
}

function announceRoster() {
  const ready = players.filter(player => player.ready);
  const roster = ready.map(({ id, role }) => ({ id, role }));
  ready.forEach(player => post(player, { cmd: 'PARTICIPANT_LIST', data: roster }));
}

if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  window.addEventListener('message', ({ data, origin, source }) => {
    if (origin !== location.origin || !data || typeof data !== 'object') return;
    const player = players.find(item => item.frame?.contentWindow === source);
    if (!player) return;

    if (data.cmd === 'READY' && !player.ready) {
      player.ready = true;
      post(player, { cmd: 'ME', data: { id: player.id, role: player.role } });
      announceRoster();
      post(player, { cmd: 'DISPLAY_MODE', data: 'NORMAL' });
      post(player, { cmd: 'READY' });
    } else if (player.ready && data.cmd === 'MESSAGE' && data.protocol === 'TCP' && typeof data.to === 'string') {
      const recipients = new Set(data.to.split('|'));
      for (const target of players) {
        if (target.ready && target !== player && recipients.has(target.id)) {
          post(target, { cmd: 'MESSAGE', from: player.id, data: data.data });
        }
      }
    }
  });

  for (const player of players) addPanel(player);
} else {
  document.getElementById('instructions').textContent = 'Serve this project on localhost to use the room simulator.';
}

function addPanel(player) {
  const panel = document.createElement('section');
  panel.id = player.id;
  const bar = document.createElement('div');
  bar.className = 'actions';
  const title = document.createElement('h2');
  title.textContent = `${player.name}${player.role === 'OWNER' ? ' · Host' : ''}`;
  const openClose = document.createElement('button');
  openClose.className = 'button secondary';
  const minimize = document.createElement('button');
  minimize.className = 'button secondary';

  function open() {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    frame.title = `${player.name}’s CodeGames`;
    frame.src = '../?preview=1';
    player.frame = frame;
    player.minimized = false;
    panel.append(frame);
    openClose.textContent = 'Leave';
    minimize.disabled = false;
    minimize.textContent = 'Minimize';
  }

  openClose.addEventListener('click', () => {
    if (!player.frame) {
      open();
      return;
    }
    player.ready = false;
    player.frame.remove();
    player.frame = null;
    openClose.textContent = 'Rejoin';
    minimize.disabled = true;
    announceRoster();
  });
  minimize.addEventListener('click', () => {
    player.minimized = !player.minimized;
    player.frame.classList.toggle('small', player.minimized);
    minimize.textContent = player.minimized ? 'Restore' : 'Minimize';
    post(player, { cmd: 'DISPLAY_MODE', data: player.minimized ? 'MINIMIZED' : 'NORMAL' });
  });
  bar.append(title, openClose, minimize);
  panel.append(bar);
  room.append(panel);
  open();
}
