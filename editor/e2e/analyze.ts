// Checks on an exported MP4 with ffmpeg/ffprobe (local tools, local files).
import { execFileSync } from "node:child_process";

const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

export interface ProbeOut { duration: number; video: { codec: string; width: number; height: number; fps: number; frames: number; duration: number }; audio: { codec: string; sampleRate: number; channels: number; duration: number } | null }

export function probeFile(file: string): ProbeOut {
  const j = JSON.parse(run("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", file]).toString());
  const v = j.streams.find((s: any) => s.codec_type === "video");
  const a = j.streams.find((s: any) => s.codec_type === "audio");
  const [n, d] = String(v.avg_frame_rate).split("/").map(Number);
  return {
    duration: +j.format.duration,
    video: { codec: v.codec_name, width: v.width, height: v.height, fps: n / (d || 1), frames: +v.nb_read_frames, duration: +v.duration },
    audio: a ? { codec: a.codec_name, sampleRate: +a.sample_rate, channels: a.channels, duration: +a.duration } : null,
  };
}

/** Full decode with no errors = a valid file. */
export function decodesCleanly(file: string): string {
  return execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "null", "-"], { stdio: ["ignore", "pipe", "pipe"] }).toString() +
    "";
}

/** Times (s) where the picture flashes white (the fixtures flash at the start of every phrase). Measured in a band
 * of the main picture, so the blurred background of "fit" doesn't count. */
export function flashTimes(file: string): number[] {
  const out = execFileSync("ffmpeg", ["-v", "info", "-i", file, "-vf", "crop=iw/2:ih/10:iw/4:ih*0.37,scale=54:19,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-an", "-f", "null", "-"], { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] }).toString();
  const frames: { t: number; y: number }[] = [];
  let t = 0;
  for (const line of out.split("\n")) {
    const m = line.match(/pts_time:([\d.]+)/);
    if (m) t = +m[1];
    const y = line.match(/YAVG=([\d.]+)/);
    if (y) frames.push({ t, y: +y[1] });
  }
  const times: number[] = [];
  for (let i = 0; i < frames.length; i++) if (frames[i].y > 185 && (i === 0 || frames[i - 1].y <= 185)) times.push(frames[i].t);
  return times;
}

/** Times (s) where the 2 kHz beep starts. */
export function beepTimes(file: string): number[] {
  const raw = run("ffmpeg", ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-af", "bandpass=f=2000:width_type=h:w=120,bandpass=f=2000:width_type=h:w=120", "-f", "f32le", "-"]);
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const hop = 80; // 5 ms
  const times: number[] = [];
  let on = false;
  for (let i = 0; i + hop <= x.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += x[j] * x[j];
    const db = 10 * Math.log10(s / hop + 1e-12);
    if (!on && db > -24) { times.push(i / 16000); on = true; }
    else if (on && db < -34) on = false;
  }
  return times;
}

export function wer(ref: string, hyp: string): number {
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zñ0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const r = norm(ref), h = norm(hyp);
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)]);
  for (let j = 1; j <= h.length; j++) d[0][j] = j;
  for (let i = 1; i <= r.length; i++) for (let j = 1; j <= h.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
  return d[r.length][h.length] / Math.max(1, r.length);
}
