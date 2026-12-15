import type { Placement } from "./scoring";

/** What the mouse is over. The tooltip prices it, so an open one follows the prices on screen. */
export type Tip = { kind: "item"; id: number } | { kind: "source"; placement: Placement };

export const tooltip: { tip?: Tip; x: number; y: number } = $state({ x: 0, y: 0 });

export function showTip(tip: Tip, e: MouseEvent) {
  tooltip.tip = tip;
  moveTip(e);
}

export function moveTip(e: MouseEvent) {
  tooltip.x = e.clientX;
  tooltip.y = e.clientY;
}

export function hideTip() {
  tooltip.tip = undefined;
}
