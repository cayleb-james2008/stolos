"use client";
// AI Elements Shimmer (adapted to Fleet tokens; static under prefers-reduced-motion).
import { cn } from "@/lib/utils";
import { motion, useReducedMotion } from "motion/react";
import { type CSSProperties, type ElementType, type JSX, memo, useMemo } from "react";

export type TextShimmerProps = {
  children: string;
  as?: ElementType;
  className?: string;
  duration?: number;
  spread?: number;
};

const ShimmerComponent = ({ children, as: Component = "p", className, duration = 2, spread = 2 }: TextShimmerProps) => {
  const reduce = useReducedMotion();
  const MotionComponent = motion.create(Component as keyof JSX.IntrinsicElements);
  const dynamicSpread = useMemo(() => (children?.length ?? 0) * spread, [children, spread]);

  if (reduce) {
    const Plain = Component as ElementType;
    return <Plain className={cn("inline-block text-ink-2", className)}>{children}</Plain>;
  }

  return (
    <MotionComponent
      animate={{ backgroundPosition: "0% center" }}
      className={cn(
        "relative inline-block bg-[length:250%_100%,auto] bg-clip-text text-transparent",
        "[--bg:linear-gradient(90deg,transparent_calc(50%-var(--spread)),var(--ink),transparent_calc(50%+var(--spread)))] [background-repeat:no-repeat,padding-box]",
        className,
      )}
      initial={{ backgroundPosition: "100% center" }}
      style={
        {
          "--spread": dynamicSpread + "px",
          backgroundImage: "var(--bg), linear-gradient(var(--ink-2), var(--ink-2))",
        } as CSSProperties
      }
      transition={{ repeat: Number.POSITIVE_INFINITY, duration, ease: "linear" }}
    >
      {children}
    </MotionComponent>
  );
};

export const Shimmer = memo(ShimmerComponent);
