import { toast } from 'sonner';
import { getErrorMessage } from '@/utils/errors';
import { validateBackup, type ValidatedBackup } from '@/utils/importValidation';

/** Opens the file chooser and hands over the backup once it is read and validated. */
export function pickBackupFile(onPicked: (backup: ValidatedBackup, fileName: string) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      toast.error("Couldn't read that file");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      toast.error("That file isn't valid JSON");
      return;
    }
    try {
      onPicked(validateBackup(parsed), file.name);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Invalid backup file'));
    }
  };
  input.click();
}
