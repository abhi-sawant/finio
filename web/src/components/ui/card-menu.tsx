import { MoreVertical, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface CardMenuItem {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
}

/** One 44px "more" button holding everything that can be done to a card or a row in it. */
export function CardMenu({
  label,
  items,
  className,
}: {
  /** What the menu acts on, e.g. "More actions for Groceries". */
  label: string;
  items: CardMenuItem[];
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className={cn(
          'text-muted-foreground hover:bg-muted hover:text-foreground flex size-11 shrink-0 items-center justify-center rounded-full transition-colors',
          className,
        )}
      >
        <MoreVertical size={18} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-40">
        {items.map(({ label: text, icon: Icon, onSelect, destructive }) => (
          <DropdownMenuItem
            key={text}
            variant={destructive ? 'destructive' : 'default'}
            onClick={onSelect}
            className="min-h-11"
          >
            <Icon /> {text}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
