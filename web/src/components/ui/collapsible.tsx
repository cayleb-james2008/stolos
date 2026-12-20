"use client";

import * as React from "react";
import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

type CollapsibleProps = Omit<React.ComponentProps<typeof CollapsiblePrimitive.Root>, "onOpenChange"> & {
  onOpenChange?: (open: boolean) => void;
};

const Collapsible = React.forwardRef<HTMLDivElement, CollapsibleProps>(
  ({ onOpenChange, ...props }, ref) => (
    <CollapsiblePrimitive.Root
      ref={ref}
      {...props}
      onOpenChange={onOpenChange ? (open) => onOpenChange(open) : undefined}
    />
  ),
);
Collapsible.displayName = "Collapsible";

const CollapsibleTrigger = CollapsiblePrimitive.Trigger;
const CollapsibleContent = CollapsiblePrimitive.Panel;

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
export type { CollapsibleProps };
