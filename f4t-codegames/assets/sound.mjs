export function soundEvents(before, state) {
  if (!before || !state || before.matchId !== state.matchId) return [];
  if (before.phase === 'lobby' && state.phase === 'playing') return ['start'];
  if (before.phase !== 'playing' || state.revision <= before.revision) return [];

  const events = [];
  const move = state.lastMove;
  if (move?.type === 'guess' && !before.cards[move.index]?.revealed) {
    const card = state.cards[move.index];
    if (card?.revealed) events.push(card.type === move.team ? 'correct' : card.type);
  }
  if (state.phase === 'finished') {
    if (events[0] !== 'black') events.push('win');
  } else if (state.active !== before.active) {
    events.push('turn');
  } else if (state.clue && !before.clue) {
    events.push('clue');
  }
  return events;
}

const rival = { notes: [415, 311, 233], step: .14, tail: .54, slide: .84 };
const cues = {
  start: { notes: [330, 494, 659, 988], step: .12, tail: .72 },
  clue: { notes: [740, 988], step: .12, tail: .46 },
  correct: { notes: [523, 659, 784, 988, 1319], step: .105, tail: .82, echo: true },
  blank: { notes: [330, 220], step: .18, tail: .56, slide: .67 },
  blue: rival,
  red: rival,
  relay: { notes: [587, 880, 1175, 880], step: .09, tail: .58, echo: true },
  black: { notes: [392, 294, 196, 147], step: .19, tail: 1.15, slide: .5 },
  turn: { notes: [440, 587], step: .145, tail: .48 },
  win: { notes: [392, 523, 659, 784, 1047, 1568], step: .135, tail: 1.15, echo: true },
};

function pulse(context, output, time, frequency, duration, volume, slide) {
  const tone = context.createOscillator();
  const envelope = context.createGain();
  tone.type = slide ? 'triangle' : 'sine';
  tone.frequency.setValueAtTime(frequency, time);
  if (slide) tone.frequency.exponentialRampToValueAtTime(frequency * slide, time + duration * .65);
  envelope.gain.setValueAtTime(0, time);
  envelope.gain.linearRampToValueAtTime(volume, time + .012);
  envelope.gain.exponentialRampToValueAtTime(.0001, time + duration);
  tone.connect(envelope).connect(output);
  tone.start(time);
  tone.stop(time + duration);
}

export function gameSound(toggle) {
  let context;
  let output;
  let muted = false;
  let minimized = false;

  function unlock() {
    if (muted || minimized || !window.AudioContext) return;
    if (!context) {
      context = new AudioContext();
      output = context.createGain();
      output.connect(context.destination);
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }

  document.addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('keydown', unlock);

  function play(events) {
    if (muted || minimized || context?.state !== 'running') return;
    let time = context.currentTime;
    for (const event of events) {
      const cue = cues[event];
      if (!cue) continue;
      const { notes, step, tail, slide, echo } = cue;
      for (const [index, frequency] of notes.entries()) {
        const at = time + index * step;
        pulse(context, output, at, frequency, tail, .085, slide);
        if (echo) pulse(context, output, at + .18, frequency, tail, .018);
      }
      // Leave room for the final note before announcing a turn change.
      time += (notes.length - 1) * step + tail * .65;
    }
  }

  function silence() {
    if (!output) return;
    output.disconnect();
    output = context.createGain();
    output.connect(context.destination);
  }

  toggle.addEventListener('click', () => {
    muted = !muted;
    toggle.setAttribute('aria-pressed', String(!muted));
    toggle.textContent = muted ? 'SFX off' : 'SFX on';
    if (muted) silence();
    else {
      unlock();
      play(['clue']);
    }
  });

  return (previous, view) => {
    minimized = view.minimized;
    if (minimized && !previous?.minimized) silence();
    if (!previous?.minimized && !minimized) play(soundEvents(previous?.state, view.state));
  };
}
