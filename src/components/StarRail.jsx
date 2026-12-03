import React from 'react';

/**
 * Three-star progress rail (from Thơm Lấp Lánh), shared by games.
 * progress: 0–100 fill. milestones: [{ label, caption, reached, position (0–100), title?, ariaLabel? }].
 * Styles: src/styles/16-thom-diamond.css (.tkc-star-rail and friends).
 */
const SHAPES = {
  star: 'M50 5 64 33 95 38 73 60 78 92 50 77 22 92 27 60 5 38 36 33Z',
  crown: 'M8 78 14 26 34 50 50 14 66 50 86 26 92 78Z M10 84H90V94H10Z',
};
export default function StarRail({ progress, milestones, label, valueText, className = '', icon = 'star' }) {
  return (
    <div className={('tkc-star-rail ' + className).trim()}>
      <div
        className="tkc-score-track" role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={valueText}
      >
        <span className="tkc-score-track-fill" style={{ width: `${progress}%` }} />
      </div>
      {milestones.map((m) => (
        <div
          key={m.label}
          className={`tkc-rail-milestone ${m.reached ? 'reached' : ''}`}
          style={{ left: `${m.position}%` }}
          title={m.title || `${m.label}: ${m.caption}`}
        >
          <svg className="tkc-score-star" viewBox="0 0 100 100" role="img" aria-label={m.ariaLabel || `${m.label}: ${m.caption}`}>
            <path d={SHAPES[icon] || SHAPES.star} />
          </svg>
          {m.caption && <small>{m.caption}</small>}
        </div>
      ))}
    </div>
  );
}
