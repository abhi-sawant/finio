import type { HeroExtraProps, HeroInfo } from './hero-info';

/**
 * Patang's hero pieces (themes/patang.css). Two slots:
 *
 * - `scene`  — a tissue-paper kite in the hero's top-right corner: four translucent panels that
 *   multiply where they overlap (screen in dark), a straight spine and a bowed kaman, drawn as
 *   plain geometry;
 * - `footer` — the firki and manja: the ring around the spool is the budget still left, and the
 *   string runs out to a small kite that flies as high as the days still to go. A caption row
 *   restates the spend and the days, because the theme hides `.hero-budget` in its favour.
 *
 * Every piece is wrapped in `.only-patang` and is `aria-hidden` — the hero's text and its real
 * progressbar (kept, visually hidden) already say all of it. Draws from `info` only.
 */
export function PatangExtra({ slot, info }: HeroExtraProps) {
  if (slot === 'scene') return <Kite />;
  if (slot === 'footer') return <Manja info={info} />;
  return null;
}

function Kite() {
  return (
    <svg className="only-patang patang-kite" viewBox="0 0 200 200" aria-hidden focusable="false">
      <g className="patang-tissue">
        <path d="M100 4 100 100 4 100z" className="pt-mag" />
        <path d="M100 4 196 100 100 100z" className="pt-saff" />
        <path d="M4 100 100 100 100 196z" className="pt-vio" />
        <path d="M196 100 100 100 100 196z" className="pt-cyan" />
      </g>
      <g className="patang-tissue patang-tissue-two">
        <path d="M152 70 196 114 152 158 108 114z" className="pt-green" />
      </g>
      <path className="patang-spine" d="M100 4V196M4 100Q100 52 196 100" />
      <path className="patang-edge" d="M100 4 196 100 100 196 4 100z" />
    </svg>
  );
}

const R = 14;
const C = 2 * Math.PI * R;

function Manja({ info }: { info: HeroInfo }) {
  const left = Math.min(Math.max(100 - info.spentPercent, 0), 100);
  const total = Math.max(info.totalDays, 1);
  const days = Math.min(Math.max(info.daysLeft, 0), total);
  // The kite flies higher (smaller y) the more of the period is still to come.
  const ky = 58 - (days / total) * 46;
  return (
    <div className="only-patang patang-manja" aria-hidden>
      <svg viewBox="0 0 300 72" focusable="false">
        <circle cx="22" cy="50" r={R} className="pm-track" />
        <circle
          cx="22"
          cy="50"
          r={R}
          className="pm-ring"
          strokeDasharray={`${((C * left) / 100).toFixed(2)} ${C.toFixed(2)}`}
          transform="rotate(-90 22 50)"
        />
        <circle cx="22" cy="50" r="6" className="pm-hub" />
        <path d="M22 36v28M8 50h28" className="pm-axle" />
        <path
          className="pm-string"
          pathLength={100}
          d={`M34 42Q170 ${(ky + 26).toFixed(1)} 276 ${(ky + 6).toFixed(1)}`}
        />
        <g transform={`translate(282 ${ky.toFixed(1)})`}>
          <g className="pm-fly">
            <path d="M0 -10 8 0 0 10 -8 0z" className="pm-kite" />
            <path d="M0 -10V10M-8 0H8" className="pm-sticks" />
            <path d="M0 10q-3 6 2 10" className="pm-tail" />
          </g>
        </g>
      </svg>
      <p className="patang-manja-cap">
        <span>
          Spent {info.spentText} of {info.limitText}
        </span>
        <span>
          {info.daysLeft} day{info.daysLeft === 1 ? '' : 's'} to go
        </span>
      </p>
    </div>
  );
}
