import { useState } from 'react';
import { User, Palette, CalendarDays, CalendarRange, Moon, Receipt } from 'lucide-react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { api } from '@/services/api';
import { Input } from '@/components/ui/input';
import { SwitchField } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSyncStore } from '@/store/useSyncStore';
import { SwitchToFullDialog } from './SwitchToFullDialog';
import { VisualThemePicker } from './VisualThemePicker';
import { formatOrdinal } from '@/utils/formatters';
import {
  MAX_MONTH_START_DAY,
  MIN_MONTH_START_DAY,
  normalizeMonthStartDay,
  normalizeWeekStartsOn,
  periodLabel,
  periodRange,
} from '@/utils/period';
import type { Theme } from '@/types';
import { MAX_NAME_LENGTH, cleanText, stripLeading } from '@/utils/validation';

const themes: { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const monthStartDays = Array.from(
  { length: MAX_MONTH_START_DAY - MIN_MONTH_START_DAY + 1 },
  (_, i) => MIN_MONTH_START_DAY + i,
);

export function ProfileSection() {
  const settings = useFinanceStore((s) => s.settings);
  const accounts = useFinanceStore((s) => s.accounts);
  const switchToFullMode = useFinanceStore((s) => s.switchToFullMode);
  const [switchOpen, setSwitchOpen] = useState(false);
  const updateSettings = useFinanceStore((s) => s.updateSettings);
  const token = useAuthStore((s) => s.token);
  const linked = useSyncStore((s) => s.linked);
  const syncLink = useFinanceStore((s) => s.syncLink);
  const synced = linked || syncLink !== null;
  const everyDevice = 'Applies to every synced device.';
  const applyProfileUpdate = useAuthStore((s) => s.applyProfileUpdate);

  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(settings.userName);
  const [showMonthStartPicker, setShowMonthStartPicker] = useState(false);

  const monthStartDay = normalizeMonthStartDay(settings.monthStartDay);
  const weekStartsOn = normalizeWeekStartsOn(settings.weekStartsOn);
  const currentCycleLabel = periodLabel(
    periodRange('monthly', new Date(), monthStartDay),
    monthStartDay,
  );

  const handleNameSave = async (newName: string) => {
    const trimmed = cleanText(newName, MAX_NAME_LENGTH) || 'User';
    updateSettings({ userName: trimmed });
    setEditingName(false);
    if (token) {
      try {
        const res = await api.updateProfile(token, { name: trimmed });
        applyProfileUpdate(token, res.token, res.user, false);
      } catch {
        // local save succeeded; backend sync failed silently
      }
    }
  };

  return (
    <>
      {/* Profile name */}
      <div className="card-elevated divide-border divide-y rounded-md">
        <div className="flex items-center gap-3 p-4">
          <User size={18} className="text-muted-foreground shrink-0" aria-hidden="true" />
          {editingName ? (
            <Input
              autoFocus
              value={nameValue}
              maxLength={MAX_NAME_LENGTH}
              onChange={(e) => setNameValue(stripLeading(e.target.value))}
              onBlur={() => handleNameSave(nameValue)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleNameSave(nameValue);
              }}
              className="flex-1"
            />
          ) : (
            <button onClick={() => setEditingName(true)} className="flex-1 text-left">
              <p className="text-sm font-medium">{settings.userName}</p>
              <p className="text-muted-foreground text-xs">Tap to edit name</p>
            </button>
          )}
        </div>
      </div>

      {/* Preferences */}
      <div className="card-elevated divide-border divide-y rounded-md">
        <div className="flex items-center justify-between p-4">
          <div className="flex w-32 items-center gap-3">
            <Palette size={18} className="text-muted-foreground" />
            <span className="text-sm font-medium">Mode</span>
          </div>
          <Select
            value={settings.theme}
            onValueChange={(v) => updateSettings({ theme: v as Theme })}
          >
            <SelectTrigger>
              <SelectValue>{themes.find((t) => t.value === settings.theme)?.label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {themes.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <VisualThemePicker />
        <SwitchField
          className="p-4"
          icon={<Moon size={18} className="text-muted-foreground shrink-0" />}
          title="Use AMOLED colors in dark mode"
          description="True black background that switches pixels off on OLED screens"
          checked={settings.amoledDark}
          onCheckedChange={(amoledDark) => updateSettings({ amoledDark })}
        />
        <SwitchField
          className="p-4"
          icon={<Receipt size={18} className="text-muted-foreground shrink-0" />}
          title="Transactions only"
          description={
            <>
              Record income and spending without tracking account balances. Turning it off asks for
              your current balances
              {synced && <span className="block">{everyDevice}</span>}
            </>
          }
          checked={settings.trackingMode === 'transactions'}
          onCheckedChange={(on) => {
            if (on) updateSettings({ trackingMode: 'transactions' });
            // Going back needs a starting balance per account, so ask for them first.
            else if (accounts.length > 0) setSwitchOpen(true);
            else switchToFullMode({});
          }}
        />
        <div className="flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CalendarRange size={18} className="text-muted-foreground shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Month starts on</p>
              <p className="text-muted-foreground truncate text-xs">
                Current cycle: {currentCycleLabel}
              </p>
              {synced && <p className="text-muted-foreground text-xs">{everyDevice}</p>}
            </div>
          </div>
          {/* A grid beats a 28-item dropdown here — every day is one tap away. */}
          <button
            onClick={() => setShowMonthStartPicker(true)}
            aria-label="Change the day the month starts"
            className="bg-muted hover:bg-muted/70 shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition-colors"
          >
            {formatOrdinal(monthStartDay)}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CalendarDays size={18} className="text-muted-foreground shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium">Week starts on</p>
              <p className="text-muted-foreground text-xs">Used by calendars and weekly budgets</p>
              {synced && <p className="text-muted-foreground text-xs">{everyDevice}</p>}
            </div>
          </div>
          <Select
            value={String(weekStartsOn)}
            onValueChange={(v) => updateSettings({ weekStartsOn: v === '0' ? 0 : 1 })}
          >
            <SelectTrigger aria-label="Week starts on">
              <SelectValue>{weekStartsOn === 0 ? 'Sunday' : 'Monday'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Monday</SelectItem>
              <SelectItem value="0">Sunday</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Dialog open={showMonthStartPicker} onOpenChange={setShowMonthStartPicker}>
          <DialogContent className="bg-card mx-auto w-11/12 sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Month starts on</DialogTitle>
              <DialogDescription>
                Every "this month" total and monthly budget will run from this day to the day before
                it in the next month.
              </DialogDescription>
            </DialogHeader>
            <div className="grid grid-cols-7 gap-1.5">
              {monthStartDays.map((day) => (
                <button
                  key={day}
                  onClick={() => {
                    updateSettings({ monthStartDay: day });
                    setShowMonthStartPicker(false);
                  }}
                  aria-pressed={day === monthStartDay}
                  className={`rounded-full py-2 text-sm font-medium transition-colors ${
                    day === monthStartDay
                      ? 'bg-grad-primary shadow-glow-primary text-white'
                      : 'bg-muted hover:bg-muted/70'
                  }`}
                >
                  {day}
                </button>
              ))}
            </div>
            <p className="text-muted-foreground text-xs">
              Days after the 28th aren't offered — they don't exist in every month.
            </p>
          </DialogContent>
        </Dialog>
      </div>
      <SwitchToFullDialog open={switchOpen} onOpenChange={setSwitchOpen} />
    </>
  );
}
