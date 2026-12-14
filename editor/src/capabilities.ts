// What this browser can do, checked at runtime (never by user agent): it decides which path the edit takes and
// what Rubén tells the owner when something isn't possible here.
export interface Capabilities {
  videoCodecs: boolean;       // VideoDecoder + VideoEncoder
  audioDecoder: boolean;      // WebCodecs AudioDecoder (Safari 26+); without it, audio is decoded with Web Audio
  offscreen: boolean;         // OffscreenCanvas 2D in a worker
  camera: boolean;            // getUserMedia + MediaRecorder
  webgpu: boolean;
  isolated: boolean;          // SharedArrayBuffer → multi-threaded wasm
  shareFiles: boolean;
  wakeLock: boolean;
  storageFreeMB: number | null;
  memoryGB: number | null;
}

export async function detect(): Promise<Capabilities> {
  const g = globalThis as any;
  let shareFiles = false;
  try { shareFiles = !!navigator.canShare?.({ files: [new File([new Uint8Array(1)], "x.mp4", { type: "video/mp4" })] }); } catch { /* no */ }
  let webgpu = false;
  try { webgpu = !!(await (navigator as any).gpu?.requestAdapter()); } catch { /* no */ }
  let storageFreeMB: number | null = null;
  try { const e = await navigator.storage?.estimate(); if (e?.quota) storageFreeMB = Math.round(((e.quota ?? 0) - (e.usage ?? 0)) / 1e6); } catch { /* unknown */ }
  return {
    videoCodecs: "VideoDecoder" in g && "VideoEncoder" in g && "VideoFrame" in g,
    audioDecoder: "AudioDecoder" in g && "AudioData" in g,
    offscreen: "OffscreenCanvas" in g && !!new OffscreenCanvas(1, 1).getContext("2d"),
    camera: !!navigator.mediaDevices?.getUserMedia && "MediaRecorder" in g,
    webgpu,
    isolated: !!g.crossOriginIsolated,
    shareFiles,
    wakeLock: "wakeLock" in navigator,
    storageFreeMB,
    memoryGB: (navigator as any).deviceMemory ?? null,
  };
}

/** Can the full local edit run here at all? */
export function canEdit(c: Capabilities): boolean {
  return c.videoCodecs && c.offscreen;
}
