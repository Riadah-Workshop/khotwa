// The vertical scale of the SVG charts (group B15 of docs/DUPLICATES-AUDIT.md). The attendance report drew it three times
// (line chart, column chart, grouped chart) and the home page a fourth time; they are the same formula.

/** Where a value falls on the vertical axis: `0` sits `bottomPad` above the bottom edge, `top` sits `topPad` below the top edge. */
export function scaleY(value: number, top: number, height: number, topPad: number, bottomPad: number): number {
  return topPad + (1 - value / top) * (height - topPad - bottomPad);
}
