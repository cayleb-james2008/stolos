import { useMemo } from "react";
import { Kbd } from "@/components/ui/kbd";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";

export type PaletteCommand = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
};

export function PaletteDialog({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: PaletteCommand[];
}) {
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, PaletteCommand[]>();
    for (const c of commands) {
      if (!map.has(c.group)) {
        map.set(c.group, []);
        order.push(c.group);
      }
      map.get(c.group)!.push(c);
    }
    return order.map((g) => ({ group: g, items: map.get(g)! }));
  }, [commands]);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search runs, workspaces, models, skills and actions" aria-label="Search commands" />
      <CommandList className="max-h-[380px] py-1">
        <CommandEmpty className="px-3 py-6 text-center text-sm text-ink-3">No command matches that search.</CommandEmpty>
        {groups.map((g) => (
          <CommandGroup
            key={g.group}
            heading={g.group}
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3"
          >
            {g.items.map((c) => (
              <CommandItem
                key={c.id}
                value={c.group + " " + c.label + " " + (c.hint || "") + " " + c.id}
                onSelect={() => {
                  onOpenChange(false);
                  c.run();
                }}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm text-ink-2 data-[selected=true]:bg-track data-[selected=true]:text-ink"
              >
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{c.label}</span>
                {c.hint ? <span className="max-w-[48%] shrink-0 truncate font-mono text-xs text-ink-3">{c.hint}</span> : null}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
      <div className="flex items-center gap-3 border-t border-hairline px-3 py-2 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> browse
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Enter</Kbd> run
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5">
          <Kbd>Esc</Kbd> close
        </span>
      </div>
    </CommandDialog>
  );
}
