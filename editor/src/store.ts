// The owner's work in progress, kept only on this device (IndexedDB): the original video, what Rubén heard and
// decided, and the finished video. A reload, a crash or a locked screen never loses the recording.
import type { EditDecisionList, EdlWord } from "./edl";

export interface Work {
  id: "actual";
  original: Blob;
  name: string;
  created: number;
  duration?: number;
  pcm?: Float32Array;   // 16 kHz mono of the part being edited
  range?: [number, number];
  words?: EdlWord[] | null;
  edl?: EditDecisionList;
  result?: Blob;
  resultEdlJson?: string;
}

const DB = "ruben-editor", STORE = "trabajo";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    d.close();
  }
}

// Safari in a private window (and WebKit's ephemeral sessions) can't keep Blobs in IndexedDB: there the videos are
// kept as their bytes instead, as long as they're not huge.
interface Bytes { __bytes: ArrayBuffer; type: string }
const MAX_BYTES = 200e6;
const isBytes = (v: unknown): v is Bytes => !!v && typeof v === "object" && "__bytes" in (v as object);
const fromStored = (v: unknown) => (isBytes(v) ? new Blob([v.__bytes], { type: v.type }) : v);
async function toBytes(w: Work): Promise<Work | null> {
  const out: any = { ...w };
  for (const k of ["original", "result"] as const) {
    const b = w[k];
    if (b instanceof Blob) {
      if (b.size > MAX_BYTES) return null;
      out[k] = { __bytes: await b.arrayBuffer(), type: b.type } satisfies Bytes;
    }
  }
  return out;
}

export async function loadWork(): Promise<Work | null> {
  try {
    const w = (await tx<Work | undefined>("readonly", (s) => s.get("actual") as IDBRequest<Work | undefined>)) ?? null;
    if (w) { w.original = fromStored(w.original) as Blob; if (w.result) w.result = fromStored(w.result) as Blob; }
    return w;
  } catch {
    return null;
  }
}

/** Merge and save; false when this browser couldn't keep it (the work goes on in memory, and the owner is told). */
export async function saveWork(patch: Partial<Work> & { original?: Blob }): Promise<boolean> {
  let next: Work;
  try {
    const cur = await loadWork();
    next = { ...(cur ?? {}), ...patch, id: "actual" } as Work;
    if (!next.original) return false;
  } catch {
    return false;
  }
  try {
    await tx("readwrite", (s) => s.put(next));
    return true;
  } catch {
    try {
      const bytes = await toBytes(next);
      if (!bytes) return false;
      await tx("readwrite", (s) => s.put(bytes));
      return true;
    } catch {
      return false;
    }
  }
}

export async function clearWork(): Promise<void> {
  try { await tx("readwrite", (s) => s.delete("actual")); } catch { /* nothing saved */ }
}

/** Ask the browser not to evict our storage under pressure (Safari may still, after weeks without a visit). */
export async function persist(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
