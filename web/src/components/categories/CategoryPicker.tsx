import { useMemo, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import { shortList } from '@/utils/entryDefaults';
import type { Category } from '@/types';
import { CategoryIcon } from './CategoryIcon';

/** Two rows of four, the last tile being "More". */
const SHORT_LIST_SIZE = 7;

const TILE =
  'flex flex-col items-center gap-1 rounded-sm border p-2 text-center transition-all border-border bg-card hover:bg-muted';

/** Category tiles: the ones used most first, everything else behind "More". */
export function CategoryPicker({
  categories,
  selectedId,
  onSelect,
  frequentIds,
}: {
  categories: Category[];
  selectedId: string;
  onSelect: (id: string) => void;
  frequentIds: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const short = useMemo(
    () => shortList(categories, frequentIds, selectedId ? [selectedId] : [], SHORT_LIST_SIZE),
    [categories, frequentIds, selectedId],
  );
  const shown = expanded ? categories : short;
  const hidden = categories.length - short.length;

  return (
    <div className="grid grid-cols-4 gap-2 p-1">
      {shown.map((cat) => {
        const selected = selectedId === cat.id;
        return (
          <button
            key={cat.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(cat.id)}
            className={cn(TILE, selected && 'ring-grad-primary border-transparent')}
            style={selected ? { backgroundColor: `${cat.color}22` } : undefined}
          >
            <div
              className="flex h-8 w-8 items-center justify-center rounded-full"
              style={{ backgroundColor: cat.color }}
            >
              <CategoryIcon icon={cat.icon} size={16} color="white" />
            </div>
            <span className="line-clamp-2 text-[10px] leading-tight">{cat.name}</span>
          </button>
        );
      })}
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={TILE}
        >
          <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-full">
            <MoreHorizontal size={16} aria-hidden />
          </div>
          <span className="text-[10px] leading-tight">{expanded ? 'Less' : `${hidden} more`}</span>
        </button>
      )}
    </div>
  );
}
