// 코치 프로필과 알림 설정 화면을 그리는 함수들.
//
// 전역과 DOM 을 참조한다. app.js 보다 먼저 로드되지만 호출은 그 뒤에
// 일어나므로 이름은 호출 시점에 해석된다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function renderCoachPushNotificationSettings() {
  const card = $(".coach-push-settings-card");
  const status = $("#coachPushNotificationStatus");
  const detail = $("#coachPushNotificationDetail");
  const button = $("#coachPushNotificationButton");
  if (!card || !status || !detail || !button) return;
  const permission = coachPushUiState.permission || "unknown";
  button.disabled = permission === "registering";
  card.classList.toggle("is-enabled", permission === "granted");
  card.classList.toggle("is-denied", permission === "denied");
  status.textContent = coachPushUiState.status || "앱 알림 확인 중";
  detail.textContent = coachPushUiState.detail || "수업 일정과 처리할 기록을 알려드립니다.";
  button.textContent = permission === "granted"
    ? "알림 끄기"
    : permission === "denied"
      ? "설정 확인"
      : "알림 켜기";
}

function renderCoachProfile() {
  mountCoachOffers09();
  window.TennisNoteAdminAttendancePortal?.refresh(() => ({ profileId: state.liveProfileId || "", branchId: state.coach?.branchId || "" }));
  const name = currentCoachName();
  const profile = currentCoachProfile();
  const badge = $("#coachProfileBadge");
  const profilePerson = { name, profilePhotoUrl: state.coach?.profilePhotoUrl || profile.photo || "" };
  renderPersonAvatar(badge, profilePerson, "large", "coach-profile-badge");
  renderPersonAvatar($("#coachTopAvatar"), profilePerson, "small");
  if ($("#coachProfileName")) $("#coachProfileName").textContent = name;
  if ($("#coachProfileSummary")) $("#coachProfileSummary").textContent = profile.specialty;
  const form = $("#coachProfileFormCard");
  if (!form || form.hidden) {
    if ($("#coachIntro")) $("#coachIntro").value = profile.intro || "";
    if ($("#coachSpecialty")) $("#coachSpecialty").value = profile.specialty || "";
    if ($("#coachLessonStyle")) $("#coachLessonStyle").value = profile.lessonStyle || "";
    if ($("#coachAvailableMemo")) $("#coachAvailableMemo").value = profile.availableMemo || "";
    if ($("#coachMemberMessage")) $("#coachMemberMessage").value = profile.memberMessage || "";
  }
  renderCoachSettlement();
}

let coachInbox09 = null;
let coachInboxWatch09 = null;

// A suspended document may miss every intermediate state of the login store.
function closeCoachInbox42() { coachInbox09?.dispose(); }
document.addEventListener("click", event => {
  if (event.target?.closest?.("#coachLogoutButton")) {
    closeCoachInbox42();
  }
}, true);
document.addEventListener("freeze", closeCoachInbox42);
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  closeCoachInbox42();
  if (!document.hidden) mountCoachOffers09();
});


function coachInboxVisible09(screen, view) {
  return !document.hidden && screen?.isConnected && !screen.hidden && view?.isConnected
    && !view.hidden && view.classList.contains("is-active")
    && document.body.dataset.activeView === "coachProfileView";
}

