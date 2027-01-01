// No run is open: the message box all the same. His first words start one in the folder they name, else in this project.
import { useState, type ReactNode } from "react";
import { Composer } from "@/components/chat/Composer";
import type { PendingChoice } from "@/components/chat/Pickers";
import { StartHello } from "@/components/chat/Start";
import { Button } from "@/components/ui/Button";
import { useStartTarget } from "@/app/useStartTarget";
import { api, errText, sessionUrl } from "@/lib/api";
import { FRESH } from "@/lib/drafts";
import type { Connections } from "@/app/useConnections";
import type { AppState, ConnectionId, ProjectRec, PromptImage, SessionRec } from "@/lib/types";

const sameFolder = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

export function NoRunView({
  opening,
  project,
  projects,
  defaultModel,
  connections,
  onAddProject,
  onState,
  onOpenFresh,
  onError,
  errorNote,
}: {
  opening: boolean;
  project: ProjectRec | null;
  projects: ProjectRec[];
  defaultModel?: { connection: ConnectionId; model: string; effort?: string } | null;
  connections: Connections;
  onAddProject: () => void;
  onState: (next: AppState) => void;
  onOpenFresh: (session: SessionRec, text: string, images: PromptImage[]) => Promise<boolean>;
  onError: (text: string) => void;
  errorNote: ReactNode;
}) {
  const [pending, setPending] = useState<PendingChoice>(() => (
    defaultModel ? { connection: defaultModel.connection, model: defaultModel.model, effort: defaultModel.effort } : {}
  ));
  const [pickedChoice, setPickedChoice] = useState(false);

  const startTarget = useStartTarget({
    sessionId: FRESH,
    enabled: !opening,
    current: project ? { name: project.name, path: project.path } : null,
  });

  const handlePending = (next: PendingChoice) => {
    setPickedChoice(true);
    setPending(next);
  };

  // The folder is asked for before there is a run, so that it starts in the right one.
  const sendFresh = async (text: string, images: PromptImage[]): Promise<boolean> => {
    try {
      const found = await startTarget.resolve(text);
      let projectId = project?.id;
      if (found) {
        let dest = projects.find((p) => sameFolder(p.path, found.path)) ?? null;
        if (!dest) {
          const added = await api<{ project: ProjectRec; state: AppState }>("/api/projects", { path: found.path });
          onState(added.state);
          dest = added.project;
        }
        projectId = dest.id;
      }
      const r = await api<{ session: SessionRec }>("/api/sessions", projectId ? { projectId } : {});
      let session = r.session;
      if (pickedChoice) {
        if (pending.connection && pending.model) {
          await api(sessionUrl(session.id, "model"), {
            connection: pending.connection,
            model: pending.model,
            ...(pending.effort ? { effort: pending.effort } : {}),
          }).catch(() => {});
          session = { ...session, connection: pending.connection, model: pending.model, effort: pending.effort };
        }
        if (pending.mode && pending.mode !== "auto") {
          await api(sessionUrl(session.id, "config"), { configId: "mode", value: pending.mode }).catch(() => {});
          session = { ...session, mode: pending.mode };
        }
      }
      return await onOpenFresh(session, text, images);
    } catch (e) {
      onError("Could not start a run: " + errText(e));
      return false;
    }
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
      {!opening && (
        <StartHello
          target={startTarget.target}
          current={project}
          projects={projects}
          onPick={(p) => startTarget.pick({ name: p.name, path: p.path })}
          onAdd={onAddProject}
        />
      )}
      {!opening && (
        <div className="mt-5 w-full max-w-190 text-left">
          <Composer
            key="new"
            session={null}
            folder={project?.id ?? null}
            running={false}
            options={[]}
            connections={connections}
            pending={pending}
            onPending={handlePending}
            onError={onError}
            onSend={sendFresh}
          />
        </div>
      )}
      {!opening && !project && <Button className="mt-4" size="md" variant="primary" onClick={onAddProject}>Add a project</Button>}
      <div className="mt-4">{errorNote}</div>
    </div>
  );
}
