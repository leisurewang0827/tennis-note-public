const CACHE_NAME = "tennis-note-member-pwa-v638";
const CACHE_PREFIX = "tennis-note-member-pwa-";
const APP_SHELL = [
  "../shared/tennisnote-r4-coach-entry.js?v=4aced5016d566ea1",
  "./",
  "./index.html",
  "./styles.css?v=1.0.614",
  "../shared/tennisnote-app-common.js?v=1.0.614",
  "./settings.js?v=1.0.614",
  "./catalog.js?v=1.0.614",
  "./domain/products.js?v=1.0.614",
  "./domain/identity.js?v=1.0.614",
  "./domain/journal.js?v=1.0.614",
  "./domain/curriculum.js?v=1.0.614",
  "./domain/payment.js?v=1.0.614",
  "./domain/purchase.js?v=1.0.614",
  "./domain/tickets.js?v=1.0.614",
  "./domain/policy.js?v=1.0.614",
  "./domain/lessons.js?v=1.0.614",
  "./domain/changes.js?v=1.0.614",
  "./domain/schedule.js?v=1.0.614",
  "./domain/coaches.js?v=r4-entry-4aced5016d566ea1",
  "./domain/shared-data.js?v=1.0.614",
  "./domain/notices.js?v=notifications-e69080eba94c69b7",
  "./domain/values.js?v=1.0.614",
  "./domain/onboarding.js?v=1.0.614",
  "./views/home.js?v=1.0.614",
  "./views/schedule.js?v=1.0.614",
  "./views/profile.js?v=1.0.614",
  "./views/tickets.js?v=1.0.614",
  "./views/products.js?v=1.0.614",
  "./views/journal.js?v=1.0.614",
  "./views/curriculum.js?v=1.0.614",
  "./views/requests.js?v=1.0.614",
  "./views/onboarding.js?v=1.0.614",
  "./events/delegated.js?v=1.0.614",
  "./events/account.js?v=1.0.614",
  "./events/makeup.js?v=1.0.614",
  "./events/journal.js?v=1.0.614",
  "./events/profile.js?v=1.0.614",
  "./events/schedule.js?v=1.0.614",
  "./events/home.js?v=1.0.614",
  "./data/auth.js?v=r4-entry-4aced5016d566ea1",
  "./data/sync.js?v=1.0.614",
  "./data/push.js?v=1.0.614",
  "./data/payment.js?v=1.0.614",
  "./data/journal.js?v=1.0.614",
  "./data/tickets.js?v=member-native-8b4bb196bba0",
  "./data/onboarding.js?v=1.0.614",
  "./ui/sheet.js?v=1.0.614",
  "./ui/screens.js?v=1.0.614",
  "./ui/login-entry.js?v=1.0.614",
  "./storage.js?v=1.0.614",
  "./actions/requests.js?v=1.0.614",
  "./actions/enrollment.js?v=1.0.614",
  "./actions/profile.js?v=1.0.614",
  "./actions/journal.js?v=1.0.614",
  "./actions/payment.js?v=1.0.614",
  "./actions/session.js?v=r4-entry-4aced5016d566ea1",
  "./actions/onboarding.js?v=1.0.614",
  "./domain/common.js?v=1.0.614",
  "./domain/members.js?v=1.0.614",
  "./views/common.js?v=1.0.614",
  "./forms/common.js?v=1.0.614",
  "./forms/members.js?v=1.0.614",
  "./forms/notices.js?v=1.0.614",
  "./forms/payment.js?v=1.0.614",
  "./forms/schedule.js?v=1.0.614",
  "./forms/tickets.js?v=1.0.614",
  "./ui/common.js?v=1.0.614",
  "./app.js?v=1.0.614",
  "./manifest.webmanifest",
  "./assets/brand/app-icon-180.png",
  "./assets/brand/app-icon-192.png",
  "./assets/brand/app-icon-512.png",
  "./assets/brand/launch-splash.png",
  "./assets/brand/tennis-note-share-1.0.152.png",
  "../release.json",
  "../shared/tennisnote-runtime-environment.js?v=1.0.614",
  "../shared/tennisnote-escape-html.js?v=1.0.614",
  "../shared/tennisnote-data-client.js?v=1.0.614",
  "../shared/tennisnote-mp4-faststart.js?v=1.0.614",
  "../shared/tennisnote-personal-journal.js?v=1.0.614",
  "../shared/tennisnote-schedule-revision.js?v=1.0.614",
  "../shared/tennisnote-schedule-lanes.js?v=1.0.614",
  "../shared/tennisnote-product-catalog.js?v=policy-catalog-2",
  "../shared/tennisnote-curriculum-catalog.js?v=notion-catalog-3",
  "../shared/tennisnote-native-push.js",
  "../shared/tennisnote-release.js?v=1.0.614&fix=v17-a98d38e189eec511",
  "../shared/tennisnote-release-updater.js?v=1.0.614",
  "../shared/tennisnote-issue-reporter.js?v=issue-reporter-4",
  "../shared/tennisnote-issue-reporter.css?v=issue-reporter-4",
  "../shared/tennisnote-ui-language.js?v=1.0.614",
  "../shared/tennisnote-ticket-state.js?v=1.0.614",
  "../shared/tennisnote-mode-transition.js?v=1.0.614",
  "../shared/tennisnote-bottom-sheet.js?v=bottom-sheet-2",
  "../shared/tennisnote-input-guard.js?v=1.0.614",
  "../shared/tennisnote-ui-foundation.css?v=1.0.614",
  "../shared/tennisnote-bottom-sheet.css?v=1.0.614",
];

function deleteOldCaches() {
  return caches.keys().then((keys) =>
    Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    ),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      deleteOldCaches(),
      caches.open(CACHE_NAME).then((cache) =>
        Promise.all(APP_SHELL.map((path) => cache.add(path).catch(() => undefined))),
      ),
    ]).then(() => self.skipWaiting()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([deleteOldCaches(), self.clients.claim()]));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Same-script re-registration can skip install/activate, so navigation also
  // removes only obsolete app caches without touching login or local data.
  if (event.request.mode === "navigate") event.waitUntil(deleteOldCaches());

  const isReleaseManifest = url.pathname.endsWith("/release.json");
  const cacheKey = isReleaseManifest ? `${url.origin}${url.pathname}` : event.request;
  const networkFirst = event.request.mode === "navigate"
    || ["document", "script", "style", "manifest", "worker"].includes(event.request.destination)
    || url.pathname.endsWith("/config.local.js")
    || isReleaseManifest;

  event.respondWith(
    fetch(event.request, networkFirst ? { cache: "no-store" } : undefined)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => undefined));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.open(CACHE_NAME).then((cache) => cache.match(cacheKey, isReleaseManifest ? { ignoreSearch: true } : undefined));
        if (cached) return cached;
        if (event.request.mode === "navigate") return caches.match("./index.html");
        return Response.error();
      }),
  );
});
