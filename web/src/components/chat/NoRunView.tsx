// Empty state before any run is open: greets, starts a run in the current project, or starts one with no folder.
import { useState, type ReactNode } from "react";
import { Composer, NO_DRAFT, type Draft } from "@/components/chat/Composer";
import { Hello } from "@/components/chat/Start";
import { Button } from "@/components/ui/Button";
import { api, errText } from "@/lib/api";
import type { Connections } from "@/app/useConnections";
import type { ProjectRec, PromptImage, SessionRec } from "@/lib/types";

export function NoRunView({
  opening,
  project,
  connections,
  onNewRun,
  onAddProject,
  onOpenFresh,
  onError,
  errorNote,
}: {
  opening: boolean;
  project: ProjectRec | null;
  connections: Connections;
  onNewRun: (projectId: string) => void;
  onAddProject: () => void;
  onOpenFresh: (session: SessionRec, text: string, images: PromptImage[]) => Promise<boolean>;
  onError: (text: string) => void;
  errorNote: ReactNode;
}) {
  const [freshDraft, setFreshDraft] = useState<Draft>(NO_DRAFT);

  // With no folder at all, his first words make a run with no project, in an empty folder of Stolos.
  const sendFresh = async (text: string, images: PromptImage[]): Promise<boolean> => {
    try {
      const r = await api<{ session: SessionRec }>("/api/sessions", {});
      return await onOpenFresh(r.session, text, images);
    } catch (e) {
      onError("Could not start a run: " + errText(e));
      return false;
    }
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
      {!opening && <Hello project={project?.name ?? ""} />}
      {!opening && (project
        ? <Button size="md" variant="primary" onClick={() => onNewRun(project.id)}>New run</Button>
        : (
          <>
            <div className="mt-5 w-full max-w-190 text-left">
              <Composer
                key="new"
                session={null}
                running={false}
                options={[]}
                connections={connections}
                draft={freshDraft}
                setDraft={setFreshDraft}
                onError={onError}
                onSend={sendFresh}
              />
            </div>
            <Button className="mt-4" size="md" variant="primary" onClick={onAddProject}>Add a project</Button>
          </>
        ))}
      <div className="mt-4">{errorNote}</div>
    </div>
  );
}
