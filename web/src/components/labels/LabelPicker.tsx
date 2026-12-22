import { useMemo, useState } from 'react';
import { shortList } from '@/utils/entryDefaults';
import type { Label } from '@/types';

const SHORT_LIST_SIZE = 5;

/** Label chips to switch on and off: the ones used most first, the rest behind "More". */
export function LabelPicker({
  labels,
  selectedIds,
  onToggle,
  frequentIds,
}: {
  labels: Label[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  frequentIds: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const short = useMemo(
    () => shortList(labels, frequentIds, selectedIds, SHORT_LIST_SIZE),
    [labels, frequentIds, selectedIds],
  );
  const hidden = labels.length - short.length;

  return (
    <div className="flex flex-wrap gap-2">
      {(expanded ? labels : short).map((label) => {
        const active = selectedIds.includes(label.id);
        return (
          <button
            key={label.id}
            type="button"
            onClick={() => onToggle(label.id)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
              active ? 'text-foreground' : 'bg-muted text-muted-foreground border-transparent'
            }`}
            // Selected: a soft tint of the label's own colour with ink text, so a light
            // user colour (yellow, mint) stays readable.
            style={
              active
                ? {
                    backgroundColor: `color-mix(in srgb, ${label.color} 18%, transparent)`,
                    borderColor: label.color,
                  }
                : undefined
            }
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: label.color }}
              aria-hidden="true"
            />
            {label.name}
          </button>
        );
      })}
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="text-primary rounded-full px-3 py-1.5 text-xs font-medium"
        >
          {expanded ? 'Less' : `${hidden} more`}
        </button>
      )}
    </div>
  );
}
