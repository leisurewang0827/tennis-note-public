const CACHE_NAME = "tennis-note-member-pwa-v797-feedback-ux-1";
const CACHE_PREFIX = "tennis-note-member-pwa-";
const APP_SHELL = [
  "../shared/tennisnote-admin-attendance-portal.js?v=cb9272e19408a644",
  "../shared/tennisnote-payment-activity.js?v=b8abe0ba4cf30212",
  "../shared/tennisnote-payment-activity.css?v=03b5f680c48cbedf",
  "../shared/tennisnote-r4-coach-entry.js?v=4aced5016d566ea1",
  "./",
  "./index.html",
  "./tour/index.html",
  "./tour/ui.css",
  "./tour/app.js",
  "./styles.css?v=f950d1e3df288115",
  "../shared/tennisnote-app-common.js?v=1.0.634",
  "./settings.js?v=1.0.634",
  "./catalog.js?v=1.0.634",
  "./domain/products.js?v=1.0.634",
  "./domain/identity.js?v=83bd182e98dacfae",
  "./domain/journal.js?v=a3b4d3a6ce81d7f0",
  "./domain/curriculum.js?v=1.0.634",
  "./domain/payment.js?v=05af864af40d013f",
  "./domain/purchase.js?v=90a428e8c3893a61",
  "./domain/tickets.js?v=edbaed94825d0b26",
  "./domain/policy.js?v=1.0.634",
  "./domain/lessons.js?v=1.0.634",
  "./domain/changes.js?v=1.0.634",
  "./domain/schedule.js?v=8d6c68ef3ed10a62",
  "./domain/coaches.js?v=r4-entry-4aced5016d566ea1",
  "./domain/shared-data.js?v=1.0.634",
  "./domain/notices.js?v=notifications-e69080eba94c69b7",
  "./domain/values.js?v=1.0.634",
  "./domain/onboarding.js?v=b67eee85dccce68b",
  "./views/home.js?v=3c10704bce49e855",
  "./views/schedule.js?v=63ec2c369182a3cc",
  "./views/profile.js?v=2282f656545f85e7",
  "./views/tickets.js?v=bb04148941d5c4a3",
  "./actions/refunds.js?v=c8de1e686d4d1f4e",
  "./views/products.js?v=24e0384517c4561f",
  "./views/journal.js?v=1.0.634",
  "./views/curriculum.js?v=1.0.634",
  "./views/requests.js?v=1.0.634",
  "./views/onboarding.js?v=1.0.634",
  "./events/delegated.js?v=cebbb1e6435163a3",
  "./events/account.js?v=9419b57e6a361ace",
  "./events/makeup.js?v=1.0.634",
  "./events/journal.js?v=1.0.634",
  "./events/profile.js?v=d281610eb519f210",
  "./events/schedule.js?v=1.0.634",
  "./events/home.js?v=1.0.634",
  "./data/auth.js?v=e901bb72da77f4d3",
  "./data/sync.js?v=db42de02dc63a0d2",
  "./data/push.js?v=2154ca5fcf7c7143",
  "./data/payment.js?v=10d684e2f8a78435",
  "./data/journal.js?v=1.0.634",
  "./data/tickets.js?v=member-native-e1c0e31eff4e",
  "./data/onboarding.js?v=1.0.634",
  "./ui/sheet.js?v=1.0.634",
  "./ui/screens.js?v=0a01e369badee6f5",
  "./ui/login-entry.js?v=1.0.634",
  "./storage.js?v=7a3f457ad11c9e89",
  "./actions/requests.js?v=7ff30850e2415874",
  "./actions/enrollment.js?v=855030be7f66546d",
  "./actions/profile.js?v=1.0.634",
  "./actions/journal.js?v=1.0.634",
  "./actions/payment.js?v=76902056863cfbdf",
  "./actions/session.js?v=f721d4e7744e26e0",
  "./actions/onboarding.js?v=55a1018ec0626c7a",
  "./domain/common.js?v=f3d8369e8821537b",
  "./domain/members.js?v=1.0.634",
  "./views/common.js?v=1.0.634",
  "./forms/common.js?v=c917dea6f984f6da",
  "./forms/members.js?v=96fbfd01aa99aa42",
  "./forms/notices.js?v=1.0.634",
  "./forms/payment.js?v=52a5f4a66d4a43c9",
  "./forms/schedule.js?v=78c8715317617368",
  "./forms/tickets.js?v=1.0.634",
  "./ui/common.js?v=1.0.634",
  "./app.js?v=75e724d6e29df277",
  "./manifest.webmanifest",
  "./assets/brand/app-icon-180.png",
  "./assets/brand/app-icon-192.png",
  "./assets/brand/app-icon-512.png",
  "./assets/brand/launch-splash.png",
  "./assets/brand/tennis-note-share-1.0.152.png",
  "../release.json",
  "../shared/tennisnote-runtime-environment.js?v=1.0.634",
  "../shared/tennisnote-escape-html.js?v=1.0.634",
  "../shared/tennisnote-data-client.js?v=7d877b6febb7e1fd",
  "../shared/tennisnote-mp4-faststart.js?v=1.0.634",
  "../shared/tennisnote-personal-journal.js?v=1.0.634",
  "../shared/tennisnote-schedule-revision.js?v=1.0.634",
  "../shared/tennisnote-schedule-lanes.js?v=8bb7c7380a7b73fa",
  "../shared/tennisnote-product-catalog.js?v=policy-catalog-2",
  "../shared/tennisnote-curriculum-catalog.js?v=notion-catalog-3",
  "../shared/tennisnote-native-push.js",
  "../shared/tennisnote-release.js?v=1.0.797&fix=v17-a98d38e189eec511",
  "../shared/tennisnote-release-updater.js?v=1.0.634",
  "../shared/tennisnote-issue-reporter.js?v=ae93fa3c301d2c6f",
  "../shared/tennisnote-issue-reporter.css?v=issue-reporter-4",
  "../shared/tennisnote-ui-language.js?v=1.0.634",
  "../shared/tennisnote-ticket-state.js?v=c8595ea75198ca3f",
  "../shared/tennisnote-mode-transition.js?v=1.0.634",
  "../shared/tennisnote-bottom-sheet.js?v=bottom-sheet-2",
  "../shared/tennisnote-input-guard.js?v=1.0.634",
  "../shared/tennisnote-ui-foundation.css?v=1.0.634",
  "../shared/tennisnote-bottom-sheet.css?v=1.0.634",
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
  if (url.pathname.startsWith("/attendance-admin/")) return;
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
