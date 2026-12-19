"use client";
// AI Elements Loader (adapted): eight-spoke spinner.
import { cn } from "@/lib/utils";
import type { HTMLAttributes } from "react";

export type LoaderProps = HTMLAttributes<HTMLDivElement> & { size?: number };

export const Loader = ({ className, size = 16, ...props }: LoaderProps) => (
  <div className={cn("inline-flex items-center justify-center", className)} {...props}>
    <svg height={size} width={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="animate-spin motion-reduce:animate-none">
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <line
          key={i}
          x1="12"
          y1="3"
          x2="12"
          y2="7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          opacity={0.25 + i * 0.1}
          transform={"rotate(" + i * 45 + " 12 12)"}
        />
      ))}
    </svg>
  </div>
);
