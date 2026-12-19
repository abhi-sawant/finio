import type { CSSProperties } from 'react';
import type { HeroExtraProps } from './hero-info';

const BEADS = 10;
// Lacquered beads cycle through the four lac colours; past the limit every bead turns vermilion.
const LAC = ['var(--kh-ver)', 'var(--kh-tur)', 'var(--kh-leaf)', 'var(--kh-ind)'];

/**
 * Khilona's hero piece (themes/khilona.css): the budget as a stacking toy. Ten turned beads on a
 * spindle — lacquered beads are the share spent, bare maple beads what is left — with a peg for
 * today and the spent/pace line under it. Uses the `footer` slot only; it stands in for the shared
 * bar, which the theme keeps for screen readers. Draws from `info` only.
 */
export function KhilonaExtra({ slot, info }: HeroExtraProps) {
  if (slot !== 'footer') return null;
  const pct = Math.max(info.spentPercent, 0);
  const filled = Math.min(Math.round((pct / 100) * BEADS), BEADS);
  const hot = info.isOver || pct >= 85;
  const elapsed = Math.min(Math.max(info.elapsed, 0), 1);
  const underPace = pct <= elapsed * 100;
  return (
    <div className="only-khilona kh-hero" aria-hidden>
      <div className="kh-spindle">
        <span className="kh-rod" />
        <span className="kh-cap" data-end="l" />
        {Array.from({ length: BEADS }, (_, i) => {
          const on = i < filled;
          return (
            <i
              key={i}
              className="kh-bead"
              data-on={on ? '' : undefined}
              style={
                on
                  ? ({
                      '--c': hot ? 'var(--kh-ver)' : LAC[i % LAC.length],
                      animationDelay: `${120 + i * 70}ms`,
                    } as CSSProperties)
                  : undefined
              }
            />
          );
        })}
        <span className="kh-cap" data-end="r" />
        <span
          className="kh-peg"
          data-late={elapsed > 0.6 ? '' : undefined}
          style={{ left: `calc(14px + (100% - 28px) * ${elapsed.toFixed(3)})` }}
        >
          <span>Today</span>
        </span>
      </div>
      <p className="kh-foot">
        <span>
          Spent <b>{info.spentText}</b> of {info.limitText}
        </span>
        <span className="kh-pace" data-pace={underPace ? 'under' : 'over'}>
          {info.isOver ? 'Over budget' : underPace ? 'Under pace' : 'Ahead of pace'}
        </span>
      </p>
    </div>
  );
}
