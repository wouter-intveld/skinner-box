import type { SourceShare } from "./scoring";

export type Tip = { kind: "item"; id: number } | { kind: "source"; share: SourceShare };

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
