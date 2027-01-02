const CACHE_NAME = "tennis-note-coach-mode-v883-feedback-ux-1";
const CACHE_PREFIX = "tennis-note-coach-mode-";
const APP_SHELL = [
  "../shared/tennisnote-admin-attendance-portal.js?v=cb9272e19408a644",
  "../shared/tennisnote-payment-activity.js?v=9d9947c9956ed038",
  "../shared/tennisnote-payment-activity.css?v=03b5f680c48cbedf",
  "./r4-ui-finish.css?v=7423d1e2d58a3c03",
  "./r4-ui-finish.js?v=7423d1e2d58a3c03",
  "../shared/tennisnote-r4-coach-entry.js?v=62aa33193afa1bb4",
  "./data/r4-workflows.js?v=r4-entry-4aced5016d566ea1",
  "./data/r4-scoped-workspace.js?v=r4-entry-8cb2f7c51e447515",
  "./r4-scoped-workspace.css?v=01f658a88968b11c",
  "./",
  "./index.html",
  "./styles.css?v=23151fdc730bccdd",
  "../shared/tennisnote-app-common.js?v=1.0.634",
  "./settings.js?v=1.0.634",
  "./catalog.js?v=1.0.634",
  "./domain/values.js?v=7a53ea87fbca593e",
  "./domain/schedule.js?v=655c92db82a25302",
  "./domain/policy.js?v=7c2cb2f6be0aea8b",
  "./domain/coaches.js?v=b42f2111970af2b3",
  "./domain/lessons.js?v=fbfcafe15a383c0b",
  "./domain/records.js?v=0dd8b34261a0af32",
  "./domain/members.js?v=5b0f0e969b6b45e6",
  "./domain/schedule-v2.js?v=65eefdc0f4f5ae7f",
  "./domain/notices.js?v=1.0.634",
  "./domain/curriculum.js?v=2186385002562254",
  "./domain/settlement.js?v=0f99d66ed7d33f77",
  "./domain/makeup.js?v=34826ab2a4c21127",
  "./domain/shared-data.js?v=1.0.634",
  "./domain/tasks.js?v=5d8a1704c2450c55",
  "./views/home.js?v=b5c9dd08a470c8a6",
  "./views/schedule.js?v=b0fe6574afcdca0a",
  "./views/members.js?v=46a979b42860e7c0",
  "./views/records.js?v=2c61ac097c2c51bf",
  "./views/curriculum.js?v=5d5f130dc028078e",
  "./views/settlement.js?v=3c83d999c1cb570e",
  "./views/profile.js?v=664f0ab5cfec52ec",
  "./events/account.js?v=1.0.634",
  "./events/delegated.js?v=4fc75d0bb4439325",
  "./data/auth.js?v=aeaff2f6b34558f2",
  "./data/sync.js?v=f6d28c7ef8420d34",
  "./data/push.js?v=1.0.634",
  "./data/records.js?v=a739e3cda570fc27",
  "./ui/sheet.js?v=readability-c425feb279ab78f4",
  "./ui/screens.js?v=61535340754940cb",
  "./actions/records.js?v=baf1095763fff4e4",
  "./actions/schedule.js?v=3d73d76d4fdc74e9",
  "./actions/profile.js?v=5a6c48c1ba5add49",
  "./actions/session.js?v=1.0.634",
  "./storage.js?v=4c54c040758603cb",
  "./domain/common.js?v=1.0.634",
  "./views/common.js?v=1.0.634",
  "./forms/coaches.js?v=af682bd344fb2095",
  "./forms/common.js?v=4ba09b38710db2cd",
  "./ui/common.js?v=1.0.634",
  "./app.js?v=2dfc1b0f3ef9ff70",
  "./assets/app-icon.svg",
  "../release.json",
  "../shared/tennisnote-runtime-environment.js?v=1.0.634",
  "../shared/tennisnote-absence-handoff.js?v=88da03b025fea67b",
  "../shared/tennisnote-escape-html.js?v=1.0.634",
  "../shared/tennisnote-data-client.js?v=c31505d120af2caf",
  "../shared/tennisnote-schedule-revision.js?v=1.0.634",
  "../shared/tennisnote-schedule-lanes.js?v=8bb7c7380a7b73fa",
  "../shared/tennisnote-curriculum-catalog.js?v=notion-catalog-3",
  "../shared/tennisnote-curriculum-search.js?v=1.0.634",
  "../shared/tennisnote-release.js?v=1.0.883&fix=v17-a98d38e189eec511",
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
