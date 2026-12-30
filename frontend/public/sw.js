/* Retail traders PWA Service Worker */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

let activeConversationId = null;

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "ACTIVE_CHAT") {
    activeConversationId = event.data.conversationId || null;
    if (activeConversationId && self.registration && self.registration.getNotifications) {
      event.waitUntil(
        self.registration
          .getNotifications({ tag: activeConversationId })
          .then((list) => {
            for (const n of list) n.close();
          })
          .catch(() => {}),
      );
    }
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      title: "Retail traders",
      body: event.data ? event.data.text() : "You have a new update.",
    };
  }

  const data = payload.data || payload;
  const notification = payload.notification || {};
  const title =
    notification.title ||
    data.title ||
    data.sender_name ||
    "Retail traders";
  const body =
    notification.body ||
    data.body ||
    data.message ||
    "Tap to open Retail traders";

  const targetUrl =
    data.url ||
    data.click_action ||
    (data.type === "chat_message" || data.conversation_id
      ? "/?tab=chats"
      : "/");

  const tag =
    data.conversation_id ||
    data.tag ||
    (data.type === "follow" ? "social-follow" : "retailtraders-alert");

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        const viewingSameChat = Boolean(
          data.conversation_id &&
            activeConversationId &&
            data.conversation_id === activeConversationId &&
            clientList.some((c) => c.visibilityState === "visible"),
        );
        if (viewingSameChat) {
          return self.registration
            .getNotifications({ tag: data.conversation_id })
            .then((list) => {
              for (const n of list) n.close();
            })
            .catch(() => {});
        }
        return self.registration.showNotification(title, {
          body,
          icon: "/icons/icon-192.png",
          badge: "/icons/badge-96.png",
          tag,
          renotify: true,
          data: { url: targetUrl },
        });
      }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client && client.url.startsWith(self.location.origin)) {
            if ("navigate" in client) {
              client.navigate(targetUrl).catch(() => {});
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
