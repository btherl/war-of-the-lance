// The screen canvas at any size, every row and column alike: the 560 × 384 frame is scaled up
// by a whole number with sharp pixels, to at least the canvas's size in device pixels, and the
// browser smooths it the rest of the way. (Nearest-neighbour scaling by 1.5 makes alternate
// rows one and two pixels high: the TV's blended rows then come and go line by line.)

export class ScreenView {
  private readonly frame = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private scale = 0;

  constructor(private readonly canvas: HTMLCanvasElement, width: number, height: number) {
    this.frame.width = width;
    this.frame.height = height;
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.fit()).observe(canvas);
    this.fit();
  }

  /** Shows a frame (`width` × `height`). */
  show(image: ImageData): void {
    this.frame.getContext('2d')!.putImageData(image, 0, 0);
    this.paint();
  }

  /** The whole number to scale by: enough to cover the canvas as shown. */
  private fit(): void {
    const shown = this.canvas.clientWidth * devicePixelRatio;
    const scale = Math.max(1, Math.ceil(shown / this.frame.width - 0.01));
    if (scale === this.scale) return;
    this.scale = scale;
    this.canvas.width = this.frame.width * scale;
    this.canvas.height = this.frame.height * scale;
    this.paint();
  }

  private paint(): void {
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.frame, 0, 0, this.canvas.width, this.canvas.height);
  }
}
