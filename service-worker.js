const CACHE_PREFIX = "plnr-local-shell";
const CACHE_VERSION = "c-9a5ffd1dab";
const CACHE_NAME = `${CACHE_PREFIX}-${CACHE_VERSION}`;
const CORE_ASSETS = [
  "./",
  "./assets/back.js",
  "./assets/app.js",
  "./assets/style.css",
  "./assets/local.css",
  "./assets/backup.js",
  "./assets/glow.js",
  "./assets/personal.css",
  "./assets/personal.js",
  "./assets/alerts.css",
  "./assets/alerts.js",
  "./assets/sync.js",
  "./assets/tidy.js",
  "./assets/catpage.css",
  "./assets/catpage.js",
  "./assets/sounds/cha-ching.wav",
  "./assets/notify.css",
  "./assets/notify.js",
  "./assets/theme.css",
  "./assets/theme.js",
  "./assets/fonts/fonts.css",
  "./assets/perf.css",
  "./assets/updates.js",
  "./assets/payments.js",
  "./assets/selftx.js",
  "./assets/accounts.js",
  "./assets/accounts.css",
  "./assets/onboard.js",
  "./assets/onboard.css",
  "./assets/daily.js",
  "./assets/feel.js",
  "./assets/feel.css",
  "./assets/banks.js",
  "./assets/banks.css",
  "./assets/charts.js",
  "./assets/charts.css",
  "./assets/scan.js",
  "./assets/scan.css",
  "./assets/glass.js",
  "./assets/glass.css",
  "./assets/smsimport.js",
  "./assets/smsimport.css",
  "./assets/platform.js",
  "./assets/polish.css",
  "./assets/checks.js",
  "./assets/checks.css",
  "./assets/debts.js",
  "./assets/debts.css",
  "./assets/calc.js",
  "./assets/calc.css",
  "./assets/simple.js",
  "./assets/simple.css",
  "./assets/swipe.js",
  "./assets/swipe.css",
  "./assets/look.js",
  "./assets/look.css",
  "./assets/wacky.js",
  "./icons/plnr-192.png",
  "./icons/plnr-512.png",
  "./icons/plnr-maskable-512.png",
  "./manifest.webmanifest",
  "./theme-init.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

// Network first (so edits show up), cache as offline fallback.
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Bank logos (Google's icon service): kept after the first load, so they show offline too.
  if ((url.hostname === "www.google.com" && url.pathname === "/s2/favicons") || ["icons.duckduckgo.com", "commons.wikimedia.org", "upload.wikimedia.org", "www.utkarsh.bank.in", "www.ujjivansfb.bank.in"].includes(url.hostname) && request.destination === "image") {
    event.respondWith(caches.open("plnr-logos").then((c) => c.match(request).then((hit) => hit || fetch(request).then((r) => { if (r.ok || r.type === "opaque") c.put(request, r.clone()); return r; }))));
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Ask the server each time (a quick "not changed" when nothing is new), so a reload never mixes old and new files.
  const fresh = request.mode === "navigate" ? fetch(request.url, { cache: "no-cache", credentials: "same-origin" }) : fetch(request, { cache: "no-cache" });
  event.respondWith(
    fresh
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request.mode === "navigate" ? "./" : request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => cached || (request.mode === "navigate" ? caches.match("./") : undefined)),
      ),
  );
});

// â”€â”€ Notifications â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Tapping a plnr notification opens (or focuses) the app.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const scope = self.registration.scope;
      const open = list.find((c) => c.url.startsWith(scope));
      if (open) return open.focus();
      return self.clients.openWindow(scope);
    }),
  );
});

// Background reminder (installed app on Android Chrome): read today's tasks the page saved and remind once a day.
self.addEventListener("periodicsync", (event) => {
  if (event.tag !== "plnr-reminders") return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open("plnr-reminders");
      const res = await cache.match("./__reminders.json");
      if (!res) return;
      const data = await res.json();
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const shown = await cache.match("./__reminders-shown.txt");
      if (shown && (await shown.text()) === today) return;
      const due = (data.tasks || []).filter((t) => t.date === today);
      const overdue = (data.tasks || []).filter((t) => t.date < today);
      if (!due.length && !overdue.length) return;
      const title = due.length ? `${due.length} task${due.length > 1 ? "s" : ""} today` : `${overdue.length} overdue task${overdue.length > 1 ? "s" : ""}`;
      const body = (due.length ? due : overdue).slice(0, 3).map((t) => (t.time ? `${t.time} Â· ` : "") + t.text).join("  â€¢  ");
      await self.registration.showNotification(title, { body, icon: "./icons/plnr-192.png", badge: "./icons/plnr-192.png", tag: "plnr-daily" });
      await cache.put("./__reminders-shown.txt", new Response(today));
    })(),
  );
});
