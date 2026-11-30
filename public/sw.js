// Показывает уведомления, даже когда сайт закрыт.
// Отправляет их серверная функция «push» в Supabase.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim())
);

// Число на значке: плюс один за каждое новое сообщение. Когда сайт
// открыт, точное число непрочитанных ставит он сам (src/push.tsx)
let counting = Promise.resolve();
const addToBadge = () => {
  // По очереди: два уведомления сразу не должны посчитаться как одно
  counting = counting
    .then(async () => {
      if (!self.navigator.setAppBadge) return;
      const cache = await caches.open("badge");
      const saved = await cache.match("badge-count");
      const count = (Number(saved && (await saved.text())) || 0) + 1;
      await cache.put("badge-count", new Response(String(count)));
      await self.navigator.setAppBadge(count);
    })
    .catch(() => {});
  return counting;
};

self.addEventListener("push", (event) => {
  let note = {};
  try {
    note = event.data.json();
  } catch {
    // iPhone требует показать уведомление в любом случае
  }
  // Звонок не считаем: пропущенный вызов придёт отдельным сообщением
  const message = /^(chat|group)-/.test(note.tag || "");
  event.waitUntil(
    Promise.all([
      message && addToBadge(),
      self.registration.showNotification(note.title || "Deutsch с Натальей", {
        body: note.body || "",
        // Новое уведомление того же чата заменяет старое
        tag: note.tag || "site",
        renotify: true,
        // Вызов на компьютере не исчезает сам
        requireInteraction: Boolean(note.call),
        vibrate: note.call ? [400, 200, 400, 200, 400] : [200],
        data: { url: note.url || "" },
      }),
    ])
  );
});

// Нажатие открывает кабинет или панель учителя
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  const url = new URL(event.notification.data?.url || "", scope);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const open = windows.find(
        (w) => w.url.startsWith(scope) && new URL(w.url).search === url.search
      );
      if (open) return open.focus();
      return self.clients.openWindow(url.href);
    })()
  );
});
