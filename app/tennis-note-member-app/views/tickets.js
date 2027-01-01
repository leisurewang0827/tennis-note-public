// A linked archive and a ticket that can book at this branch are different.
function recordsConnectLabel819() {
  return state.member?.role === "member" ? "기존 회원권 연결" : "기존 회원권 연결 안내";
}

function recordsConnectAction819(notice) {
  return notice?.connect ? `<button type="button" class="small-button" style="min-height:44px" data-records-connect>${recordsConnectLabel819()}</button>` : "";
}

function branchTicketEmpty769() {
  if (state.dataMode==="live") {
    const sync=state.ticketSyncStatus;
    const completed=recordsReadNoticeM03();
    if (completed) return completed;
    if (sync?.tone==="alert" || /^(서버 회원권 확인 실패|실사용 데이터 연결 설정이 필요합니다)/.test(sync?.text || ""))
      return {title:"회원권 조회 실패",reason:[recordsPreviousCount(),"회원권을 다시 확인해 주세요."].filter(Boolean).join(" · "),check:true};
    if (/회원권 확인 중|결제 상태 서버 확인 중|^로그인 후/.test(sync?.text || ""))
      return {title:"회원권을 확인하고 있습니다",reason:"확인이 끝나면 이용 가능한 수업이 표시됩니다.",check:true};
    if ((state.liveTickets || []).some(t => window.TennisNoteTicketState?.classify?.(t)?.state === "unknown"))
      return {title:"회원권 상태 확인 필요",reason:"이용 기간과 횟수를 다시 확인해 주세요.",check:true};
    const linked=typeof memberLinkedRecordStateM03==="function" ? memberLinkedRecordStateM03() : "unconfirmed";
    if(linked!=="empty"){
      const [title,reason]=({
        loading:["기존 회원권 확인 중","잠시만 기다려 주세요."],
        error: [typeof joinPaint769 !== "undefined" && joinPaint769?.failure === "stale-link"
          ? "회원권 연결 실패" : "기존 기록 조회 실패","기존 회원권을 다시 확인해 주세요."],
        pending:["회원권 연결 승인 대기 중","지점에서 승인하면 수업 기록을 확인할 수 있습니다."],
        linked:["기존 회원권 연결됨","연결된 기록에서 수업과 잔여 횟수를 확인해 주세요."],
        unconfirmed:["회원권 연결 확인 필요","기존 회원이라면 재구매 전에 회원권 연결을 확인해 주세요."]
      })[linked];
      return {title,reason,check:true,connect:linked==="unconfirmed"};
    }
  }
  const history=historicalLiveTickets();
  if (history.length && history.every(t=>window.TennisNoteTicketState?.classify?.(t)?.state==="expired"))
    return {title:"이 지점의 회원권이 만료됐습니다",reason:"이용 내역에서 이전 수업을 확인할 수 있습니다."};
  return {title:"이 지점에서 예약 가능한 회원권이 없습니다",reason:"기존 회원이라면 내 정보에서 회원권 연결을 확인해 주세요."};
}

function memberRefundEntryHtml() {
  const live=state.dataMode==="live"&&hasLiveMemberSession()
    &&Boolean(state.member?.profileId)&&state.member.profileId===state.liveProfileId;
  const tickets=live?(state.liveTickets||[]):[];
  const unique=[...new Map(tickets.filter(t=>t?.id).map(t=>[String(t.id),t])).values()];
  if (!live) return "";
  const buttons = unique.map(ticket => {
    const title = ticket.title || ticket.productName || "회원권";
    const period = [ticket.startsOn, ticket.expiresOn].filter(Boolean).join(" ~ ");
    return `<button class="small-button refund-ticket-pick" type="button" data-open-member-refund-request="${escapeHtml(String(ticket.id))}">
      <span><strong>${escapeHtml(title)}</strong>${period ? `<small>${escapeHtml(period)}</small>` : ""}</span>
      <b>신청·내역</b></button>`;
  });
  return `<section class="membership-empty-ticket membership-refund-entry" aria-label="환불 신청 및 내역">
    <strong>환불 신청·내역</strong>
    ${buttons.join("")}
    <button class="small-button refund-ticket-pick" data-open-member-refund-payments type="button">
      <span>회원권 발급 전 결제</span><b>신청·내역</b></button>
    <p class="membership-multiple-note">결제한 본인만 신청할 수 있어요. 금액은 지점에서 검토합니다.</p>
  </section>`;
}

