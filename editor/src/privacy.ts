// Defense in depth for "nothing leaves the device". The hard wall is the page's Content-Security-Policy, set by the
// server (connect-src 'self' and the owners' computers, no third-party scripts, see puerta/src/editar.js). This second
// wall runs in the page and in every worker: the only network calls allowed are GET/HEAD to our own origin with no
// body, plus the GET of Rubén's plan from the owner's own computer (plan.ts: <name>.turuben.cl/app/e/<link>, words and
// times, nothing goes up). Every call is counted so the tests (and the curious) can see exactly what went out.
export interface NetLog { method: string; url: string; allowed: boolean }

export function installNetworkGuard(scope: any = globalThis): NetLog[] {
  if (scope.__rubenNet) return scope.__rubenNet;
  const log: NetLog[] = (scope.__rubenNet = []);
  const origin = scope.location?.origin;
  const ok = (url: string, method = "GET", body?: unknown) => {
    let u: URL;
    try { u = new URL(url, scope.location?.href); } catch { return false; }
    if (u.protocol === "blob:" || u.protocol === "data:") return true; // in-memory, never the network
    if (!(method === "GET" || method === "HEAD") || (body !== undefined && body !== null)) return false;
    if (u.origin === origin) return true;
    const dev = /^(127\.0\.0\.1|localhost)$/.test(scope.location?.hostname ?? "");
    return /^\/app\/e\/[\w-]{20,40}$/.test(u.pathname) && !u.search &&
      ((u.protocol === "https:" && /^[a-z0-9-]+\.turuben\.cl$/.test(u.hostname) && !u.port) || (dev && u.protocol === "http:" && /^(127\.0\.0\.1|localhost)$/.test(u.hostname)));
  };
  const note = (method: string, url: string, allowed: boolean) => {
    // only the path is kept (never a query string or anything content-derived)
    let path = url;
    try { const u = new URL(url, scope.location?.href); path = u.protocol === "blob:" ? "blob:" : u.origin + u.pathname; } catch { /* keep */ }
    log.push({ method, url: path, allowed });
  };

  const realFetch = scope.fetch?.bind(scope);
  if (realFetch) {
    scope.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      const allowed = ok(url, method, init?.body);
      note(method, url, allowed);
      if (!allowed) return Promise.reject(new TypeError("Rubén: esta página no manda nada fuera del teléfono"));
      return realFetch(input, init);
    };
  }
  const XHR = scope.XMLHttpRequest;
  if (XHR) {
    const open = XHR.prototype.open, send = XHR.prototype.send;
    XHR.prototype.open = function (method: string, url: string, ...rest: unknown[]) { this.__ruben = { method: method.toUpperCase(), url }; return open.call(this, method, url, ...rest); };
    XHR.prototype.send = function (body?: unknown) {
      const m = this.__ruben ?? { method: "GET", url: "" };
      const allowed = ok(m.url, m.method, body);
      note(m.method, m.url, allowed);
      if (!allowed) throw new TypeError("Rubén: esta página no manda nada fuera del teléfono");
      return send.call(this, body);
    };
  }
  if (scope.navigator?.sendBeacon) scope.navigator.sendBeacon = (url: string) => { note("BEACON", url, false); return false; };
  for (const name of ["WebSocket", "EventSource", "WebTransport", "RTCPeerConnection"]) {
    if (scope[name]) scope[name] = function (url?: string) { note(name, String(url ?? ""), false); throw new TypeError("Rubén: sin conexiones salientes"); };
  }
  return log;
}
