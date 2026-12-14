// Subtitles: turning words into short pages that read well on a phone, laying them out in two balanced lines inside
// Instagram's safe area, and drawing them in Rubén's look (paper and blue ink). The same drawing code runs in the
// live preview and in the export, so what the owner sees is what gets saved.
import type { EdlCaption, EdlWord, OutputCaption } from "./edl";

export interface GroupOptions {
  /** most characters on screen at once (two lines) */
  maxChars: number;
  /** longest a page stays, seconds */
  maxDuration: number;
  /** a pause longer than this starts a new page, seconds */
  pauseBreak: number;
}

export const GROUP_DEFAULTS: GroupOptions = { maxChars: 30, maxDuration: 2.8, pauseBreak: 0.45 };

/** Clean a word as Whisper gives it (leading space, sometimes a lone punctuation mark). */
export function cleanWords(words: EdlWord[]): EdlWord[] {
  const out: EdlWord[] = [];
  for (const w of words) {
    const text = w.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (/^[\p{P}]+$/u.test(text) && out.length) { out[out.length - 1].text += text; continue; }
    if (/^\[.*\]$|^\(.*\)$/.test(text)) continue; // [Música], (risas): not speech
    out.push({ text, start: w.start, end: Math.max(w.end, w.start + 0.02) });
  }
  return out;
}

const endsSentence = (t: string) => /[.!?…]["»”)]*$/.test(t);
const endsClause = (t: string) => /[,;:]["»”)]*$/.test(t);

/** Words → caption pages (source timeline). */
export function groupCaptions(words: EdlWord[], opts: Partial<GroupOptions> = {}): EdlCaption[] {
  const o = { ...GROUP_DEFAULTS, ...opts };
  const ws = cleanWords(words);
  const pages: EdlCaption[] = [];
  let cur: EdlWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    pages.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(" "), words: cur });
    cur = [];
  };
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (cur.length) {
      const len = cur.map((x) => x.text).join(" ").length + 1 + w.text.length;
      const prev = cur[cur.length - 1];
      const tooLong = len > o.maxChars || w.end - cur[0].start > o.maxDuration;
      const pause = w.start - prev.end > o.pauseBreak;
      // a comma is a good place to turn the page once there is enough on it
      const clause = endsClause(prev.text) && cur.map((x) => x.text).join(" ").length >= o.maxChars * 0.45;
      if (tooLong || pause || endsSentence(prev.text) || clause) flush();
    }
    cur.push(w);
  }
  flush();
  // a lonely last word joins the page before it when it fits
  for (let i = pages.length - 1; i > 0; i--) {
    const p = pages[i], q = pages[i - 1];
    if (p.words!.length === 1 && !endsSentence(q.text) && q.text.length + 1 + p.text.length <= o.maxChars + 6 && p.start - q.end < o.pauseBreak) {
      q.words = [...q.words!, ...p.words!];
      q.text = q.words.map((w) => w.text).join(" ");
      q.end = p.end;
      pages.splice(i, 1);
    }
  }
  return pages;
}

// Spanish words that should not end a line ("de / la casa" reads badly; "de la / casa" too)
const WEAK = new Set(("a al ante con contra de del desde el en entre hacia hasta la las lo los mi mis para por que se según sin " +
  "so sobre su sus tras tu tus un una unas unos y e o u ni me te le les nos muy más pero como cuando donde si no ya").split(" "));
const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * One or two lines for a page, as balanced as possible, never ending a line on a weak word when there is a choice.
 * `measure` gives the width of a string in the final font.
 */
export function splitLines(words: string[], measure: (s: string) => number, maxWidth: number): string[][] {
  const full = words.join(" ");
  if (words.length < 2 || (measure(full) <= maxWidth && full.length <= 16)) return [words];
  let best: { cost: number; k: number } | null = null;
  for (let k = 1; k < words.length; k++) {
    const a = words.slice(0, k).join(" "), b = words.slice(k).join(" ");
    const wa = measure(a), wb = measure(b);
    let cost = Math.abs(wa - wb) + Math.max(0, Math.max(wa, wb) - maxWidth) * 10;
    if (WEAK.has(bare(words[k - 1]))) cost += maxWidth * 0.6;
    if (endsClause(words[k - 1]) || endsSentence(words[k - 1])) cost -= maxWidth * 0.25;
    if (wb > wa) cost += (wb - wa) * 0.15; // a slightly longer top line looks better than a longer bottom one
    if (!best || cost < best.cost) best = { cost, k };
  }
  if (measure(full) <= maxWidth && best && best.cost > maxWidth * 0.5) return [words];
  return [words.slice(0, best!.k), words.slice(best!.k)];
}

