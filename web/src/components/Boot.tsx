// Before the server's first answer, or when it never came.
import { Button } from "@/components/ui/Button";

export function Boot({ error }: { error: string }) {
  return (
    <main className="grid h-full place-items-center p-6 text-center">
      {error ? (
        <div className="space-y-4">
          <p role="alert">Stolos could not start: {error}</p>
          <Button size="md" onClick={() => location.reload()}>Try again</Button>
        </div>
      ) : (
        <p className="text-ink-2">Starting</p>
      )}
    </main>
  );
}
