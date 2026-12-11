/* Technical gate for already existing DEV adapters; no role, session or server mutation. */
(function (root) {
  const fp = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba";
  function allowed(site) {
    const env = root.TENNIS_NOTE_R4_ENVIRONMENT, config = root.TENNISNOTE_CONFIG;
    const origin = site === "admin" ? "https://tennisnote-admin-dev.pages.dev" : site === "member" ? "https://tennisnote-app-dev.pages.dev" : "";
    return Boolean(origin && root.location.origin === origin && env?.schema === "r4-preserved/1"
      && env.enabled === true && env.environment === "development" && env.projectFingerprint === fp
      && env.allowedOrigins?.includes(origin) && config?.environment === "development"
      && config.projectFingerprint === fp && config.supabaseUrl === "https://udjmiezroipctytmztwz.supabase.co");
  }
  root.TennisNoteDevelopmentPreservation = Object.freeze({allowed});
})(window);
