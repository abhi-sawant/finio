import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  ChevronRight,
  CircleCheck,
  CloudOff,
  KeyRound,
  ListChecks,
  RefreshCw,
  RotateCcw,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useConfirm } from '@/components/ui/use-confirm';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import {
  checkSyncAvailability,
  fetchSyncState,
  syncController,
  syncNow,
  syncStatus,
  turnOffSync,
} from '@/services/sync';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import { useSyncStore } from '@/store/useSyncStore';
import { syncErrorMessage } from '@/sync/errors';
import { ACTION_LABELS, count, type StatusAction } from '@/sync/status';
import { cn } from '@/lib/utils';
import { SettingsGroup } from './SettingsGroup';

function Row({
  icon: Icon,
  title,
  subtitle,
  onClick,
  disabled,
  destructive,
}: {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 text-left transition-colors disabled:opacity-60"
    >
      <Icon
        size={18}
        aria-hidden="true"
        className={cn('shrink-0', destructive ? 'text-destructive' : 'text-muted-foreground')}
      />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm font-medium', destructive && 'text-destructive')}>
          {title}
        </span>
        {subtitle && <span className="text-muted-foreground block text-xs">{subtitle}</span>}
      </span>
    </button>
  );
}

function Card({ children }: { children: ReactNode }) {
  return (
    <SettingsGroup
      title="Sync"
      description="Each change is sent within seconds, so your devices stay the same. Only the latest version is kept."
    >
      <div className="card-elevated divide-border divide-y overflow-hidden rounded-md">
        {children}
      </div>
    </SettingsGroup>
  );
}

/** Settings → Backup & sync → Sync (spec/sync-ui.md sections 1 to 3). */
export function SyncSection() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const signedIn = useAuthStore((s) => !!s.token);
  const available = useSyncStore((s) => s.available);
  const linked = useSyncStore((s) => s.linked);
  const running = useSyncStore((s) => s.running);
  const conflicts = useSyncStore((s) => s.conflicts.length);
  const tooLarge = useSyncStore((s) => s.tooLarge.length);
  const view = useSyncStatus();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    void checkSyncAvailability();
    void syncController.refresh();
  }, []);

  if (!signedIn) {
    if (available !== 'yes') return null;
    return (
      <Card>
        <Row
          icon={RefreshCw}
          title="Sync between your devices"
          subtitle="Sign in to use sync."
          onClick={() => navigate('/login')}
        />
      </Card>
    );
  }

  const turnOnSync = async () => {
    setChecking(true);
    try {
      const state = await fetchSyncState();
      useSyncStore.getState().open(state ? { kind: 'passphrase' } : { kind: 'setUp' });
    } catch (err) {
      toast.error(syncErrorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  if (!linked) {
    if (available !== 'yes') return null;
    return (
      <Card>
        <Row
          icon={RefreshCw}
          title="Turn on sync"
          subtitle={checking ? 'Checking…' : 'Keep your devices up to date. Always encrypted.'}
          disabled={checking || running}
          onClick={turnOnSync}
        />
      </Card>
    );
  }

  const act = (action: StatusAction) => {
    const { last, open } = useSyncStore.getState();
    switch (action) {
      case 'signIn':
        return navigate('/login');
      case 'choose':
        if (last?.status === 'join') open({ kind: 'join', preview: last.preview });
        return;
      case 'review':
        return open({ kind: 'deletions' });
      case 'passphrase':
        return open({
          kind: 'passphrase',
          renew: last?.status === 'keyChanged' || useBackupCryptoStore.getState().passphraseStale,
        });
      case 'turnOnAgain':
        return open({ kind: 'setUp' });
      case 'reload':
        return window.location.reload();
    }
  };

  const turnOff = async () => {
    const pending = (await syncStatus().catch(() => null))?.pending ?? 0;
    const ok = await confirm({
      title: 'Turn off sync on this device?',
      description: `${
        pending
          ? `${count(pending, 'change')} ${pending === 1 ? "hasn't" : "haven't"} synced yet. `
          : ''
      }Your data stays on this device. Your other devices keep syncing, and the synced data stays on the server.`,
      confirmLabel: 'Turn off',
    });
    if (!ok) return;
    try {
      await turnOffSync();
      toast.success('Sync is off on this device');
    } catch (err) {
      toast.error(syncErrorMessage(err));
    }
  };

  const open = useSyncStore.getState().open;
  const supported = available !== 'no';
  const StatusIcon = view.attention ? AlertTriangle : supported ? CircleCheck : CloudOff;

  return (
    <Card>
      <div className="flex items-center gap-3 p-4" role="status">
        <StatusIcon
          size={18}
          aria-hidden="true"
          className={cn('shrink-0', view.attention ? 'text-warning' : 'text-muted-foreground')}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{view.title}</p>
          {view.second && <p className="text-muted-foreground text-xs">{view.second}</p>}
        </div>
      </div>
      {view.action && supported && (
        <Row
          icon={ChevronRight}
          title={<span className="text-primary">{ACTION_LABELS[view.action]}</span>}
          onClick={() => act(view.action!)}
        />
      )}
      {view.manage && supported && (
        <Row icon={RefreshCw} title="Sync now" disabled={running} onClick={() => void syncNow()} />
      )}
      {supported && conflicts > 0 && (
        <Row
          icon={ListChecks}
          title="Changed on both devices"
          subtitle={count(conflicts, 'record')}
          onClick={() => open({ kind: 'conflicts' })}
        />
      )}
      {supported && tooLarge > 0 && (
        <Row
          icon={AlertTriangle}
          title="Too large to sync"
          subtitle={`${count(tooLarge, 'record')} ${tooLarge === 1 ? 'stays' : 'stay'} on this device only.`}
          onClick={() => open({ kind: 'tooLarge' })}
        />
      )}
      {view.manage && supported && (
        <Row icon={KeyRound} title="Change passphrase" onClick={() => open({ kind: 'change' })} />
      )}
      <Row icon={Smartphone} title="Turn off on this device" onClick={() => void turnOff()} />
      {view.manage && supported && (
        <Row
          icon={RotateCcw}
          title="Reset sync"
          destructive
          onClick={() => open({ kind: 'reset' })}
        />
      )}
    </Card>
  );
}
