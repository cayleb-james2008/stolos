// The four looks and three sizes the screen uses.
import type { ComponentProps, MouseEvent } from "react";
import { cn } from "@/lib/utils";

const VARIANTS = {
  primary: "bg-ink-button text-ink-button-fg shadow-button hover:opacity-90",
  outline: "border border-hairline-strong bg-surface text-ink hover:bg-board",
  ghost: "text-ink-2 hover:bg-track hover:text-ink",
  danger: "border border-bad-line bg-surface text-bad hover:bg-bad-soft",
};
const SIZES = {
  sm: "h-8 gap-1.5 px-3 text-meta pointer-coarse:h-11 pointer-coarse:px-4",
  md: "h-9 gap-2 px-4 text-sm pointer-coarse:h-11",
  icon: "size-8 pointer-coarse:size-11",
};

/** For buttons that take each other's place: every further click of a double or triple click was meant for the first one. */
export const oneClick = { onClickCapture: (e: MouseEvent) => void (e.detail > 1 && e.stopPropagation()) };

export function Button({ variant = "outline", size = "sm", className, ...props }: ComponentProps<"button"> & { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-control font-medium whitespace-nowrap transition-[background-color,border-color,color,opacity,scale] duration-(--press) active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}