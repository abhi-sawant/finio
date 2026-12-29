import { useEffect, useState } from 'react';
import {
  ChevronRight,
  Cloud,
  CloudUpload,
  History,
  ShieldCheck,
  KeyRound,
  LockKeyhole,
  HardDrive,
  Folder,
  Download,
  Upload,
  Scale,
  RotateCcw,
  Undo2,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '@/utils/errors';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import {
  uploadBackup,
  CloudConflictError,
  fetchCloudBackup,
  listCloudBackups,
  undoLastImport,
  deleteCloudBackup,
  exportLocalBackup,
  PassphraseRequiredError,
} from '@/services/backup';
import { clearSafetyCopy, readSafetyCopy } from '@/services/safetyCopy';
import {
  isBackupCryptoSupported,
  generateBackupSalt,
  deriveEncryptionKey,
  createVerifier,
  verifyPassphraseAgainstConfig,
  BACKUP_KEY_ITERATIONS,
} from '@/utils/backupCrypto';
import {
  chooseBackupFolder,
  clearBackupFolder,
  getSavedDirectoryHandle,
  isFolderPickerSupported,
} from '@/services/backupFolder';
import { resetNotificationData } from '@/services/notifications';
import { checkSyncPassphrase, fetchSyncState } from '@/services/sync';
import { withSyncScope } from '@/services/syncScope';
import { openPassphraseEntry } from '@/services/passphraseEntry';
import { setBackupPassphrase } from '@/services/backupPassphrase';
import { SettingsGroup } from './SettingsGroup';
import { useSyncStore } from '@/store/useSyncStore';
import { syncErrorMessage } from '@/sync/errors';
import { WrongPassphraseError } from '@/sync/engine';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SwitchField } from '@/components/ui/switch';
import { useConfirm } from '@/components/ui/use-confirm';
import { SecretDialogShell, SecretDialogError } from './SecretDialogShell';
import { ImportPreviewDialog, type ImportPreview } from './ImportPreviewDialog';
import { pickBackupFile } from '@/services/pickBackupFile';
import {
  formatCurrency,
  formatFileSize,
  formatFullDate,
  formatShortDate,
  formatTime,
} from '@/utils/formatters';

/** `sync`: turning encryption on while sync is on, with its passphrase. */
type CryptoDialogKind = 'set' | 'sync' | 'change' | 'disable' | 'unlock' | 'restore';
type CryptoPhase = 'current' | 'enter' | 'confirm';

type BackupListEntry = { backup_date: string; file_size: number; created_at: string };

