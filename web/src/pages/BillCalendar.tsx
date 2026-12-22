import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useToday } from '@/hooks/useToday';
import { useTrackerMode } from '@/hooks/useTrackerMode';
import { buildBillCalendar, type BillEvent, type BillKind } from '@/utils/billCalendar';
import { formatCurrency, formatShortDate } from '@/utils/formatters';
import { normalizeWeekStartsOn } from '@/utils/period';
import { HideAmountsToggle } from '@/components/HideAmountsToggle';
import Header from '@/components/ui/header';
import { HeaderIconButton } from '@/components/ui/header-icon-button';
import Main from '@/components/ui/main';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const KIND_LABEL: Record<BillKind, string> = {
  card: 'Card bill',
  emi: 'EMI',
  bill: 'Bill',
  income: 'Income',
  transfer: 'Transfer',
  maturity: 'Deposit matures',
};

/** Money leaving, money arriving, and money only changing places. */
const DOT: Record<BillKind, string> = {
  card: 'bg-destructive',
  emi: 'bg-primary',
  bill: 'bg-primary',
  income: 'bg-positive',
  maturity: 'bg-positive',
  transfer: 'bg-muted-foreground',
};

function caption(event: BillEvent): string {
  const kind = KIND_LABEL[event.kind];
  if (event.state === 'overdue') return `${kind} · overdue`;
  if (event.estimate) return `${kind} · so far, statement still open`;
  if (event.state === 'due') return kind;
  return `${kind} · ${event.kind === 'income' || event.kind === 'maturity' ? 'received' : 'paid'}`;
}

