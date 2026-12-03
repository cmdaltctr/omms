import { Button } from "$lib/components/ui/button";

export interface SectionChipItem<T extends string = string> {
  id: T;
  label: string;
  /** Shown in parentheses after the label when above zero, e.g. `Pending proposals (2)`. */
  count?: number;
}

export interface SectionChipsProps<T extends string = string> {
  sections: readonly SectionChipItem<T>[];
  selected: T;
  groupLabel: string;
  onSelect: (id: T) => void;
}

/**
 * Shared row of `aria-pressed` section toggle chips used by the Settings and
 * Skills pages (ADR-058). Chips wrap onto multiple rows on narrow viewports.
 */
export function SectionChips<T extends string>({
  sections,
  selected,
  groupLabel,
  onSelect,
}: SectionChipsProps<T>) {
  return (
    <div role="group" aria-label={groupLabel} className="flex flex-wrap gap-2">
      {sections.map(({ id, label, count }) => (
        <Button
          key={id}
          variant="chip"
          size="sm"
          aria-pressed={selected === id}
          onClick={() => onSelect(id)}
        >
          {count && count > 0 ? `${label} (${count})` : label}
        </Button>
      ))}
    </div>
  );
}
