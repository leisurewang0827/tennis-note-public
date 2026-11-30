/* Dedicated DEV entry. Never loaded by the normal admin index. */
async function startSampleExcel(root, doc) {
  const origin = "https://tennisnote-admin-dev.pages.dev";
  const project = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba";
  const bundle = doc.documentElement.dataset.qaBundle;
  const button = doc.querySelector("#sample-excel-open");
  const state = doc.querySelector("#sample-excel-state");
  const messages = {
    session: "로그인한 검증 사용자를 확인할 수 없습니다. 등록하지 않았습니다.",
    environment: "서울 개발 검증 환경을 확인할 수 없습니다. 등록하지 않았습니다.",
    server: "서버에서 검증 권한이나 결과를 확인할 수 없습니다. 등록하지 않았습니다.",
  };
  let stopped = "";
  const stop = stage => {
    stopped ||= stage;
    button.disabled = true;
    state.textContent = messages[stopped];
    return false;
  };
  const deny = (stage = "server") => { stop(stage); throw new Error("SAMPLE_CHECK_FAILED"); };
  // The established Pages publisher maps name.html to the extensionless canonical route.
  const pagePath = "/qa-sample-excel";
  if (root.location.origin !== origin || root.location.pathname !== pagePath ||
      !/^[a-f0-9]{64}$/.test(bundle)) deny("environment");
  const client = root.TennisNoteDataClient, remote = root.TennisNoteSingleSheetRemotePreview;
  const readSubject = () => {
    try {
      const session = client.getSession();
      return session?.access_token ? client.sessionSubject(session) : "";
    } catch { return ""; }
  };
  let config, base, fingerprint;
  try {
    config = client.loadConfig(); base = new URL(config.supabaseUrl).origin;
    if (config.environment !== "development" || config.projectFingerprint !== project ||
        !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) || config.supabaseUrl.replace(/\/$/, "") !== base) deny("environment");
    fingerprint = await remote.fingerprintFor(base);
  } catch { deny("environment"); }
  if (fingerprint !== project) deny("environment");
  const subject = readSubject();
  if (typeof subject !== "string" || !subject) deny("session");
  const scoped = () => {
    if (stopped) return false;
    try {
      const next = client.loadConfig();
      if (root.location.origin !== origin || root.location.pathname !== pagePath ||
          root.navigator.onLine === false || next.environment !== "development" ||
          next.projectFingerprint !== project || next.supabaseUrl !== config.supabaseUrl) return stop("environment");
    } catch { return stop("environment"); }
    return readSubject() === subject || stop("session");
  };
  let leaseId = null;
  const rpc = async (op, units = null) => {
    if (!scoped()) deny();
    let v;
    try {
      v = await client.rpc("tn_dev_sample_excel_retained_view",
        {op, bundle_sha:bundle, lease_id:leaseId, units}, {retryAuth:false, requireCurrentSession:true, timeoutMs:9000});
    } catch { scoped(); deny(); }
    if (!scoped()) deny();
    return v;
  };
  const ctx = await rpc("context"), validId = s => typeof s === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
  if (ctx?.bundle !== bundle || !validId(ctx.leaseId) || !validId(ctx.scope?.branchId)) deny();
  if (ctx.scope.environment !== "development" || ctx.scope.projectFingerprint !== project) deny("environment");
  const end = Date.parse(ctx.expiresAt);
  if (!Number.isFinite(end) || end <= Date.now() || end > Date.now()+900000) deny();
  leaseId = ctx.leaseId;
  const scope = Object.freeze({...ctx.scope}), ready = () => scoped() && (Date.now() < end || stop("server"));
  let selection = null, sent = false;
  doc.addEventListener("change", event => {
    const input=event.target;
    if (!input?.matches?.("input[data-excel-file]")) return;
    const file=input.files?.length===1 && input.files[0];
    if (selection || !event.isTrusted || !file || !file.size || file.size>5*1024*1024 || !ready()) {stop("server");return;}
    selection={input,file,hash:file.arrayBuffer().then(b=>root.crypto.subtle.digest("SHA-256",b)).then(b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("")).catch(()=>null)};
  },true);
  const exactFile=async()=>{const s=selection;return !!s && s.input.files.length===1 && s.input.files[0]===s.file && await s.hash==="07c623e5feff9905e40e2321bba39feaf01475c32f87e8bdc5c09e8b29498be5" && ready();};
  const same = s => s?.branchId === scope.branchId && s.environment === scope.environment && s.projectFingerprint === project;
  const transport = Object.freeze({
    protocol:remote.PROTOCOL, scope, enabled:true, canApply:false, canReverse:false,
    currentScope:() => scope, isReady:ready,
    // This lease cannot issue or download a template.
    async prepareSession() {
      if (!ready() || sent || !await exactFile()) deny();
      // The normal modal calls this before preview. Never create a common work session.
      return rpc("check");
    },
    async preview(s, units) {
      if (!ready() || !same(s) || sent || units?.length !== 1 || units[0]?.rows?.length !== 2) deny();
      sent = true; // Ambiguous response: no repeat; owner independently reads and closes.
      if (!await exactFile()) deny();
      return rpc("preview",{fileSha256:await selection.hash,rows:units});
    }
  });
  try { root.TennisNoteExcelPreviewUI.bind({button,canOpen:ready,
    getAccessScope:()=>ready() ? {...scope,actorId:subject} : null,
    getPreviewTransport:async()=>transport,getSnapshot:()=>deny()}); } catch { deny("environment"); }
  button.disabled=false;
  doc.querySelector("#sample-excel-state").textContent="Sample Branch · 미리보기 1회 · 등록 및 되돌리기 불가";
}
if (typeof module !== "undefined" && module.exports) module.exports = {startSampleExcel};
else startSampleExcel(window,document).catch(() => { /* The fixed stage message is already shown. */ });
