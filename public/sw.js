/**
 * Фоновая часть AVYRON: показывает уведомления, когда приложение закрыто.
 *
 * Намеренно не кэширует сайт. Кэш ускорил бы загрузку, но люди видели бы
 * старую версию после обновления — а это как раз то, чего мы не хотим.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // подчищаем кэш, если он остался от прежних версий
      try {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      } catch (e) {}
      await self.clients.claim();
    })()
  );
});

self.addEventListener("push", (event) => {
  // Уведомление может прийти и вовсе без содержимого — тогда показываем общее.
  let data = {};
  try {
    data = (event.data ? event.data.json() : null) || {};
  } catch (e) {
    var raw = "";
    try {
      raw = event.data ? event.data.text() : "";
    } catch (e2) {}
    data = { title: "AVYRON", body: raw };
  }
  if (typeof data !== "object") data = {};

  var isCall = data.type === "call";
  var title = data.title || "AVYRON";

  var options = {
    body: data.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.tag || (isCall ? "nova-call" : "nova-message"),
    renotify: true,
    requireInteraction: isCall,
    vibrate: isCall ? [500, 250, 500, 250, 500, 250, 500] : [110, 60, 110],
    timestamp: Date.now(),
    data: { url: data.url || "/" },
    actions: isCall
      ? [{ action: "open", title: "Ответить" }]
      : [{ action: "open", title: "Открыть" }],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if ("focus" in client) {
          await client.focus();
          try {
            client.postMessage({ source: "nova-sw", type: "notification-click", url: url });
          } catch (e) {}
          return;
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(url);
    })()
  );
});
