import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AlertTriangle, ChevronRight, User, LogIn, LogOut, KeyRound, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '@/utils/errors';
import { useAuthStore } from '@/store/useAuthStore';
import { changePassword, deleteCloudAccount } from '@/services/session';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConfirm } from '@/components/ui/use-confirm';
import { fetchSyncState, isSyncOn, syncStatus, turnOffSync } from '@/services/sync';
import { count } from '@/sync/status';
import { SyncSection } from './SyncSection';

export function CloudAccountSection() {
  const navigate = useNavigate();
  const confirm = useConfirm();

  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);

  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteAccountPassword, setDeleteAccountPassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  // Whether the account has synced data, so the dialog says what goes with it.
  const [hasSynced, setHasSynced] = useState(false);

  const openDeleteAccount = () => {
    setShowDeleteAccount(true);
    setHasSynced(isSyncOn());
    if (isSyncOn()) return;
    fetchSyncState()
      .then((state) => setHasSynced(!!state))
      .catch(() => {});
  };

  /** Before the sign-in goes. Whatever it leaves behind is filed under this account only. */
  const stopSync = async () => {
    if (isSyncOn()) await turnOffSync().catch(() => {});
  };

  const handleChangePassword = async () => {
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    if (!token) return;
    setChangingPassword(true);
    try {
      await changePassword(token, currentPassword, newPassword);
      toast.success('Password changed');
      setShowChangePassword(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to change password'));
    } finally {
      setChangingPassword(false);
    }
  };

  const handleDeleteCloudAccount = async () => {
    if (!token || !user || !deleteAccountPassword) return;
    setDeletingAccount(true);
    try {
      await deleteCloudAccount(token, user.id, deleteAccountPassword, stopSync);
      setShowDeleteAccount(false);
      setDeleteAccountPassword('');
      toast.success(
        hasSynced
          ? 'Cloud account, backups and synced data permanently deleted'
          : 'Cloud account and backups permanently deleted',
      );
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete account'));
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleLogout = async () => {
    let description = 'Your finance data stays on this device — only cloud backup is disconnected.';
    if (isSyncOn()) {
      const pending = (await syncStatus().catch(() => null))?.pending ?? 0;
      description = 'Your finance data stays on this device. Cloud backup and sync stop here.';
      if (pending) {
        description += ` ${count(pending, 'change')} ${pending === 1 ? "hasn't" : "haven't"} synced yet.`;
      }
    }
    const confirmed = await confirm({ title: 'Sign out?', description, confirmLabel: 'Sign out' });
    if (confirmed) {
      await stopSync();
      clearAuth();
      toast.success('Signed out');
    }
  };

  return (
    <>
      <div className="card-elevated divide-border divide-y overflow-hidden rounded-md">
        {token && user ? (
          <>
            <div className="flex items-center gap-3 p-4">
              <User size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{user.name}</p>
                <p className="text-muted-foreground truncate text-xs">{user.email}</p>
              </div>
            </div>
            {sessionExpired && (
              <button
                onClick={() => navigate('/login')}
                className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
              >
                <AlertTriangle size={18} className="text-warning shrink-0" aria-hidden="true" />
                <div className="flex-1 text-left">
                  <p className="text-sm font-medium">Session expired — backups paused</p>
                  <p className="text-muted-foreground text-xs">
                    Tap to sign in again and resume cloud backup
                  </p>
                </div>
                <ChevronRight size={16} className="text-muted-foreground" />
              </button>
            )}
            <button
              onClick={() => setShowChangePassword(true)}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
            >
              <KeyRound size={18} className="text-muted-foreground" />
              <span className="text-sm font-medium">Change password</span>
            </button>
            <button
              onClick={handleLogout}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
            >
              <LogOut size={18} className="text-destructive" />
              <span className="text-destructive text-sm font-medium">Sign out</span>
            </button>
            <button
              onClick={openDeleteAccount}
              className="hover:bg-muted/50 flex w-full items-center gap-3 p-4 transition-colors"
            >
              <UserX size={18} className="text-destructive" />
              <span className="text-destructive text-sm font-medium">Delete cloud account</span>
            </button>
          </>
        ) : (
          <button
            onClick={() => navigate('/login')}
            className="hover:bg-muted/50 flex w-full items-center justify-between p-4 transition-colors"
          >
            <div className="flex items-center gap-3">
              <LogIn size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
              <div className="text-left">
                <p className="text-sm font-medium">Sign in</p>
                <p className="text-muted-foreground text-xs">Back up and restore your data</p>
              </div>
            </div>
            <ChevronRight size={16} className="text-muted-foreground" />
          </button>
        )}
      </div>

      <SyncSection />

      {/* Change password */}
      <Dialog
        open={showChangePassword}
        onOpenChange={(open) => {
          setShowChangePassword(open);
          if (!open) {
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
          }
        }}
      >
        <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>Sign in on other devices again after this.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-xs font-medium">Current password</Label>
              <Input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs font-medium">New password</Label>
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Min 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs font-medium">Confirm new password</Label>
              <Input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <Button
              onClick={handleChangePassword}
              disabled={changingPassword || !currentPassword || !newPassword}
              size="lg"
              className="w-full"
            >
              {changingPassword ? 'Changing…' : 'Change password'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete cloud account */}
      <Dialog
        open={showDeleteAccount}
        onOpenChange={(open) => {
          setShowDeleteAccount(open);
          if (!open) setDeleteAccountPassword('');
        }}
      >
        <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete cloud account?</DialogTitle>
            <DialogDescription>
              {hasSynced
                ? 'Your account, every backup and the synced data on the server will be permanently deleted. This cannot be undone. Finance data on this device is not affected.'
                : 'Your account and every backup on the server will be permanently deleted. This cannot be undone. Finance data on this device is not affected.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-xs font-medium">Confirm password</Label>
              <Input
                type="password"
                autoComplete="current-password"
                value={deleteAccountPassword}
                onChange={(e) => setDeleteAccountPassword(e.target.value)}
              />
            </div>
            <Button
              onClick={handleDeleteCloudAccount}
              disabled={deletingAccount || !deleteAccountPassword}
              variant="destructive"
              size="lg"
              className="w-full"
            >
              {deletingAccount ? 'Deleting…' : 'Permanently delete account'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
