// Empty state before any run is open: live project auto-routing, immediate pickers, and clean zero-project start.
import { useState, type ReactNode } from "react";
import { Composer, NO_DRAFT, type Draft } from "@/components/chat/Composer";
import type { PendingChoice } from "@/components/chat/Pickers";
import { StartHello } from "@/components/chat/Start";
import { Button } from "@/components/ui/Button";
import { useStartTarget } from "@/app/useStartTarget";
import { api, errText, sessionUrl } from "@/lib/api";
import type { Connections } from "@/app/useConnections";
import type { AppState, ConnectionId, ProjectRec, PromptImage, SessionRec } from "@/lib/types";

const sameFolder = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

export function NoRunView({
  opening,
  project,
  projects,
  defaultModel,
  connections,
  onNewRun,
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
  onNewRun: (projectId: string) => void;
  onAddProject: () => void;
  onState: (next: AppState) => void;
  onOpenFresh: (session: SessionRec, text: string, images: PromptImage[]) => Promise<boolean>;
  onError: (text: string) => void;
  errorNote: ReactNode;
}) {
  const [freshDraft, setFreshDraft] = useState<Draft>(NO_DRAFT);
  const [pending, setPending] = useState<PendingChoice>(() => (
    defaultModel ? { connection: defaultModel.connection, model: defaultModel.model, effort: defaultModel.effort } : {}
  ));
  const [pickedChoice, setPickedChoice] = useState(false);

  const startTarget = useStartTarget({
    sessionId: "fresh",
    text: freshDraft.text,
    enabled: !opening && !project,
    current: null,
  });

  const handlePending = (next: PendingChoice) => {
    setPickedChoice(true);
    setPending(next);
  };

  // Resolve target folder via /api/projects/for before creating any session; only fall back to no-project when unmatched.
  const sendFresh = async (text: string, images: PromptImage[]): Promise<boolean> => {
    try {
      const found = await startTarget.resolve(text);
      let projectId: string | undefined;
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
                pending={pending}
                onPending={handlePending}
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
