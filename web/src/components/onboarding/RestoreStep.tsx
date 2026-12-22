import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, Cloud, FileJson } from 'lucide-react';
import { fetchCloudBackup, PassphraseRequiredError } from '@/services/backup';
import { pickBackupFile } from '@/services/pickBackupFile';
import { useAuthStore } from '@/store/useAuthStore';
import { useFinanceStore } from '@/store/useFinanceStore';
import { getErrorMessage } from '@/utils/errors';
import { ImportPreviewDialog, type ImportPreview } from '@/components/settings/ImportPreviewDialog';
import { SecretDialogError } from '@/components/settings/SecretDialogShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * "I have a backup" on the first run: a file, or the cloud account. Same preview and same
 * `applyImport` as Settings; importing one completes the setup.
 */
export function RestoreStep({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const updateSettings = useFinanceStore((s) => s.updateSettings);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [askPassphrase, setAskPassphrase] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fromCloud = async () => {
    if (!token) {
      navigate('/login');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const backup = await fetchCloudBackup(null, askPassphrase ? passphrase : undefined);
      setPreview({ backup, source: 'Latest cloud backup', fromCloud: true });
    } catch (err) {
      if (err instanceof PassphraseRequiredError && !askPassphrase) setAskPassphrase(true);
      else setError(getErrorMessage(err, "Couldn't get your backup"));
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    const { settings } = useFinanceStore.getState();
    updateSettings({
      userName: settings.userName || 'there',
      onboardedAt: settings.onboardedAt ?? new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Restore your backup</h1>
        <p className="text-muted-foreground text-sm">
          You&rsquo;ll see what&rsquo;s in it before anything is added.
        </p>
      </div>

      <div className="space-y-2">
        <Button
          size="lg"
          variant="outline"
          className="w-full"
          disabled={busy}
          onClick={() =>
            pickBackupFile((backup, source) => setPreview({ backup, source, fromCloud: false }))
          }
        >
          <FileJson /> Choose a backup file
        </Button>
        {askPassphrase && (
          <div>
            <Label htmlFor="restore-passphrase" className="mb-1.5 block text-xs font-medium">
              Backup passphrase
            </Label>
            <Input
              id="restore-passphrase"
              type="password"
              autoComplete="off"
              autoFocus
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && passphrase) void fromCloud();
              }}
            />
            <p className="text-muted-foreground mt-1.5 text-xs">
              This backup is encrypted. Enter the passphrase you chose for it.
            </p>
          </div>
        )}
        <Button
          size="lg"
          variant="outline"
          className="w-full"
          disabled={busy || (askPassphrase && !passphrase)}
          onClick={fromCloud}
        >
          <Cloud />
          {busy ? 'Getting your backup…' : token ? 'Use my cloud backup' : 'Sign in to the cloud'}
        </Button>
        <SecretDialogError message={error} />
      </div>

      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft size={14} /> Back
      </Button>

      <ImportPreviewDialog
        preview={preview}
        onClose={() => setPreview(null)}
        onImported={finish}
        firstRun
      />
    </div>
  );
}