export default function BillCalendar() {
  const navigate = useNavigate();
  const today = useToday();
  const trackerMode = useTrackerMode();
  const accounts = useFinanceStore((s) => s.accounts);
  const transactions = useFinanceStore((s) => s.transactions);
  const recurring = useFinanceStore((s) => s.recurring);
  const loans = useFinanceStore((s) => s.loans);
  const loanPrepayments = useFinanceStore((s) => s.loanPrepayments);
  const categories = useFinanceStore((s) => s.categories);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const weekStartsOn = normalizeWeekStartsOn(useFinanceStore((s) => s.settings.weekStartsOn));

  const [monthOffset, setMonthOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const calendar = useMemo(
    () =>
      buildBillCalendar({
        accounts,
        transactions,
        recurring,
        loans,
        loanPrepayments,
        categories,
        now: new Date(),
        monthOffset,
        weekStartsOn,
        includeCards: !trackerMode,
      }),
    // `today` is what makes this refresh when the day changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      today,
      accounts,
      transactions,
      recurring,
      loans,
      loanPrepayments,
      categories,
      monthOffset,
      weekStartsOn,
      trackerMode,
    ],
  );

  const money = (value: number) => formatCurrency(value, false, hideAmounts);
  const go = (delta: number) => {
    setMonthOffset((o) => o + delta);
    setSelected(null);
  };
  const shown = selected ? calendar.events.filter((e) => e.day === selected) : calendar.events;
  const days = [...new Set(shown.map((e) => e.day))];

  return (
    <>
      <Header innerClassName="rail:max-w-2xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">Bill calendar</h1>
        <HideAmountsToggle />
      </Header>

      <Main className="rail:max-w-2xl">
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={() => go(-1)}
            className="hover:bg-muted text-muted-foreground flex size-11 items-center justify-center rounded-full transition-colors"
            aria-label="Previous month"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            onClick={() => go(-monthOffset)}
            disabled={monthOffset === 0}
            title={monthOffset === 0 ? undefined : 'Back to this month'}
            className="min-h-11 min-w-36 text-center text-lg font-bold"
          >
            {calendar.label}
          </button>
          <button
            onClick={() => go(1)}
            className="hover:bg-muted text-muted-foreground flex size-11 items-center justify-center rounded-full transition-colors"
            aria-label="Next month"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <section className="card-elevated rounded-md p-3" aria-label={calendar.label}>
          <div className="mx-auto w-full max-w-md">
            <div className="mb-1 grid grid-cols-7 gap-1" aria-hidden>
              {WEEKDAYS.map((_, i) => (
                <span key={i} className="text-muted-foreground text-center text-xs font-medium">
                  {WEEKDAYS[(i + weekStartsOn) % 7]}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {calendar.weeks.flat().map((day) => {
                if (!day.inMonth) return <span key={day.key} aria-hidden />;
                const isSelected = selected === day.key;
                const content = (
                  <>
                    {day.date.getDate()}
                    <span className="flex h-1.5 gap-0.5" aria-hidden>
                      {day.events.slice(0, 3).map((e) => (
                        <span
                          key={e.id}
                          className={`size-1.5 rounded-full ${isSelected ? 'bg-white' : DOT[e.kind]} ${e.state === 'done' ? 'opacity-40' : ''}`}
                        />
                      ))}
                    </span>
                  </>
                );
                const className = `flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-medium ${day.isToday ? 'ring-primary ring-2' : ''}`;
                return day.events.length === 0 ? (
                  <span key={day.key} className={`${className} text-muted-foreground`}>
                    {content}
                  </span>
                ) : (
                  <button
                    key={day.key}
                    onClick={() => setSelected(isSelected ? null : day.key)}
                    aria-pressed={isSelected}
                    aria-label={`${formatShortDate(day.date)}, ${day.events.length} item${day.events.length === 1 ? '' : 's'}`}
                    className={`${className} ${isSelected ? 'bg-grad-primary text-white' : 'bg-muted/60 hover:bg-muted'}`}
                  >
                    {content}
                  </button>
                );
              })}
            </div>
          </div>

          <dl className="border-border mt-3 grid grid-cols-2 gap-3 border-t pt-3 text-center">
            <div>
              <dt className="text-muted-foreground text-xs font-medium">Still to pay</dt>
              <dd className="text-sm font-semibold">{money(calendar.toPay)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs font-medium">Still to come in</dt>
              <dd className="text-positive text-sm font-semibold">{money(calendar.toReceive)}</dd>
            </div>
          </dl>
        </section>

        {selected && (
          <button
            onClick={() => setSelected(null)}
            className="text-primary -my-2 min-h-11 self-start text-xs font-medium"
          >
            Show the whole month
          </button>
        )}

        {days.map((day) => (
          <section key={day} aria-label={formatShortDate(day)}>
            <h2 className="text-muted-foreground ps-2 pb-1.5 text-xs font-medium">
              {formatShortDate(day)}
            </h2>
            <div className="card-elevated divide-border divide-y overflow-hidden rounded-md">
              {shown
                .filter((e) => e.day === day)
                .map((e) => (
                  <button
                    key={e.id}
                    onClick={() => navigate(e.url)}
                    className="hover:bg-muted/40 flex w-full items-center gap-3 px-3 py-3 text-left transition-colors"
                  >
                    <span className={`size-2 shrink-0 rounded-full ${DOT[e.kind]}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{e.title}</span>
                      <span
                        className={`block text-xs ${e.state === 'overdue' ? 'text-destructive font-medium' : 'text-muted-foreground'}`}
                      >
                        {caption(e)}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-sm font-semibold ${
                        e.kind === 'income' || e.kind === 'maturity'
                          ? 'text-positive'
                          : e.kind === 'transfer'
                            ? 'text-muted-foreground'
                            : ''
                      } ${e.state === 'done' ? 'opacity-60' : ''}`}
                    >
                      {money(e.amount)}
                    </span>
                  </button>
                ))}
            </div>
          </section>
        ))}
        {calendar.events.length === 0 && (
          <p className="text-muted-foreground py-8 text-center text-sm">
            Nothing due in {calendar.label}. Recurring rules, loans, deposits and cards with a
            statement cycle show up here.
          </p>
        )}
      </Main>
    </>
  );
}