// 이용권 화면을 그리는 함수들.
//
// 전역과 DOM 을 참조한다. app.js 보다 먼저 로드되지만 호출은 그 뒤에
// 일어나므로 이름은 호출 시점에 해석된다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function renderMemberTicketOverview(policy = loadAdminSchedulePolicy()) {
  const syncMessage = state.ticketSyncStatus?.text || "";
  const checking = state.dataMode === "live" && /회원권 확인 중|결제 상태 서버 확인 중|^로그인 후/.test(syncMessage);
  const checkFailed = state.dataMode === "live"
    && (state.ticketSyncStatus?.tone === "alert" || /^(서버 회원권 확인 실패|실사용 데이터 연결 설정이 필요합니다)/.test(syncMessage));
  if (checking || checkFailed) {
    const notice = branchTicketEmpty769();
    return `
      <section class="member-ticket-summary" aria-label="회원권 상태">
        <div class="member-ticket-summary-copy">
          <span>회원권 상태</span>
          <strong role="status">${escapeHtml(notice.title)}</strong>
          <small>${escapeHtml(notice.reason)}</small>
          ${checkFailed && !notice.policyReview ? '<button type="button" class="small-button" data-records-retry="true">다시 확인</button>' : ""}
        </div>
      </section>`;
  }
  const tickets = memberScheduleTicketOptions();
  if (!tickets.length) {
    if (historicalLiveTickets().length || branchTicketEmpty769().check) {
      return `
        <section class="member-ticket-summary" aria-label="회원권 상태">
          <div class="member-ticket-summary-copy">
            <strong>${escapeHtml(branchTicketEmpty769().title)}</strong>
            ${recordsConnectAction819(branchTicketEmpty769())}
          </div>
        </section>`;
    }
    return renderMemberAssignedCoachSummary(policy);
  }
  const selectedTicketId = ensureMemberScheduleTicketSelection();
  const ticket = tickets.find((item) => String(item.id) === selectedTicketId) || tickets[0];
  const ticketState = window.TennisNoteTicketState;
  const today = ticketState?.localDateKey?.();
  const display = (option) => {
    const classification = ticketState?.classify?.(option, today);
    const heading = ({
      current: "현재 회원권",
      upcoming: "예정 회원권",
      pending_payment: "다음 회원권",
      paused: "휴회 중 회원권",
    })[classification?.state] || "회원권";
    const availability = memberScheduleTicketAvailability(option);
    return { heading, availability };
  };
  const { heading, availability } = display(ticket);
  const title = ticket.title || ticket.productName || "회원권";
  return `
    <section class="member-ticket-summary" aria-label="${escapeHtml(heading)}">
      <div class="member-ticket-summary-copy">
        <span>${escapeHtml(heading)}</span>
        <strong>${escapeHtml(`${title} · ${availability}`)}</strong>
        <small>${escapeHtml(memberScheduleTicketCoachName(ticket, policy))} 코치</small>
      </div>
      ${tickets.length > 1 ? `
        <label class="member-ticket-summary-switch">
          <span>회원권 변경</span>
          <select id="memberScheduleTicketSelect" aria-label="확인할 회원권 변경">
            ${tickets.map((option) => {
              const details = display(option);
              const label = option.title || option.productName || "회원권";
              return `<option value="${escapeHtml(option.id)}" ${String(option.id) === String(ticket.id) ? "selected" : ""}>${escapeHtml(`${label} · ${details.availability}`)}</option>`;
            }).join("")}
          </select>
        </label>` : ""}
    </section>`;
}

