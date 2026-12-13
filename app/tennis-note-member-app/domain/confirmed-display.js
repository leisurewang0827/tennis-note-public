const memberScheduleDisplayScope = (() => {
  const projectFingerprint = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba";
  const branchFingerprint = "a3411af2d9fd111fe98a592a8a4624a2e16fcb643a53d3a5a466c77534918a9d";
  let identity = null;
  let profileAttempt = 0;
  let ticketAttempt = 0;
  let ticketRows = null;
  let workspaceAttempt = 0;
  let receipt = null;

  function clear() {
    identity = null;
    ticketRows = null;
    receipt = null;
    ticketAttempt++;
    workspaceAttempt++;
    return { sequence: ++profileAttempt, origin: effectiveOrigin() };
  }

  function bindProfile(attempt, current, session) {
    const subject = current?.user?.id;
    const profile = current?.profile;
    if (attempt.sequence !== profileAttempt || !attempt.origin || attempt.origin !== effectiveOrigin()
      || !subject || !profile?.id || current.profileBootstrapError
      || profile.role !== "member" || profile.status !== "active" || !session?.access_token
      || window.TennisNoteDataClient?.sessionSubject?.(session) !== subject
      || current.identityContext?.status !== "ok" || current.identityContext.actorUserId !== profile.id) return;
    identity = { subject, profileId: profile.id, member: state.member };
  }

  function effectiveOrigin() {
    if (window.TennisNoteDevelopmentPreservation?.allowed?.("member") !== true) return "";
    try {
      const url = new URL(window.TennisNoteDataClient?.loadConfig?.().supabaseUrl);
      if (window.TennisNoteRuntimeEnvironment?.environment !== "development"
        || window.TENNISNOTE_CONFIG?.environment !== "development"
        || new URL(window.TENNISNOTE_CONFIG.supabaseUrl).href !== url.href
        || url.protocol !== "https:" || url.href !== url.origin + "/"
        || !/^[a-z0-9]+\.supabase\.co$/.test(url.host)) return "";
      const page = window.location.origin;
      if (page !== "https://tennisnote-app-dev.pages.dev" && page !== "http://127.0.0.1:8773") return "";
      return url.origin;
    } catch { return ""; }
  }

  function memberMatches(profileId) {
    const client = window.TennisNoteDataClient;
    const session = client?.getSession?.();
    return Boolean(identity && identity.member === state.member && identity.profileId === profileId
      && state.member?.profileId === profileId && state.member?.authUserId === identity.subject
      && state.member?.role === "member" && state.member?.status === "active" && state.dataMode === "live"
      && !coachModeNavigationStarted && navigator.onLine !== false && session?.access_token
      && (!session.expires_at || Number(session.expires_at) * 1000 > Date.now())
      && client.sessionSubject?.(session) === identity.subject);
  }

  async function hash(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2,"0")).join("");
  }

  function startTickets() {
    ticketRows = null;
    return { sequence: ++ticketAttempt, identity, origin: effectiveOrigin() };
  }
  function confirmTickets(attempt, profileId) {
    if (attempt.sequence === ticketAttempt && attempt.identity === identity
      && attempt.origin && attempt.origin === effectiveOrigin() && memberMatches(profileId)) ticketRows = state.liveTickets;
  }
  function startWorkspace() {
    receipt = null;
    return { sequence: ++workspaceAttempt, identity, origin: effectiveOrigin() };
  }
  function safeDisplayIntegrity(integrity) {
    if (integrity?.status === "ok") return true;
    // A regular ticket can have no future lesson after its term or without a booking.
    // That does not invalidate the authenticated ticket and branch for display.
    return integrity?.status === "needs_review"
      && Number.isInteger(integrity.regularTicketWithoutFutureLessons)
      && integrity.regularTicketWithoutFutureLessons > 0
      && integrity.ticketWithMissingParticipantLinks === 0
      && Array.isArray(integrity.issueCodes)
      && integrity.issueCodes.length === 1
      && integrity.issueCodes[0] === "active_regular_ticket_without_future_lessons";
  }
  async function confirmWorkspace(attempt, context, workspace, integrity) {
    const origin = effectiveOrigin();
    const actor = context.profileId;
    if (attempt.sequence !== workspaceAttempt || attempt.identity !== identity || !origin || attempt.origin !== origin
      || !memberMatches(actor) || workspace?.actorUserId !== actor
      || workspace.from !== context.week.startDate || workspace.to !== context.workspaceEndDate
      || !safeDisplayIntegrity(integrity) || integrity.identity?.status !== "ok" || integrity.identity.actorUserId !== actor
      || !Array.isArray(workspace.branches) || workspace.branches.length !== 1
      || !Array.isArray(workspace.tickets) || !Array.isArray(workspace.lessons)) return;
    const branch = workspace.branches[0]?.id;
    if (!branch || (workspace.branchId && workspace.branchId !== branch)) return;
    try {
      const [project, site] = await Promise.all([hash(new URL(origin).hostname.split(".")[0]), hash(branch)]);
      if (project !== projectFingerprint || site !== branchFingerprint || attempt.sequence !== workspaceAttempt
        || !memberMatches(actor) || effectiveOrigin() !== origin) return;
      const tickets = new Set();
      for (const row of workspace.tickets) {
        if (!row?.id || row.branchId !== branch) return;
        tickets.add(row.id);
      }
      for (const row of workspace.lessons) {
        if (row?.isOwnLesson === true && row.memberTicketId) {
          if (row.branchId !== branch) return;
          tickets.add(row.memberTicketId);
        }
      }
      receipt = { actor, origin, branch, tickets, weekStart: context.week.startDate, workspace };
    } catch { /* The ordinary view remains available without a verified reply. */ }
  }
  function useCurrentSelection() {
    if (!receipt || !ticketRows || state.liveTickets !== ticketRows || !memberMatches(receipt.actor)
      || effectiveOrigin() !== receipt.origin || activeMemberWeek().startDate !== receipt.weekStart
      || memberScheduleV2WorkspaceCache?.workspace !== receipt.workspace) return false;
    const sync = state.ticketSyncStatus?.text || "";
    if (/회원권 확인 중|결제 상태 서버 확인 중|^로그인 후|^서버 회원권 확인 실패|^실사용 데이터 연결 설정이 필요합니다/.test(sync)) return false;
    const options = memberScheduleTicketOptions();
    const selected = options.find((row) => String(row.id) === String(state.selectedMemberScheduleTicketId || "")) || options[0];
    return confirmsTicket(selected);
  }
  function confirmsTicket(row) {
    return Boolean(receipt && row?.branchId === receipt.branch && receipt.tickets.has(row.id));
  }
  return { clear, bindProfile, startTickets, confirmTickets, startWorkspace, confirmWorkspace, useCurrentSelection, confirmsTicket };
})();
