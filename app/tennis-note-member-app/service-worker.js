const CACHE_NAME = "tennis-note-member-pwa-v599-entry-4aced5016d566ea1-notifications-38001853652e-v16-81ee101b0498a2b5-v17-a98d38e189eec511-member-native-8b4bb196bba0";
const CACHE_PREFIX = "tennis-note-member-pwa-";
const APP_SHELL = [
  "../shared/tennisnote-r4-coach-entry.js?v=4aced5016d566ea1",
  "./",
  "./index.html",
  "./styles.css?v=1.0.566",
  "../shared/tennisnote-app-common.js?v=1.0.566",
  "./settings.js?v=1.0.566",
  "./catalog.js?v=1.0.566",
  "./domain/products.js?v=1.0.566",
  "./domain/identity.js?v=1.0.566",
  "./domain/journal.js?v=member-native-8b4bb196bba0",
  "./domain/curriculum.js?v=1.0.566",
  "./domain/payment.js?v=member-native-8b4bb196bba0",
  "./domain/purchase.js?v=1.0.566",
  "./domain/tickets.js?v=member-native-8b4bb196bba0",
  "./domain/policy.js?v=1.0.566",
  "./domain/lessons.js?v=1.0.566",
  "./domain/changes.js?v=1.0.566",
  "./domain/schedule.js?v=1.0.566",
  "./domain/coaches.js?v=r4-entry-4aced5016d566ea1",
  "./domain/shared-data.js?v=1.0.566",
  "./domain/notices.js?v=notifications-e69080eba94c69b7",
  "./domain/values.js?v=1.0.566",
  "./domain/onboarding.js?v=1.0.566",
  "./views/home.js?v=1.0.566",
  "./views/schedule.js?v=member-native-8b4bb196bba0",
  "./views/profile.js?v=1.0.566",
  "./views/tickets.js?v=member-native-8b4bb196bba0",
  "./views/products.js?v=notifications-b71346657602222b",
  "./views/journal.js?v=1.0.566",
  "./views/curriculum.js?v=1.0.566",
  "./views/requests.js?v=1.0.566",
  "./views/onboarding.js?v=1.0.566",
  "./events/delegated.js?v=1.0.566",
  "./events/account.js?v=1.0.566",
  "./events/makeup.js?v=1.0.566",
  "./events/journal.js?v=1.0.566",
  "./events/profile.js?v=1.0.566",
  "./events/schedule.js?v=1.0.566",
  "./events/home.js?v=1.0.566",
  "./data/auth.js?v=r4-entry-4aced5016d566ea1",
  "./data/sync.js?v=notifications-90ccae54c813848b",
  "./data/push.js?v=1.0.566",
  "./data/payment.js?v=1.0.566",
  "./data/journal.js?v=1.0.566",
  "./data/tickets.js?v=member-native-8b4bb196bba0",
  "./data/onboarding.js?v=1.0.566",
  "./ui/sheet.js?v=1.0.566",
  "./ui/screens.js?v=1.0.566",
  "./ui/login-entry.js?v=1.0.566",
  "./storage.js?v=1.0.566",
  "./actions/requests.js?v=1.0.566",
  "./actions/enrollment.js?v=1.0.566",
  "./actions/profile.js?v=1.0.566",
  "./actions/journal.js?v=1.0.566",
  "./actions/payment.js?v=1.0.566",
  "./actions/session.js?v=r4-entry-4aced5016d566ea1",
  "./actions/onboarding.js?v=1.0.566",
  "./domain/common.js?v=1.0.566",
  "./domain/members.js?v=1.0.566",
  "./views/common.js?v=1.0.566",
  "./forms/common.js?v=member-native-8b4bb196bba0",
  "./forms/members.js?v=1.0.566",
  "./forms/notices.js?v=1.0.566",
  "./forms/payment.js?v=1.0.566",
  "./forms/schedule.js?v=1.0.566",
  "./forms/tickets.js?v=1.0.566",
  "./ui/common.js?v=1.0.566",
  "./app.js?v=1.0.566",
  "./manifest.webmanifest",
  "./assets/brand/app-icon-180.png",
  "./assets/brand/app-icon-192.png",
  "./assets/brand/app-icon-512.png",
  "./assets/brand/launch-splash.png",
  "./assets/brand/tennis-note-share-1.0.152.png",
  "../release.json",
  "../shared/tennisnote-runtime-environment.js?v=1.0.566",
  "../shared/tennisnote-escape-html.js?v=1.0.566",
  "../shared/tennisnote-data-client.js?v=1.0.566",
  "../shared/tennisnote-mp4-faststart.js?v=1.0.566",
  "../shared/tennisnote-personal-journal.js?v=1.0.566",
  "../shared/tennisnote-schedule-revision.js?v=1.0.566",
  "../shared/tennisnote-schedule-lanes.js?v=1.0.566",
  "../shared/tennisnote-product-catalog.js?v=policy-catalog-2",
  "../shared/tennisnote-curriculum-catalog.js?v=notion-catalog-3",
  "../shared/tennisnote-native-push.js",
  "../shared/tennisnote-release.js?v=1.0.566&fix=v17-a98d38e189eec511",
  "../shared/tennisnote-release-updater.js?v=v16-4c4fb51c1238f2a0",
  "../shared/tennisnote-issue-reporter.js?v=issue-reporter-4",
  "../shared/tennisnote-issue-reporter.css?v=issue-reporter-4",
  "../shared/tennisnote-ui-language.js?v=1.0.566",
  "../shared/tennisnote-ticket-state.js?v=1.0.566",
  "../shared/tennisnote-mode-transition.js?v=1.0.566",
  "../shared/tennisnote-bottom-sheet.js?v=bottom-sheet-2",
  "../shared/tennisnote-input-guard.js?v=1.0.566",
  "../shared/tennisnote-ui-foundation.css?v=1.0.566",
  "../shared/tennisnote-bottom-sheet.css?v=bottom-sheet-2",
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
