import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { applyImport } from '@/services/backup';
import { isSyncOn, turnOffSync } from '@/services/sync';
import { withSyncScope } from '@/services/syncScope';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ENTITY_LABELS,
  IMPORT_ENTITIES,
  hasImportableData,
  type ValidatedBackup,
} from '@/utils/importValidation';
import { getErrorMessage } from '@/utils/errors';
import { formatShortDate } from '@/utils/formatters';
import type { ImportMode } from '@/types';

export interface ImportPreview {
  backup: ValidatedBackup;
  /** Shown under the title: a file name, or which cloud backup this is. */
  source: string;
  fromCloud: boolean;
}

/**
 * The one way a backup gets into the app, whether it came from a file or the cloud: shows what
 * will be imported and what will be skipped, then merges or replaces.
 */
export function ImportPreviewDialog({
  preview,
  onClose,
  onImported,
  firstRun = false,
}: {
  preview: ImportPreview | null;
  onClose: () => void;
  onImported?: () => void;
  /** Nothing on this device yet, so there is nothing to merge with or replace. */
  firstRun?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const report = preview?.backup.report;
  const importable = report ? hasImportableData(report) : false;

  const runImport = async (mode: ImportMode) => {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const apply = () => applyImport(preview.backup.data, mode, { fromCloud: preview.fromCloud });
      if (firstRun) {
        // Nothing done while setting up reaches other devices.
        if (isSyncOn()) await turnOffSync();
        await apply();
      } else if (mode === 'merge') await apply();
      else if (!(await withSyncScope(apply))) return;
      toast.success(
        firstRun
          ? 'Backup restored'
          : mode === 'merge'
            ? 'Backup merged'
            : 'Data replaced from backup',
      );
      onClose();
      onImported?.();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Import failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={preview !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{preview?.fromCloud ? 'Review backup' : 'Review import'}</DialogTitle>
          <DialogDescription className="truncate">
            {preview?.source}
            {preview?.backup.meta.exportedAt &&
              ` · Exported on ${formatShortDate(preview.backup.meta.exportedAt)}`}
          </DialogDescription>
        </DialogHeader>

        {report && (
          <div className="space-y-3">
            <ul className="divide-border divide-y text-sm">
              {IMPORT_ENTITIES.filter((entity) => report.counts[entity].present).map((entity) => {
                const count = report.counts[entity];
                return (
                  <li key={entity} className="flex items-center justify-between py-2">
                    <span className="text-muted-foreground">{ENTITY_LABELS[entity]}</span>
                    <span className="font-medium">
                      {count.accepted}
                      {count.rejected > 0 && (
                        <span className="text-destructive ml-2 text-xs font-normal">
                          {count.rejected} skipped
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
              {report.hasSettings && (
                <li className="flex items-center justify-between py-2">
                  <span className="text-muted-foreground">Settings</span>
                  <span className="font-medium">included</span>
                </li>
              )}
            </ul>

            {(report.warnings.length > 0 || report.issues.length > 0) && (
              <div className="bg-muted/50 space-y-1.5 rounded-sm p-3">
                {report.warnings.map((warning) => (
                  <p key={warning} className="flex gap-2 text-xs">
                    <AlertTriangle size={14} className="text-warning mt-px shrink-0" />
                    <span>{warning}</span>
                  </p>
                ))}
                {report.issues.map((issue) => (
                  <p key={issue} className="text-muted-foreground text-xs">
                    {issue}
                  </p>
                ))}
              </div>
            )}

            {!importable && (
              <p className="text-destructive text-xs font-medium">Nothing valid to import</p>
            )}

            {firstRun ? (
              <div className="flex gap-2">
                <Button
                  onClick={() => runImport('replace')}
                  disabled={!importable || busy}
                  size="lg"
                  className="flex-1"
                >
                  Restore this backup
                </Button>
                <Button variant="secondary" onClick={onClose} disabled={busy} size="lg">
                  Cancel
                </Button>
              </div>
            ) : (
              <>
                <p className="text-muted-foreground text-xs">
                  Merge keeps everything on this device, including settings, and adds only what is
                  missing. Replace swaps your data for this backup. You can undo either one from
                  Backup settings.
                </p>

                <div className="flex flex-col gap-2">
                  <Button
                    onClick={() => runImport('merge')}
                    disabled={!importable || busy}
                    size="lg"
                    className="w-full"
                  >
                    Merge with existing data
                  </Button>
                  <div className="flex gap-2">
                    <Button
                      variant="destructive"
                      onClick={() => runImport('replace')}
                      disabled={!importable || busy}
                      size="lg"
                      className="flex-1"
                    >
                      Replace everything
                    </Button>
                    <Button variant="secondary" onClick={onClose} disabled={busy} size="lg">
                      Cancel
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
