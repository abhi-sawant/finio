import { useEffect } from 'react';
import { refreshNotificationSchedule } from '@/services/notifications';
import { useFinanceStore } from '@/store/useFinanceStore';

/** Long enough to cover a burst of edits, short enough to beat closing the app. */
const DEBOUNCE_MS = 1000;

/**
 * Rebuilds the reminder schedule after the data behind it changes, so a bill that was just paid or
 * deleted is not announced later. Call from `App()`: edits happen on screens outside `Layout`.
 */
export function useReminderSync(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useFinanceStore.subscribe((state, previous) => {
      // The first load is `Layout`'s job, after it has posted what is due.
      if (!previous.isHydrated) return;
      const changed =
        state.transactions !== previous.transactions ||
        state.recurring !== previous.recurring ||
        state.budgets !== previous.budgets ||
        state.accounts !== previous.accounts ||
        state.debtEntries !== previous.debtEntries ||
        state.settings !== previous.settings;
      if (!changed) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refreshNotificationSchedule(), DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);
}
