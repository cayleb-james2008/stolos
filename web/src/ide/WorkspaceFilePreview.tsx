import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtBytes } from "@/lib/format";
import type { FileRead } from "@/lib/workspaceFiles";

export function WorkspaceFilePreview({
  file,
  onBack,
}: {
  file: { path: string; data: FileRead };
  onBack: () => void;
}) {
  return (
        <div className="mt-4">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="xs" onClick={onBack} className="-ml-2 text-ink-2">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Files
            </Button>
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-2" title={file.path}>
              {file.path}
            </span>
            <span className="shrink-0 font-mono text-xs text-ink-3">{fmtBytes(file.data.size)}</span>
          </div>
          {file.data.binary ? (
            <p className="mt-3 rounded-lg border border-hairline bg-track p-3 text-sm leading-5 text-ink-2">
              Binary file. No text preview is available.
            </p>
          ) : (
            <div className="mt-2 overflow-hidden rounded-lg border border-hairline bg-[var(--code-bg)]">
              {file.data.truncated ? (
                <div className="border-b border-hairline px-3 py-1.5 text-xs leading-5 text-ink-3">
                  Large file. Showing the first part of {fmtBytes(file.data.size)}.
                </div>
              ) : null}
              <pre className="max-h-[360px] overflow-auto whitespace-pre p-3 font-mono text-xs leading-5 text-ink">
                {file.data.content ? file.data.content : "(empty file)"}
              </pre>
            </div>
          )}
        </div>  );
}
