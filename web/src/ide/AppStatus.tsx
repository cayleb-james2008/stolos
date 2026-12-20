import { Button } from "@/components/ui/button";
import { CrownMark } from "@/components/Marks";

export function AppBooting() {
  return (
    <div className="flex h-full items-center justify-center bg-canvas" role="status" aria-label="Loading Fleet">
      <div className="flex items-center gap-2.5">
        <CrownMark size={20} />
        <span className="text-sm text-ink-2">Opening Fleet</span>
      </div>
    </div>
  );
}

export function AppBootError({ message }: { message: string | null }) {
  return (
    <div className="flex h-full items-center justify-center bg-canvas p-6">
      <div className="max-w-[440px] rounded-xl border border-hairline bg-surface p-5">
        <h1 className="text-[18px] font-semibold text-ink">Fleet cannot reach its local daemon</h1>
        <p className="mt-2 text-sm leading-5 text-ink-2">{message || "No state came back from the server."}</p>
        <p className="mt-1.5 text-sm leading-5 text-ink-2">
          Start it with <code className="rounded bg-track px-1 py-0.5 font-mono text-xs text-ink">fleet-ide serve</code>, then try again.
        </p>
        <Button variant="default" className="mt-4" onClick={() => location.reload()}>
          Try again
        </Button>
      </div>
    </div>
  );
}
