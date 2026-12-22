import { useContext, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { Field } from "@/lib/pieces";
import { PieceContext } from "./context.ts";
import { FormField } from "./FormField.tsx";
import { Figure, useSend } from "./Figure.tsx";

export const starting = (f: Field) => {
  if (f.type === "yesno") return /^(yes|true|on|1)$/i.test(f.value ?? "") ? "yes" : "no";
  if (f.type === "choice") return f.value && f.options.includes(f.value) ? f.value : f.options[0];
  return f.value ?? "";
};

/** One line for each field. */
export const formText = (fields: Field[], values: string[]) => fields.map((f, i) => f.label + ": " + values[i].replace(/\s*\n\s*/g, " ")).join("\n");

/** What was sent, read back into the fields. Null when the answer was something else. */
export function formValues(fields: Field[], answered: string): string[] | null {
  const lines = answered.split("\n");
  const found = fields.map((f) => lines.find((l) => l.startsWith(f.label + ":"))?.slice(f.label.length + 1).trim());
  return found.every((v) => v !== undefined) ? (found as string[]) : null;
}

export function Form({ title, fields, send: label }: { title: string; fields: Field[]; send: string }) {
  const { send, answered } = useContext(PieceContext);
  const say = useSend(send);
  const id = useId();
  const [typed, setTyped] = useState<Record<number, string>>({});
  const sent = answered === null ? null : formValues(fields, answered);
  const values = fields.map((f, i) => sent?.[i] ?? typed[i] ?? starting(f));
  const off = answered !== null || !send;

  return (
    <Figure title={title} label={title}>
      <form
        className="max-w-[440px]"
        onSubmit={(e) => {
          e.preventDefault();
          if (!off) say(formText(fields, values));
        }}
      >
        <fieldset disabled={off} className="grid min-w-0 gap-4">
          {fields.map((f, i) => <FormField key={i} field={f} id={id + i} value={values[i]} onChange={(v) => setTyped({ ...typed, [i]: v })} />)}
        </fieldset>
        <div className="mt-4 flex items-center justify-end gap-3">
          {sent && <span className="text-meta text-ink-3">Sent</span>}
          {answered === null && <Button type="submit" variant="primary" size="md" disabled={!send}>{label}</Button>}
        </div>
      </form>
    </Figure>
  );
}
