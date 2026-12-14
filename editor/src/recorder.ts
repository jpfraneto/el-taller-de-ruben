// Recording in the page: the front camera, up to 60 s, into whatever this browser records best (MP4 on Safari,
// MP4 or WebM on Chrome). The file stays in memory and then in IndexedDB; it never goes anywhere else.
export interface Recording { blob: Blob; mime: string; seconds: number }

const TYPES = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];

export class Recorder {
  stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private t0 = 0;
  private timer = 0;
  facing: "user" | "environment" = "user";

  async open(video: HTMLVideoElement): Promise<void> {
    this.close();
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: this.facing, width: { ideal: 1080 }, height: { ideal: 1920 }, frameRate: { ideal: 30, max: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    video.srcObject = this.stream;
    video.muted = true;
    video.playsInline = true;
    await video.play().catch(() => {});
  }

  start(onTick: (s: number) => void, maxSeconds: number, onAutoStop: () => void) {
    if (!this.stream) throw new Error("sin cámara");
    const mime = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 128_000 } : undefined);
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.t0 = performance.now();
    this.timer = window.setInterval(() => {
      const s = (performance.now() - this.t0) / 1000;
      onTick(s);
      if (s >= maxSeconds) onAutoStop();
    }, 200);
  }

  get recording() { return this.rec?.state === "recording"; }

  stop(): Promise<Recording> {
    clearInterval(this.timer);
    const rec = this.rec;
    if (!rec) return Promise.reject(new Error("no estaba grabando"));
    const seconds = (performance.now() - this.t0) / 1000;
    return new Promise((resolve) => {
      rec.onstop = () => {
        const mime = rec.mimeType || this.chunks[0]?.type || "video/mp4";
        resolve({ blob: new Blob(this.chunks, { type: mime.split(";")[0] }), mime, seconds });
        this.chunks = [];
      };
      rec.stop();
    });
  }

  close() {
    clearInterval(this.timer);
    if (this.rec && this.rec.state !== "inactive") { this.rec.ondataavailable = null; this.rec.onstop = null; this.rec.stop(); }
    this.rec = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
