export function getContext2D(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Не удалось создать контекст 2D для OffscreenCanvas');
  return context;
}
