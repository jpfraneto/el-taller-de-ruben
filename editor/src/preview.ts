// Watching an edit without rendering it: the original plays in a hidden <video>, jumping over what was cut, and a
// canvas draws the 9:16 framing and the subtitles with the same code the export uses. Changing the framing, the
// pauses or the subtitles shows up at once; only "guardar" renders.
import { captionsOnOutput, outputDuration, timeline, type EditDecisionList, type OutputCaption, type TimelineSegment } from "./edl";
import { compose, drawComposition, type Composition } from "./framing";
import { CaptionPainter, captionLayout } from "./captions";

export class EdlPreview {
  private edl!: EditDecisionList;
  private segs: TimelineSegment[] = [];
  private captions: OutputCaption[] = [];
  private painter!: CaptionPainter;
  private comp!: Composition;
  private ctx: CanvasRenderingContext2D;
  private tiny = document.createElement("canvas");
  private tinyCtx: CanvasRenderingContext2D;
  private index = 0;
  private raf = 0;
  playing = false;
  onTime?: (t: number, total: number) => void;
  onEnd?: () => void;

  constructor(private video: HTMLVideoElement, private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.tiny.width = 36; this.tiny.height = 64;
    this.tinyCtx = this.tiny.getContext("2d")!;
    video.playsInline = true;
    video.preload = "auto";
  }

  setEdl(edl: EditDecisionList) {
    this.edl = edl;
    this.segs = timeline(edl);
    this.captions = edl.style.captions ? captionsOnOutput(edl) : [];
    const w = this.canvas.width, h = this.canvas.height;
    this.painter = new CaptionPainter(captionLayout(w, h));
    const vw = this.video.videoWidth || edl.source.width, vh = this.video.videoHeight || edl.source.height;
    this.comp = compose(vw, vh, w, h, edl.framing);
    this.index = Math.min(this.index, this.segs.length - 1);
    this.draw();
  }

  get duration() { return this.edl ? outputDuration(this.edl) : 0; }

  /** output time of what's on screen */
  get time(): number {
    const s = this.segs[this.index];
    if (!s) return 0;
    return s.outStart + Math.max(0, this.video.currentTime - s.sourceStart);
  }

  async play() {
    if (!this.segs.length) return;
    const s = this.segs[this.index];
    const end = s.sourceStart + s.frames / this.edl.output.fps;
    if (this.video.currentTime < s.sourceStart - 0.05 || this.video.currentTime >= end) this.video.currentTime = s.sourceStart;
    this.playing = true;
    await this.video.play().catch(() => { this.playing = false; });
    this.loop();
  }

  pause() {
    this.playing = false;
    this.video.pause();
    cancelAnimationFrame(this.raf);
    this.draw();
  }

  seek(outT: number) {
    let i = this.segs.findIndex((s) => outT < s.outStart + s.frames / this.edl.output.fps);
    if (i < 0) i = this.segs.length - 1;
    this.index = i;
    const s = this.segs[i];
    this.video.currentTime = s.sourceStart + Math.max(0, outT - s.outStart);
    this.video.addEventListener("seeked", () => this.draw(), { once: true });
  }

  private loop = () => {
    if (!this.playing) return;
    const fps = this.edl.output.fps;
    const s = this.segs[this.index];
    if (this.video.currentTime >= s.sourceStart + s.frames / fps - 0.02) {
      if (this.index + 1 < this.segs.length) {
        this.index++;
        this.video.currentTime = this.segs[this.index].sourceStart;
      } else {
        this.pause();
        this.index = 0;
        this.onEnd?.();
        return;
      }
    }
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  draw() {
    if (!this.edl) return;
    const { width: w, height: h } = this.canvas;
    if (this.video.readyState >= 2) drawComposition(this.ctx, this.video, this.comp, w, h, { canvas: this.tiny, ctx: this.tinyCtx });
    else { this.ctx.fillStyle = "#14162b"; this.ctx.fillRect(0, 0, w, h); }
    const t = this.time;
    if (this.captions.length) this.painter.draw(this.ctx, this.captions, t);
    this.onTime?.(t, this.duration);
  }

  dispose() {
    this.pause();
    this.onTime = this.onEnd = undefined;
  }
}