// ── look ──────────────────────────────────────────────────────────────────────
export const RUBEN = {
  paper: "#f6f0e2",
  ink: "#2c3592",
  inkText: "#1f2569",
  shadow: "rgba(20, 18, 40, 0.28)",
  font: (px: number) => `800 ${px}px system-ui, -apple-system, "SF Pro Display", "Helvetica Neue", Roboto, Arial, sans-serif`,
};

export interface CaptionLayout {
  width: number;
  height: number;
  fontPx: number;
  /** vertical centre of the block, px */
  centerY: number;
  maxWidth: number;
  lineHeight: number;
}

/** Safe area for 9:16 Reels: clear of the top bar, the bottom caption/audio bar and the right-hand buttons. */
export function captionLayout(width: number, height: number): CaptionLayout {
  const fontPx = Math.round(width * 0.068);
  return { width, height, fontPx, centerY: Math.round(height * 0.63), maxWidth: Math.round(width * 0.72), lineHeight: Math.round(fontPx * 1.36) };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const roundRect = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/** Caches each page's line split (measuring is the expensive part, and a page is drawn ~60 times). */
export class CaptionPainter {
  private cache = new Map<OutputCaption, { lines: { words: { text: string; i: number; w: number }[]; width: number }[]; space: number }>();
  constructor(private layout: CaptionLayout) {}

  private shape(ctx: Ctx, c: OutputCaption) {
    let s = this.cache.get(c);
    if (s) return s;
    ctx.font = RUBEN.font(this.layout.fontPx);
    const texts = c.words?.length ? c.words.map((w) => w.text) : c.text.split(/\s+/).filter(Boolean);
    const space = ctx.measureText(" ").width * 1.35; // a little air, so the highlight never touches the next word
    const split = splitLines(texts, (t) => ctx.measureText(t).width, this.layout.maxWidth);
    let i = 0;
    const lines = split.map((ws) => {
      const words = ws.map((text) => ({ text, i: i++, w: ctx.measureText(text).width }));
      return { words, width: words.reduce((a, w) => a + w.w, 0) + space * (words.length - 1) };
    });
    s = { lines, space };
    this.cache.set(c, s);
    return s;
  }

  /** Draw the caption showing at output time `t` (if any). */
  draw(ctx: Ctx, captions: OutputCaption[], t: number) {
    const c = findCaption(captions, t);
    if (!c) return;
    const L = this.layout;
    const { lines, space } = this.shape(ctx, c);
    const active = c.words?.length ? c.words.findIndex((w, k) => t >= w.start && (t < (c.words![k + 1]?.start ?? c.end))) : -1;
    const padX = L.fontPx * 0.45, padY = L.fontPx * 0.2, radius = L.fontPx * 0.32;
    const blockH = lines.length * L.lineHeight;
    let y = L.centerY - blockH / 2;
    // entrance: a page settles in over its first 120 ms
    const age = t - c.start;
    const lift = age < 0.12 ? (1 - age / 0.12) * L.fontPx * 0.25 : 0;
    ctx.save();
    ctx.font = RUBEN.font(L.fontPx);
    ctx.textBaseline = "middle";
    for (const line of lines) {
      const x0 = (L.width - line.width) / 2;
      const cy = y + L.lineHeight / 2 + lift;
      // paper strip behind the line
      ctx.shadowColor = RUBEN.shadow;
      ctx.shadowBlur = L.fontPx * 0.35;
      ctx.shadowOffsetY = L.fontPx * 0.08;
      ctx.fillStyle = RUBEN.paper;
      roundRect(ctx, x0 - padX, cy - L.lineHeight / 2 + padY * 0.3, line.width + padX * 2, L.lineHeight - padY * 0.6, radius);
      ctx.fill();
      ctx.shadowColor = "transparent";
      let x = x0;
      for (const w of line.words) {
        if (w.i === active) {
          ctx.fillStyle = RUBEN.ink;
          roundRect(ctx, x - padX * 0.3, cy - L.lineHeight / 2 + padY * 0.75, w.w + padX * 0.6, L.lineHeight - padY * 1.5, radius * 0.75);
          ctx.fill();
          ctx.fillStyle = RUBEN.paper;
        } else ctx.fillStyle = RUBEN.inkText;
        ctx.fillText(w.text, x, cy + L.fontPx * 0.04);
        x += w.w + space;
      }
      y += L.lineHeight;
    }
    ctx.restore();
  }
}

export function findCaption(captions: OutputCaption[], t: number): OutputCaption | undefined {
  // binary search: captions are sorted and never overlap
  let lo = 0, hi = captions.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, c = captions[mid];
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else return c;
  }
  return undefined;
}
