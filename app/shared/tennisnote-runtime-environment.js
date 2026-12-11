(function () {
  const config = window.TENNISNOTE_CONFIG || {};
  const configuredEnvironment = String(config.environment || "production").trim().toLowerCase();
  const supportedEnvironments = new Set(["development", "production"]);
  const environment = supportedEnvironments.has(configuredEnvironment) ? configuredEnvironment : "unsupported";
  const developmentProjectFingerprint = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba";
  function developmentEmailSignInAllowed() {
    const manifest = config.developmentEmailSignInManifest;
    try {
      const source = new URL(config.supabaseUrl);
      const effective = window.TennisNoteDataClient?.loadConfig?.();
      const target = new URL(effective?.supabaseUrl);
      const origin = String(window.location?.origin || "");
      const publicOriginAllowed = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)
        || origin === "https://tennisnote-app-dev.pages.dev"
        || origin === "https://tennisnote-admin-dev.pages.dev";
      return publicOriginAllowed && environment === "development"
        && String(config.environment || "").trim().toLowerCase() === "development"
        && config.featureFlags?.developmentEmailSignIn === true
        && config.projectFingerprint === developmentProjectFingerprint
        && manifest?.contractVersion === "development-existing-sign-in/1"
        && manifest.environment === "development"
        && manifest.projectFingerprint === developmentProjectFingerprint
        && source.protocol === "https:" && !source.username && !source.password
        && source.hostname.endsWith(".supabase.co") && !source.port && source.pathname === "/"
        && !source.search && !source.hash
        && manifest.supabaseOrigin === source.origin
        && source.origin === "https://udjmiezroipctytmztwz.supabase.co"
        && target.href === source.href
        && effective.environment === "development"
        && effective.projectFingerprint === developmentProjectFingerprint
        && typeof config.supabasePublishableKey === "string" && config.supabasePublishableKey.trim().length > 0
        && effective.supabasePublishableKey === config.supabasePublishableKey;
    } catch {
      return false;
    }
  }
  const features = Object.freeze({
    // 이메일 인증 백엔드는 보존하되, 명시적으로 다시 켜기 전에는 UI를 노출하지 않는다.
    emailPasswordAuthUi: false,
  });
  const portalContracts = Object.freeze({
    development: Object.freeze({
      member: "https://tennisnote-app-dev.pages.dev/",
      coach: "https://tennisnote-app-dev.pages.dev/tennis-note-coach-app/",
      admin: "https://tennisnote-admin-dev.pages.dev/",
    }),
    production: Object.freeze({
      member: "https://tennisnote-app.pages.dev/",
      coach: "https://tennisnote-app.pages.dev/tennis-note-coach-app/",
      admin: "https://tennisnote-admin.pages.dev/",
    }),
  });
  const publicOriginsByEnvironment = Object.freeze({
    development: new Set(["https://tennisnote-app-dev.pages.dev", "https://tennisnote-admin-dev.pages.dev"]),
    production: new Set(["https://tennisnote-app.pages.dev", "https://tennisnote-admin.pages.dev"]),
  });

  function currentPublicEnvironment() {
    const origin = String(window.location?.origin || "").toLowerCase();
    return Object.entries(publicOriginsByEnvironment)
      .find(([, origins]) => origins.has(origin))?.[0] || "";
  }

  function resolvePortal(kind) {
    if (!supportedEnvironments.has(environment)) {
      return { ok: false, code: "runtime_environment_unsupported", url: "" };
    }
    if (!Object.prototype.hasOwnProperty.call(portalContracts[environment], kind)) {
      return { ok: false, code: "portal_kind_unsupported", url: "" };
    }
    const pageEnvironment = currentPublicEnvironment();
    if (pageEnvironment && pageEnvironment !== environment) {
      return { ok: false, code: "runtime_origin_mismatch", url: "" };
    }
    const url = new URL(portalContracts[environment][kind]);
    if (!publicOriginsByEnvironment[environment].has(url.origin)) {
      return { ok: false, code: "portal_environment_mismatch", url: "" };
    }
    return { ok: true, code: "", url: url.href };
  }

  async function openBankTransferOrder(data) {
    const paymentOrderId = String(data?.paymentOrderId || "");
    if (data?.route !== "billing" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(paymentOrderId)) return false;
    const portal = resolvePortal("admin");
    const profile = await window.TennisNoteDataClient?.selectCurrentProfile?.().catch(() => null);
    if (!portal.ok || profile?.profile?.role !== "admin" || profile.profile.status !== "active") return false;
    const url = new URL(portal.url);
    url.searchParams.set("paymentOrder", paymentOrderId);
    const browser = window.Capacitor?.Plugins?.Browser;
    if (browser?.open) await browser.open({ url: url.href });
    else window.location.assign(url.href);
    return true;
  }

  function stableFingerprint(value) {
    let hash = 0x811c9dc5;
    for (const character of String(value || "").normalize("NFC")) {
      hash ^= character.codePointAt(0);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function noticeAcknowledgementKey(notice = {}) {
    const release = window.TENNIS_NOTE_RELEASE || {};
    const releaseKey = String(release.releaseId || release.version || "unversioned");
    const contentRevision = String(notice.acknowledgementRevision || "") || stableFingerprint([
      notice.id || "notice",
      notice.updatedAt || notice.updated_at || "",
      notice.title || "",
      notice.body || "",
      notice.actionLabel || notice.action_label || "",
      notice.actionUrl || notice.action_url || "",
    ].join("\u241f"));
    return `tennis-note-notice-ack:${releaseKey}:${String(notice.id || "notice")}:${contentRevision}`;
  }

  function hasNoticeAcknowledgement(notice, audience) {
    try {
      return window.sessionStorage.getItem(noticeAcknowledgementKey(notice, audience)) === "done";
    } catch {
      return false;
    }
  }

  function acknowledgeNotice(notice, audience) {
    try {
      window.sessionStorage.setItem(noticeAcknowledgementKey(notice, audience), "done");
      return true;
    } catch {
      return false;
    }
  }

  function localizeSyntheticNotice(notice = {}) {
    if (environment !== "development") return notice;
    const scan = [notice.id, notice.title, notice.body]
      .map((value) => String(value || "").normalize("NFKC").toLowerCase())
      .join(" ");
    if (!/(?:^|[^a-z])(synthetic|fixture|test(?:ing)?)(?:[^a-z]|$)/.test(scan)) return notice;
    return {
      ...notice,
      acknowledgementRevision: stableFingerprint([
        notice.id || "notice",
        notice.updatedAt || notice.updated_at || "",
        notice.title || "",
        notice.body || "",
      ].join("\u241f")),
      title: "개발 검증 안내",
      body: "서울 개발 환경의 화면 흐름을 확인하기 위한 합성 안내입니다.",
    };
  }

  window.TennisNoteRuntimeEnvironment = Object.freeze({
    canSignInWithEmail: developmentEmailSignInAllowed,
    environment,
    features,
    resolvePortal,
    openBankTransferOrder,
    noticeAcknowledgementKey,
    hasNoticeAcknowledgement,
    acknowledgeNotice,
    localizeSyntheticNotice,
  });
  document.documentElement.dataset.tennisnoteEnvironment = environment;
  if (environment !== "development") return;

  const render = () => {
    if (document.querySelector("[data-tennisnote-internal-qa-banner]")) return;
    const banner = document.createElement("aside");
    banner.dataset.tennisnoteInternalQaBanner = "true";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-label", "서울 개발 내부 QA 안내");
    banner.textContent = "서울 개발 · 내부 QA · 실제 결제·푸시 차단";
    Object.assign(banner.style, {
      position: "sticky",
      top: "0",
      zIndex: "2147483647",
      padding: "max(8px, env(safe-area-inset-top)) 12px 8px",
      background: "#7c2d12",
      color: "#fff",
      textAlign: "center",
      font: "700 13px/1.4 system-ui, sans-serif",
    });
    document.body.prepend(banner);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render, { once: true });
  else render();
})();
