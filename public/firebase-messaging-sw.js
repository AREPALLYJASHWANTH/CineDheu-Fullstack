/* CineDheu Firebase Cloud Messaging Background Service Worker.
   Uses standard push event handler so it works cleanly with any configured
   VAPID/Firebase project without embedding private credentials. */
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: "NovaFilm", body: event.data.text() } };
  }
  const title = payload.notification?.title || payload.data?.title || "NovaFilm Update";
  const body = payload.notification?.body || payload.data?.message || "";
  const link = payload.fcmOptions?.link || payload.data?.downloadUrl || payload.data?.link || "/notifications";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/novafilm-logo.jpg",
      badge: "/novafilm-logo.jpg",
      data: { link }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.link || "/notifications";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate?.(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
