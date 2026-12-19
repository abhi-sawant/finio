import { cn } from '@/lib/utils';

/*
 * Signature pieces that belong to one visual theme each (src/themes/*.css). They are always in the
 * DOM — only the matching theme shows them (`.only-<theme>` in themes/base.css) — which keeps the
 * Mudra markup untouched and avoids a theme check in every page. All are decorative or restate
 * text that is already on screen, so they are `aria-hidden`.
 */

const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

/**
 * Shunya: the period as a hairline of day ticks with today marked, and spend drawn on the same
 * axis. Spend short of the "today" mark reads as under pace without a word of copy.
 */
export function MonthLine({
  elapsed,
  spent,
  className,
}: {
  /** 0–1, how far through the budget period today is. */
  elapsed: number;
  /** 0–100, how much of the budget is spent. */
  spent: number;
  className?: string;
}) {
  const e = clamp01(elapsed) * 100;
  const underPace = spent <= e;
  return (
    <div className={cn('only-shunya month-line', className)} aria-hidden>
      <div className="month-line-now" style={{ left: `${e}%` }}>
        <span>Today</span>
      </div>
      <div className="month-line-days">
        {Array.from({ length: 31 }, (_, i) => (
          <i key={i} data-key={i === 0 || i === 14 || i === 30 ? '' : undefined} />
        ))}
      </div>
      <div className="month-line-spend">
        <i style={{ width: `${Math.min(Math.max(spent, 0), 100)}%` }} />
      </div>
      <p data-pace={underPace ? 'under' : 'over'}>{underPace ? 'Under pace' : 'Ahead of pace'}</p>
    </div>
  );
}

// Each theme's hero pieces live in ./extras/<theme>.tsx and render in the hero's scene, figure and
// footer slots (see ./extras/hero-info.ts). Each wraps itself in `.only-<theme>`, so all four
// are rendered and only the active theme's shows.
import type { HeroExtraProps } from './extras/hero-info';
import { BidriExtra } from './extras/bidri';
import { DabbaExtra } from './extras/dabba';
import { KhilonaExtra } from './extras/khilona';
import { PatangExtra } from './extras/patang';

export type { HeroInfo } from './extras/hero-info';

export function HeroThemeExtras(props: HeroExtraProps) {
  return (
    <>
      <BidriExtra {...props} />
      <KhilonaExtra {...props} />
      <DabbaExtra {...props} />
      <PatangExtra {...props} />
    </>
  );
}
