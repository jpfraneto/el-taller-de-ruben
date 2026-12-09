// El service worker de la app de Rubén: lo justo para que el teléfono la instale. No guarda nada (todo vive en el
// computador del dueño). Las notificaciones llegan aquí cuando se enciendan (push).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
self.addEventListener("push", (e) => {
  const d = (() => { try { return e.data.json(); } catch (x) { return { texto: e.data ? e.data.text() : "" }; } })();
  e.waitUntil(self.registration.showNotification(d.titulo || "Rubén", { body: d.texto || "Rubén te escribió", icon: "/app/icono.png", data: d }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((ws) => (ws[0] ? ws[0].focus() : self.clients.openWindow("/app/"))));
});
