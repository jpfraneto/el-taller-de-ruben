// A tiny request/response layer over a Worker: progress while it works, a real cancel, errors as data.
export interface RpcProgress { stage: string; done: number; total: number }
type Pending = { resolve: (v: any) => void; reject: (e: any) => void; onProgress?: (p: RpcProgress) => void };

export class RpcError extends Error {
  constructor(public code: string, message: string) { super(message); this.name = "RpcError"; }
}

export class Rpc {
  private n = 0;
  private pending = new Map<number, Pending>();
  constructor(private worker: Worker) {
    worker.onmessage = (ev) => {
      const m = ev.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.progress) return p.onProgress?.(m.progress);
      this.pending.delete(m.id);
      if (m.error) p.reject(new RpcError(m.error.code, m.error.message));
      else p.resolve(m.result);
    };
    worker.onerror = (ev) => {
      for (const p of this.pending.values()) p.reject(new RpcError("worker", ev.message || "el proceso se cayó"));
      this.pending.clear();
    };
  }
  call<T>(type: string, payload: unknown, opts: { onProgress?: (p: RpcProgress) => void; signal?: AbortSignal; transfer?: Transferable[] } = {}): Promise<T> {
    const id = ++this.n;
    return new Promise<T>((resolve, reject) => {
      if (opts.signal?.aborted) return reject(new RpcError("cancelado", "cancelado"));
      this.pending.set(id, { resolve, reject, onProgress: opts.onProgress });
      opts.signal?.addEventListener("abort", () => this.worker.postMessage({ cancel: id }), { once: true });
      this.worker.postMessage({ id, type, payload }, opts.transfer ?? []);
    });
  }
  terminate() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new RpcError("cancelado", "cancelado"));
    this.pending.clear();
  }
}

/** Worker side: register handlers; each gets the payload, a progress function and an AbortSignal. */
export function serve(handlers: Record<string, (payload: any, ctx: { progress: (stage: string, done: number, total: number) => void; signal: AbortSignal; transfer: Transferable[] }) => Promise<unknown>>) {
  const aborts = new Map<number, AbortController>();
  self.onmessage = async (ev: MessageEvent) => {
    const m = ev.data;
    if (m.cancel) { aborts.get(m.cancel)?.abort(); return; }
    const ac = new AbortController();
    aborts.set(m.id, ac);
    const transfer: Transferable[] = [];
    let last = 0;
    const progress = (stage: string, done: number, total: number) => {
      const now = performance.now();
      if (now - last < 80 && done < total) return; // a few updates per second is plenty
      last = now;
      (self as unknown as Worker).postMessage({ id: m.id, progress: { stage, done, total } });
    };
    try {
      const h = handlers[m.type];
      if (!h) throw Object.assign(new Error("no existe " + m.type), { code: "rpc" });
      const result = await h(m.payload, { progress, signal: ac.signal, transfer });
      (self as unknown as Worker).postMessage({ id: m.id, result }, transfer);
    } catch (e: any) {
      const code = ac.signal.aborted || e?.name === "Cancelled" ? "cancelado" : e?.code ?? e?.name ?? "error";
      (self as unknown as Worker).postMessage({ id: m.id, error: { code, message: String(e?.message ?? e) } });
    } finally {
      aborts.delete(m.id);
    }
  };
}
