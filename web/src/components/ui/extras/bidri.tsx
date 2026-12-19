import type { HeroExtraProps } from './hero-info';

const clampPct = (n: number) => Math.min(Math.max(n, 0), 100);

/** The inlay motif in the hero's corner: a rosette with an eight-petal flower and a creeper. */
function Vine() {
  return (
    <svg className="bidri-vine" viewBox="0 0 120 120" fill="none" focusable="false">
      <circle cx="92" cy="28" r="18" />
      <circle cx="92" cy="28" r="11" />
      <circle cx="92" cy="28" r="3" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <path key={a} d="M92 10 Q97 19 92 28 Q87 19 92 10Z" transform={`rotate(${a} 92 28)`} />
      ))}
      <path d="M74 28 C60 28 56 40 56 52 C56 66 44 72 32 72 C20 72 12 82 12 96" />
      <path d="M56 52 Q46 44 48 34 Q58 40 56 52Z" />
      <path d="M42 70 Q40 58 30 56 Q30 68 42 70Z" />
      <path d="M14 88 Q4 82 6 72 Q16 78 14 88Z" />
      <circle cx="56" cy="52" r="2" />
      <circle cx="32" cy="72" r="2" />
    </svg>
  );
}

/**
 * The period's spend as a polished wire pressed into an engraved groove, one notch per day cut
 * beneath it and today marked by an inlaid diamond. It restates the hero's budget bar (which stays
 * in the DOM for screen readers), so it is aria-hidden.
 */
function Wire({ spentPercent, isOver, elapsed, totalDays, dayOfPeriod }: HeroExtraProps['info']) {
  const days = Math.max(totalDays, 1);
  const today = clampPct(elapsed * 100);
  const warn = isOver || spentPercent >= 85;
  return (
    <div className="bidri-wire" data-warn={warn ? '' : undefined}>
      <span className="bidri-today" style={{ left: `${today}%` }}>
        <em>Today</em>
        <b />
      </span>
      <div className="bidri-groove">
        <i style={{ width: `${clampPct(spentPercent)}%` }} />
      </div>
      <div className="bidri-notches">
        {Array.from({ length: days }, (_, i) => {
          const d = i + 1;
          const key = d === 1 || d === days || d % 5 === 0;
          return (
            <i
              key={d}
              data-key={key ? '' : undefined}
              data-past={d < dayOfPeriod ? '' : undefined}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * Bidri's hero pieces (themes/bidri.css). The `scene` slot carries the inlay vine and rosette in the
 * hero's corner; the `footer` slot carries the wire in its groove. Each is wrapped in `.only-bidri`
 * and is `aria-hidden`, drawing from `info` only.
 */
export function BidriExtra({ slot, info }: HeroExtraProps) {
  if (slot === 'scene') {
    return (
      <div className="only-bidri bidri-scene" aria-hidden>
        <Vine />
      </div>
    );
  }
  if (slot === 'footer') {
    return (
      <div className="only-bidri bidri-footer" aria-hidden>
        <Wire {...info} />
      </div>
    );
  }
  return null;
}
