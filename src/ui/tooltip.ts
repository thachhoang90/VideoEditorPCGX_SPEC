import { create } from 'zustand';

interface TipState {
  tip: { x: number; y: number; text: string } | null;
}

export const useTooltip = create<TipState>(() => ({ tip: null }));

export function showTip(e: { clientX: number; clientY: number }, text: string): void {
  useTooltip.setState({ tip: { x: e.clientX, y: e.clientY, text } });
}

export function hideTip(): void {
  if (useTooltip.getState().tip) useTooltip.setState({ tip: null });
}