function renderMemberCouponQuickStart() {
  const tickets = memberBookableCouponTickets();
  if (!tickets.length) return "";
  const selectedSource = tickets.find((ticket) => ticket.id === state.selectedMemberChangeSourceId);
  if (selectedSource) return "";
  return `
    <section class="member-coupon-quick-start" aria-label="쿠폰 수업 예약">
      <div>
        <span>쿠폰 예약</span>
        <strong>날짜를 고르고 가능한 시간을 누르세요</strong>
        <small>마지막 확인 후 바로 예약됩니다.</small>
      </div>
      <div role="group" aria-label="사용할 쿠폰 선택">
        ${tickets.map((ticket) => `
          <button class="member-coupon-ticket-button ${ticket.id === selectedSource?.id ? "is-active" : ""}" type="button" data-start-coupon-ticket="${escapeHtml(ticket.ticketId)}">
            <span>${escapeHtml(ticket.ticketTitle)}</span>
            <small>${escapeHtml(memberCoachShortName(ticket.coach))} · 잔여 ${Math.max(0, Number(ticket.remaining) || 0)}회</small>
          </button>`).join("")}
      </div>
    </section>`;
}

function renderMemberOneDayReservationPanel() {
  const target = $("#memberOneDayReservationPanel");
  if (!target) return;
  const bookings = memberUpcomingOneDayBookings(state.liveLessons).slice(0, 3);
  target.hidden = bookings.length === 0;
  target.innerHTML = bookings.map((lesson) => `
    <article class="membership-ticket-unit">
      <div class="membership-primary-card">
        <div class="membership-primary-head"><span>원데이 예약</span><small>예약 완료</small></div>
        <strong>${escapeHtml(lessonDetailDateTimeLabel(lesson))}</strong>
        <small class="membership-period">${escapeHtml(memberCoachShortName(lesson.coach))} 코치 · ${Math.max(1, Number(lesson.durationMinutes) || 20)}분 · 회원권 차감 없음</small>
        <button class="small-button" type="button" data-home-action="makeup">시간표에서 확인</button>
      </div>
    </article>`).join("");
}

