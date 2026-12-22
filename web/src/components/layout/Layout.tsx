import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { syncFromOtherWindows } from '@/store/financeStorage';
import { useLongPress } from '@/hooks/useLongPress';
import { useToday } from '@/hooks/useToday';
import { useScrollingDown } from '@/hooks/useScrollingDown';
import { formatCurrency } from '@/utils/formatters';
import { isSessionExpiredError } from '@/services/api';
import { autoBackupIfNeeded, autoLocalBackupIfNeeded } from '@/services/backup';
import { refreshNotificationSchedule, runDueNotifications } from '@/services/notifications';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { TemplateList } from '@/components/transactions/TemplateList';
import type { TransactionTemplate } from '@/types';
import { Sidebar } from './Sidebar';
import { navTabs, moreNavItems, isTabActive } from './navItems';

export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const isHydrated = useFinanceStore((s) => s.isHydrated);
  const processRecurring = useFinanceStore((s) => s.processRecurring);
  const processMaturities = useFinanceStore((s) => s.processMaturities);
  const captureNetWorthSnapshots = useFinanceStore((s) => s.captureNetWorthSnapshots);
  const isAuthLoaded = useAuthStore((s) => s.isLoaded);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const deleteTransaction = useFinanceStore((s) => s.deleteTransaction);
  const bulkDeleteTransactions = useFinanceStore((s) => s.bulkDeleteTransactions);

  const fabRef = useRef<HTMLButtonElement>(null);
  // The FAB would cover the primary action on these screens (Accounts has its own add button).
  const hideFab =
    location.pathname === '/accounts' ||
    location.pathname === '/tools' ||
    location.pathname.startsWith('/settings');
  const toolsActive =
    location.pathname === '/tools' ||
    moreNavItems.some((i) => location.pathname.startsWith(i.path));
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const scrollingDown = useScrollingDown();
  const { firedRef: fabLongPressFiredRef, handlers: fabLongPressHandlers } = useLongPress(() =>
    setTemplatesOpen(true),
  );

  const handleFabClick = () => {
    if (fabLongPressFiredRef.current) {
      fabLongPressFiredRef.current = false;
      return;
    }
    navigate('/add-transaction');
  };

  const handleUseTemplate = (template: TransactionTemplate) => {
    const newId = addTransaction({
      type: template.type,
      amount: template.amount,
      accountId: template.accountId,
      ...(template.toAccountId ? { toAccountId: template.toAccountId } : {}),
      categoryId: template.categoryId,
      date: new Date().toISOString(),
      note: template.note,
      ...(template.merchant ? { merchant: template.merchant } : {}),
      labels: template.labels,
      ...(template.splits ? { splits: template.splits } : {}),
    });
    setTemplatesOpen(false);
    toast.success(`Added "${template.name}"`, {
      action: { label: 'Undo', onClick: () => deleteTransaction(newId) },
    });
  };

  /**
   * Everything that falls due with time: recurring charges, then deposit maturities (so an RD's last
   * installment is in before its payout), then the snapshot of any month that has closed, then the
   * reminders (so a bill just posted isn't announced as upcoming). Safe to repeat; it does nothing
   * when nothing is due.
   */
  const runDueWork = useCallback(() => {
    // Posts silently, so the toast doubles as the "recurring inbox" — a lightweight review step
    // that lets a wrong amount or a stale rule be undone before it's noticed anywhere else.
    const generated = processRecurring();
    if (generated.length > 0) {
      const ids = generated.map((t) => t.id);
      toast.success(
        `Added ${generated.length} recurring transaction${generated.length === 1 ? '' : 's'}`,
        { action: { label: 'Undo', onClick: () => bulkDeleteTransactions(ids) } },
      );
    }

    // No Undo: maturity is a fact, not a guess.
    const { accounts, settings } = useFinanceStore.getState();
    for (const tx of processMaturities()) {
      if (tx.type !== 'transfer') continue;
      const deposit = accounts.find((a) => a.id === tx.accountId);
      const target = accounts.find((a) => a.id === tx.toAccountId);
      toast.success(
        `${deposit?.type === 'rd' ? 'RD' : 'FD'} "${deposit?.name ?? ''}" matured — ${formatCurrency(tx.amount, false, settings.hideAmounts)} credited to ${target?.name ?? 'its account'}`,
      );
    }

    captureNetWorthSnapshots();
    void refreshNotificationSchedule();
  }, [processRecurring, processMaturities, captureNetWorthSnapshots, bulkDeleteTransactions]);

  useEffect(() => {
    if (isHydrated) runDueWork();
  }, [isHydrated, runDueWork]);

  // An installed app can stay open for days, so look again when the day changes and whenever the
  // user comes back. Only the focused window does it: two open at midnight would both post the rent.
  const today = useToday();
  useEffect(() => {
    if (!isHydrated) return;
    const onReturn = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      syncFromOtherWindows();
      runDueWork();
    };
    onReturn();
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [isHydrated, today, runDueWork]);

  // Trigger an auto cloud backup (24h cadence) once both stores are ready.
  useEffect(() => {
    if (!isHydrated || !isAuthLoaded) return;
    autoBackupIfNeeded().catch((err) => {
      // Other failures (offline, server hiccup) are retried next launch. An expired login never
      // heals on its own, so tell the user instead of letting backups silently stop.
      if (isSessionExpiredError(err)) {
        toast.error('Cloud backup stopped — your session expired', {
          id: 'session-expired',
          description: 'Sign in again to resume automatic backups.',
          duration: Infinity,
          action: { label: 'Sign in', onClick: () => navigate('/login') },
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when stores are ready
  }, [isHydrated, isAuthLoaded]);

  // Trigger a local auto-backup download (once per day) for non-logged-in users.
  useEffect(() => {
    if (!isHydrated || !isAuthLoaded) return;
    autoLocalBackupIfNeeded();
  }, [isHydrated, isAuthLoaded]);

  // Coming back to a backgrounded tab is the other moment a reminder can land. Only the cheap
  // "show what's due" pass runs here — one IndexedDB read when there is nothing to do.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') runDueNotifications();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  return (
    <>
      {/* Sidebar (a slim rail on tablets, full width on lg+) sits beside the content column; #root itself stays a plain
          flex-col so standalone (non-Layout) routes don't inherit a row direction meant only
          for this layout. */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <Sidebar />

        {/* Content column */}
        <div className="rail:pl-20 flex min-h-0 min-w-0 flex-1 flex-col lg:pl-60">
          <Outlet />
        </div>
      </div>

      {/* FAB — mobile only. Long-press for one-tap add from a saved template. */}
      <Popover
        open={templatesOpen && !hideFab}
        onOpenChange={(open, details) => {
          // Releasing the long-press lands on the FAB, which sits outside the popup — Base UI
          // reads that as an outside press and would close the menu the moment it opened.
          const target = (details?.event as Event | undefined)?.target;
          if (!open && target instanceof Node && fabRef.current?.contains(target)) return;
          setTemplatesOpen(open);
        }}
      >
        <button
          ref={fabRef}
          onClick={handleFabClick}
          {...fabLongPressHandlers}
          onContextMenu={(e) => {
            e.preventDefault();
            setTemplatesOpen(true);
          }}
          data-slot="fab"
          className={cn(
            'bg-coin rail:hidden fixed right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full transition-[transform,opacity] duration-200 active:scale-95 in-data-[tx-selecting]:hidden',
            hideFab && 'hidden',
            // Out of the way while reading down a list; back on the way up, or for the keyboard.
            scrollingDown &&
              !templatesOpen &&
              'pointer-events-none translate-y-6 opacity-0 focus-visible:translate-y-0 focus-visible:opacity-100',
          )}
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 5.5rem)' }}
          aria-label="Add transaction. Long-press for templates."
        >
          <Plus size={26} strokeWidth={2.4} />
        </button>
        <PopoverContent anchor={fabRef} side="top" align="end" className="w-64">
          <TemplateList onPick={handleUseTemplate} />
        </PopoverContent>
      </Popover>

      {/* Bottom Nav — mobile only */}
      <nav
        data-slot="tab-bar"
        className="pb-safe glass-chrome rail:hidden fixed right-0 left-0 z-40 flex w-full items-center border-t border-[var(--glass-border)] px-2 pt-2 shadow-[0_-12px_30px_-22px_rgb(40_26_110/0.45)]"
        style={{ bottom: 0 }}
      >
        {navTabs
          .filter((tab) => !tab.desktopOnly)
          .map((tab) => {
            const isActive = isTabActive(location.pathname, tab.path);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.path}
                to={tab.path}
                aria-current={isActive ? 'page' : undefined}
                data-slot="tab"
                className={cn(
                  'relative flex flex-1 flex-col items-center gap-1 rounded-sm px-1 py-1.5 transition-colors',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                <Icon size={20} strokeWidth={isActive ? 2.4 : 2} />
                <span
                  data-slot="tab-indicator"
                  className={cn('bg-grad-primary h-1 w-4 rounded-full', !isActive && 'opacity-0')}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium">{tab.label}</span>
              </Link>
            );
          })}
        <Link
          to="/tools"
          aria-current={location.pathname === '/tools' ? 'page' : undefined}
          data-slot="tab"
          className={cn(
            'relative flex flex-1 flex-col items-center gap-1 rounded-sm px-1 py-1.5 transition-colors',
            toolsActive ? 'text-primary' : 'text-muted-foreground',
          )}
        >
          <Wrench size={20} strokeWidth={toolsActive ? 2.4 : 2} />
          <span
            data-slot="tab-indicator"
            className={cn('bg-grad-primary h-1 w-4 rounded-full', !toolsActive && 'opacity-0')}
            aria-hidden="true"
          />
          <span className="text-xs font-medium">Tools</span>
        </Link>
      </nav>
    </>
  );
}
