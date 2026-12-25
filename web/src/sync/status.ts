/** The Sync section's status line and rows (spec/sync-ui.md sections 2 and 3). Pure. */
import { formatShortDate, formatTime } from '@/utils/formatters';
import { ATTENTION, type Outcome, type OutcomeStatus } from './controller';

/** "1 change", "3 changes". */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  return `${formatShortDate(iso)}, ${formatTime(iso)}`;
}

export type StatusAction = 'signIn' | 'choose' | 'review' | 'passphrase' | 'turnOnAgain' | 'reload';

export const ACTION_LABELS: Record<StatusAction, string> = {
  signIn: 'Sign in again',
  choose: 'Choose',
  review: 'Review',
  passphrase: 'Enter passphrase',
  turnOnAgain: 'Turn on again',
  reload: 'Reload',
};

export interface StatusInput {
  running: boolean;
  online: boolean;
  /** The server says it has no sync. */
  unsupported: boolean;
  expired: boolean;
  last: Outcome | null;
  pending: number;
  syncedAt?: string;
  now: Date;
}

export interface StatusView {
  title: string;
  second?: string;
  action?: StatusAction;
  attention: boolean;
  /** Sync now, Change passphrase and Reset sync make sense. */
  manage: boolean;
}

/** The state that matters, first match first; `null` when nothing is wrong. */
function problem(input: StatusInput): OutcomeStatus | null {
  const status = input.last?.status;
  if (input.unsupported || status === 'unsupported') return 'unsupported';
  if (input.expired || status === 'expired') return 'expired';
  const asking = [
    'join',
    'confirmDeletions',
    'locked',
    'keyChanged',
    'removed',
    'update',
    'storage',
    'full',
  ] as const;
  const found = asking.find((s) => s === status);
  if (found) return found;
  if (!input.online || status === 'offline') return 'offline';
  if (status === 'busy') return 'busy';
  if (status === 'failed' || status === 'retry') return 'failed';
  return null;
}

export function statusView(input: StatusInput): StatusView {
  const { last, pending, syncedAt, now } = input;
  const state = problem(input);
  const lastSynced = syncedAt ? `Last synced ${ago(syncedAt, now)}` : undefined;
  const waiting = `${count(pending, 'change')} waiting`;
  const attention = !!state && ATTENTION.has(state);
  const manage = !state || ['offline', 'busy', 'failed', 'storage', 'full'].includes(state);
  const view = (title: string, second?: string, action?: StatusAction): StatusView => ({
    title,
    ...(second ? { second } : {}),
    ...(action ? { action } : {}),
    attention,
    manage,
  });

  if (input.running) return view('Syncing…');
  switch (state) {
    case 'unsupported':
      return view("This server doesn't support sync.");
    case 'expired':
      return view('Sync paused. Your session expired.', undefined, 'signIn');
    case 'join':
      return view(
        'Choose what to keep on this device',
        'Nothing is synced until you choose.',
        'choose',
      );
    case 'confirmDeletions': {
      const n = last?.status === 'confirmDeletions' ? last.count : 0;
      return view(
        'Waiting for your answer',
        `${count(n, 'deletion')} ${n === 1 ? "hasn't" : "haven't"} synced.`,
        'review',
      );
    }
    case 'locked':
      return view('Enter your passphrase to sync', undefined, 'passphrase');
    case 'keyChanged':
      return view('Sync was reset on another device', 'Enter the new passphrase.', 'passphrase');
    case 'removed':
      return view(
        'The synced data was deleted',
        'Sync is paused. Nothing on this device changed.',
        'turnOnAgain',
      );
    case 'update':
      return view('Update Finio to keep syncing', 'Your data is safe on this device.', 'reload');
    case 'storage':
      return view("Couldn't save on this device", 'Free up some space, then tap Sync now.');
    case 'full':
      return view('Sync storage is full', waiting);
    case 'offline':
      return view(pending ? `Offline, ${waiting}` : 'Offline', lastSynced);
    case 'busy':
      return view('Waiting to sync', 'The server is busy. Trying again soon.');
    case 'failed':
      return view("Couldn't sync", `Trying again soon.${pending ? ` ${waiting}.` : ''}`);
    default:
      if (pending) return view(waiting, lastSynced);
      return view(syncedAt ? `Up to date · ${ago(syncedAt, now)}` : 'Not synced yet');
  }
}
