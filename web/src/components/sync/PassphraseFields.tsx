import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function PassphraseField({
  label,
  value,
  onChange,
  onEnter,
  disabled,
  invalid,
  autoFocus,
  autoComplete = 'off',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  autoComplete?: 'off' | 'new-password';
}) {
  return (
    <div>
      <Label className="mb-1.5 block text-xs font-medium">
        {label}
        <Input
          type="password"
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
          disabled={disabled}
          aria-invalid={invalid}
          className="mt-1.5 h-11 w-full font-normal"
        />
      </Label>
    </div>
  );
}

export function ForgotPassphrase() {
  const [shown, setShown] = useState(false);
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => setShown(!shown)}
        aria-expanded={shown}
        className="text-primary min-h-11 text-sm font-medium hover:underline"
      >
        Forgot passphrase?
      </button>
      {shown && (
        <p className="text-muted-foreground text-xs">
          On a device that is still syncing, open Settings, Cloud account and choose Reset sync. If
          no device is syncing, you can only delete the cloud account, which also deletes its
          backups.
        </p>
      )}
    </div>
  );
}