export function BackupSection() {
  const confirm = useConfirm();
  const settings = useFinanceStore((s) => s.settings);
  const updateSettings = useFinanceStore((s) => s.updateSettings);
  const recomputeBalances = useFinanceStore((s) => s.recomputeBalances);
  const resetToDefaults = useFinanceStore((s) => s.resetToDefaults);

  const token = useAuthStore((s) => s.token);
  const lastBackupAt = useAuthStore((s) => s.lastBackupAt);

  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [backupFolderName, setBackupFolderName] = useState<string | null>(null);
  const [showFolderSetupInfo, setShowFolderSetupInfo] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  // When the copy behind "Undo last import" was made, or null when there is nothing to undo.
  const [undoFrom, setUndoFrom] = useState<string | null>(null);

  const [showBackupHistory, setShowBackupHistory] = useState(false);
  const [backupList, setBackupList] = useState<BackupListEntry[] | null>(null);
  const [backupListLoading, setBackupListLoading] = useState(false);
  // Set when the list request itself failed — distinct from "loaded, and there are none".
  const [backupListError, setBackupListError] = useState<string | null>(null);
  const [busyBackupDate, setBusyBackupDate] = useState<string | null>(null);

  const cryptoConfig = useBackupCryptoStore((s) => s.config);
  const setCryptoConfig = useBackupCryptoStore((s) => s.setConfig);
  const clearCryptoConfig = useBackupCryptoStore((s) => s.clearConfig);
  const sessionKeySalt = useBackupCryptoStore((s) => s.sessionKeySalt);
  const setSessionKey = useBackupCryptoStore((s) => s.setSessionKey);
  const cryptoEnabled = cryptoConfig?.enabled === true;
  // True once enabled but the in-memory key hasn't been (re-)entered this session — a fresh
  // launch, or a rotated passphrase whose salt no longer matches whatever is cached.
  const passphraseStale = useBackupCryptoStore((s) => s.passphraseStale) && cryptoEnabled;
  const cryptoLocked = cryptoEnabled && (sessionKeySalt !== cryptoConfig?.salt || passphraseStale);

  const linked = useSyncStore((s) => s.linked);
  const syncLink = useFinanceStore((s) => s.syncLink);
  const syncOn = linked || syncLink !== null;

  const [cryptoDialog, setCryptoDialog] = useState<CryptoDialogKind | null>(null);
  const [cryptoPhase, setCryptoPhase] = useState<CryptoPhase>('enter');
  const [passphraseEntry, setPassphraseEntry] = useState('');
  const [firstPassphrase, setFirstPassphrase] = useState('');
  const [passphraseError, setPassphraseError] = useState<string | null>(null);
  const [passphraseBusy, setPassphraseBusy] = useState(false);
  // null means "restore latest" — set to a date to restore that dated backup instead.
  const [pendingRestoreDate, setPendingRestoreDate] = useState<string | null>(null);

  useEffect(() => {
    if (!isFolderPickerSupported()) return;
    getSavedDirectoryHandle().then((handle) => setBackupFolderName(handle?.name ?? null));
  }, []);

  const refreshUndo = () =>
    readSafetyCopy()
      .then((copy) => setUndoFrom(copy?.savedAt ?? null))
      .catch(() => {});

  useEffect(() => {
    void refreshUndo();
  }, []);

  const handleUndoImport = async () => {
    if (!undoFrom) return;
    const confirmed = await confirm({
      title: 'Undo last import?',
      description: `Your data goes back to how it was before the import on ${formatShortDate(undoFrom)}, ${formatTime(undoFrom)}. Anything you added since then is removed. You can undo this too.`,
      confirmLabel: 'Undo import',
    });
    if (!confirmed) return;
    try {
      if (!(await withSyncScope(undoLastImport))) return;
      toast.success('Import undone');
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't undo the import"));
    }
    void refreshUndo();
  };

  const handleExport = async () => {
    try {
      await exportLocalBackup();
      toast.success('Backup downloaded');
    } catch {
      toast.error('Export failed');
    }
  };

  const handleChooseBackupFolder = async () => {
    setShowFolderSetupInfo(false);
    try {
      const handle = await chooseBackupFolder();
      setBackupFolderName(handle.name);
      toast.success(`Backups will be saved to "${handle.name}"`);
    } catch {
      /* user cancelled the picker or denied permission */
    }
  };

  const handleDisconnectBackupFolder = async () => {
    await clearBackupFolder();
    setBackupFolderName(null);
    toast.success('Backup folder disconnected');
  };

  // Preview first: an import rewrites every row in the app.
  const handleImport = () =>
    pickBackupFile((backup, source) => setPreview({ backup, source, fromCloud: false }));

  const handleReconcile = () => {
    const { changed, totalDrift } = recomputeBalances();
    if (changed === 0) {
      toast.success('All balances already match their transactions');
      return;
    }
    toast.success(
      `Reconciled ${changed} account${changed === 1 ? '' : 's'} · net ${
        totalDrift >= 0 ? '+' : '−'
      }${formatCurrency(Math.abs(totalDrift))}`,
    );
  };

  const handleReset = async () => {
    const confirmed = await confirm({
      title: 'Reset all data?',
      description:
        'Accounts, transactions, budgets, recurring rules, loans, savings goals, people/debts, templates and net-worth history will be erased, and categories and labels restored to defaults. Your name and settings are kept. This cannot be undone.',
      confirmLabel: 'Reset everything',
    });
    if (!confirmed) return;
    try {
      if (!(await withSyncScope(resetToDefaults))) return;
    } catch (err) {
      toast.error(syncErrorMessage(err));
      return;
    }
    // Schedule and fired-ledger live in IndexedDB, which a store reset does not touch —
    // without this, a reminder would fire for a budget that no longer exists.
    resetNotificationData();
    // "Erased" has to include the copy kept for undoing an import.
    void clearSafetyCopy().catch(() => {});
    setUndoFrom(null);
    toast.success('Reset complete');
  };

  const handleCloudBackup = async () => {
    if (passphraseStale) {
      void openPassphraseEntry();
      return;
    }
    if (cryptoLocked) {
      openCryptoDialog('unlock');
      return;
    }
    setBackingUp(true);
    try {
      await uploadBackup();
      toast.success('Backup uploaded successfully');
    } catch (err) {
      // On a conflict `CloudConflictDialog` is already asking what to do.
      if (!(err instanceof CloudConflictError)) {
        toast.error(getErrorMessage(err, 'Backup failed'));
      }
    } finally {
      setBackingUp(false);
    }
  };

  /** Downloads a cloud backup (`null` = the latest) and shows it for review. Nothing changes yet. */
  const previewCloudBackup = async (date: string | null, passphrase?: string) => {
    const backup = await fetchCloudBackup(date, passphrase);
    setShowBackupHistory(false);
    setPreview({
      backup,
      source: date === null ? 'Latest cloud backup' : `Cloud backup from ${formatFullDate(date)}`,
      fromCloud: true,
    });
  };

  const handleCloudRestore = async () => {
    setRestoring(true);
    try {
      await previewCloudBackup(null);
    } catch (err) {
      if (err instanceof PassphraseRequiredError) {
        openRestorePassphrasePrompt(null);
      } else {
        toast.error(getErrorMessage(err, 'Restore failed'));
      }
    } finally {
      setRestoring(false);
    }
  };

  const loadBackupHistory = async () => {
    setBackupListLoading(true);
    setBackupListError(null);
    try {
      const backups = await listCloudBackups();
      setBackupList(backups);
    } catch (err) {
      setBackupList(null);
      setBackupListError(getErrorMessage(err, "Couldn't load backup history"));
    } finally {
      setBackupListLoading(false);
    }
  };

  const openBackupHistory = () => {
    setShowBackupHistory(true);
    void loadBackupHistory();
  };

  const handleRestoreBackupDate = async (date: string) => {
    setBusyBackupDate(date);
    try {
      await previewCloudBackup(date);
    } catch (err) {
      if (err instanceof PassphraseRequiredError) {
        openRestorePassphrasePrompt(date);
      } else {
        toast.error(getErrorMessage(err, 'Restore failed'));
      }
    } finally {
      setBusyBackupDate(null);
    }
  };

  const closeCryptoDialog = () => {
    setCryptoDialog(null);
    setCryptoPhase('enter');
    setPassphraseEntry('');
    setFirstPassphrase('');
    setPassphraseError(null);
    setPassphraseBusy(false);
    setPendingRestoreDate(null);
  };

  const openCryptoDialog = (which: Exclude<CryptoDialogKind, 'restore'>) => {
    setPassphraseEntry('');
    setFirstPassphrase('');
    setPassphraseError(null);
    setCryptoPhase(which === 'set' || which === 'sync' ? 'enter' : 'current');
    setCryptoDialog(which);
  };

  const openRestorePassphrasePrompt = (date: string | null) => {
    setPassphraseEntry('');
    setPassphraseError(null);
    setPendingRestoreDate(date);
    setCryptoDialog('restore');
  };

  /** Same reasoning as the app lock's toggle: both directions need input, so the switch opens
   *  a dialog rather than writing state optimistically. */
  const handleToggleBackupEncryption = async (next: boolean) => {
    if (passphraseStale) return openPassphraseEntry();
    if (!next) return openCryptoDialog('disable');
    if (!syncOn) return openCryptoDialog('set');
    try {
      openCryptoDialog((await fetchSyncState()) ? 'sync' : 'set');
    } catch (err) {
      toast.error(syncErrorMessage(err));
    }
  };

  const handleChangePassphrase = () => {
    if (passphraseStale) void openPassphraseEntry();
    else if (syncOn) useSyncStore.getState().open({ kind: 'change' });
    else openCryptoDialog('change');
  };

  /** One passphrase: checked against the synced data, then used for backups. */
  const submitSyncPassphrase = async () => {
    setPassphraseBusy(true);
    try {
      if (!(await checkSyncPassphrase(passphraseEntry))) {
        openCryptoDialog('set');
        return;
      }
      await setBackupPassphrase(passphraseEntry);
      closeCryptoDialog();
      toast.success('Cloud backups are now encrypted');
    } catch (err) {
      setPassphraseError(syncErrorMessage(err));
      if (err instanceof WrongPassphraseError) setPassphraseEntry('');
    } finally {
      setPassphraseBusy(false);
    }
  };

  const saveBackupPassphrase = async (passphrase: string) => {
    setPassphraseBusy(true);
    try {
      const salt = generateBackupSalt();
      const key = await deriveEncryptionKey(passphrase, salt, BACKUP_KEY_ITERATIONS);
      const verifier = await createVerifier(key);
      setCryptoConfig({
        enabled: true,
        salt,
        iterations: BACKUP_KEY_ITERATIONS,
        verifierIv: verifier.iv,
        verifierCiphertext: verifier.ciphertext,
        createdAt: new Date().toISOString(),
      });
      setSessionKey(key, salt);
      const wasChanging = cryptoDialog === 'change';
      closeCryptoDialog();
      toast.success(wasChanging ? 'Backup passphrase changed' : 'Cloud backups are now encrypted');
    } finally {
      setPassphraseBusy(false);
    }
  };

  const handleCryptoPassphraseSubmit = async () => {
    if (passphraseBusy || passphraseEntry.length === 0) return;
    setPassphraseError(null);

    if (cryptoDialog === 'sync') return submitSyncPassphrase();

    if (cryptoDialog === 'unlock' || cryptoPhase === 'current') {
      if (!cryptoConfig) return;
      setPassphraseBusy(true);
      const key = await deriveEncryptionKey(
        passphraseEntry,
        cryptoConfig.salt,
        cryptoConfig.iterations,
      );
      const ok = await verifyPassphraseAgainstConfig(key, cryptoConfig);
      setPassphraseBusy(false);

      if (!ok) {
        setPassphraseError('Incorrect passphrase');
        setPassphraseEntry('');
        return;
      }

      if (cryptoDialog === 'disable') {
        clearCryptoConfig();
        closeCryptoDialog();
        toast.success('Cloud backup encryption is off');
        return;
      }

      if (cryptoDialog === 'unlock') {
        setSessionKey(key, cryptoConfig.salt);
        closeCryptoDialog();
        toast.success('Cloud backup unlocked for this session');
        return;
      }

      // 'change' — current passphrase verified, move on to choosing the new one.
      setPassphraseEntry('');
      setCryptoPhase('enter');
      return;
    }

    if (cryptoPhase === 'enter') {
      if (passphraseEntry.length < 8) {
        setPassphraseError('Use at least 8 characters');
        return;
      }
      setFirstPassphrase(passphraseEntry);
      setPassphraseEntry('');
      setCryptoPhase('confirm');
      return;
    }

    if (cryptoPhase === 'confirm') {
      if (passphraseEntry !== firstPassphrase) {
        setPassphraseEntry('');
        setCryptoPhase('enter');
        setPassphraseError("Those didn't match. Try again.");
        return;
      }
      await saveBackupPassphrase(passphraseEntry);
    }
  };

  const handleRestorePassphraseSubmit = async () => {
    if (passphraseBusy || passphraseEntry.length === 0) return;
    setPassphraseError(null);
    setPassphraseBusy(true);
    try {
      await previewCloudBackup(pendingRestoreDate, passphraseEntry);
      closeCryptoDialog();
    } catch (err) {
      setPassphraseError(getErrorMessage(err, 'Restore failed'));
    } finally {
      setPassphraseBusy(false);
    }
  };

  const handleDeleteBackupDate = async (date: string) => {
    const confirmed = await confirm({
      title: `Delete backup from ${formatFullDate(date)}?`,
      description: 'This backup will be permanently removed from the server.',
      confirmLabel: 'Delete',
    });
    if (!confirmed) return;
    setBusyBackupDate(date);
    try {
      await deleteCloudBackup(date);
      setBackupList((list) => list?.filter((b) => b.backup_date !== date) ?? null);
      toast.success('Backup deleted');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Delete failed'));
    } finally {
      setBusyBackupDate(null);
    }
  };

  return (
    <>
      {/* Cloud backup */}
      {token && (
        <SettingsGroup
          title="Cloud backup"
          description="A full copy saved about once a day, so you can go back to an earlier day."
        >
          <div className="card-elevated divide-border divide-y rounded-md">
            <button
              onClick={handleCloudBackup}
              disabled={backingUp}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors disabled:opacity-60"
            >
              <CloudUpload size={18} className="text-muted-foreground" />
              <div className="flex-1 text-left">
                <span className="block text-sm font-medium">
                  {backingUp ? 'Backing up…' : 'Back up now'}
                </span>
                <span className="text-muted-foreground text-xs">
                  {lastBackupAt
                    ? `Last backup: ${formatShortDate(lastBackupAt)}, ${formatTime(lastBackupAt)}`
                    : 'No backup from this device yet'}
                </span>
              </div>
            </button>
            <button
              onClick={handleCloudRestore}
              disabled={restoring}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors disabled:opacity-60"
            >
              <Cloud size={18} className="text-muted-foreground" />
              <span className="text-sm font-medium">
                {restoring ? 'Restoring…' : 'Restore from cloud'}
              </span>
            </button>
            <button
              onClick={openBackupHistory}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
            >
              <History size={18} className="text-muted-foreground" />
              <span className="text-sm font-medium">Backup history</span>
            </button>
          </div>

          {/* Backup encryption */}
          {isBackupCryptoSupported() && (
            <div className="card-elevated divide-border divide-y rounded-md">
              <SwitchField
                className="p-4"
                icon={<ShieldCheck size={18} className="text-muted-foreground shrink-0" />}
                title="Encrypt cloud backups"
                description="Encrypt backups with a passphrase before they leave this device. Finio never sees it and can't recover it if you forget it."
                checked={cryptoEnabled}
                onCheckedChange={handleToggleBackupEncryption}
              />

              {cryptoEnabled && (
                <>
                  {cryptoLocked && (
                    <button
                      onClick={() =>
                        passphraseStale ? void openPassphraseEntry() : openCryptoDialog('unlock')
                      }
                      className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
                    >
                      <LockKeyhole size={18} className="text-warning shrink-0" />
                      <div className="flex-1 text-left">
                        <p className="text-sm font-medium">Cloud backup locked</p>
                        <p className="text-muted-foreground text-xs">
                          {passphraseStale
                            ? 'Your passphrase was changed on another device. Enter the new one.'
                            : 'Tap to enter your passphrase and resume automatic backups'}
                        </p>
                      </div>
                    </button>
                  )}
                  <button
                    onClick={handleChangePassphrase}
                    className="hover:bg-muted/50 flex w-full items-center justify-between p-4 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <KeyRound size={18} className="text-muted-foreground" />
                      <span className="text-sm font-medium">Change passphrase</span>
                    </div>
                    <ChevronRight size={16} className="text-muted-foreground" />
                  </button>
                </>
              )}
            </div>
          )}
        </SettingsGroup>
      )}

      {/* One dialog for set / change / disable / unlock — same phase machine as the app lock
          PIN dialog, with a text passphrase instead of a PinPad. */}
      <SecretDialogShell
        open={cryptoDialog !== null && cryptoDialog !== 'restore'}
        onOpenChange={(open) => !open && closeCryptoDialog()}
        title={
          cryptoDialog === 'disable'
            ? 'Turn off backup encryption'
            : cryptoDialog === 'unlock'
              ? 'Unlock cloud backup'
              : cryptoDialog === 'change'
                ? 'Change passphrase'
                : 'Set a backup passphrase'
        }
        description={
          cryptoDialog === 'disable'
            ? `Enter your current passphrase to turn off encryption. Future backups will be plaintext; existing encrypted backups still need this passphrase to restore.${syncOn ? ' Sync stays encrypted.' : ''}`
            : cryptoDialog === 'sync'
              ? 'Backups use the same passphrase as sync.'
              : cryptoDialog === 'unlock'
                ? 'Enter your backup passphrase to resume automatic cloud backups for this session.'
                : cryptoPhase === 'current'
                  ? 'Enter your current passphrase first.'
                  : cryptoPhase === 'confirm'
                    ? 'Enter it once more to confirm.'
                    : "Choose a passphrase you'll remember — it's separate from your account password and can't be recovered if lost."
        }
      >
        <div className="space-y-4">
          <Input
            type="password"
            autoFocus
            value={passphraseEntry}
            onChange={(e) => {
              if (passphraseError) setPassphraseError(null);
              setPassphraseEntry(e.target.value);
            }}
            placeholder={
              cryptoDialog === 'sync'
                ? 'Sync passphrase'
                : cryptoPhase === 'confirm'
                  ? 'Confirm passphrase'
                  : 'Passphrase'
            }
            aria-label={cryptoDialog === 'sync' ? 'Sync passphrase' : 'Passphrase'}
            onKeyDown={(e) => e.key === 'Enter' && handleCryptoPassphraseSubmit()}
            disabled={passphraseBusy}
            aria-invalid={!!passphraseError}
          />
          <SecretDialogError message={passphraseError} />
          <Button
            size="lg"
            className="w-full"
            disabled={passphraseBusy || passphraseEntry.length === 0}
            onClick={handleCryptoPassphraseSubmit}
          >
            {cryptoDialog === 'disable'
              ? 'Turn off'
              : cryptoPhase === 'confirm'
                ? 'Confirm'
                : 'Continue'}
          </Button>
        </div>
      </SecretDialogShell>

      {/* One-shot passphrase prompt for a cloud restore that turned out to be encrypted. */}
      <SecretDialogShell
        open={cryptoDialog === 'restore'}
        onOpenChange={(open) => !open && closeCryptoDialog()}
        title="Enter backup passphrase"
        description="This backup is encrypted. Enter the passphrase it was encrypted with to restore it."
      >
        <div className="space-y-4">
          <Input
            type="password"
            autoFocus
            value={passphraseEntry}
            onChange={(e) => {
              if (passphraseError) setPassphraseError(null);
              setPassphraseEntry(e.target.value);
            }}
            placeholder="Passphrase"
            onKeyDown={(e) => e.key === 'Enter' && handleRestorePassphraseSubmit()}
            disabled={passphraseBusy}
            aria-invalid={!!passphraseError}
          />
          <SecretDialogError message={passphraseError} />
          <Button
            size="lg"
            className="w-full"
            disabled={passphraseBusy || passphraseEntry.length === 0}
            onClick={handleRestorePassphraseSubmit}
          >
            Continue
          </Button>
        </div>
      </SecretDialogShell>

      {/* Data */}
      <SettingsGroup
        title="On this device"
        description="Backup files you keep yourself, and tools for the data on this device."
      >
        <div className="card-elevated divide-border divide-y rounded-md">
          <SwitchField
            className="p-4"
            icon={<HardDrive size={18} className="text-muted-foreground shrink-0" />}
            title="Auto-download daily backup"
            description="Download a backup JSON once per day when the app opens"
            checked={settings.autoLocalBackup}
            onCheckedChange={(autoLocalBackup) => updateSettings({ autoLocalBackup })}
          />
          {isFolderPickerSupported() && (
            <div className="flex items-center gap-3 p-4">
              <Folder size={18} className="text-muted-foreground shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-medium">Backup folder</p>
                <p className="text-muted-foreground text-xs">
                  {backupFolderName
                    ? `Saving to "${backupFolderName}" · keeps latest 10`
                    : 'Not connected — backups use the default Downloads folder'}
                </p>
              </div>
              <button
                onClick={
                  backupFolderName
                    ? handleDisconnectBackupFolder
                    : () => setShowFolderSetupInfo(true)
                }
                className="bg-muted hover:bg-muted/70 shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors"
              >
                {backupFolderName ? 'Disconnect' : 'Choose folder'}
              </button>
            </div>
          )}

          <Dialog open={showFolderSetupInfo} onOpenChange={setShowFolderSetupInfo}>
            <DialogContent className="bg-card mx-auto w-11/12">
              <DialogHeader>
                <DialogTitle>Set up backup folder</DialogTitle>
                <DialogDescription>
                  In the folder picker that opens next, create a new folder named{' '}
                  <strong className="text-foreground">"Finio"</strong> inside your Downloads folder,
                  then select it. This is the recommended setup — it keeps backups organized in one
                  place and lets Finio automatically keep only the 10 most recent, deleting older
                  ones for you.
                </DialogDescription>
              </DialogHeader>
              <div className="flex gap-2">
                <Button onClick={handleChooseBackupFolder} size="lg" className="flex-1">
                  Continue
                </Button>
                <Button variant="secondary" onClick={() => setShowFolderSetupInfo(false)} size="lg">
                  Cancel
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <button
            onClick={handleExport}
            className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
          >
            <Download size={18} className="text-muted-foreground" />
            <span className="text-sm font-medium">Export data (JSON)</span>
          </button>
          <button
            onClick={handleImport}
            className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
          >
            <Upload size={18} className="text-muted-foreground" />
            <span className="text-sm font-medium">Import data</span>
          </button>
          {undoFrom && (
            <button
              onClick={handleUndoImport}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
            >
              <Undo2 size={18} className="text-muted-foreground shrink-0" />
              <div className="flex-1 text-left">
                <p className="text-sm font-medium">Undo last import</p>
                <p className="text-muted-foreground text-xs">
                  Go back to your data from {formatShortDate(undoFrom)}, {formatTime(undoFrom)}
                </p>
              </div>
            </button>
          )}
          {settings.trackingMode !== 'transactions' && (
            <button
              onClick={handleReconcile}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
            >
              <Scale size={18} className="text-muted-foreground shrink-0" />
              <div className="flex-1 text-left">
                <p className="text-sm font-medium">Reconcile balances</p>
                <p className="text-muted-foreground text-xs">
                  Rebuild every account balance from its opening balance and transactions
                </p>
              </div>
            </button>
          )}
          <button
            onClick={handleReset}
            className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
          >
            <RotateCcw size={18} className="text-destructive" />
            <span className="text-destructive text-sm font-medium">Reset to defaults</span>
          </button>
        </div>
      </SettingsGroup>

      <ImportPreviewDialog
        preview={preview}
        onClose={() => setPreview(null)}
        onImported={refreshUndo}
      />

      {/* Backup history */}
      <Dialog open={showBackupHistory} onOpenChange={setShowBackupHistory}>
        <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Backup history</DialogTitle>
            <DialogDescription>Every backup version stored on the server.</DialogDescription>
          </DialogHeader>

          {backupListLoading ? (
            <p className="text-muted-foreground py-6 text-center text-sm">Loading…</p>
          ) : backupListError ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center" role="alert">
              <AlertTriangle size={20} className="text-destructive" aria-hidden="true" />
              <p className="text-sm font-medium">Couldn&rsquo;t load backup history</p>
              <p className="text-muted-foreground text-xs">{backupListError}</p>
              <Button variant="secondary" onClick={() => void loadBackupHistory()}>
                Retry
              </Button>
            </div>
          ) : !backupList || backupList.length === 0 ? (
            <p className="text-muted-foreground py-6 text-center text-sm">No backups found</p>
          ) : (
            <ul className="divide-border divide-y text-sm">
              {backupList.map((backup) => (
                <li key={backup.backup_date} className="flex items-center justify-between py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{formatFullDate(backup.backup_date)}</p>
                    <p className="text-muted-foreground text-xs">
                      {formatFileSize(backup.file_size)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      variant="secondary"
                      disabled={busyBackupDate === backup.backup_date}
                      onClick={() => handleRestoreBackupDate(backup.backup_date)}
                      size="sm"
                    >
                      Restore
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={busyBackupDate === backup.backup_date}
                      onClick={() => handleDeleteBackupDate(backup.backup_date)}
                      aria-label={`Delete backup from ${formatFullDate(backup.backup_date)}`}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
