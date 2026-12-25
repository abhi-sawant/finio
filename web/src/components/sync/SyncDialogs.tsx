import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useAppLockStore } from '@/store/useAppLockStore';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useSyncStore } from '@/store/useSyncStore';
import { DeletionsDialog, JoinDialog, RecordsDialog, ScopeDialog } from './ChoiceDialogs';
import {
  ChangePassphraseDialog,
  NewBackupPassphraseDialog,
  PassphraseDialog,
  ResetSyncDialog,
} from './PassphraseDialogs';
import { SetUpDialog } from './SetUpDialog';

/** An automatic run never opens a dialog; it says once that something is waiting. */
function useAttentionToast(ready: boolean) {
  const attention = useSyncStore((s) => s.attention);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!attention || !ready) return;
    useSyncStore.setState({ attention: null });
    if (pathname === '/settings/account') return;
    toast('Sync needs your attention', {
      id: 'sync-attention',
      action: { label: 'Open', onClick: () => navigate('/settings/account') },
    });
  }, [attention, ready, pathname, navigate]);
}

/**
 * Every sync dialog, mounted once beside the routes. Hidden, not dropped, behind the app lock and
 * the first-run wizard.
 */
export function SyncDialogs() {
  const dialog = useSyncStore((s) => s.dialog);
  const isLocked = useAppLockStore((s) => s.isLocked);
  const onboarded = useFinanceStore((s) => !!s.settings.onboardedAt);
  const open = !isLocked && onboarded;
  useAttentionToast(open);

  switch (dialog?.kind) {
    case 'setUp':
      return <SetUpDialog open={open} />;
    case 'passphrase':
      return <PassphraseDialog open={open} dialog={dialog} />;
    case 'join':
      return <JoinDialog open={open} dialog={dialog} />;
    case 'deletions':
      return <DeletionsDialog open={open} />;
    case 'conflicts':
    case 'tooLarge':
      return <RecordsDialog open={open} kind={dialog.kind} />;
    case 'change':
      return <ChangePassphraseDialog open={open} />;
    case 'reset':
      return <ResetSyncDialog open={open} />;
    case 'newBackupPassphrase':
      return <NewBackupPassphraseDialog open={open} />;
    case 'scope':
      return <ScopeDialog open={open} dialog={dialog} />;
    default:
      return null;
  }
}