function renderTickets() {
  renderMemberOneDayReservationPanel();
  const currentTickets = currentLiveTickets();
  const nextTickets = upcomingLiveTickets();
  const liveTicket = currentTickets[0] || nextTickets[0] || null;
  const summary = liveTicketAggregate(currentTickets.length ? currentTickets : liveTicket ? [liveTicket] : []);
  const { total, remaining, used } = summary;
  const ticketTitle = currentTickets.length > 1 ? `현재 회원권 ${currentTickets.length}개` : liveTicket?.title || "현재 이용권 없음";
  const ticketStatus = currentTickets.length > 1
    ? `사용 중 ${currentTickets.length}개 · 회원권별 개별 차감`
    : liveTicket?.statusLabel || state.ticketSyncStatus?.text || "로그인 후 회원권 확인";
  const earliestExpiry = currentTickets.map((ticket) => ticket.expiresOn).filter(Boolean).sort()[0] || "";
  const ticketPeriod = currentTickets.length > 1
    ? earliestExpiry ? `가장 빠른 만료 ${earliestExpiry}` : "회원권별 이용 기간 확인"
    : liveTicket?.expiresOn
      ? `${liveTicket.startsOn || "시작일 확인"} ~ ${liveTicket.expiresOn}`
      : "이용 기간 확인 필요";
  const lowTicket = currentTickets.some((ticket) => Number(ticket.remaining) <= 2);
  const needsTicket = !liveTicket;
  const upcoming = upcomingMemberLessons(2);
  const connectedSchedule = upcoming.length
    ? upcoming.map((lesson) => scheduleSummaryText(lesson, "")).filter(Boolean).join(" · ")
    : "연결된 고정시간 없음";
  const emptySummary = needsTicket ? branchTicketEmpty769() : null;
  if ($("#remainingCount")) $("#remainingCount").textContent = needsTicket ? (emptySummary.check ? "확인 필요" : "없음") : `${remaining}회`;
  if ($("#ticketStatus")) $("#ticketStatus").textContent = needsTicket ? emptySummary.title : `${total || "-"}회권`;
  if ($("#nextLessonDate")) $("#nextLessonDate").textContent = scheduleSummaryText(upcoming[0], "예정 없음");
  if ($("#followingLessonDate")) {
    const nextCoach = upcoming[0]?.coach || "";
    const following = scheduleSummaryText(upcoming[1], "");
    $("#followingLessonDate").textContent = [nextCoach, following ? `다음 ${following}` : ""].filter(Boolean).join(" · ");
  }
  if ($("#ticketOverview")) {
    $("#ticketOverview").innerHTML = needsTicket
      ? `<article class="ticket-card"><strong>${escapeHtml(emptySummary.title)}</strong><small>${escapeHtml(emptySummary.reason)}</small></article>` : `
      <article class="ticket-card primary">
        <span>${escapeHtml(ticketTitle)}</span>
        <strong>${remaining}회 남음</strong>
        <small>총 ${total || 0} / 소진 ${used} / 잔여 ${remaining}</small>
      </article>
      <article class="ticket-card">
        <span>회원권 상태</span>
        <strong>${escapeHtml(ticketStatus)}</strong>
        <small>${escapeHtml(ticketPeriod)}</small>
      </article>
      <article class="ticket-card ${lowTicket ? "alert" : ""}">
        <span>재등록</span>
        <strong>${lowTicket ? "잔여 2회 이하" : "이용 중"}</strong>
      </article>`;
  }
  if ($("#renewalPolicyPanel")) {
    $("#renewalPolicyPanel").innerHTML = needsTicket ? "" : `
      <article class="renewal-card ${lowTicket ? "alert" : ""}">
        <div>
          <span>재등록 기준</span>
          <strong>${lowTicket ? "지금 결제 안내 필요" : "잔여 2회부터 자동 알림"}</strong>
          <p>앱에서는 회원별 만료일 기준으로 결제합니다. 결제 전까지 기존 고정시간은 보호하고, 만료 후 미결제 상태가 되면 다음 주차부터 신청 가능 시간으로 열립니다.</p>
        </div>
        <button class="small-button" type="button" data-home-action="shop">연장 회원권 보기</button>
      </article>
      <article class="renewal-card">
        <div>
          <span>회원권 동기화</span>
          <strong>${escapeHtml(connectedSchedule)}</strong>
          <p>${escapeHtml(state.ticketSyncStatus?.text || "로그인 후 서버 회원권을 확인합니다.")}</p>
        </div>
      </article>`;
  }
  if (!$("#ticketHistory")) return;
  const ticketItems = state.lessonLogs;
  const ticketPage = normalizePage("ticket", ticketItems.length);
  const visibleTicketItems = paginateItems(ticketItems, ticketPage);
  $("#ticketHistory").innerHTML = visibleTicketItems
    .map((log) => {
      const confirmed = log.status === "confirmed";
      const step = curriculumById(log.nextCurriculumId || log.curriculum?.id, log.curriculum);
      return `
        <article class="lesson-status-card ${confirmed ? "done" : "wait"}">
          <div>
            <strong>${escapeHtml(log.lessonLabel || "수업")}</strong>
            <span>${escapeHtml(log.content || "")}</span>
            <small>${escapeHtml(log.journalDate || "")} · ${confirmed ? "피드백 등록됨" : "피드백 등록중"}</small>
            <small>${escapeHtml(recordsUsageLabel(log))}</small>
          </div>
          <div class="lesson-status-actions">
            ${log.id ? `<button class="small-button" type="button" data-records-inquiry="${escapeHtml(log.id)}">이용 횟수 문의</button>` : ""}
            ${
              confirmed
                ? `<button class="small-button" type="button" data-open-journal-detail="${escapeHtml(log.id)}">코치 코멘트 확인</button>`
                : `<button class="small-button" type="button" disabled>피드백 등록중</button>`
            }
          </div>
        </article>`;
    })
    .join("") || memberEmptyState({
      title: "수업 이용내역이 없습니다",
      reason: "이용한 수업이 없습니다.",
      action: { label: "시간표 보기", homeAction: "makeup", primary: false },
      compact: true,
    });
  renderListPager("ticketHistoryPager", "ticket", ticketPage, ticketItems.length);
}

