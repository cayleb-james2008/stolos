import type { PromptImage } from "@/lib/types";

export type ComposerCommand = { name: string; description?: string };

export type ComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onOpenPalette: () => void;
  onCommand: (name: string) => void;
  commands: ComposerCommand[];
  running: boolean;
  busy: boolean;
  blocked: boolean;
  modelHint?: string;
  modeHint?: string;
  images?: PromptImage[];
  onAddImages?: (images: PromptImage[]) => void;
  onRemoveImage?: (index: number) => void;
};
