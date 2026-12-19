import type { HeroExtraProps } from './hero-info';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * Dabba's hero pieces (themes/dabba.css), drawn from `info` only:
 *
 * - `scene`: the lid's route code. A dabbawala paints a short code on each tiffin lid; the hero
 *   carries the budget period's code (e.g. DEC26), with the day count beside it.
 * - `footer`: budget progress as an enamel stripe brushed along the tier rim, with a painted tick
 *   where today sits. It stands in for `.hero-bar` visually; the accessible bar stays in the DOM.
 *
 * Every piece is wrapped in `.only-dabba` and is `aria-hidden`: it restates the hero's text.
 */
export function DabbaExtra({ slot, info }: HeroExtraProps) {
  if (slot === 'scene') {
    const start = info.periodStart;
    const yy = String(start.getFullYear() % 100).padStart(2, '0');
    return (
      <div className="only-dabba dabba-lid" aria-hidden>
        <span className="dabba-day">
          Day {info.dayOfPeriod} of {info.totalDays}
        </span>
        <span className="dabba-code dabba-code-route">
          {MONTHS[start.getMonth()]}
          <i>{yy}</i>
        </span>
      </div>
    );
  }

  if (slot === 'footer') {
    const spent = Math.min(Math.max(info.spentPercent, 0), 100);
    const today = Math.min(Math.max(info.elapsed, 0), 1) * 100;
    const underPace = info.spentPercent <= today;
    const state = info.isOver ? 'over' : underPace ? 'ok' : 'ahead';
    return (
      <div className="only-dabba dabba-rim" data-state={state} aria-hidden>
        <div className="dabba-track">
          <i className="dabba-paint" style={{ width: `${spent}%` }} />
          <b className="dabba-tick" style={{ left: `${today}%` }} />
        </div>
        <p className="dabba-rim-label">
          <span>
            Spent <b>{info.spentText}</b> of {info.limitText}
          </span>
          <span className="dabba-pace">
            {info.isOver ? 'Over budget' : underPace ? 'Under pace' : 'Ahead of pace'}
          </span>
        </p>
      </div>
    );
  }

  return null;
}
