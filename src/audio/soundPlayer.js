// Shared sounds, built from short synthesized notes (no audio files). Each note:
// frequency (Hz), duration (s), at (s after now), type, peak gain, glideTo (Hz).
const n = (frequency, duration, extra = {}) => ({ frequency, duration, ...extra });
const STAR_STEPS = [784, 988, 1175, 1319, 1568];
export const CUES = {
  // A light touch on a board.
  tap: () => [n(1320, .035, { type: 'sine', peak: .045 })],
  // A right answer / a good move.
  correct: () => [n(659, .08), n(988, .12, { at: .06 })],
  // A mistake: low and dull, falling a little.
  wrong: () => [n(220, .16, { type: 'square', peak: .025, glideTo: 165 }), n(233, .16, { peak: .05, glideTo: 175 })],
  // A combo step: higher with each step (variant).
  combo: (step) => {
    const k = Math.pow(2, Math.min(step, 6) / 12);
    return [784, 988, 1175].map((f, i) => n(f * k, .09, { at: i * .05, peak: .055 }));
  },
  // Winning: a rising arpeggio that lands on a ringing chord with a sparkle.
  win: () => [
    n(523, .18), n(659, .18, { at: .09 }), n(784, .2, { at: .18 }),
    n(1047, .75, { at: .3, peak: .05 }), n(784, .75, { at: .3, peak: .04 }), n(659, .75, { at: .3, peak: .035 }),
    n(2093, .3, { at: .42, type: 'sine', peak: .022 }),
  ],
  // Losing: three falling notes, the last one sagging, over a soft low tone.
  lose: () => [
    n(392, .26, { peak: .06 }), n(330, .26, { at: .2, peak: .06 }), n(262, .6, { at: .4, peak: .06, glideTo: 240 }),
    n(131, .7, { at: .4, type: 'sine', peak: .04 }),
  ],
  // A new personal record: a quick sparkle up.
  record: () => [1319, 1568, 2093, 2637].map((f, i) => n(f, .2, { at: i * .06, type: 'sine', peak: .04 })),
  // One star / crown of a result reveal (variant = its index).
  star: (i) => {
    const f = STAR_STEPS[Math.min(Math.max(Math.floor(i), 0), STAR_STEPS.length - 1)];
    return [n(f, .24), n(f * 2, .18, { at: .01, type: 'sine', peak: .028 })];
  },
  // A count-up tick or a clock tick.
  tick: () => [n(1760, .025, { type: 'sine', peak: .028 })],
  // Something unlocked (a level, a photo).
  unlock: () => [n(659, .12), n(880, .12, { at: .08 }), n(1319, .3, { at: .16, peak: .05 })],
};

/** One audio context for all short game effects; create it on user interaction. */
export function createSoundPlayer(getAudioContext = () => globalThis.AudioContext || globalThis.webkitAudioContext) {
  let context = null;
  let enabled = false;
  let disposed = false;
  let generation = 0;
  const voices = new Set();

  function getContext() {
    if (!enabled || disposed) return null;
    try {
      if (!context || context.state === 'closed') {
        const AudioContext = getAudioContext();
        if (!AudioContext) return null;
        context = new AudioContext();
      }
      return context;
    } catch {
      return null;
    }
  }

  function resume(ctx) {
    if (!ctx) return Promise.resolve(false);
    if (ctx.state === 'running') return Promise.resolve(true);
    // Invoke resume synchronously inside the gesture, then wait before scheduling.
    // Retry on the next gesture if the browser refuses or interrupts playback.
    try {
      return Promise.resolve(ctx.resume()).then(() => ctx.state === 'running', () => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  function stopVoices() {
    for (const voice of [...voices]) {
      try { voice.oscillator.stop(); } catch {}
      voice.cleanup();
    }
  }

  function schedule(ctx, frequency, duration, requestedGeneration) {
    if (!enabled || disposed || requestedGeneration !== generation || context !== ctx || ctx.state !== 'running') return false;
    let oscillator, gain;
    const voice = {
      cleanup() {
        if (oscillator) {
          oscillator.onended = null;
          try { oscillator.disconnect(); } catch {}
        }
        if (gain) { try { gain.disconnect(); } catch {} }
        voices.delete(voice);
      },
    };
    const note = typeof frequency === 'object' ? frequency : { frequency, duration };
    try {
      oscillator = ctx.createOscillator();
      voice.oscillator = oscillator;
      gain = ctx.createGain();
      // Triangle with a 6 ms attack: rounder than a bare sine beep, no click.
      oscillator.type = note.type || 'triangle';
      oscillator.frequency.value = note.frequency;
      const now = ctx.currentTime + (note.at || 0),
        peak = note.peak ?? .07,
        attack = Math.min(.006, note.duration / 4);
      if (note.glideTo && oscillator.frequency.exponentialRampToValueAtTime) {
        oscillator.frequency.setValueAtTime(note.frequency, now);
        oscillator.frequency.exponentialRampToValueAtTime(note.glideTo, now + note.duration);
      }
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + attack);
      gain.gain.exponentialRampToValueAtTime(.001, now + note.duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.onended = voice.cleanup;
      voices.add(voice);
      oscillator.start(now);
      oscillator.stop(now + note.duration);
      return true;
    } catch {
      try { oscillator?.stop(); } catch {}
      voice.cleanup();
      return false;
    }
  }

  return {
    setEnabled(value) {
      const next = Boolean(value);
      if (next === enabled) return;
      enabled = next;
      generation++;
      if (!enabled) stopVoices();
    },
    unlock() {
      return resume(getContext());
    },
    play(frequency = 520, duration = .07) {
      if (!Number.isFinite(frequency) || frequency <= 0 || !Number.isFinite(duration) || duration <= 0) return Promise.resolve(false);
      const ctx = getContext();
      const requestedGeneration = generation;
      if (!ctx) return Promise.resolve(false);
      if (ctx.state === 'running') return Promise.resolve(schedule(ctx, frequency, duration, requestedGeneration));
      return resume(ctx).then(ready => ready && schedule(ctx, frequency, duration, requestedGeneration));
    },
    /**
     * A named sound shared by every game (see CUES). variant: e.g. the star index,
     * so each star of a reveal sounds a step higher.
     */
    cue(name, variant = 0) {
      const recipe = CUES[name];
      if (!recipe) return Promise.resolve(false);
      const notes = recipe(Number(variant) || 0);
      const ctx = getContext();
      const requestedGeneration = generation;
      if (!ctx) return Promise.resolve(false);
      const run = () => notes.map(n => schedule(ctx, n, n.duration, requestedGeneration)).every(Boolean);
      if (ctx.state === 'running') return Promise.resolve(run());
      return resume(ctx).then(ready => ready && run());
    },
    dispose() {
      disposed = true;
      enabled = false;
      generation++;
      stopVoices();
      const old = context;
      context = null;
      if (old && old.state !== 'closed') {
        try { Promise.resolve(old.close()).catch(() => {}); } catch {}
      }
    },
  };
}
