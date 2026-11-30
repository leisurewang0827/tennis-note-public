/* Dedicated DEV entry. Never loaded by the normal admin index. */
async function startSampleExcel(root, doc) {
  const origin = "https://tennisnote-admin-dev.pages.dev";
  const project = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba";
  const bundle = doc.documentElement.dataset.qaBundle;
  const button = doc.querySelector("#sample-excel-open");
  const deny = () => { throw new Error("TARGET_OR_REVISION_MISMATCH"); };
  // The established Pages publisher maps name.html to the extensionless canonical route.
  const pagePath = "/qa-sample-excel";
  if (root.location.origin !== origin || root.location.pathname !== pagePath ||
      !/^[a-f0-9]{64}$/.test(bundle)) deny();
  const client = root.TennisNoteDataClient, remote = root.TennisNoteSingleSheetRemotePreview;
  const config = client.loadConfig(), base = new URL(config.supabaseUrl).origin;
  const subject = client.getSession()?.user?.id;
  if (!subject || config.environment !== "development" || config.projectFingerprint !== project ||
      !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) || config.supabaseUrl.replace(/\/$/, "") !== base ||
      await remote.fingerprintFor(base) !== project) deny();
  const scoped = () => {
    const next = client.loadConfig();
    return root.location.origin === origin && root.location.pathname === pagePath &&
      root.navigator.onLine !== false && client.getSession()?.user?.id === subject &&
      next.environment === "development" && next.projectFingerprint === project && next.supabaseUrl === config.supabaseUrl;
  };
  let leaseId = null;
  const rpc = async (op, units = null) => {
    if (!scoped()) deny();
    const v = await client.rpc("tn_dev_sample_excel_view",
      {op, bundle_sha:bundle, lease_id:leaseId, units}, {retryAuth:false, requireCurrentSession:true, timeoutMs:9000});
    if (!scoped()) deny();
    return v;
  };
  const ctx = await rpc("context"), validId = s => typeof s === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
  if (ctx?.bundle !== bundle || !validId(ctx.leaseId) || !validId(ctx.scope?.branchId) ||
      ctx.scope.environment !== "development" || ctx.scope.projectFingerprint !== project) deny();
  const end = Date.parse(ctx.expiresAt);
  if (!Number.isFinite(end) || end <= Date.now() || end > Date.now()+900000) deny();
  leaseId = ctx.leaseId;
  const scope = Object.freeze({...ctx.scope}), ready = () => scoped() && Date.now() < end;
  let catalog = null, downloadAttempted = false, sent = false;
  const same = s => s?.branchId === scope.branchId && s.environment === scope.environment && s.projectFingerprint === project;
  const transport = Object.freeze({
    protocol:remote.PROTOCOL, scope, enabled:true, canApply:false, canReverse:false,
    currentScope:() => scope, isReady:ready,
    async templateProducts() {
      if (!ready() || downloadAttempted) deny(); downloadAttempted = true;
      const c = await rpc("catalog");
      if (!ready() || c?.branchId !== scope.branchId || ![c.products,c.coaches].every(rows =>
        Array.isArray(rows) && rows.length > 0 && rows.length <= 500 && rows.every(v => v?.branch_id === scope.branchId))) deny();
      catalog = c.coaches;
      return {branchId:scope.branchId,complete:true,products:c.products};
    },
    async templateCoaches() {
      if (!catalog || !ready()) deny();
      const coaches = catalog; catalog = null;
      await rpc("check");
      return {branchId:scope.branchId,complete:true,coaches};
    },
    async prepareSession() {
      if (!ready() || sent) deny();
      // The normal modal calls this before preview. Never create a common work session.
      return rpc("check");
    },
    async preview(s, units) {
      if (!ready() || !same(s) || sent || units?.length !== 1 || units[0]?.rows?.length !== 2) deny();
      sent = true; // Ambiguous response: no repeat; owner independently reads and closes.
      return rpc("preview",units);
    }
  });
  root.TennisNoteExcelPreviewUI.bind({button,canOpen:ready,
    getAccessScope:()=>ready() ? {...scope,actorId:subject} : null,
    getPreviewTransport:async()=>transport,getSnapshot:deny});
  button.disabled=false;
  doc.querySelector("#sample-excel-state").textContent="Sample Branch · 미리보기 1회 · 등록 및 되돌리기 불가";
}
if (typeof module !== "undefined" && module.exports) module.exports = {startSampleExcel};
else startSampleExcel(window,document).catch(() => {
  document.querySelector("#sample-excel-state").textContent="검증 권한이 없거나 만료되었습니다. 등록하지 않았습니다.";
});
