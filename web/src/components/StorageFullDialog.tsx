import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAppLockStore } from '@/store/useAppLockStore';
import { useStorageStatus } from '@/store/financeStorage';
import { exportLocalBackup } from '@/services/backup';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** Says plainly that a change was not saved, and offers the way out: export it. */
export function StorageFullDialog() {
  const { unsaved, failures } = useStorageStatus();
  const isLocked = useAppLockStore((s) => s.isLocked);
  // Dismissing hides the warning for this failure only; the next lost write brings it back.
  const [dismissedAt, setDismissedAt] = useState(0);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const dismiss = () => setDismissedAt(failures);

  const handleExport = async () => {
    try {
      await exportLocalBackup();
      toast.success('Backup saved');
    } catch {
      toast.error('Export failed');
    }
  };

  const handleRetry = () => {
    // Any set() persists the whole state again.
    useFinanceStore.setState({});
    if (useStorageStatus.getState().unsaved) toast.error('Still not enough space');
    else toast.success('Saved');
  };

  return (
    <Dialog
      open={unsaved && failures > dismissedAt && !isLocked}
      onOpenChange={(open) => !open && dismiss()}
    >
      <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Your last change isn’t saved</DialogTitle>
          <DialogDescription>
            This browser has no space left for Finio. Your change will be lost if you close or
            reload this page. Export a backup now, then free up space and try again.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={handleExport}>
            Export a backup
          </Button>
          <Button size="lg" variant="secondary" onClick={handleRetry}>
            Try saving again
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
