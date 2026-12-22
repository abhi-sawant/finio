import { Label } from '@/components/ui/label';
import { NumberPad } from '@/components/ui/number-pad';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatInputAmount } from '@/utils/formatters';
import { INVESTMENT_KINDS, INVESTMENT_KIND_LABEL } from '@/utils/investment';
import type { InvestmentKind } from '@/types';

const fieldLabel = 'text-muted-foreground mb-1.5 block text-xs font-medium';

/** The investment part of the account form: what it is, what was put in and what it is worth. */
export function InvestmentFields({
  kind,
  onKindChange,
  field,
  onFieldChange,
  invested,
  onInvestedChange,
  value,
  onValueChange,
}: {
  kind: InvestmentKind;
  onKindChange: (kind: InvestmentKind) => void;
  field: 'invested' | 'value';
  onFieldChange: (field: 'invested' | 'value') => void;
  invested: string;
  onInvestedChange: (value: string) => void;
  /** Null hides the field. */
  value: string | null;
  onValueChange: (value: string) => void;
}) {
  return (
    <>
      <div>
        <Label className={fieldLabel}>Kind</Label>
        <Select value={kind} onValueChange={(v) => v && onKindChange(v as InvestmentKind)}>
          <SelectTrigger className="w-full" aria-label="Kind">
            <SelectValue>{INVESTMENT_KIND_LABEL[kind]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {INVESTMENT_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {INVESTMENT_KIND_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {value === null ? (
        <div>
          <Label className={fieldLabel}>Money put in</Label>
          <NumberPad value={invested} onChange={onInvestedChange} />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="bg-muted grid grid-cols-2 gap-1 rounded-full p-1">
            {(
              [
                { key: 'invested', label: 'Money put in', shown: invested },
                { key: 'value', label: 'Worth today', shown: value },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => onFieldChange(f.key)}
                aria-pressed={field === f.key}
                className={`rounded-full px-2 py-1.5 text-center transition-all ${
                  field === f.key
                    ? 'bg-grad-primary shadow-glow-primary text-white'
                    : 'text-muted-foreground'
                }`}
              >
                <span className="block text-xs font-medium">{f.label}</span>
                <span className="block text-sm font-semibold">
                  {formatInputAmount(f.shown) || '0'}
                </span>
              </button>
            ))}
          </div>
          {field === 'invested' ? (
            <NumberPad key="invested" value={invested} onChange={onInvestedChange} />
          ) : (
            <NumberPad key="value" value={value} onChange={onValueChange} />
          )}
          <p className="text-muted-foreground text-xs">
            Leave "Worth today" at 0 to use the money put in. To add an SIP later, record a transfer
            into this account.
          </p>
        </div>
      )}
    </>
  );
}
