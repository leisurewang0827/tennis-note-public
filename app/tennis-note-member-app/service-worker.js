const CACHE_NAME = "tennis-note-member-pwa-v841-feedback-ux-1";
const CACHE_PREFIX = "tennis-note-member-pwa-";
const APP_SHELL = [
  "../shared/tennisnote-admin-attendance-portal.js?v=cb9272e19408a644",
  "../shared/tennisnote-payment-activity.js?v=9d9947c9956ed038",
  "../shared/tennisnote-payment-activity.css?v=03b5f680c48cbedf",
  "../shared/tennisnote-r4-coach-entry.js?v=62aa33193afa1bb4",
  "./",
  "./index.html",
  "./tour/index.html",
  "./tour/ui.css",
  "./tour/app.js",
  "./styles.css?v=d9855988a8f37ac0",
  "../shared/tennisnote-app-common.js?v=1.0.634",
  "./settings.js?v=1.0.634",
  "./catalog.js?v=1.0.634",
  "./domain/products.js?v=3be4885ffb64c797",
  "./domain/identity.js?v=83bd182e98dacfae",
  "./domain/journal.js?v=a3b4d3a6ce81d7f0",
  "./domain/curriculum.js?v=1.0.634",
  "./domain/payment.js?v=e420b729c366131a",
  "./domain/purchase.js?v=5369b756d11c4df9",
  "./domain/tickets.js?v=aef7612ca7cb0c66",
  "./domain/policy.js?v=1.0.634",
  "./domain/lessons.js?v=1.0.634",
  "./domain/changes.js?v=1.0.634",
  "./domain/schedule.js?v=41071e9fad8cfa6f",
  "./domain/coaches.js?v=r4-entry-4aced5016d566ea1",
  "./domain/shared-data.js?v=1.0.634",
  "./domain/notices.js?v=notifications-e69080eba94c69b7",
  "./domain/values.js?v=1.0.634",
  "./domain/onboarding.js?v=b67eee85dccce68b",
  "./views/home.js?v=e6d8e3ab1a582218",
  "./views/schedule.js?v=20e40b37684f4786",
  "./views/profile.js?v=2df5e29041d438e6",
  "./views/tickets.js?v=818e6143e83caee2",
  "./actions/refunds.js?v=c8de1e686d4d1f4e",
  "./views/products.js?v=8b407d90c17e8496",
  "./views/journal.js?v=bfcbe2df641a695e",
  "./views/curriculum.js?v=f0b2c74bdacfa8bb",
  "./views/requests.js?v=1.0.634",
  "./views/onboarding.js?v=1.0.634",
  "./events/delegated.js?v=98c82171a81993c2",
  "./events/account.js?v=9419b57e6a361ace",
  "./events/makeup.js?v=1.0.634",
  "./events/journal.js?v=2f4181418baf2f1a",
  "./events/profile.js?v=530caee23e145243",
  "./events/schedule.js?v=1.0.634",
  "./events/home.js?v=d38fcf694ed74e55",
  "./data/auth.js?v=9c6a6de9ec75a640",
  "./data/sync.js?v=b9e614cf9548b4eb",
  "./data/push.js?v=2154ca5fcf7c7143",
  "./data/payment.js?v=983146cbae387852",
  "./data/journal.js?v=1.0.634",
  "./data/tickets.js?v=member-native-e1c0e31eff4e",
  "./data/onboarding.js?v=1.0.634",
  "./ui/sheet.js?v=1.0.634",
  "./ui/screens.js?v=485ce60c913a21f7",
  "./ui/login-entry.js?v=1.0.634",
  "./storage.js?v=7a3f457ad11c9e89",
  "./actions/requests.js?v=1cb317456daa1cb4",
  "./actions/enrollment.js?v=f8594a6abb40c035",
  "./actions/profile.js?v=d6e1900660099dbe",
  "./actions/journal.js?v=36e1853947a6cdb2",
  "./actions/payment.js?v=5329da2e3abde077",
  "./actions/session.js?v=97ab938db6a36342",
  "./actions/onboarding.js?v=55a1018ec0626c7a",
  "./domain/common.js?v=f3d8369e8821537b",
  "./domain/members.js?v=1.0.634",
  "./views/common.js?v=d7fa1a3f337fab4b",
  "./forms/common.js?v=c917dea6f984f6da",
  "./forms/members.js?v=96fbfd01aa99aa42",
  "./forms/notices.js?v=1.0.634",
  "./forms/payment.js?v=579781a24da491b8",
  "./forms/schedule.js?v=d7c1fec39b690e79",
  "./forms/tickets.js?v=0aeba22ad388f91b",
  "./ui/common.js?v=1.0.634",
  "./app.js?v=4e717ed574f9a533",
  "./manifest.webmanifest",
  "./assets/brand/app-icon-180.png",
  "./assets/brand/app-icon-192.png",
  "./assets/brand/app-icon-512.png",
  "./assets/brand/launch-splash.png",
  "./assets/brand/tennis-note-share-1.0.152.png",
  "../release.json",
  "../shared/tennisnote-runtime-environment.js?v=1.0.634",
  "../shared/tennisnote-escape-html.js?v=1.0.634",
  "../shared/tennisnote-data-client.js?v=d6b4f64bc810337b",
  "../shared/tennisnote-mp4-faststart.js?v=1.0.634",
  "../shared/tennisnote-personal-journal.js?v=1.0.634",
  "../shared/tennisnote-schedule-revision.js?v=1.0.634",
  "../shared/tennisnote-schedule-lanes.js?v=8bb7c7380a7b73fa",
  "../shared/tennisnote-product-catalog.js?v=policy-catalog-2",
  "../shared/tennisnote-curriculum-catalog.js?v=notion-catalog-3",
  "../shared/tennisnote-native-push.js",
  "../shared/tennisnote-release.js?v=1.0.841&fix=v17-a98d38e189eec511",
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