function recordsUsageLabel(log) {
  const confirmed = memberTicketSessionSnapshot(log);
  if (confirmed?.confirmed && confirmed.snapshot) {
    return `사용 ${confirmed.snapshot.participantDeductedSessions}회 · 수업 후 잔여 ${confirmed.snapshot.remainingAfter}회`;
  }
  const count = log.deductedSessions;
  const usage = count != null && count !== "" && Number.isFinite(Number(count))
    ? `사용 ${Number(count)}회` : log.ticketDeducted ? "차감됨" : "사용 횟수 확인 필요";
  const round = log.sessionRoundLabel || confirmed?.label;
  return [usage, round].filter(Boolean).join(" · ");
}

function recordsTicketTerms(ticket) {
  const rules = [
    ticket.total > 0 && `총 ${ticket.total}회`,
    ticket.startsOn && `시작 ${ticket.startsOn}`, ticket.expiresOn && `만료 ${ticket.expiresOn}`,
    ticket.frequencyPerWeek > 0 && `주 ${ticket.frequencyPerWeek}회`,
    ticket.maxSessionsPerDay > 0 && `하루 최대 ${ticket.maxSessionsPerDay}회`,
    ticket.maxSessionsPerWeek > 0 && `주 최대 ${ticket.maxSessionsPerWeek}회`,
    ticket.maxBookingDaysPerWeek > 0 && `주 최대 ${ticket.maxBookingDaysPerWeek}일 예약`
  ].filter(Boolean);
  return rules.length ? `<details class="records-terms"><summary>상세 조건</summary>
    <p>${escapeHtml(rules.join(" · "))}</p></details>` : "";
}


