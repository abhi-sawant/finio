import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { SecretDialogError } from '@/components/settings/SecretDialogShell';
import { ForgotPassphrase, PassphraseField } from '@/components/sync/PassphraseFields';
import { ENTRY_BUTTON, usePassphraseEntry } from '@/components/sync/usePassphraseEntry';
import { Button } from '@/components/ui/button';
import { fetchSyncState, isSyncOn, joinSync, turnOffSync } from '@/services/sync';
import { useAuthStore } from '@/store/useAuthStore';
import { useFinanceStore } from '@/store/useFinanceStore';
import { syncErrorMessage } from '@/sync/errors';
import { greetingName } from '@/utils/validation';
import { forgetDeviceStep, rememberDeviceStep } from './deviceStepFlag';

/** "I use Finio on another device" on the first run: sign in, passphrase, download. */
export function DeviceStep({ name, onBack }: { name: string; onBack: () => void }) {
  const navigate = useNavigate();
  // An expired session is signed in again from the same button.
  const signedIn = useAuthStore((s) => !!s.token && !s.sessionExpired);
  const [found, setFound] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entry = usePassphraseEntry();

  const signIn = () => {
    rememberDeviceStep(name);
    navigate('/login');
  };

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      setFound(!!(await fetchSyncState()));
    } catch (err) {
      setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  /** The name and the date only: the other settings came with the data. */
  const finish = () => {
    forgetDeviceStep();
    useFinanceStore.getState().updateSettings({
      // This path asks no name, and names are not synced.
      userName: greetingName(name, useAuthStore.getState().user?.name),
      onboardedAt: new Date().toISOString(),
    });
  };

  const submit = async () => {
    let result = await entry.submit();
    if (!result) return;
    try {
      // Nothing here to choose over: there is no data of its own to lose by combining.
      if (result.status === 'join') result = await joinSync('combine');
    } catch (err) {
      entry.setError(syncErrorMessage(err));
      return;
    }
    if (result.status === 'ok') finish();
    else if (result.status === 'removed') setFound(false);
    else if (result.status === 'update') entry.setError('Update Finio to keep syncing');
    else if (result.status === 'storage') entry.setError("Couldn't save on this device");
    else entry.setError("Couldn't sync");
  };

  const back = async () => {
    forgetDeviceStep();
    if (isSyncOn()) await turnOffSync().catch(() => {});
    onBack();
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight">Get your data</h1>
        <p className="text-muted-foreground text-sm">
          Sign in, then enter your passphrase. Your data downloads to this device.
        </p>
      </div>

      {!signedIn ? (
        <Button size="lg" className="w-full" onClick={signIn}>
          Sign in to the cloud
        </Button>
      ) : found ? (
        <div className="space-y-3">
          <PassphraseField
            label="Passphrase"
            autoFocus
            value={entry.passphrase}
            onChange={entry.type}
            onEnter={submit}
            disabled={entry.busy}
            invalid={!!entry.error}
          />
          <ForgotPassphrase />
          <SecretDialogError message={entry.error} />
          <Button
            size="lg"
            className="w-full"
            disabled={entry.busy || !entry.passphrase}
            onClick={submit}
          >
            {ENTRY_BUTTON[entry.stage]}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {found === false && (
            <p className="text-sm" role="status">
              {"Sync isn't"} turned on for this account. Turn it on under Settings, Cloud account on
              your other device, then try again.
            </p>
          )}
          <SecretDialogError message={error} />
          <Button size="lg" className="w-full" disabled={busy} onClick={check}>
            {busy ? 'Checking…' : found === false ? 'Try again' : 'Continue'}
          </Button>
        </div>
      )}

      <Button
        variant="ghost"
        size="sm"
        className="min-h-11"
        disabled={entry.busy}
        onClick={() => void back()}
      >
        <ArrowLeft size={14} /> Back
      </Button>
    </div>
  );
}
