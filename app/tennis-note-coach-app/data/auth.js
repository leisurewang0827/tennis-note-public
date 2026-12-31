// 로그인·로그아웃과 코치 세션을 서버와 주고받는 함수들.
//
// 서버(Supabase)에 붙는다. 권한은 여기가 아니라 RLS 정책이 책임진다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function dismissCoachPrivatePanels() {
  for (const id of ["lessonEditModal", "memberDetailModal", "coachSettlementModal"]) {
    const panel = document.getElementById(id);
    if (panel) panel.hidden = true;
    if (activeCoachModalId === id) activeCoachModalId = "";
  }
  window.TennisNoteOneDayFeedback?.unmount($("#lessonEditModalContent"));
  $("#lessonEditModalContent")?.replaceChildren();
  $("#memberDetailContent")?.replaceChildren();
  coachModalReturnContext = null;
  pendingCoachModalReturnContext = null;
  state.revealedMemberContactKey = "";
  state.editingLessonId = null;
  state.coachQuickAdd = null;
  state.viewingCurriculumId = null;
  state.viewingMemberDetailId = "";
  state.viewingMemberGroupName = "";
  refreshCoachModalState();
}

function activateLiveCoachProfile(profileId, role) {
  const nextProfileId = String(profileId || "");
  const profileChanged = state.liveProfileId !== nextProfileId;

  state.dataMode = "live";
  state.liveProfileId = nextProfileId;
  const previous = state.coach || state.lastCoachScope;
  const roleChanged = role && (previous?.coachRoleId !== role.id || previous?.branchId !== role.branch_id);
  if (role) state.lastCoachScope = { coachRoleId: role.id, branchId: role.branch_id };
  if (!profileChanged && !roleChanged) return;

  ++coachScheduleV2RequestSequence;
  coachMemberChartCache.clear();
  dismissCoachPrivatePanels();
  state.scheduleV2WorkspaceLoaded = false;
  state.scheduleV2SyncError = "";
  state.makeupEntitlements = [];
  state.pastReadOnlyHistory = [];
  state.lessonChartDrafts = {};
  state.memberQuery = "";
  state.memberPage = 0;
  state.focusedLogId = "";
  state.focusedMakeupId = "";

  resetCoachSettlementHistory();

  state.coach = null;
  state.todayLessons = [];
  state.makeupRequests = [];
  state.feedbackRequests = [];
  state.ntrpRequests = [];
  state.lessonLogs = [];
  state.pendingLessonAuthority = null;
  state.pendingAuthorityCacheVersion = 0;
  state.members = [];
  state.expiredMembers = [];
  state.proxySettlements = [];
  state.coachSettlement = null;
  state.coachSettlementError = "";
  state.coachSettlementLoading = false;
  state.liveLessons = [];
  state.memberScheduleMoveOrigins = [];
  state.releasedMakeupSlots = [];
  state.scheduleOperationDays = [];
  state.liveLessonsLoaded = false;
  state.liveMembersLoaded = false;
  coachScheduleV2WorkspaceCache = null;
  state.viewingMemberDetailId = "";
  state.viewingMemberGroupName = "";
  state.writingLessonId = null;
  state.editingMakeupId = null;
  if (profileChanged) localStorage.removeItem(sharedStorageKey);
}