function renderCurrentTicketPanel() {
  const target = $("#currentTicketPanel");
  if (!target) return;
  const currentTickets = currentLiveTickets();
  const upcomingTickets = upcomingLiveTickets();
  const refundHeldTickets = refundHeldLiveTickets();
  const demoTicket = state.dataMode !== "live" && !currentTickets.length && !upcomingTickets.length && !refundHeldTickets.length ? currentHoldingTicket() : null;
  const visibleTickets = [...currentTickets, ...refundHeldTickets, ...upcomingTickets];
  if (demoTicket) visibleTickets.push(demoTicket);
  const currentTicketIds = new Set(currentTickets.map((ticket) => String(ticket.id || "")));
  const primaryTicket = visibleTickets[0] || null;
  const lifecycle = memberPurchaseLifecycle();
  const previousTicket = lifecycle === "returning" ? latestPreviousMembershipTicket() : null;
  const otherTickets = visibleTickets.slice(1);
  const emptyState = !primaryTicket ? branchTicketEmpty769() : null;
  const blocked = state.dataMode === "live" && (state.ticketSyncStatus?.tone === "alert"
    || /회원권 확인 중/.test(state.ticketSyncStatus?.text || "") || Boolean(emptyState?.check));
  const heading = $("#shopView .section-title h2");
  if (heading) heading.textContent = "내 회원권";
  const browser = $("#membershipProductBrowser");
  const summary = $("#currentMembershipDetails > summary span");
  if (summary) summary.textContent = blocked ? "회원권 확인" : "현재 회원권·연장";
  // Historical links do not issue live rights. Keep deliberate shopping available
  // after a confirmed read, including a staff profile outside the member link flow.
  const linked = state.dataMode === "live" ? memberLinkedRecordStateM03() : "";
  const policyReview = state.dataMode === "live" && recordsReadNoticeM03()?.policyReview;
  const explicitOnly = blocked && state.ticketSyncStatus?.tone !== "alert"
    && !/확인 중|^로그인 후/.test(state.ticketSyncStatus?.text || "") && !primaryTicket
    && ((linked === "linked" && !joinPaint769?.partial) || (linked === "unconfirmed" && ["coach","admin"].includes(state.member?.role)))
    && !(state.liveTickets || []).length;
  if (browser) {
    browser.toggleAttribute("data-records-review", blocked && !explicitOnly);
    const buy = browser.querySelector('[data-open-purchase-flow="new_purchase"]');
    if (buy) {
      buy.classList.toggle("primary-button", !explicitOnly);
      buy.classList.toggle("small-button", explicitOnly);
    }
  }
  const details = $("#currentMembershipDetails");
  if (blocked && details) details.open = true;
  const filter = $("#membershipProductFilterDetails");
  if (filter) filter.hidden = !$("#membershipProductFilters")?.querySelector("button[data-membership-filter]");
  const primaryCard = primaryTicket
    ? membershipTicketCard(primaryTicket, { currentTicketIds, primary: true })
    : previousTicket && !emptyState.check
      ? `<article class="membership-empty-ticket membership-previous-ticket">
          <span>이전 회원권</span>
          <strong>${escapeHtml(previousTicket.title || "회원권")}</strong>
          <small>마지막 이용 ${escapeHtml(previousTicket.expiresOn || "기간 확인")}</small>
          <p>다시 시작하시겠어요? 이전 수업 조건을 불러왔습니다.</p>
        </article>`
      : `<article class="membership-empty-ticket"><strong>${escapeHtml(emptyState.title)}</strong><span>${escapeHtml(emptyState.reason)}</span>${recordsConnectAction819(emptyState)}</article>`;
  const otherTicketList = otherTickets.length
    ? `<details class="membership-other-tickets" ${currentTickets.length > 1 ? "open" : ""}>
        <summary>${currentTickets.length > 1 ? "함께 사용 중인" : "다른"} 회원권 ${otherTickets.length}개</summary>
        <div>${otherTickets.map((ticket) => membershipTicketCard(ticket, { currentTicketIds, compact: true }) + recordsTicketTerms(ticket)).join("")}</div>
      </details>`
    : "";
  const primaryAction = primaryTicket
    ? primaryTicket.refundHoldId
      ? '<button class="primary-button" type="button" disabled>환불 송금 대기</button>'
      : blocked ? "" : `<button class="primary-button" type="button" data-renew-ticket="${escapeHtml(primaryTicket.id || "")}">연장</button>`
    : emptyState.check ? "" : previousTicket
      ? `<button class="primary-button" type="button" data-reregister-ticket="${escapeHtml(previousTicket.id || "")}">재등록</button>`
      : '<button class="primary-button" type="button" data-open-purchase-flow="new_purchase">등록</button>';
  const secondaryAction = blocked ? "" : primaryTicket
    ? primaryTicket.refundHoldId
      ? ""
      : '<button class="small-button membership-secondary-action" type="button" data-open-purchase-flow="add_coach">다른 코치·이용권 추가</button>'
    : previousTicket && !emptyState.check
      ? '<button class="small-button membership-secondary-action" type="button" data-open-purchase-flow="new_purchase">다른 상품으로 등록</button>'
      : "";
  target.innerHTML = `
    ${primaryCard}
    ${primaryTicket ? recordsTicketTerms(primaryTicket) : ""}
    ${policyReview ? '<p class="membership-multiple-note">주당 수업 횟수는 지점에 문의해 주세요.</p>'
      : state.ticketSyncStatus?.tone === "alert" ? '<button type="button" class="small-button" data-records-retry="true">다시 확인</button>' : ""}
    <div class="membership-action-row ${primaryTicket ? "has-ticket" : "is-empty"}">
      ${primaryAction}
      ${secondaryAction}
      <details class="membership-more-actions">
        <summary>더보기</summary>
        <div>
          <button class="small-button" type="button" data-open-discount-coupon-wallet>쿠폰함</button>
          <button class="small-button" type="button" data-open-membership-history>이용 내역</button>
        </div>
      </details>
    </div>
    ${memberRefundEntryHtml()}
    ${otherTicketList}
    ${currentTickets.length > 1 ? `<p class="membership-multiple-note">현재 회원권 ${currentTickets.length}개가 모두 적용되어 있습니다. 수업에 연결된 회원권에서만 횟수가 차감됩니다.</p>` : ""}`;
}

