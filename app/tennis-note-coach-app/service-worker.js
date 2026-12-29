const CACHE_NAME = "tennis-note-coach-mode-v757-feedback-ux-1";
const CACHE_PREFIX = "tennis-note-coach-mode-";
const APP_SHELL = [
  "../shared/tennisnote-admin-attendance-portal.js?v=2796159f37e8263e",
  "../shared/tennisnote-payment-activity.js?v=b8abe0ba4cf30212",
  "../shared/tennisnote-payment-activity.css?v=03b5f680c48cbedf",
  "./r4-ui-finish.css?v=7423d1e2d58a3c03",
  "./r4-ui-finish.js?v=7423d1e2d58a3c03",
  "../shared/tennisnote-r4-coach-entry.js?v=4aced5016d566ea1",
  "./data/r4-workflows.js?v=r4-entry-4aced5016d566ea1",
  "./data/r4-scoped-workspace.js?v=r4-entry-4aced5016d566ea1",
  "./r4-scoped-workspace.css?v=01f658a88968b11c",
  "./",
  "./index.html",
  "./styles.css?v=record-target-ui-07",
  "../shared/tennisnote-app-common.js?v=1.0.634",
  "./settings.js?v=1.0.634",
  "./catalog.js?v=1.0.634",
  "./domain/values.js?v=1.0.634",
  "./domain/schedule.js?v=schedule-entry-aa8d83076548d9ea",
  "./domain/policy.js?v=1.0.634",
  "./domain/coaches.js?v=1.0.634",
  "./domain/lessons.js?v=absence-history-group-98699ea8a32e0b13",
  "./domain/records.js?v=pair-94fe09bb9370960d",
  "./domain/members.js?v=1.0.634",
  "./domain/schedule-v2.js?v=65eefdc0f4f5ae7f",
  "./domain/notices.js?v=1.0.634",
  "./domain/curriculum.js?v=1.0.634",
  "./domain/settlement.js?v=1.0.634",
  "./domain/makeup.js?v=34826ab2a4c21127",
  "./domain/shared-data.js?v=1.0.634",
  "./domain/tasks.js?v=1.0.634",
  "./views/home.js?v=3e667e8a3d0a33cf",
  "./views/schedule.js?v=74edbd0e3a72da14",
  "./views/members.js?v=1.0.634",
  "./views/records.js?v=1.0.634",
  "./views/curriculum.js?v=1.0.634",
  "./views/settlement.js?v=1.0.634",
  "./views/profile.js?v=6163706e35e090ab",
  "./events/account.js?v=1.0.634",
  "./events/delegated.js?v=1.0.634",
  "./data/auth.js?v=b5e08429569e40a2",
  "./data/sync.js?v=d71abd229684977a",
  "./data/push.js?v=1.0.634",
  "./data/records.js?v=pair-412f4162d9809089",
  "./ui/sheet.js?v=readability-c425feb279ab78f4",
  "./ui/screens.js?v=absence-history-group-70fe3765e249f2ba",
  "./actions/records.js?v=pair-c253c985210fffb4",
  "./actions/schedule.js?v=5c91ee2b0a2a106f",
  "./actions/profile.js?v=1.0.634",
  "./actions/session.js?v=1.0.634",
  "./storage.js?v=1.0.634",
  "./domain/common.js?v=1.0.634",
  "./views/common.js?v=1.0.634",
  "./forms/coaches.js?v=af682bd344fb2095",
  "./forms/common.js?v=1.0.673",
  "./ui/common.js?v=1.0.634",
  "./app.js?v=1fe552266cba2e35",
  "./assets/app-icon.svg",
  "../release.json",
  "../shared/tennisnote-runtime-environment.js?v=1.0.634",
  "../shared/tennisnote-absence-handoff.js?v=88da03b025fea67b",
  "../shared/tennisnote-escape-html.js?v=1.0.634",
  "../shared/tennisnote-data-client.js?v=7d877b6febb7e1fd",
  "../shared/tennisnote-schedule-revision.js?v=1.0.634",
  "../shared/tennisnote-schedule-lanes.js?v=8bb7c7380a7b73fa",
  "../shared/tennisnote-curriculum-catalog.js?v=notion-catalog-3",
  "../shared/tennisnote-curriculum-search.js?v=1.0.634",
  "../shared/tennisnote-release.js?v=1.0.757&fix=v17-a98d38e189eec511",
  "../shared/tennisnote-release-updater.js?v=1.0.634",
  "../shared/tennisnote-issue-reporter.js?v=ae93fa3c301d2c6f",
  "../shared/tennisnote-issue-reporter.css?v=issue-reporter-4",
  "../shared/tennisnote-ui-language.js?v=1.0.634",
  "../shared/tennisnote-ticket-state.js?v=c8595ea75198ca3f",
  "../shared/tennisnote-coach-absence-dialog.js?v=1.0.634",
  "../shared/tennisnote-settlement-adjustment.js?v=1.0.634",
  "../shared/tennisnote-mode-transition.js?v=1.0.634",
  "../shared/tennisnote-comment-draft.js?v=1.0.634",
  "../shared/tennisnote-one-day-feedback.js?v=one-day-feedback-ux-1",
  "../shared/tennisnote-input-guard.js?v=1.0.634",
  "../shared/tennisnote-ui-foundation.css?v=1.0.634",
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