async function applySupabaseCoachSession(showFromLogin = false, scopedAttempt) {
  ownReport797.revoke();
  const r4Attempt = scopedAttempt ?? window.TennisNoteScopedCoachApp?.begin();
  const client = window.TennisNoteDataClient;
  if (!client?.readiness?.().ready) return false;
  try {
    await client.consumeOAuthRedirect?.();
    const session = await client.ensureSession?.() || client.getSession?.();
    if (!session?.access_token) {
      window.TennisNoteR4CoachEntry?.remember(true);
      resetCoachSettlementHistory();
      renderCoachSettlementHistory();
      return false;
    }
    const { user, profile, coachRole } = await client.selectCurrentProfile();
    if (r4Attempt !== undefined && !window.TennisNoteScopedCoachApp.accepts(r4Attempt)) return false;
    const owns = () => client === window.TennisNoteDataClient && user?.id && user.id === client.sessionSubject(session)
      && user.id === client.sessionSubject() && profile?.id && profile.status === "active";
    if (!owns()) return false;
    const scopedOpened = await window.TennisNoteScopedCoachApp?.activate({user,profile,coachRole,attempt:r4Attempt});
    if (r4Attempt !== undefined && !window.TennisNoteScopedCoachApp.accepts(r4Attempt)) return false;
    if (!owns()) return false;
    if (scopedOpened) {
      // The legacy dialogs are siblings of the app shell and stay visible when it hides.
      dismissCoachPrivatePanels();
      ++coachScheduleV2RequestSequence;
      coachMemberChartCache.clear();
      state.coach = null;
      return true;
    }
    if (!canUseCoachAppProfile(profile, coachRole) || !coachRole?.id || !coachRole.branch_id ||
        coachRole.user_id !== profile.id || (coachRole.employment_status || "active") !== "active" ||
        coachRole.archived_at || coachRole.deleted_at) {
      resetCoachSettlementHistory();
      renderCoachSettlementHistory();
      dismissCoachPrivatePanels();
      coachMemberChartCache.clear();
      state.coach = null;
      $("#coachAppScreen").hidden = true;
      $("#coachLoginScreen").hidden = false;
      setCoachAccessMessage("관리자 승인 후 코치앱을 사용할 수 있습니다. 회원앱은 계속 사용할 수 있습니다.", "alert");
      saveSnapshot();
      return true;
    }
    activateLiveCoachProfile(profile.id, coachRole);
    const displayName = profile?.name || user?.user_metadata?.name || user?.email || state.selectedCoachName || approvedCoachesFromAdmin()[0]?.name || "코치";
    state.coach = {
      provider: session.provider || "Supabase",
      name: displayName,
      profilePhotoUrl: profile?.profile_photo_url || user?.user_metadata?.picture || user?.user_metadata?.avatar_url || "",
      authUserId: user?.id || "",
      coachRoleId: coachRole?.id || "",
      coachRoleUserId: coachRole?.user_id || "",
      role: profile?.role || "coach",
      branchId: coachRole?.branch_id || "",
    };
    ownReport797.approve(client, session);
    state.selectedCoachName = displayName;
    renderAll();
    openCoachApp(showFromLogin);
    saveSnapshot();
    const current = coachPrivateReadGuard(client);
    void (async () => {
      const preview = await syncCoachSchedulePreview().catch(() => false);
      if (!current()) return;
      if (preview) {
        renderAll();
        saveSnapshot();
      }
      await syncLiveSchedulePolicy(state.coach.branchId);
      if (!current()) return;
      await Promise.allSettled([
        syncCoachLessonsFromServer(),
        syncCoachJournalEntriesFromServer(),
        syncCoachSettlementFromServer(),
        syncNativeCoachPushRegistration(profile),
      ]);
      if (!current()) return;
      renderAll();
      saveSnapshot();
    })();
    return true;
  } catch (error) {
    return false;
  }
}

async function logoutCoach() {
  ownReport797.revoke();
  window.TennisNoteR4CoachEntry?.remember(false);
  window.TennisNoteR4CoachEntry?.reset();
  window.TennisNoteScopedCoachApp?.reset();
  resetCoachSettlementHistory();
  renderCoachSettlementHistory();
  coachSettlementSelection = null;
  await disableNativeCoachPushForLogout();
  await window.TennisNoteDataClient?.signOut?.();
  returnToMemberEntry(false, false);
}

async function authorizeCoachNotificationAction(data = {}, options = {}) {
  const client = window.TennisNoteDataClient;
  if (!client?.selectCurrentProfile || !client.getSession?.()?.access_token) {
    showToast("로그인 후 알림 내용을 확인해 주세요.");
    return false;
  }
  try {
    const current = await client.selectCurrentProfile();
    if (
      !canUseCoachAppProfile(current?.profile, current?.coachRole)
      || String(current?.profile?.id || "") !== String(state.liveProfileId || "")
      || String(current?.coachRole?.id || "") !== currentCoachRoleId()
    ) {
      showToast("현재 코치 계정에서 확인할 수 없는 알림입니다.");
      return false;
    }

    const lessonId = String(data.lessonId || data.lesson_id || "").trim();
    const requestId = String(data.requestId || data.request_id || "").trim();
    if (lessonId || requestId) {
      const lessonsSynced = options.syncLessons === false ? true : await syncCoachLessonsFromServer().catch(() => false);
      if (!lessonsSynced) {
        showToast("수업 정보를 새로 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        return false;
      }
      if (lessonId) {
        const lesson = (state.liveLessons || []).find((item) => (
          String(item.serverLessonId || item.id || "") === lessonId
        ));
        if (!lesson || !lessonAssignedToCurrentCoachForTasks(lesson)) {
          showToast("현재 코치에게 배정된 수업이 아닙니다.");
          return false;
        }
      }
      if (requestId) {
        const request = (state.makeupRequests || []).find((item) => (
          String(item.serverRequestId || item.id || "") === requestId
        ));
        const canOpenRequest = request && (
          current?.profile?.role === "admin"
          || String(request.coachRoleId || "") === currentCoachRoleId()
        );
        if (!canOpenRequest) {
          showToast("현재 코치에게 배정된 요청이 아닙니다.");
          return false;
        }
      }
    }
    return true;
  } catch {
    showToast("알림 내용을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    return false;
  }
}
