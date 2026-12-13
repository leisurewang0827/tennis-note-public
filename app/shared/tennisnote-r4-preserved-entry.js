/* One shared product entry. Existing R4 tools mount only on explicitly allowed DEV. */
(function preserveR4Entry(root, doc) {
  "use strict";
  const self = doc.currentScript;
  const site = self?.dataset.r4Site;
  const sharedBase = self?.src;
  const fingerprint = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba";
  let started = false;
  const loaded = new Set();
  const state = { phase: "inactive", site };
  function allowed() {
    const flag = root.TENNIS_NOTE_R4_ENVIRONMENT;
    const config = root.TENNISNOTE_CONFIG;
    const expectedOrigin = site === "admin" ? "https://tennisnote-admin-dev.pages.dev" : site === "member" ? "https://tennisnote-app-dev.pages.dev" : "";
    return Boolean(expectedOrigin && flag?.schema === "r4-preserved/1" && flag.enabled === true
      && flag.environment === "development" && flag.projectFingerprint === fingerprint
      && root.location.origin === expectedOrigin && flag.allowedOrigins?.includes(expectedOrigin)
      && config?.environment === "development" && config.projectFingerprint === fingerprint
      && config.supabaseUrl === "https://udjmiezroipctytmztwz.supabase.co");
  }
  function addScript(url) {
    if (!allowed()) return Promise.reject(Error("r4_preserved_environment_changed"));
    if (loaded.has(url)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = doc.createElement("script");
      script.src = url;
      script.async = false;
      script.onload = () => { loaded.add(url); resolve(); };
      script.onerror = () => reject(Error("r4_preserved_asset_unavailable"));
      doc.head.append(script);
    });
  }
  function addStyle(url) {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    doc.head.append(link);
  }
  function asset(relative, shared = false) {
    const url = new URL(relative, shared ? sharedBase : root.location.href);
    // Product release/cache token follows the common loader entry, not old DEV metadata.
    url.search = new URL(sharedBase).search;
    return url.href;
  }
  function mount() {
    const template = doc.getElementById("tennisnoteR4PreservedTemplate");
    if (!(template instanceof root.HTMLTemplateElement)) throw Error("r4_preserved_template_missing");
    const fragment = template.content.cloneNode(true);
    for (const node of fragment.querySelectorAll("[id]")) {
      if (doc.getElementById(node.id)) throw Error("r4_preserved_id_collision");
    }
    if (site === "admin") {
      const panel = doc.querySelector("#operationsLoginGate .operations-login-panel");
      const remember = panel?.querySelector(".operations-remember-row");
      const logout = panel?.querySelector("#operationsLogoutButton");
      if (!panel || !remember || !logout || remember.parentElement !== panel || logout.parentElement !== panel)
        throw Error("r4_preserved_login_anchor_changed");
      const controls = doc.createElement("div");
      controls.id = "operationsLoginControls";
      panel.insertBefore(controls, remember);
      while (controls.nextSibling && controls.nextSibling !== logout) controls.append(controls.nextSibling);
      panel.insertBefore(fragment, panel.querySelector(".operations-access-note"));
    } else {
      const purchase = doc.getElementById("membershipPurchaseFlow");
      if (!purchase) throw Error("r4_preserved_member_anchor_changed");
      purchase.after(fragment);
    }
  }
  async function start() {
    if (started || !allowed()) return false;
    started = true;
    state.phase = "loading";
    try {
      mount();
      if (site === "admin" && !doc.querySelector('link[rel="manifest"]')) {
        const manifest = doc.createElement("link");
        manifest.rel = "manifest";
        manifest.href = asset("./admin-dev.webmanifest");
        doc.head.append(manifest);
      }
      addStyle(asset("./tennisnote-r4-marketplace.css", true));
      if (site === "admin") {
        addStyle(asset("./r4-ui-finish.css"));
        for (const name of ["r4-branch-hours.js", "r4-branch-admin-writes.js", "r4-selfserve-client.js", "r4-phone-verification.js", "r4-onboarding.js", "r4-branch-operations.js"])
          await addScript(asset("./" + name));
      }
      await addScript(asset("./tennisnote-r4-marketplace.js", true));
      if (site === "admin") {
        for (const name of ["r4-scoped-coach-workflows.js", "r4-scoped-coach.js", "r4-general-dev.js", "r4-independent-selfserve-dev.js", "r4-ui-finish.js"])
          await addScript(asset("./" + name));
        if (allowed()) root.renderOperationsLoginGate?.();
      } else if (allowed()) {
        void root.TennisNoteR4Marketplace?.refresh?.({
          allowed: root.hasLiveMemberSession?.() === true, client: root.TennisNoteDataClient,
        });
      }
      state.phase = "ready";
      return true;
    } catch (error) {
      state.phase = "unavailable";
      // Existing login/core UI remains the fallback; no new user action or role is introduced.
      root.console?.warn?.("[Tennis Note] Existing DEV workspace entry unavailable.");
      return false;
    }
  }
  root.TennisNoteR4PreservedEntry = Object.freeze({start, state});
  // Defer scripts can execute before DOMContentLoaded; mounts require the full common shell.
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => { void start(); }, {once:true});
  else void start();
})(window, document);
