// The vertical composition: where to cut the 9:16 window out of the source (fill), or how to place the whole source
// over a blurred copy of itself (fit). Pure geometry, shared by preview and export.
import type { EdlFraming } from "./edl";

export interface Rect { x: number; y: number; w: number; h: number }

export interface Composition {
  mode: "fill" | "fit";
  /** part of the source drawn as the main picture (source display pixels) */
  src: Rect;
  /** where it goes on the output */
  dst: Rect;
  /** fit only: part of the source stretched behind, blurred */
  background?: Rect;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The 9:16 window of the source for a centre (0..1) and zoom. */
export function coverRect(srcW: number, srcH: number, outW: number, outH: number, cx = 0.5, cy = 0.5, zoom = 1): Rect {
  const target = outW / outH;
  let w = srcW, h = srcW / target;
  if (h > srcH) { h = srcH; w = srcH * target; }
  w /= zoom; h /= zoom;
  const x = clamp(cx * srcW - w / 2, 0, srcW - w), y = clamp(cy * srcH - h / 2, 0, srcH - h);
  return { x, y, w, h };
}

export function compose(srcW: number, srcH: number, outW: number, outH: number, f: EdlFraming): Composition {
  if (f.mode === "fill") return { mode: "fill", src: coverRect(srcW, srcH, outW, outH, f.centerX, f.centerY, f.zoom), dst: { x: 0, y: 0, w: outW, h: outH } };
  const scale = Math.min(outW / srcW, outH / srcH) * f.zoom;
  const w = srcW * scale, h = srcH * scale;
  // a landscape video sits a little above the middle, leaving the lower third for the subtitles
  const y = clamp(outH * 0.42 - h / 2, 0, outH - h);
  const dst = { x: (outW - w) / 2, y, w, h };
  const src = { x: 0, y: 0, w: srcW, h: srcH };
  if (w > outW || h > outH) {
    // zoomed past the edges: crop what falls outside
    const sx = Math.max(0, -dst.x) / scale, sy = Math.max(0, -dst.y) / scale;
    src.x = sx; src.y = sy; src.w = Math.min(srcW, outW / scale); src.h = Math.min(srcH, outH / scale);
    dst.x = Math.max(0, dst.x); dst.y = Math.max(0, dst.y); dst.w = src.w * scale; dst.h = src.h * scale;
  }
  return { mode: "fit", src, dst, background: coverRect(srcW, srcH, outW, outH, 0.5, 0.5, 1) };
}

/** First framing guess from the shape of the source: vertical-ish fills, landscape fits (no unnecessary cropping). */
export function defaultFraming(srcW: number, srcH: number, face?: { x: number; y: number } | null): EdlFraming {
  const aspect = srcW / srcH;
  if (aspect <= 0.8) return { mode: "fill", centerX: face?.x ?? 0.5, centerY: face ? clamp(face.y + 0.08, 0, 1) : 0.45, zoom: 1 };
  // fit shows everything; the subject is remembered for when the owner switches to "Llenar"
  return { mode: "fit", centerX: face?.x ?? 0.5, centerY: face?.y ?? 0.5, zoom: 1 };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Img = CanvasImageSource;

/**
 * Draw one composed frame. `tiny` is a small scratch canvas used for the background blur (draw tiny, scale up):
 * cheap, and works where `ctx.filter` doesn't (Safari).
 */
export function drawComposition(ctx: Ctx, img: Img, c: Composition, outW: number, outH: number, tiny?: { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx }) {
  if (c.mode === "fit") {
    if (c.background && tiny) {
      const b = c.background;
      tiny.ctx.imageSmoothingEnabled = true;
      tiny.ctx.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, tiny.canvas.width, tiny.canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "low";
      ctx.drawImage(tiny.canvas, 0, 0, outW, outH);
      ctx.fillStyle = "rgba(10, 12, 30, 0.28)";
      ctx.fillRect(0, 0, outW, outH);
    } else {
      ctx.fillStyle = "#14162b";
      ctx.fillRect(0, 0, outW, outH);
    }
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, c.src.x, c.src.y, c.src.w, c.src.h, c.dst.x, c.dst.y, c.dst.w, c.dst.h);
}
