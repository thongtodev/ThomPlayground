import React from 'react';

// Chim cá: the name Thơm gave his fans. On the stage they are two little mascots, the other way
// round: a crowned whale flying over a cloud (a fish in the sky, left) and a round bird bobbing in
// the waves (a bird at sea, right). Both turn to face the road. The cloud and the waves are drawn
// here, in front of the pictures, with the same dark brown line as the drawings.
// They jump at a combo milestone (25, 50, 75, then every 100) and on a fanchant heart (HighwayStage
// sends hearts up from them too), nap while paused and jump for joy at the bow; otherwise they only
// float gently. Decorative only (aria-hidden).
const LINE = '#3b2a2a';

function Cloud() {
  return (
    <svg viewBox="0 0 160 60" className="nh-mascot-front nh-mascot-cloud">
      <path
        d="M14 50 C2 50 2 32 16 32 C14 18 34 12 44 22 C50 8 74 6 82 20 C92 10 114 14 114 28 C128 22 146 30 140 44 C152 46 150 56 138 56 L20 56 C10 56 8 50 14 50 Z"
        fill="#fafaf6"
        stroke={LINE}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path d="M34 42 q8 -6 16 0 M92 40 q8 -6 16 0" fill="none" stroke="#c9d6ea" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

function Waves() {
  return (
    <svg viewBox="0 0 160 60" className="nh-mascot-front nh-mascot-sea">
      <path
        className="nh-mascot-wave-back"
        d="M22 30 q-14 -2 -12 -14 q12 -6 18 8 q12 -12 24 0 t24 0 t24 0 t24 0 t24 0 t24 0 V66 H6 Q14 50 22 30 Z"
        fill="#8fc3e6"
        stroke={LINE}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        className="nh-mascot-wave-front"
        d="M4 44 q-12 -2 -10 -13 q12 -5 18 7 q12 -12 24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 V66 H-8 Q-2 56 4 44 Z"
        fill="#5b8fc7"
        stroke={LINE}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path d="M24 50 q6 -4 12 0 M92 54 q6 -4 12 0" fill="none" stroke="#fafaf6" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const MASCOTS = [
  { id: 'whale', src: '/note-highway/mascot-whale.webp', Front: Cloud },
  { id: 'bird', src: '/note-highway/mascot-bird.webp', Front: Waves },
];

/** mood: idle | happy | sleep | cheer; beat restarts the jump. At Christmas both wear a Santa hat. */
export default function Mascots({ mood = 'idle', beat = 0, theme = 'concert' }) {
  return (
    <div className={'nh-mascots is-' + mood} aria-hidden="true">
      {MASCOTS.map(({ id, src, Front }) => (
        <div key={id} className={'nh-mascot nh-mascot-' + id}>
          <div key={mood === 'happy' ? mood + beat : mood} className="nh-mascot-move">
            <div className="nh-mascot-figure">
              <img className="nh-mascot-body" alt="" decoding="async" src={src} />
              {theme === 'christmas' && <img className="nh-mascot-hat" alt="" decoding="async" src="/note-highway/stages/mascot-santa-hat.webp" />}
            </div>
            <Front />
            {mood === 'sleep' && <span className="nh-mascot-zz">z z</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
