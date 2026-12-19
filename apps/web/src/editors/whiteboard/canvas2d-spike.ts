// Spike 2D canvas renderer (replaced by SVG/DOM viewport)
export function clearBoard(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
}
