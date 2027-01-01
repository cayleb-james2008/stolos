// Rename a run, or say once more that a run or a project should go.
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { useUi } from "@/app/ui";
import { runTitle } from "@/lib/format";
import type { ProjectRec, SessionRec } from "@/lib/types";

export type Edit = { run: SessionRec; how: "rename" | "delete" } | { project: ProjectRec; how: "remove" };

const TITLES = { rename: "Rename run", delete: "Delete this run?", remove: "Remove this project?" };
const BUTTONS = { rename: "Save", delete: "Delete", remove: "Remove" };

export function EditDialog({ edit, onClose }: { edit: Edit | null; onClose: () => void }) {
  const { actions } = useUi();
  const [name, setName] = useState("");
  useEffect(() => {
    if (edit?.how === "rename") setName(runTitle(edit.run.title));
  }, [edit]);

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    if (edit.how === "remove") void actions.removeProject(edit.project.id);
    else if (edit.how === "delete") void actions.remove(edit.run.id);
    else if (name.trim()) void actions.rename(edit.run.id, name.trim());
    onClose();
  };

  return (
    <Dialog open={Boolean(edit)} onClose={onClose} label="Confirm" width={420}>
      {edit && (
        <>
          <DialogHead title={TITLES[edit.how]} onClose={onClose} />
          <form onSubmit={confirm} className="space-y-5 px-5 pb-5">
            {edit.how === "rename" ? (
              <input className="field" autoFocus onFocus={(e) => e.currentTarget.select()} value={name} onChange={(e) => setName(e.target.value)} aria-label="Run title" />
            ) : (
              <p className="break-words text-ink-2">
                {"run" in edit
                  ? "“" + runTitle(edit.run.title) + "” and its history go away" + (edit.run.inOpenCode && edit.run.turns ? ", in OpenCode too" : "") + ". Files in the project stay."
                  : edit.project.name + " and its runs leave Stolos. The folder, its files and its chats in OpenCode stay."}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button size="md" autoFocus={edit.how !== "rename"} onClick={onClose}>Cancel</Button>
              <Button size="md" type="submit" variant={edit.how === "rename" ? "primary" : "danger"}>{BUTTONS[edit.how]}</Button>
            </div>
          </form>
        </>
      )}
    </Dialog>
  );
}