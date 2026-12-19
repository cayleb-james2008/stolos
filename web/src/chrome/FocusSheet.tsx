// Move 5: the focus sheet. Opening a thing grows it out of itself (Motion Primitives morphing dialog) into a
// centred sheet on a desktop, and a Vaul drawer with snap points on compact widths (<768px: phones and narrow tablets). One component for both, so a
// study writes the body once. `thing` marks the trigger so the island's search can open it.
import { useEffect, useState, type ReactNode } from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import {
  MorphingDialog, MorphingDialogClose, MorphingDialogContainer, MorphingDialogContent,
  MorphingDialogDescription, MorphingDialogSubtitle, MorphingDialogTitle, MorphingDialogTrigger,
} from "@/components/ui/morphing-dialog";
import { useMediaQuery } from "@/lib/useMediaQuery";
import * as preset from "@/motion";

export type Slots = {
  Title: (p: { children: ReactNode; className?: string }) => ReactNode;
  Sub: (p: { children: ReactNode; className?: string }) => ReactNode;
  Desc: (p: { children: ReactNode; className?: string }) => ReactNode;
  Close: () => ReactNode;
  /** Compact drawer only: close the sheet programmatically (e.g. after navigating). */
  dismiss?: () => void;
};

const closeCls = "grid size-9 shrink-0 place-items-center rounded-lg text-icon transition-colors hover:bg-board focus-visible:outline-2 focus-visible:outline-blue";

const dialogSlots: Slots = {
  Title: MorphingDialogTitle,
  Sub: MorphingDialogSubtitle,
  Desc: ({ children, className }) => <MorphingDialogDescription className={className}>{children}</MorphingDialogDescription>,
  Close: () => (
    <MorphingDialogClose className={`static ${closeCls}`}><X className="size-4" strokeWidth={1.5} /></MorphingDialogClose>
  ),
};

const drawerSlots: Slots = {
  Title: ({ children, className }) => <Drawer.Title className={className}>{children}</Drawer.Title>,
  Sub: ({ children, className }) => <div className={className}>{children}</div>,
  Desc: ({ children, className }) => <Drawer.Description className={className}>{children}</Drawer.Description>,
  Close: () => (
    <Drawer.Close className={closeCls} aria-label="Close"><X className="size-4" strokeWidth={1.5} /></Drawer.Close>
  ),
};

const SNAPS = [0.62, 1];

export function FocusSheet({ thing, trigger, body, describedBy, blocked, radius = 14, triggerClassName = "block w-full text-left" }: {
  thing: string; trigger: ReactNode; body: (s: Slots) => ReactNode; describedBy?: string; blocked?: boolean; radius?: number; triggerClassName?: string;
}) {
  // The compact top bar appears below md (768px); keep the sheet in drawer form across that same
  // range so choosing a run can dismiss it on phones and narrow tablets alike.
  const phone = useMediaQuery("(max-width: 767px)");
  const [snap, setSnap] = useState<number | string | null>(SNAPS[0]);
  const [open, setOpen] = useState(false);

  // Do not let an open drawer reappear if the viewport crosses into desktop and back.
  useEffect(() => {
    if (!phone) setOpen(false);
  }, [phone]);

  if (phone) {
    const phoneSlots: Slots = { ...drawerSlots, dismiss: () => setOpen(false) };
    return (
      <Drawer.Root
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setSnap(SNAPS[0]);
        }}
        snapPoints={SNAPS}
        activeSnapPoint={snap}
        setActiveSnapPoint={setSnap}
      >
        <Drawer.Trigger asChild onClick={(e) => blocked && e.preventDefault()}>
          <button type="button" data-thing={thing} aria-describedby={describedBy} className={`${triggerClassName} cursor-pointer`}>{trigger}</button>
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-scrim" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 flex h-full max-h-[96dvh] flex-col rounded-t-panel border-t border-hairline bg-surface text-ink outline-none">
            <Drawer.Handle className="mt-3 !h-1.5 !w-10 !bg-track" />
            <div className="min-h-0 flex-1 overflow-y-auto pb-24">{body(phoneSlots)}</div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <MorphingDialog transition={preset.open}>
      <MorphingDialogTrigger thing={thing} className={triggerClassName} style={{ borderRadius: radius }} describedBy={describedBy} blocked={blocked}>
        {trigger}
      </MorphingDialogTrigger>
      <MorphingDialogContainer>
        <MorphingDialogContent style={{ borderRadius: 20 }} className="w-[min(560px,calc(100vw-32px))] border border-hairline bg-surface text-ink shadow-lift">
          {body(dialogSlots)}
        </MorphingDialogContent>
      </MorphingDialogContainer>
    </MorphingDialog>
  );
}

/** Opens a thing from outside (the island's search): clicks the trigger that carries data-thing. */
export function openThing(id: string) {
  const el = document.querySelector<HTMLElement>(`[data-thing="${CSS.escape(id)}"]`);
  el?.click();
}
