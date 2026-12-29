// This route is mounted in the current app only. An independent tab has no app context.
(function () {
  "use strict";
  let guard;
  try {
    if (parent !== window && parent === top && !location.search && !location.hash) {
      guard = parent.TennisNoteAdminAttendancePortal?.hostFor?.(window);
    }
  } catch { /* Other origins cannot host this workspace. */ }
  if (!guard?.valid()) {
    window.stop();
    document.documentElement.replaceChildren(document.createTextNode("앱의 내 정보에서 관리자 출결 관리를 열어 주세요."));
    throw new Error("attendance_entry_required");
  }
  const sessionClient = parent.TennisNoteDataClient;
  const allowed = Object.create(null);
  // Reuse the one current client (including its native refresh lock). Do not start OAuth or change its persistence.
  const reads = new Set(["tn_schedule_v2_admin_workspace", "tn_schedule_v2_operation_days_between",
    "tn_schedule_v2_member_lesson_moves", "tn_schedule_v2_origin_history"]);
  let visible = false;
  for (const [key, fn] of Object.entries(sessionClient)) {
    if (typeof fn !== "function") continue;
    if (/^(?:signOut|signIn|consumeOAuthRedirect|setSession|saveSession|clearSession|setSessionPersistence|refreshSession|startOAuth)/i.test(key)) continue;
    allowed[key] = function (...args) {
      if (!visible && !["getSession","sessionSubject","loadConfig","readiness","isOnline","selectRows","rpc","selectCurrentProfile","isTransientNetworkError"].includes(key)) throw new Error("attendance_not_ready");
      if (key === "selectRows" && !visible && args[0] !== "tn_branches") throw new Error("attendance_read_pending");
      if (key === "selectRows") args[1] = { ...args[1], requireCurrentSession:true, requireFresh:true, retryAuth:false };
      if (!guard.valid()) throw new Error("attendance_context_closed");
      if (key === "selectCurrentProfile") return guard.authorize();
      if (key === "rpc" && !visible && !reads.has(args[0])) throw new Error("attendance_scope_pending");
      if (key === "rpc" && reads.has(args[0])) {
        args[2] = { ...args[2], requireCurrentSession: true, requireFresh: true, retryAuth: false };
      }
      const value = fn.apply(sessionClient, args);
      if (!value?.then) return value;
      return value.then(answer => {
        if (!guard.valid()) throw new Error("attendance_scope_changed");
        return answer;
      });
    };
  }
  window.TennisNoteDataClient = Object.freeze(allowed);
  window.attendanceEntry = Object.freeze({
    authorize: guard.authorize, valid: guard.valid, fail: guard.fail, exit: guard.exit,
    async init() {
      const profile = await guard.authorize();
      if (!profile || !guard.valid()) throw new Error("attendance_role_denied");
      const rows = await allowed.selectRows("tn_branches", {
        select: "id,name,status,open_start,open_end", requireFresh: true, requireCurrentSession: true, retryAuth: false, limit: 100
      });
      const active = rows.filter(row => row?.id && row.status === "active" && (!profile.site || row.id === profile.site));
      if (active.length !== 1 || !guard.valid()) throw new Error("attendance_site_missing");
      return { identity: profile, branch: active[0] };
    },
    async reveal(branch) {
      if (visible) return;
      const fresh = await guard.authorize();
      if (!fresh || !guard.valid() || fresh.site && fresh.site !== branch) return guard.fail();
      visible = true;
      document.documentElement.removeAttribute("data-waiting");
      guard.ready(branch);
    },
  });
  window.addEventListener("pagehide", guard.exit, { once: true });
})();

