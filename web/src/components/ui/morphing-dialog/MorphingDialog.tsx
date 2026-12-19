'use client';

import React from 'react';
import { MotionConfig, Transition } from 'motion/react';

import { MorphingDialogProvider } from './context';

export type MorphingDialogProps = {
  children: React.ReactNode;
  transition?: Transition;
};

function MorphingDialog({ children, transition }: MorphingDialogProps) {
  return (
    <MorphingDialogProvider>
      <MotionConfig transition={transition}>{children}</MotionConfig>
    </MorphingDialogProvider>
  );
}

export { MorphingDialog };
