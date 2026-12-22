// Every piece in good, long, tiny and broken forms, in a wide and a phone-narrow column.
import { createRoot } from "react-dom/client";
import "./gallery.css";
import { Markdown } from "@/lib/markdown";
import { PieceContext, type PieceEnv } from "@/components/pieces/Piece";
import { GROUPS } from "./samples.ts";

const only = new URLSearchParams(location.search).get("only");
const env: PieceEnv = { send: (text) => ((window as unknown as { sent: string[] }).sent ??= []).push(text), answered: null, base: "/preview/demo/", root: "/home/dev/app" };

createRoot(document.getElementById("root")!).render(
  <main className="flex flex-col gap-10 bg-canvas p-4">
    {GROUPS.filter((g) => !only || g.id === only).map((g) => (
      <section key={g.id} id={g.id} className="flex flex-wrap items-start gap-8">
        {[728, 340].map((width) => (
          <div key={width} className="max-w-full min-w-0 space-y-4" style={{ width }}>
            <p className="text-meta text-ink-3">{g.id} {width}</p>
            {g.blocks.map((b, i) => (
              <PieceContext.Provider key={i} value={{ ...env, ...b.env }}>
                <Markdown text={b.text} />
              </PieceContext.Provider>
            ))}
          </div>
        ))}
      </section>
    ))}
  </main>,
);