function mountCoachOffers09() {
  const form = document.getElementById("coachProfileFormCard");
  const screen = document.getElementById("coachAppScreen");
  const view = document.getElementById("coachProfileView");
  if (screen && view && coachInboxWatch09?.view !== view) {
    coachInboxWatch09?.observer.disconnect();
    const observer = new MutationObserver(() => {
      if (!coachInboxVisible09(screen, view)) coachInbox09?.dispose();
      else if (!coachInbox09) mountCoachOffers09();
    });
    observer.observe(screen, { attributes: true, attributeFilter: ["hidden"] });
    observer.observe(view, { attributes: true, attributeFilter: ["class","hidden"] });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-active-view"] });
    coachInboxWatch09 = { view, observer };
  }
  if (coachInbox09?.current() && coachInbox09.panel.nextElementSibling === form) return;
  coachInbox09?.dispose();
  document.getElementById("coachOffers09")?.remove();
  if (!form || !coachInboxVisible09(screen, view) || !view.contains(form) || state.dataMode !== "live") return;

  const client = window.TennisNoteDataClient;
  const coach = state.coach;
  const profile = state.liveProfileId;
  const branch = coach?.branchId;
  const role = coach?.coachRoleId;
  const actor = coach?.authUserId;
  if (!client?.rpc || !profile || !branch || !role || !actor || coach.coachRoleUserId !== profile) return;

  // Reading getSession here would restore a removed local login from its tab mirror.
  let store41;
  try { store41 = client.sessionPersistence(); } catch { return; }
  function sessionKey() {
    try {
      if (client.sessionPersistence() !== store41 || !client.authStorageKey) return null;
      const area = store41 === "local" ? window.localStorage : store41 === "session" ? window.sessionStorage : null;
      const session = JSON.parse(area?.getItem(client.authStorageKey) || "null");
      return session?.access_token && client.coachInboxCurrent42?.(session, actor) === true ? session.access_token : null;
    } catch {
      return null;
    }
  }
  const session = sessionKey();
  if (!session) return;
  const owner = { client, branch, actor, role, profile, session };
  const panel = document.createElement("section");
  panel.id = "coachOffers09";
  panel.className = "form-card";
  form.before(panel);
  let busy = false;
  let timer;
  const listeners = new AbortController();
  const observer = new MutationObserver(() => current());

  function dispose() {
    clearInterval(timer);
    observer.disconnect();
    listeners.abort();
    panel.replaceChildren();
    panel.remove();
    if (coachInbox09?.panel === panel) coachInbox09 = null;
  }

  function current() {
    const live = state.coach;
    if (live === coach && coachInbox09?.panel === panel && panel.isConnected && form.isConnected && !document.hidden
        && !screen.hidden && !view.hidden && view.classList.contains("is-active")
        && document.body.dataset.activeView === "coachProfileView" && view.contains(panel) && view.contains(form)
        && state.dataMode === "live" && window.TennisNoteDataClient === owner.client
        && state.liveProfileId === owner.profile && live?.coachRoleUserId === owner.profile
        && live?.branchId === owner.branch && live?.coachRoleId === owner.role
        && live?.authUserId === owner.actor && sessionKey() === owner.session) return true;
    dispose();
    return false;
  }

  coachInbox09 = { panel, current, dispose };
  const options = { signal: listeners.signal };
  window.addEventListener("pagehide", dispose, options);
  window.addEventListener("tennisnote:inbox09-invalid", current, options);
  window.addEventListener("storage", event => {
    if (event.key == null || event.key === client.authStorageKey || event.key === client.authPersistenceKey) dispose();
    else current();
  }, options);
  window.addEventListener("focus", current, options);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    dispose();
    document.addEventListener("visibilitychange", () => {
      if (coachInboxVisible09(screen, view) && !coachInbox09 && form.isConnected) mountCoachOffers09();
    }, { once: true });
  }, options);
  observer.observe(form.parentElement, { childList: true });

  function button(label, version = null) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "small-button";
    el.style.minHeight = "44px";
    el.textContent = label;
    el.onclick = event => {
      if (!event.isTrusted || busy || !panel.contains(el) || !current()) return;
      if (version && !window.confirm(el.previousElementSibling.textContent + "\n이 인계 요청을 수락하시겠습니까?")) return;
      if (!panel.contains(el) || !current()) return;
      void refresh(version);
    };
    panel.append(el);
  }

  async function refresh(version) {
    if (busy || !current()) return;
    busy = true;
    panel.textContent = "인계 요청 확인 중";
    // Same-window sign-out does not fire storage events. Watch only while results are visible or pending.
    timer ??= window.setInterval(current, 500);
    try {
      const rows = await owner.client.rpc("tn_receive09", {
        offer_version: version, offer_branch: owner.branch
      }, {
        requireCurrentSession: true, retryAuth: false,
        inboxCurrent42: current
      });
      if (!current()) return;
      if (!Array.isArray(rows)) throw Error();
      panel.replaceChildren();
      if (!rows.length) panel.textContent = "현재 수락할 요청이 없습니다.";
      for (const row of rows) {
        if (!/^[a-f0-9]{64}$/.test(row.version) || !Number.isSafeInteger(row.tickets)
          || !Number.isSafeInteger(row.units) || typeof row.accepted !== "boolean") throw Error();
        const label = document.createElement("p");
        label.textContent = row.day + " · 회원권 " + row.tickets + "개 · 잔여 " + row.units + "회";
        panel.append(label);
        if (row.accepted) label.append(" · 수락 완료, 관리자 확정 대기");
        else button("인수 수락", row.version);
      }
    } catch {
      if (!current()) return;
      panel.textContent = "인계 상태를 확인해 주세요.";
    } finally {
      busy = false;
    }
    if (current()) button("인계 요청 다시 확인");
  }
  button("인계 요청 확인");
}
