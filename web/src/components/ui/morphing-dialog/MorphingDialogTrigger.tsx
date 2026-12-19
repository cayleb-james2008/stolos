'use client';

import React, { useCallback } from 'react';
import { motion } from 'motion/react';

import { cn } from '@/lib/utils';
import { useMorphingDialog } from './context';

export type MorphingDialogTriggerProps = {
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  triggerRef?: React.RefObject<HTMLButtonElement>;
  /** Local edit: id of the text that describes the trigger (aria-describedby). */
  describedBy?: string;
  /** Local edit: true while something else (a keyboard drag) owns Enter and Space. */
  blocked?: boolean;
  /** Local edit: sets data-thing, so the island's search can open the sheet by clicking its trigger. */
  thing?: string;
};

function MorphingDialogTrigger({
  children,
  className,
  style,
  triggerRef,
  describedBy,
  blocked,
  thing,
}: MorphingDialogTriggerProps) {
  const { setIsOpen, isOpen, uniqueId } = useMorphingDialog();

  const handleClick = useCallback(() => {
    if (blocked) return;
    setIsOpen(!isOpen);
  }, [blocked, isOpen, setIsOpen]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (blocked) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setIsOpen(!isOpen);
      }
    },
    [blocked, isOpen, setIsOpen]
  );

  return (
    <motion.button
      ref={triggerRef}
      layoutId={`dialog-${uniqueId}`}
      className={cn('relative cursor-pointer', className)}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      style={style}
      aria-haspopup='dialog'
      data-thing={thing}
      aria-describedby={describedBy}
      aria-expanded={isOpen}
      aria-controls={`motion-ui-morphing-dialog-content-${uniqueId}`}
    >
      {children}
    </motion.button>
  );
}

export { MorphingDialogTrigger };
