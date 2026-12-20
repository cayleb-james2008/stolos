// Move 5: the focus sheet. Opening a thing grows it out of itself (Motion Primitives morphing dialog) into a
// centred sheet on a desktop, and a Vaul drawer with snap points on compact widths (<768px: phones and narrow tablets). One component for both, so a
// study writes the body once. `thing` marks the trigger so the island's search can open it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import {
  MorphingDialog, MorphingDialogClose, MorphingDialogContainer, MorphingDialogContent,
  MorphingDialogDescription, MorphingDialogSubtitle, MorphingDialogTitle, MorphingDialogTrigger,
  useMorphingDialog,
} from "@/components/ui/morphing-dialog";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { activateModalFocus } from "@/lib/modal-focus";
import * as preset from "@/motion";

export type Slots = {
  Title: (p: { children: ReactNode; className?: string }) => ReactNode;
  Sub: (p: { children: ReactNode; className?: string }) => ReactNode;
  Desc: (p: { children: ReactNode; className?: string }) => ReactNode;
  Close: () => ReactNode;
  /** Close the sheet programmatically (e.g. after navigating from a result). */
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

function MorphingDismissBridge({ dismissRef }: { dismissRef: { current: () => void } }) {
  const { setIsOpen } = useMorphingDialog();
  useEffect(() => {
    dismissRef.current = () => setIsOpen(false);
    return () => {
      dismissRef.current = () => {};
    };
  }, [dismissRef, setIsOpen]);
  return null;
}

export function FocusSheet({ thing, trigger, body, describedBy, blocked, radius = 14, triggerClassName = "block w-full text-left" }: {
  thing: string; trigger: ReactNode; body: (s: Slots) => ReactNode; describedBy?: string; blocked?: boolean; radius?: number; triggerClassName?: string;
}) {
  // The compact top bar appears below md (768px); keep the sheet in drawer form across that same
  // range so choosing a run can dismiss it on phones and narrow tablets alike.
  const phone = useMediaQuery("(max-width: 767px)");
  const [snap, setSnap] = useState<number | string | null>(SNAPS[0]);
  const [open, setOpen] = useState(false);
  const [drawerNode, setDrawerNode] = useState<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const dismissRef = useRef<() => void>(() => {});

  // Do not let an open drawer reappear if the viewport crosses into desktop and back.
  useEffect(() => {
    if (!phone) setOpen(false);
  }, [phone]);

  useEffect(() => {
    if (!phone || !open || !drawerNode) return;
    return activateModalFocus(drawerNode, { opener: triggerRef.current ?? openerRef.current });
  }, [phone, open, drawerNode]);

  if (phone) {
    const phoneSlots: Slots = { ...drawerSlots, dismiss: () => setOpen(false) };
    return (
      <Drawer.Root
        open={open}
        onOpenChange={(next) => {
          if (next) {
            const active = document.activeElement;
            openerRef.current =
              active instanceof HTMLElement && active !== document.body ? active : triggerRef.current;
            setSnap(SNAPS[0]);
          }
          setOpen(next);
        }}
        snapPoints={SNAPS}
        activeSnapPoint={snap}
        setActiveSnapPoint={setSnap}
      >
        <Drawer.Trigger asChild onClick={(e) => blocked && e.preventDefault()}>
          <button ref={triggerRef} type="button" data-thing={thing} aria-describedby={describedBy} className={`${triggerClassName} cursor-pointer`}>{trigger}</button>
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-scrim" />
          <Drawer.Content
            ref={setDrawerNode}
            role="dialog"
            aria-modal="true"
            className="fixed inset-x-0 bottom-0 z-50 flex h-full max-h-[96dvh] flex-col rounded-t-panel border-t border-hairline bg-surface text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue"
          >
            <div
              className="flex min-h-0 flex-col"
              style={{ height: "calc(96dvh - var(--snap-point-height, 0px))" }}
            >
              <Drawer.Handle className="mt-3 !h-1.5 !w-10 !bg-track" />
              <div data-vaul-no-drag="" className="min-h-0 flex-1 touch-pan-y overflow-y-auto">{body(phoneSlots)}</div>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  const desktopSlots: Slots = { ...dialogSlots, dismiss: () => dismissRef.current() };
  return (
    <MorphingDialog transition={preset.open}>
      <MorphingDismissBridge dismissRef={dismissRef} />
      <MorphingDialogTrigger thing={thing} className={triggerClassName} style={{ borderRadius: radius }} describedBy={describedBy} blocked={blocked}>
        {trigger}
      </MorphingDialogTrigger>
      <MorphingDialogContainer>
        <MorphingDialogContent style={{ borderRadius: 20 }} className="w-[min(560px,calc(100vw-32px))] border border-hairline bg-surface text-ink shadow-lift">
          {body(desktopSlots)}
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