function renderGroupAccountPanel() {
  const target = $("#groupAccountPanel");
  const account = state.groupAccount;
  if (!target) return;
  if (!account?.members?.length) {
    target.innerHTML = "";
    return;
  }
  const linkedMembers = account.members.filter((member) => member.appStatus === "linked");
  target.innerHTML = `
    <section class="member-group-account-card" aria-label="2대1 공동관리 상태">
      <div class="member-group-account-heading">
        <div>
          <span>2대1 공동관리</span>
          <strong>${escapeHtml(account.name)}</strong>
          <small>${escapeHtml(account.coach)} · ${escapeHtml(account.schedule)}</small>
        </div>
        <b>${account.scheduleSyncRequired ? "시간표 자동 연동" : "연동 확인 필요"}</b>
      </div>
      <div class="member-group-people">
        ${account.members.map((member) => `
          <div>
            <strong>${escapeHtml(member.name)}</strong>
            <span>${member.appStatus === "linked" ? "앱 연결" : "앱 없이 함께 사용"}</span>
            <small>${member.canManageSchedule ? "결제·일정관리 가능" : "연결 회원이 대신 관리"}</small>
          </div>
        `).join("")}
      </div>
      <div class="member-group-payment-status">
        <span>현재 결제 방식</span>
        <strong>${memberGroupPaymentModeLabel(account.paymentMode)}</strong>
        <small>${account.paymentMode === "separate" ? "각자 1인분 결제 후 공동 회원권·시간표를 확정합니다." : `한 분이 전액을 내면 두 분이 공동 회원권 한 장을 사용합니다.`}</small>
      </div>
      <div class="member-group-actions">

        <button class="small-button" type="button" disabled data-member-group-mode="alternate">교대 결제 보류</button>
        <button class="small-button" type="button" data-member-group-mode="separate" ${linkedMembers.length < 2 ? "disabled" : ""}>각자 결제</button>
        <button class="ghost-button" type="button" data-member-group-link>${linkedMembers.length < 2 ? "파트너 앱 연결" : "파트너 연결됨"}</button>
      </div>
    </section>`;
}

function renderDiscountCouponWallet() {
  const coupons = state.discountCoupons || [];
  const available = availableDiscountCoupons();
  if ($("#profileCouponWalletCount")) $("#profileCouponWalletCount").textContent = `${available.length}장`;
  if ($("#profileCouponWalletSummary")) {
    $("#profileCouponWalletSummary").textContent = available.length ? `사용 가능 ${available.length}장` : "사용 가능한 할인권 없음";
  }
  const target = $("#discountCouponWalletList");
  if (!target) return;
  const historyOpen = target.querySelector(".discount-coupon-history")?.open;
  const pending = coupons.filter((coupon) => coupon.status === "reserved");
  const history = coupons.filter((coupon) => coupon.status !== "reserved" && discountCouponStatus(coupon).label !== "사용 가능");
  const currentCards = available.map((coupon) => `<article class="discount-coupon-wallet-card done">
    <div><strong>${escapeHtml(coupon.name || "할인권")}</strong><b>${escapeHtml(discountCouponValueLabel(coupon))}</b></div>
    <small>${escapeHtml(coupon.targetLabel || "회원권")}${coupon.expiresAt ? ` · ${escapeHtml(formatDateTimeLabel(coupon.expiresAt))}까지` : ""}</small>
  </article>`).join("");
  const past = history.map((coupon) => {
    const status = discountCouponStatus(coupon);
    const date = status.label === "사용 완료" ? coupon.usedAt : status.label === "기간 만료" ? coupon.expiresAt : null;
    return `<div class="discount-coupon-history-row"><strong>${escapeHtml(coupon.name || "할인권")}</strong><small>${escapeHtml(status.label)}${date ? ` · ${escapeHtml(formatDateTimeLabel(date))}` : ""}</small></div>`;
  }).join("");
  const pendingCards = pending.map((coupon) => `<article class="discount-coupon-wallet-card wait">
    <div><strong>${escapeHtml(coupon.name || "할인권")}</strong><span>결제 진행 중</span></div>
  </article>`).join("");
  target.innerHTML = (currentCards || '<p class="discount-coupon-wallet-empty" role="status">사용 가능한 할인권이 없어요.</p>')
    + pendingCards + (past ? `<details class="discount-coupon-history"${historyOpen ? " open" : ""}><summary>사용 이력 ${history.length}건</summary>${past}</details>` : "");
}
