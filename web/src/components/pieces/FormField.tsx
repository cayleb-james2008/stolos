import type { Field } from "@/lib/pieces";
import { cn } from "@/lib/utils";

/** Up to four short options sit side by side; more become a list. */
export const segmented = (options: string[]) => options.length <= 4 && options.join("").length <= 40;

export function FormField({ field, id, value, onChange }: { field: Field; id: string; value: string; onChange: (v: string) => void }) {
  if (field.type === "yesno") {
    const on = value === "yes";
    return (
      <div className="flex items-center justify-between gap-4">
        <span id={id} className="min-w-0 text-meta text-ink-2">{field.label}</span>
        <button type="button" role="switch" aria-checked={on} aria-labelledby={id} onClick={() => onChange(on ? "no" : "yes")} className="tap grid shrink-0 place-items-center rounded-full disabled:opacity-60">
          <span className={cn("flex h-5 w-9 rounded-full p-0.5 transition-colors", on ? "bg-accent" : "bg-hairline-strong")}>
            <span className={cn("size-4 rounded-full bg-surface transition-transform", on && "translate-x-4")} />
          </span>
        </button>
      </div>
    );
  }
  if (field.type === "choice" && segmented(field.options)) {
    return (
      <fieldset className="min-w-0">
        <legend className="mb-1 text-meta text-ink-2">{field.label}</legend>
        <div className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-control bg-track p-0.5">
          {field.options.map((o, i) => (
            <label key={i} className={cn("flex min-h-8 min-w-16 cursor-pointer items-center justify-center rounded-chip px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-accent has-disabled:cursor-default pointer-coarse:min-h-11", value === o ? "bg-raised font-medium text-ink shadow-card" : "text-ink-2")}>
              <input type="radio" name={id} className="sr-only" checked={value === o} onChange={() => onChange(o)} />
              {o}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-meta text-ink-2">{field.label}</label>
      {field.type === "choice" ? (
        <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o, i) => <option key={i}>{o}</option>)}
        </select>
      ) : (
        <input id={id} className={cn("field", field.type === "number" && "tabular-nums")} inputMode={field.type === "number" ? "decimal" : undefined} value={value} onChange={(e) => onChange(e.target.value)} maxLength={400} />
      )}
    </div>
  );
}
