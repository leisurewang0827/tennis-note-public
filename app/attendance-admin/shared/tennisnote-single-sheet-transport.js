(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TennisNoteSingleSheetRemotePreview = api;
})(globalThis, function (root) {
  "use strict";

  const PROTOCOL = "scoped-postgrest-import/2";
  const TIMEOUT_MS = 9000;
  const DEVELOPMENT_ORIGIN = "https://tennisnote-admin-dev.pages.dev";
  const PRODUCTION_ORIGIN = "https://tennisnote-admin.pages.dev";
  const ORIGINS = Object.freeze({ development: DEVELOPMENT_ORIGIN, production: PRODUCTION_ORIGIN });
  const ROW_KEYS = Object.freeze(["coach", "group", "name", "phone", "product", "slots", "startDate", "total", "used"]);
  const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const uuid = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const clone = value => JSON.parse(JSON.stringify(value));
  const fail = code => { const error = new Error(code); error.code = code; throw error; };
  const sameScope = (a, b) => ["environment", "projectFingerprint", "branchId"].every(key => a?.[key] && a[key] === b?.[key]);
  const normalizedMode = value => ["preview", "apply"].includes(String(value || "").trim().toLowerCase())
    ? String(value).trim().toLowerCase()
    : "off";

  async function fingerprintFor(url) {
    const match = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(String(url || "").trim().toLowerCase());
    if (!match || !root.crypto?.subtle || typeof root.TextEncoder !== "function") return "";
    const bytes = await root.crypto.subtle.digest("SHA-256", new root.TextEncoder().encode(match[1]));
    return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
  }

  function sessionReady(session) {
    const token = String(session?.access_token || "");
    const part = token.split(".")[1] || "";
    if (!part) return false;
    try {
      const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
      const payload = JSON.parse(root.atob(padded));
      return payload?.role === "authenticated" && Number(payload?.exp || 0) > Math.floor(Date.now() / 1000);
    } catch (_) {
      return false;
    }
  }

  function scopeFrom(client, getBranchId) {
    const config = client?.loadConfig?.() || {};
    return {
      config,
      scope: Object.freeze({
        environment: String(config.environment || "").trim().toLowerCase(),
        projectFingerprint: String(config.projectFingerprint || "").trim().toLowerCase(),
        branchId: String(getBranchId?.() || "").trim(),
      }),
      mode: normalizedMode(config.singleSheetImportMode),
      reverseEnabled: config.singleSheetImportReverseEnabled === true,
    };
  }

  function sessionGate(client, getBranchId, canOpen) {
    const current = scopeFrom(client, getBranchId);
    let reason = "";
    if (!ORIGINS[current.scope.environment] || String(root.location?.origin || "") !== ORIGINS[current.scope.environment]) reason = "SHEET_IMPORT_ENVIRONMENT_BLOCKED";
    else if (!digest(current.scope.projectFingerprint) || !uuid(current.scope.branchId)) reason = "TARGET_UNVERIFIED";
    else if (canOpen?.() !== true || !sessionReady(client?.getSession?.())) reason = "SHEET_IMPORT_SESSION_REQUIRED";
    else if (current.mode === "off") reason = "SHEET_IMPORT_SCOPE_DISABLED";
    return { ...current, reason };
  }

  async function inspect(client, getBranchId, canOpen) {
    const current = sessionGate(client, getBranchId, canOpen);
    if (!current.reason && current.scope.projectFingerprint !== await fingerprintFor(current.config.supabaseUrl)) {
      current.reason = "TARGET_OR_REVISION_MISMATCH";
    }
    return current;
  }

  function unitsValid(units) {
    if (!Array.isArray(units) || units.length < 1 || units.length > 500) return false;
    let rows = 0;
    for (const unit of units) {
      if (!unit || Object.keys(unit).some(key => key !== "rows" && key !== "scheduleFrom" && key !== "fillOpen" && key !== "usedThrough") || !Array.isArray(unit.rows) || unit.rows.length < 1 || unit.rows.length > 2) return false;
      if (Object.hasOwn(unit, "fillOpen") && (unit.fillOpen !== true || !Object.hasOwn(unit, "scheduleFrom"))) return false;
      if (Object.hasOwn(unit, "scheduleFrom")) {
        const s = unit.scheduleFrom;
        if (typeof s !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) ||
            new Date(s).toISOString().slice(0, 10) !== s) return false;
      }
      if (unit.rows.some(row => !Number.isSafeInteger(row?.used) || row.used < 0)) return false;
      const withUsage = unit.rows.some(row => row.used > 0);
      if (withUsage !== Object.hasOwn(unit, "usedThrough")) return false;
      if (withUsage) {
        const d = unit.usedThrough;
        const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        if (typeof d !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d))
          || new Date(d).toISOString().slice(0, 10) !== d || d > today
          || unit.rows.some(row => !Number.isSafeInteger(row?.used) || row.used !== unit.rows[0].used
            || typeof row.startDate !== "string" || row.startDate > d)) return false;
      }
      rows += unit.rows.length;
      for (const row of unit.rows) {
        if (!row || Object.keys(row).sort().join("|") !== ROW_KEYS.join("|")) return false;
        if (!Array.isArray(row.slots) || row.slots.length > 3) return false;
      }
    }
    return rows <= 500;
  }

  function mutationArgsValid(unit, revision, planHash, expiresAt, fileHash, operationKey) {
    return unitsValid([unit]) && digest(revision) && digest(planHash) && digest(fileHash)
      && Number.isFinite(Date.parse(expiresAt)) && digest(operationKey);
  }

  function mapFailure(error, fallback) {
    const raw = `${error?.code || ""} ${error?.message || ""}`.toUpperCase();
    if (String(error?.code || "") === "23505") return "SHEET_IMPORT_STORAGE_CONFLICT";
    for (const code of ["SHEET_WORK_RUNTIME_UNAVAILABLE", "SHEET_WORK_ENVIRONMENT_MISMATCH", "SHEET_WORK_BRANCH_UNAVAILABLE", "SHEET_WORK_SESSION_REVOKED", "SHEET_WORK_SESSION_EXPIRED", "SHEET_WORK_SESSION_SUPERSEDED"]) {
      if (raw.split(/[^A-Z_]+/).includes(code)) return code;
    }
    if (error?.status === 401 || raw.includes("ADMIN_SESSION_EXPIRED")) return "SHEET_IMPORT_SESSION_REQUIRED";
    if (error?.status === 403 && (raw.includes("42501") || raw.includes("SHEET_SCOPE_OFF_OR_MISMATCH") || raw.includes("SHEET_ADMIN_REQUIRED"))) return "SHEET_IMPORT_SCOPE_DISABLED";
    if (raw.includes("SERVER_REQUEST_TIMEOUT") || raw.includes("ABORTERROR")) return "SHEET_IMPORT_TIMEOUT";
    if (raw.includes("SHEET_PREVIEW_STALE")) return "STALE_PREVIEW";
    for (const code of ["SHEET_USED_THROUGH_REQUIRED", "SHEET_USED_THROUGH_INVALID", "SHEET_CUTOFF_MISMATCH"]) {
      if (raw.split(/[^A-Z_]+/).includes(code)) return code;
    }
    if (raw.includes("SHEET_PLAN_CHANGED")) return "TARGET_OR_REVISION_MISMATCH";
    if (raw.includes("SHEET_LATER_ACTIVITY_REVIEW")) return "SHEET_IMPORT_REVERSE_HOLD";
    if (raw.includes("SHEET_RECEIPT_NOT_FOUND")) return "SHEET_IMPORT_RECEIPT_REQUIRED";
    if (raw.includes("SHEET_OPERATION_REUSED")) return "SHEET_IMPORT_OPERATION_CONFLICT";
    return fallback;
  }

  async function create({ client, getBranchId, canOpen } = {}) {
    const templateToken = client?.getSession?.()?.access_token;
    const initial = await inspect(client, getBranchId, canOpen);
    let workSessionExpiry = "";
    const initialUrl = String(initial.config.supabaseUrl || "").trim().toLowerCase().replace(/\/$/, "");
    const requireCurrent = async capability => {
      const current = await inspect(client, getBranchId, canOpen);
      if (current.reason) fail(current.reason);
      if (!sameScope(initial.scope, current.scope) || initialUrl !== String(current.config.supabaseUrl || "").trim().toLowerCase().replace(/\/$/, "")) fail("TARGET_OR_REVISION_MISMATCH");
      if (capability === "apply" && current.mode !== "apply") fail("SHEET_IMPORT_APPLY_DISABLED");
      if (capability === "reverse" && (current.mode !== "apply" || current.reverseEnabled !== true)) fail("SHEET_IMPORT_REVERSE_DISABLED");
      return current;
    };
    const call = async (capability, name, parameters, fallback) => {
      const before = await requireCurrent(capability);
      if (typeof client?.rpc !== "function") fail("SHEET_IMPORT_TRANSPORT_UNAVAILABLE");
      try {
        const response = await client.rpc(name, parameters(before), { timeoutMs: TIMEOUT_MS, requireCurrentSession: true, retryAuth: false });
        await requireCurrent(capability);
        return clone(response);
      } catch (error) {
        if (/^(SHEET_IMPORT_|SHEET_WORK_|TARGET_|STALE_PREVIEW)/.test(String(error?.code || ""))) throw error;
        fail(mapFailure(error, fallback));
      }
    };
    async function prepareSession(operationKey) {
      if (!digest(operationKey)) fail("SHEET_PAYLOAD_INVALID");
      let response;
      try { response = await call("preview", "tn_prepare_single_sheet_work_session", current => ({ scope: clone(current.scope), operation_key: operationKey }), "SHEET_WORK_SESSION_FAILED"); }
      catch (error) { if (error?.code === "SHEET_IMPORT_TIMEOUT") fail("SHEET_WORK_SESSION_FAILED"); throw error; }
      const prepared = Date.parse(response?.preparedAt), expires = Date.parse(response?.expiresAt);
      if (response?.contract !== "single-sheet-work-session/1" || !sameScope(response.scope, initial.scope)
        || typeof response.replay !== "boolean" || !Number.isFinite(prepared) || !Number.isFinite(expires)
        || expires <= Date.now() || expires <= prepared || expires - prepared > 900000 || prepared > Date.now() + 30000) fail("SHEET_WORK_SESSION_INVALID");
      workSessionExpiry = response.expiresAt;
      return { expiresAt: workSessionExpiry, replay: response.replay };
    }
    async function preview(requestScope, units) {
      if (initial.reason) fail(initial.reason);
      if (!sameScope(requestScope, initial.scope)) fail("TARGET_OR_REVISION_MISMATCH");
      if (!unitsValid(units)) fail("SHEET_PAYLOAD_INVALID");
      return call("preview", "tn_preview_single_sheet_import", current => ({ scope: clone(current.scope), units: clone(units) }), "SHEET_IMPORT_PREVIEW_FAILED");
    }
    async function apply(requestScope, unit, expectedRevision, expectedPlanHash, previewExpiresAt, fileHash, operationKey) {
      if (!sameScope(requestScope, initial.scope)) fail("TARGET_OR_REVISION_MISMATCH");
      if (!mutationArgsValid(unit, expectedRevision, expectedPlanHash, previewExpiresAt, fileHash, operationKey)) fail("SHEET_PAYLOAD_INVALID");
      return call("apply", "tn_apply_single_sheet_import_unit", current => ({
        scope: clone(current.scope), unit: clone(unit), expected_revision: expectedRevision, expected_plan_hash: expectedPlanHash,
        preview_expires_at: previewExpiresAt, file_hash: fileHash, operation_key: operationKey,
      }), "SHEET_IMPORT_APPLY_FAILED");
    }
    async function reverse(requestScope, operationKey) {
      if (!sameScope(requestScope, initial.scope)) fail("TARGET_OR_REVISION_MISMATCH");
      if (!digest(operationKey)) fail("SHEET_PAYLOAD_INVALID");
      return call("reverse", "tn_reverse_single_sheet_import_unit", current => ({ scope: clone(current.scope), operation_key: operationKey }), "SHEET_IMPORT_REVERSE_FAILED");
    }
    const currentScope = () => scopeFrom(client, getBranchId).scope;
    const isReady = () => {
      const current = sessionGate(client, getBranchId, canOpen);
      return !current.reason && sameScope(initial.scope, current.scope)
        && initialUrl === String(current.config.supabaseUrl || "").trim().toLowerCase().replace(/\/$/, "")
        && current.mode === initial.mode && current.reverseEnabled === initial.reverseEnabled;
    };
    const canApply = initial.reason === "" && initial.mode === "apply";
    const canReverse = canApply && initial.reverseEnabled === true;
    const templateReady = () => !initial.reason && Boolean(templateToken) && isReady() && client.getSession()?.access_token === templateToken;
    const templateName = value => typeof value === "string" ? value.normalize("NFC").trim() : "";
    const validTemplateName = name => name && name.length <= 160 && !/[\p{Cc}\p{Cf}<>]/u.test(name) && !/^[=+@]/.test(name);

    async function readTemplateCatalog(table, select, filters, errorPrefix) {
      let rows;
      try {
        rows = await client.selectRows(table, { select, filters, limit: 501, order: "id.asc", requireComplete: true });
      } catch (error) {
        if (!templateReady()) fail("TARGET_OR_REVISION_MISMATCH");
        if (error?.code === "catalog_response_incomplete" || error?.code === "server_response_invalid") fail("TEMPLATE_CATALOG_INCOMPLETE");
        fail(errorPrefix + "_REQUIRED");
      }
      if (!templateReady()) fail("TARGET_OR_REVISION_MISMATCH");
      if (!Array.isArray(rows)) fail("TEMPLATE_CATALOG_INCOMPLETE");
      if (rows.length > 500) fail(errorPrefix + "_LIMIT");
      const ids = new Set();
      for (const row of rows) {
        if (!row || row.branch_id !== initial.scope.branchId || !uuid(row.id) || ids.has(row.id)) fail(errorPrefix + "_INVALID");
        ids.add(row.id);
      }
      return rows;
    }

    async function templateProducts() {
      if (typeof client?.selectRows !== "function") fail("TEMPLATE_PRODUCTS_REQUIRED");
      if (!templateReady()) fail("TARGET_OR_REVISION_MISMATCH");
      const branch_id = initial.scope.branchId;
      const isNull = { is: "null" };
      const [activeProducts, coaches] = await Promise.all([
        readTemplateCatalog("tn_membership_products",
          "id,branch_id,name,is_active,product_kind,group_size,group_deduction_policy,lesson_minutes,validity_days,grace_days",
          { branch_id, is_active: true }, "TEMPLATE_PRODUCTS"),
        readTemplateCatalog("tn_coach_roles", "id,branch_id,display_name,status,employment_status,archived_at,deleted_at",
          { branch_id, status: "approved", employment_status: "active", archived_at: isNull, deleted_at: isNull }, "TEMPLATE_COACHES"),
      ]);
      if (!templateReady()) fail("TARGET_OR_REVISION_MISMATCH");
      const productCounts = new Map();
      for (const p of activeProducts) {
        if (p.is_active !== true || typeof p.name !== "string" || typeof p.product_kind !== "string") fail("TEMPLATE_PRODUCTS_INVALID");
        const name = templateName(p.name);
        productCounts.set(name, (productCounts.get(name) || 0) + 1);
      }
      const supported = activeProducts.filter(p => ["regular", "group", "coupon"].includes(p.product_kind));
      if (supported.some(p => ![p.group_size, p.lesson_minutes, p.validity_days, p.grace_days].every(Number.isInteger) ||
          !(p.group_deduction_policy === null || typeof p.group_deduction_policy === "string"))) fail("TEMPLATE_PRODUCTS_INVALID");
      const eligibleProducts = supported.filter(p =>
        [20, 30, 40].includes(p.lesson_minutes) && [1, 2].includes(p.group_size) &&
        (p.group_size !== 2 || (p.group_deduction_policy ?? "shared_once") === "shared_once") &&
        p.validity_days >= 1 && p.grace_days >= 0 && p.validity_days + p.grace_days <= 370);
      if (!eligibleProducts.length) fail("TEMPLATE_PRODUCTS_REQUIRED");
      const ambiguousProductNames = new Set();
      const products = eligibleProducts.filter(product => {
        const name = templateName(product.name);
        if (!validTemplateName(name)) fail("TEMPLATE_PRODUCTS_INVALID");
        if (productCounts.get(name) === 1) return true;
        ambiguousProductNames.add(name);
        return false;
      });
      if (!products.length) fail("TEMPLATE_PRODUCTS_AMBIGUOUS");
      if (!coaches.length) fail("TEMPLATE_COACHES_REQUIRED");
      const names = new Set();
      for (const c of coaches) {
        const name = templateName(c.display_name);
        if (c.status !== "approved" || c.employment_status !== "active" || c.archived_at !== null || c.deleted_at !== null ||
            !validTemplateName(name)) fail("TEMPLATE_COACHES_INVALID");
        if (names.has(name)) fail("TEMPLATE_COACHES_AMBIGUOUS");
        names.add(name);
      }
      return { branchId: branch_id, complete: true, products, coaches, ambiguousProductCount: ambiguousProductNames.size };
    }
    return Object.freeze({
      protocol: PROTOCOL,
      enabled: initial.reason === "",
      reason: initial.reason,
      origin: String(root.location?.origin || ""),
      host: String(root.location?.hostname || ""),
      scope: initial.scope,
      canApply,
      canReverse,
      cleanupContinuityRequired: true,
      currentScope,
      isReady,
      templateProducts,
      templateReady,
      prepareSession,
      workSessionExpiresAt: () => workSessionExpiry,
      preview,
      ...(canApply ? { apply } : {}),
      ...(canReverse ? { reverse } : {}),
    });
  }

  function newWorkSessionKey() {
    if (typeof root.crypto?.getRandomValues !== "function") fail("SHEET_WORK_SESSION_FAILED");
    return Array.from(root.crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, "0")).join("");
  }

  function recognized(transport) {
    return transport?.protocol === PROTOCOL && typeof transport.preview === "function"
      && typeof transport.currentScope === "function" && typeof transport.isReady === "function"
      && typeof transport.canApply === "boolean" && typeof transport.canReverse === "boolean";
  }

  return Object.freeze({ PROTOCOL, TIMEOUT_MS, DEVELOPMENT_ORIGIN, PRODUCTION_ORIGIN, ORIGINS, fingerprintFor, recognized, newWorkSessionKey, create });
});
