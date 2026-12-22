import { useNavigate } from 'react-router';
import { ArrowLeft, LayoutTemplate, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { withUndo } from '@/store/withUndo';
import { formatCurrency } from '@/utils/formatters';
import { Button } from '@/components/ui/button';
import Header from '@/components/ui/header';
import { HeaderIconButton } from '@/components/ui/header-icon-button';
import Main from '@/components/ui/main';
import type { TransactionTemplate } from '@/types';

export default function Templates() {
  const navigate = useNavigate();
  const templates = useFinanceStore((s) => s.templates);
  const accounts = useFinanceStore((s) => s.accounts);
  const categories = useFinanceStore((s) => s.categories);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const deleteTemplate = useFinanceStore((s) => s.deleteTemplate);

  const accountName = (id: string | undefined) =>
    accounts.find((a) => a.id === id)?.name ?? 'Unknown account';

  const describe = (t: TransactionTemplate) => {
    if (t.type === 'transfer') return `${accountName(t.accountId)} → ${accountName(t.toAccountId)}`;
    const category = t.splits?.length
      ? `Split (${t.splits.length})`
      : categories.find((c) => c.id === t.categoryId)?.name;
    return [category, accountName(t.accountId)].filter(Boolean).join(' · ');
  };

  const handleDelete = (template: TransactionTemplate) => {
    const undo = withUndo(() => deleteTemplate(template.id));
    if (!undo) return;
    toast.success('Template deleted', { action: { label: 'Undo', onClick: undo } });
  };

  return (
    <>
      <Header innerClassName="rail:max-w-xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">Templates</h1>
        <HeaderIconButton
          onClick={() => navigate('/add-template')}
          aria-label="Add template"
          tone="primary"
        >
          <Plus />
        </HeaderIconButton>
      </Header>

      <Main className="rail:max-w-xl">
        {templates.length > 0 ? (
          <div className="card-elevated divide-border divide-y rounded-md px-4">
            {templates.map((t) => (
              <div key={t.id} className="flex items-center gap-2 py-3">
                <button
                  type="button"
                  onClick={() => navigate(`/edit-template/${t.id}`)}
                  aria-label={`Edit ${t.name}`}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-medium">{t.name}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    {formatCurrency(t.amount, false, hideAmounts)} · {describe(t)}
                  </p>
                </button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate(`/add-transaction?template=${encodeURIComponent(t.id)}`)}
                  aria-label={`Use ${t.name}`}
                >
                  Use
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handleDelete(t)}
                  aria-label={`Delete ${t.name}`}
                  className="h-8 w-8"
                >
                  <Trash2 size={14} className="text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-12 text-center">
            <LayoutTemplate size={28} className="text-muted-foreground mx-auto mb-3" aria-hidden />
            <p className="text-muted-foreground text-sm">
              No templates yet. Save one for anything you record often, like coffee or a cab.
            </p>
          </div>
        )}
      </Main>
    </>
  );
}
