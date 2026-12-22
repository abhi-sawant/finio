import { useNavigate } from 'react-router';
import { Repeat } from 'lucide-react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { formatCurrency } from '@/utils/formatters';
import type { TransactionTemplate } from '@/types';

/** The template menu's contents, shared by the + button's long-press and Add transaction. */
export function TemplateList({ onPick }: { onPick: (template: TransactionTemplate) => void }) {
  const navigate = useNavigate();
  const templates = useFinanceStore((s) => s.templates);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);

  return (
    <>
      <div className="flex items-center justify-between px-1 pb-1">
        <p className="text-muted-foreground text-xs font-medium">Templates</p>
        <button
          type="button"
          onClick={() => navigate('/templates')}
          className="text-primary text-xs font-medium"
        >
          Manage
        </button>
      </div>
      {templates.length === 0 ? (
        <p className="text-muted-foreground px-1 py-2 text-xs">
          No saved templates yet. Long-press a transaction and choose "Save as template".
        </p>
      ) : (
        <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onPick(t)}
              className="hover:bg-accent flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm"
            >
              <Repeat size={13} className="text-muted-foreground shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              <span className="text-muted-foreground shrink-0 text-xs">
                {formatCurrency(t.amount, true, hideAmounts)}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
