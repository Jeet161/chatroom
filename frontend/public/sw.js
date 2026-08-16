// Runs in the background, separate from the React app. This is what lets a
// notification appear even if the ChatApp tab (or the whole browser window
// for it) is closed — as long as the browser itself is running.

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : { title: "ChatApp", body: "New message" };

  event.waitUntil(
    self.registration.showNotification(data.title || "ChatApp", {
      body: data.body,
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      data: { url: data.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/";

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return clients.openWindow(targetUrl);
    })
  );
});
