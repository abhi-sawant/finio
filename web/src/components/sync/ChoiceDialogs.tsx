/** Own data on joining, deletions, this device or every device, and the record lists. */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';
import { SecretDialogError } from '@/components/settings/SecretDialogShell';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { confirmSyncDeletions, hasJoined, joinSync, turnOffSync } from '@/services/sync';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useSyncStore, type SyncDialog } from '@/store/useSyncStore';
import { describeRecord, recordPath, RECORD_TYPES, typeList } from '@/sync/describe';
import { syncErrorMessage } from '@/sync/errors';
import { count } from '@/sync/status';
import { ENTITY_LABELS, IMPORT_ENTITIES } from '@/utils/importValidation';
import { formatShortDate } from '@/utils/formatters';

const close = () => useSyncStore.getState().close();
const CONTENT = 'bg-card mx-auto w-11/12 sm:max-w-sm';

function Note({ children }: { children: string }) {
  return <p className="text-muted-foreground text-xs">{children}</p>;
}

export function JoinDialog({
  open,
  dialog,
}: {
  open: boolean;
  dialog: Extract<SyncDialog, { kind: 'join' }>;
}) {
  const { local, synced, duplicates } = dialog.preview;
  const [combining, setCombining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const notNow = () => {
    close();
    void turnOffSync().catch((err) => toast.error(syncErrorMessage(err)));
  };

  const join = async (mode: 'use' | 'combine') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await joinSync(mode);
      close();
      if (result.status === 'ok') toast.success('Sync is on');
    } catch (err) {
      // Failed after the choice had taken effect: there is nothing left to choose.
      if (await hasJoined()) {
        close();
        toast.error(syncErrorMessage(err));
      } else setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const types = IMPORT_ENTITIES.filter((c) => local[c] || synced[c]);

  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (!next && !busy && details.reason === 'escape-key') notNow();
      }}
    >
      <DialogContent className={CONTENT} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{combining ? 'Combine both' : 'This device has its own data'}</DialogTitle>
          <DialogDescription>
            {combining
              ? 'Nothing is removed. Accounts with the same name stay separate.'
              : 'Choose what to do with it.'}
          </DialogDescription>
        </DialogHeader>

        {combining ? (
          <div className="space-y-3">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground text-xs">
                  <th scope="col" className="py-1 text-left font-medium">
                    <span className="sr-only">Record type</span>
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    This device
                  </th>
                  <th scope="col" className="py-1 pl-3 text-right font-medium">
                    Synced data
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {types.map((c) => (
                  <tr key={c}>
                    <th scope="row" className="text-muted-foreground py-2 text-left font-normal">
                      {ENTITY_LABELS[c]}
                    </th>
                    <td className="py-2 text-right font-medium">{local[c] ?? 0}</td>
                    <td className="py-2 pl-3 text-right font-medium">{synced[c] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {duplicates > 0 && (
              <p className="flex gap-2 text-xs">
                <AlertTriangle size={14} className="text-warning mt-px shrink-0" />
                <span>
                  {count(duplicates, 'transaction')} on this device{' '}
                  {duplicates === 1
                    ? 'looks like one already synced. It will appear twice.'
                    : 'look like ones already synced. They will appear twice.'}
                </span>
              </p>
            )}
            <SecretDialogError message={error} />
            <div className="flex flex-col gap-2">
              <Button size="lg" disabled={busy} onClick={() => join('combine')}>
                {busy ? 'Syncing…' : 'Combine'}
              </Button>
              <Button
                variant="ghost"
                className="min-h-11"
                disabled={busy}
                onClick={() => setCombining(false)}
              >
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Button size="lg" disabled={busy} onClick={() => join('use')}>
              {busy ? 'Syncing…' : 'Use the synced data'}
            </Button>
            <Note>
              Recommended. What is on this device is replaced. A copy is kept, and you can undo from
              Backup &amp; data.
            </Note>
            <SecretDialogError message={error} />
            <Button
              size="lg"
              variant="secondary"
              disabled={busy}
              onClick={() => setCombining(true)}
            >
              Combine both
            </Button>
            <Button variant="ghost" className="min-h-11" disabled={busy} onClick={notNow}>
              Not now
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function DeletionsDialog({ open }: { open: boolean }) {
  // As asked: a later run may replace the answer this was opened from.
  const [asked] = useState(() => {
    const { last } = useSyncStore.getState();
    return last?.status === 'confirmDeletions' ? last : null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answer = async (choice: 'delete' | 'restore') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await confirmSyncDeletions(choice, asked?.keys ?? []);
      close();
      if (result.status === 'ok') {
        toast.success(choice === 'delete' ? 'Deletions synced' : 'Records brought back');
      }
    } catch (err) {
      setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!asked) return null;
  const one = asked.count === 1;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && close()}>
      <DialogContent className={CONTENT}>
        <DialogHeader>
          <DialogTitle>Delete on your other devices too?</DialogTitle>
          <DialogDescription>
            {`${count(asked.count, 'record')} ${one ? 'was' : 'were'} deleted on this device: ${typeList(asked.collections)}. Nothing has been deleted anywhere else yet.`}
          </DialogDescription>
        </DialogHeader>
        <SecretDialogError message={error} />
        <div className="flex flex-col gap-2">
          <Button size="lg" variant="destructive" disabled={busy} onClick={() => answer('delete')}>
            Delete everywhere
          </Button>
          <Button size="lg" variant="secondary" disabled={busy} onClick={() => answer('restore')}>
            Bring them back
          </Button>
          <Button variant="ghost" className="min-h-11" disabled={busy} onClick={close}>
            Not now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ScopeDialog({
  open,
  dialog,
}: {
  open: boolean;
  dialog: Extract<SyncDialog, { kind: 'scope' }>;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && dialog.resolve('cancel')}>
      <DialogContent className={CONTENT}>
        <DialogHeader>
          <DialogTitle>Where should this apply?</DialogTitle>
          <DialogDescription>
            Sync is on, so this can change your other devices too. Finio may ask once more before
            many records are deleted there.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={() => dialog.resolve('device')}>
            This device only
          </Button>
          <Note>Turns off sync here first.</Note>
          <Button size="lg" variant="secondary" onClick={() => dialog.resolve('every')}>
            Every device
          </Button>
          <Button variant="ghost" className="min-h-11" onClick={() => dialog.resolve('cancel')}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RecordsDialog({ open, kind }: { open: boolean; kind: 'conflicts' | 'tooLarge' }) {
  const navigate = useNavigate();
  const conflicts = useSyncStore((s) => s.conflicts);
  const tooLarge = useSyncStore((s) => s.tooLarge);
  const state = useFinanceStore();
  const records: { c: (typeof tooLarge)[number]['c']; id: string; at?: string }[] =
    kind === 'conflicts' ? conflicts : tooLarge;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {kind === 'conflicts' ? 'Changed on both devices' : 'Too large to sync'}
          </DialogTitle>
          <DialogDescription>
            {kind === 'conflicts'
              ? 'The same detail was changed on two devices. The change that synced first was kept. Check these.'
              : 'These are too big to sync and stay on this device. Shorten their notes, then sync again.'}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-border divide-y">
          {records.map((record) => (
            <li key={`${record.c}:${record.id}`}>
              <button
                className="hover:bg-muted/50 min-h-11 w-full py-2.5 text-left transition-colors"
                onClick={() => {
                  close();
                  navigate(recordPath(state, record));
                }}
              >
                <p className="text-sm font-medium break-words">
                  {describeRecord(state, record, state.settings.hideAmounts)}
                </p>
                <p className="text-muted-foreground text-xs">
                  {RECORD_TYPES[record.c]}
                  {record.at && ` · ${formatShortDate(record.at)}`}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
