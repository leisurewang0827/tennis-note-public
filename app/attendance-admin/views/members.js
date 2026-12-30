// 회원 화면을 그리는 함수들.
//
// app.js 에서 본문 그대로 옮겨왔다. 전역 함수 선언이라 호출부는 예전과 같고
// renderAll() 도 그대로 이 함수들을 부른다.
// DOM 을 만지므로 domain/ 과 달리 단위 테스트 대상은 아니다.

function renderMemberAuthLinkCard(member) {
  const role = defaultAuthRoleForMember(member);
  const connection = memberAuthConnection(member);
  return `
    <section class="member-auth-link-card">
      <div>
        <strong>${escapeHtml(connection.summary)}</strong>
        <span>${escapeHtml(connection.detail)}</span>
      </div>
      ${renderAuthProviderManagement(member)}
      <details class="auth-link-technical-tools">
        <summary>수동 연결 도구</summary>
        <div class="auth-link-technical-grid">
          <label>
            <small>Auth 사용자 UUID</small>
            <input type="text" data-auth-link-auth="${member.id}" placeholder="Authentication > Users에서 복사" spellcheck="false" />
          </label>
          <label>
            <small>회원 DB UUID</small>
            <input type="text" data-auth-link-profile="${member.id}" placeholder="후보 조회 SQL 결과의 id" spellcheck="false" />
          </label>
          <label>
            <small>권한</small>
            <select data-auth-link-role="${member.id}">
              <option value="member" ${role === "member" ? "selected" : ""}>회원</option>
              <option value="coach" ${role === "coach" ? "selected" : ""}>코치</option>
              <option value="admin" ${role === "admin" ? "selected" : ""}>관리자</option>
            </select>
          </label>
          <label>
            <small>연결할 로그인 수단</small>
            <select data-auth-link-provider="${member.id}">
              <option value="">선택하세요</option>
              ${authProviderChoices.map((item) => `<option value="${item.value}">${item.label}</option>`).join("")}
            </select>
          </label>
        </div>
        <div class="auth-link-actions">
          <button class="ghost-button" type="button" data-copy-auth-link="candidate" data-auth-member-id="${member.id}">후보 조회 SQL 복사</button>
          <button class="small-button" type="button" data-copy-auth-link="link" data-auth-member-id="${member.id}">연결 SQL 복사</button>
        </div>
      </details>
  </section>`;
}

function renderMemberApprovalCard(member) {
  const stage = memberRegistrationStage(member);
  if (!stage || stage.code === "completed") return "";
  return `
    <section class="member-approval-card registration-stage-card is-${stage.code}">
      <div>
        <small>회원 등록</small>
        <strong>${escapeHtml(stage.label)}</strong>
        <span>${escapeHtml(stage.detail)}</span>
      </div>
      <div class="auth-link-actions">
        <button class="primary-button" type="button" data-open-member-management="${escapeHtml(stage.action)}">${escapeHtml(stage.actionLabel)}</button>
      </div>
    </section>`;
}

function renderMemberGroupAccountSettings(member, ticket, allMembers = members) {
  if (!ticketIsSharedGroup(ticket)) return "";
  const account = groupAccountForMemberTicket(member, ticket);
  if (!account) return "";
  const linkedMembers = (account.members || []).filter((item) => item.appStatus === "linked");
  return `
    <details class="member-admin-more member-group-account-details">
      <summary>2대1 결제·앱 관리 · ${escapeHtml(groupPaymentModeLabel(account.paymentMode))}</summary>
      <article class="group-account-admin-card member-group-account-card" data-group-account="${escapeHtml(account.id)}">
        <div class="group-account-allMembers">
          ${(account.members || []).map((item) => `
            <div>
              <span>${escapeHtml(item.name)}</span>
              <strong>${item.appStatus === "linked" ? "앱 연결" : "앱 미가입"}</strong>
              <small>${item.canManageSchedule ? "일정관리 가능" : "연결 회원이 대신 관리"}</small>
            </div>`).join("")}
        </div>
        <div class="group-payment-mode">
          <span>현재 결제 방식</span>
          <strong>${escapeHtml(groupPaymentModeLabel(account.paymentMode))}</strong>
          <small>${account.paymentMode === "separate" ? "각자 결제" : `다음 결제 담당 ${escapeHtml(account.nextPayer || "미지정")}`}</small>
        </div>
        <div class="group-account-actions">
          <button class="small-button ${account.paymentMode === "representative" ? "is-active" : ""}" type="button" data-group-payment-mode="representative" data-group-account-id="${escapeHtml(account.id)}">함께 결제</button>
          <button class="small-button ${account.paymentMode === "alternate" ? "is-active" : ""}" type="button" data-group-payment-mode="alternate" data-group-account-id="${escapeHtml(account.id)}" ${linkedMembers.length < 2 ? "disabled" : ""}>번갈아 결제</button>
          <button class="small-button ${account.paymentMode === "separate" ? "is-active" : ""}" type="button" data-group-payment-mode="separate" data-group-account-id="${escapeHtml(account.id)}" ${linkedMembers.length < 2 ? "disabled" : ""}>각자 결제</button>
          <button class="ghost-button" type="button" data-switch-group-payer="${escapeHtml(account.id)}" ${linkedMembers.length < 2 || account.paymentMode === "separate" ? "disabled" : ""}>다음 결제자 변경</button>
        </div>
      </article>
    </details>`;
}

function renderMemberStatusCounts() {
  const serverDirectoryExpected = operationsRole() === "admin"
    && Boolean(window.TennisNoteDataClient?.rpc);
  const serverDirectoryCurrent = adminMemberDirectoryState.loaded
    && adminMemberDirectoryState.signature === adminMemberDirectorySignature();
  const confirmedServerCounts = adminMemberDirectoryState.counts
    && typeof adminMemberDirectoryState.counts === "object"
    ? adminMemberDirectoryState.counts
    : null;
  const reusableServerCounts = adminMemberDirectoryState.loading
    ? confirmedServerCounts
    : null;
  const counts = serverDirectoryCurrent && confirmedServerCounts
    ? confirmedServerCounts
    : reusableServerCounts || (!serverDirectoryExpected ? memberStatusCounts() : null);
  const waitingForServer = serverDirectoryExpected
    && !serverDirectoryCurrent
    && !adminMemberDirectoryState.error;
  $$('[data-member-filter-count]').forEach((badge) => {
    const filter = badge.dataset.memberFilterCount;
    const deletionCount = (state.accountDeletionRequests || [])
      .filter((request) => ["pending", "reviewing", "processing", "failed"].includes(request.status)).length;
    const deletionWaiting = accountDeletionRequestState.loading || !accountDeletionRequestState.loaded;
    const identityReviewWaiting = filter === "app_link" && adminMemberIdentityReviewState.loading;
    badge.textContent = filter === "deletion"
      ? accountDeletionRequestState.error && !accountDeletionRequestState.loaded
        ? "확인 필요"
        : deletionWaiting
          ? "…"
          : `${deletionCount}건`
      : counts && Object.prototype.hasOwnProperty.call(counts, filter)
        ? `${Math.max(0, Number(counts[filter]) || 0)}명`
        : (waitingForServer || identityReviewWaiting) ? "…" : "확인 필요";
    badge.setAttribute("aria-busy", String(filter === "deletion" ? deletionWaiting : waitingForServer || identityReviewWaiting));
    badge.title = filter === "expired" && !waitingForServer
      ? "과거 DB에서 이관한 만료 회원을 포함합니다."
      : "";
  });
}

function renderMemberFilterSections() {
  const more = $(".member-more-filters");
  if (more) {
    const selected = [...more.querySelectorAll("[data-member-filter]")].find((item) => item.dataset.memberFilter === state.memberFilter && !item.hidden);
    more.querySelector("summary").textContent = selected?.querySelector("span")?.textContent
      || (operationsRole() === "admin" ? "기타 상태 · 만료/삭제" : "기타 상태 · 만료");
  }
  const filter = state.memberFilter || "active";
  const role = operationsRole();
  const journalMode = ["journal", "app_link"].includes(filter);
  const membersView = $("#membersView");
  if (membersView) membersView.dataset.memberFilterView = filter;
  $$('[data-member-list-filter]').forEach((field) => {
    field.hidden = journalMode && field.dataset.memberListFilter !== "search";
  });
  const memberSearch = $("#memberListSearch");
  if (memberSearch) {
    memberSearch.placeholder = journalMode
      ? "이름 또는 휴대전화 뒤 4자리"
      : "이름 또는 시간 검색";
  }
  $$(".segment[data-member-filter]").forEach((button) => {
    const isActive = button.dataset.memberFilter === filter;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  $$('[data-member-scope]').forEach((section) => {
    const scopes = String(section.dataset.memberScope || "").split(/\s+/).filter(Boolean);
    const roleAllowed = !section.hasAttribute("data-member-admin-only") || role === "admin";
    section.hidden = !roleAllowed || !scopes.includes(filter);
  });
}

const groupConversionId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function memberGroupConversionEligible(member, ticket) {
  const branch = activeOperationBranchId();
  const owners = ticket?.participantUserIds;
  return Boolean(!adminLocalPreviewMode && operationsRole() === "admin" && operationsAccessReady()
    && groupConversionId.test(branch) && member?.serverStatus === "active" && groupConversionId.test(member.serverUserId)
    && ticket?.status === "expired" && groupConversionId.test(ticket.serverTicketId)
    && ticket.branchId === branch && ticketIsSharedGroup(ticket)
    && Array.isArray(owners) && owners.length === 2 && owners.every(id => groupConversionId.test(id))
    && new Set(owners).size === 2 && owners.includes(member.serverUserId));
}

function renderProfileGroupConversion(member) {
  const rows = memberManagementTickets(member).filter(ticket => memberGroupConversionEligible(member,ticket)).map(ticket => `
    <li hidden data-group-personal-candidate="${escapeHtml(ticket.serverTicketId)}"><strong>${escapeHtml(getTicketDisplayProduct(ticket) || "그룹 회원권")}</strong>
      <span>${escapeHtml(memberDetailDateLabel(ticket.expires))} 종료</span>
    </li>`);
  return rows.length ? `<section hidden aria-label="종료 그룹권" class="group-personal-profile"
    data-group-personal-profile="${escapeHtml(String(member.id))}"><ul>${rows.join("")}</ul></section>` : "";
}

function hasSingleForPair(member) {
  return memberManagementTickets(member).some(t => Number(t.groupSize) === 1 &&
    ["current", "paused", "upcoming", "active"].includes(window.TennisNoteTicketState?.derive(t) || t.status));
}

function renderMemberManagementControls(member) {
  if (!member?.serverUserId || !operationsAccessReady()) return "";
  const status = memberListStatus(member);
  const managedTickets = memberManagementTickets(member);
  const unlinkedPayment = memberUnlinkedVerifiedPayment(member);
  const hasClosableTickets = managedTickets.some((ticket) => (
    ["active", "paused", "pending_payment"].includes(ticket.status)
  ));
  const hasCurrentOrUpcomingTicket = managedTickets.some((ticket) => (
    ["current", "paused", "upcoming", "pending_payment"].includes(window.TennisNoteTicketState?.derive(ticket) || ticket.status)
  ));
  const canAddPair = !unlinkedPayment && hasSingleForPair(member) && memberManagementProducts().some(p => Number(p.group_size) === 2);
  const assignTicketLabel = unlinkedPayment
    ? "결제 연결·회원권 발급"
    : canAddPair ? "회원권 추가 · 2대1 가능" : hasCurrentOrUpcomingTicket ? "다른 회원권 추가" : "새 회원권 등록";

  const ticketRow = (ticket) => {
    const actions = [];
    const editable = !["refunded", "voided"].includes(ticket.status);
    if (status !== "inactive" && ["active", "paused"].includes(ticket.status) && operationsRole() === "admin") {
      actions.push({ action: "extend", label: "기간 연장", tone: "primary-button" });
    }
    if (status !== "inactive" && editable && memberManagementActionAllowed("correct", ticket)) {
      actions.push({ action: "correct", label: "수정", tone: "ghost-button" });
    }
    if (status !== "inactive" && ["active", "paused", "pending_payment"].includes(ticket.status)
      && memberManagementActionAllowed("expire", ticket)) {
      actions.push({ action: "expire", label: "만료", tone: "ghost-button" });
    }
    if (status !== "inactive" && ["active", "paused", "expired"].includes(ticket.status)
      && memberManagementActionAllowed("reenroll", ticket)) {
      actions.push({ action: "reenroll", label: "횟수 추가", tone: "primary-button" });
    }
    if (operationsRole() === "admin" && ticket.status !== "voided") {
      actions.push({ action: "force_delete", label: "강제 삭제", tone: "danger-button" });
    }
    const derivedState = window.TennisNoteTicketState?.derive(ticket) || ticket.status || "unknown";
    return `
      <div class="member-ticket-management-row" data-managed-ticket="${escapeHtml(ticket.serverTicketId)}">
        <div class="member-ticket-management-main">
          <span class="member-ticket-status status-${escapeHtml(derivedState)}">${escapeHtml(memberTicketStatusLabel(ticket))}</span>
          <strong>${escapeHtml(getTicketDisplayProduct(ticket) || ticket.product || "회원권")}</strong>
          <small>${escapeHtml(ticketUsageLabel(ticket))} · ${escapeHtml(memberDetailDateLabel(ticket.purchased))}~${escapeHtml(memberDetailDateLabel(ticket.expires))}</small>
        </div>
        <div class="member-management-actions">
          ${actions.length
            ? actions.map((item) => `<button class="small-button ${item.tone}" type="button" data-open-member-management="${item.action}" data-member-management-member-id="${member.id}" data-member-management-ticket="${escapeHtml(ticket.serverTicketId)}" aria-label="${escapeHtml(member.name)} ${escapeHtml(getTicketDisplayProduct(ticket) || ticket.product || "회원권")} ${escapeHtml(item.label)}">${item.label}</button>`).join("")
            : '<span class="member-ticket-no-action">변경 불가</span>'}
        </div>
      </div>`;
  };
  const groups = window.TennisNoteTicketState?.split
    ? window.TennisNoteTicketState.split(managedTickets)
    : { current: managedTickets, upcoming: [], history: [] };
  const ticketRows = [
    ["현재 사용 중", groups.current],
    ["시작 예정", groups.upcoming],
    ["지난 회원권 이력", groups.history],
  ].filter(([, rows]) => rows.length).map(([label, rows]) => `
    <section class="member-ticket-management-group">
      <h4>${label} <small>${rows.length}개</small></h4>
      ${rows.map(ticketRow).join("")}
    </section>`).join("");

  if (!ticketRows && operationsRole() !== "admin") return "";
  return `
    <div class="member-management-controls">
      <div class="member-ticket-management-heading">
        <div>
          <strong>회원권 관리</strong>
        </div>
        <small>${operationsRole() === "coach" ? "허용된 본인 담당 회원권만 처리할 수 있습니다." : "회원권별 작업을 고른 뒤 관리 버튼을 누릅니다."}</small>
      </div>
      <div class="member-ticket-management-list">
        ${ticketRows || '<p class="member-more-empty">등록된 회원권이 없습니다.</p>'}
      </div>
      ${operationsRole() === "admin"
        ? `<div class="member-management-actions member-ticket-management-footer">
            <button class="primary-button member-ticket-assign-button" type="button" data-open-member-management="assign">${assignTicketLabel}</button>
            ${hasClosableTickets ? '<button class="danger-button" type="button" data-open-member-management="close">회원권·미래수업 종료</button>' : ""}
          </div>`
        : ""}
    </div>`;
}

function bindOnsiteMemberLookup(root) {
  const lookup = root.querySelector("[data-onsite-member-lookup]");
  if (!lookup) return;
  const input = lookup.querySelector("input");
  const searchButton = lookup.querySelector("[data-onsite-member-search]");
  const results = lookup.querySelector("[data-onsite-member-results]");
  let requestNumber = 0;
  let selecting = false;
  input.addEventListener("input", () => {
    requestNumber += 1;
    results.replaceChildren();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    searchButton.click();
  });
  searchButton.addEventListener("click", async () => {
    if (selecting) return;
    const query = input.value.trim();
    const branchId = activeOperationBranchId() || null;
    const request = ++requestNumber;
    if (query.length < 2) {
      results.textContent = "이름을 두 글자 이상 입력해 주세요.";
      return;
    }
    results.textContent = "회원 검색 중…";
    try {
      const eligible = await searchOnsiteRegistrationMembers(branchId, query);
      if (request !== requestNumber || !lookup.isConnected) return;
      if (branchId !== (activeOperationBranchId() || null)) {
        results.textContent = "지점이 변경됐습니다. 다시 검색해 주세요.";
        return;
      }
      results.textContent = eligible.length ? "" : "등록할 수 있는 회원을 찾지 못했습니다.";
      for (const row of eligible) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button";
        const suffix = normalizedMemberPhone(row.phone).slice(-4);
        button.textContent = [row.name, suffix && `전화 끝 ${suffix}`, row.coach_name].filter(Boolean).join(" · ");
        button.addEventListener("click", async () => {
          if (selecting) return;
          if (branchId !== (activeOperationBranchId() || null)) {
            results.textContent = "지점이 변경됐습니다. 다시 검색해 주세요.";
            return;
          }
          const draft = root.querySelector("#memberManagementForm");
          if (draft?.dataset.dirty === "true" && !window.confirm("입력 중인 신규 회원 정보를 지우고 기존 회원을 선택할까요?")) return;
          const member = { serverUserId: row.user_id };
          selecting = true;
          button.disabled = true;
          try {
            await openMemberManagementModal(member, "assign", "", row);
          } finally {
            selecting = false;
            if (button.isConnected) button.disabled = false;
          }
        });
        results.append(button);
      }
    } catch {
      if (request === requestNumber && lookup.isConnected) {
        results.textContent = "회원 검색에 실패했습니다. 다시 검색해 주세요.";
      }
    }
  });
}

function renderMemberManagementModal() {
  const target = $("#memberManagementModalContent");
  if (!target) return;
  const action = memberManagementModalState.action;
  const isCreate = action === "create";
  const member = isCreate
    ? { id: null, name: "새 회원", serverUserId: "manual-create" }
    : members.find((item) => item.id === memberManagementModalState.memberId);
  const ticket = [...tickets, ...expiredTickets].find((item) => item.serverTicketId === memberManagementModalState.ticketId) || null;
  if (!member || !action) {
    target.innerHTML = "";
    return;
  }

  const record = memberDatabaseRecord(isCreate ? null : member, ticket);
  const products = ["assign", "reenroll"].includes(action)
    ? memberManagementProducts(ticket)
    : isCreate
      ? memberManagementProducts()
      : [];
  const unlinkedPayment = memberUnlinkedVerifiedPayment(member);
  const separatePair = action === "assign" && !ticket && !unlinkedPayment &&
    products.some(item => Number(item.group_size) === 2) && hasSingleForPair(member);
  const product = products.find((item) => item.id === ticket?.productId)
    || products.find((item) => item.id === unlinkedPayment?.product_id)
    || (adminLiveDataState.products || []).find((item) => item.id === ticket?.productId)
    || products[0]
    || null;
  const coachRoles = ["correct", "assign", "reenroll"].includes(action)
    ? memberManagementCoachRoles(ticket || { branchId: record?.branch_id })
    : isCreate
      ? memberManagementCoachRoles({ branchId: product?.branch_id })
      : [];
  const currentCoachRoleId = record?.coach_role_id || ticket?.coachRoleId || "";
  const coachRoleId = coachRoles.some((role) => role.id === currentCoachRoleId) ? currentCoachRoleId : coachRoles[0]?.id || "";
  const scheduleScope = record?.lesson_schedule_scope || ticket?.scheduleScope || product?.schedule_scope || "weekday";
  const partnerOptions = ["correct", "assign"].includes(action) || isCreate ? manualMemberPartnerOptions() : [];
  const groupProduct = (record?.lesson_type || ticket?.lessonTypeCode) === "one_on_two" || Number(product?.group_size || 1) === 2;
  const today = adminLocalDateKey(new Date());
  const validityDays = Math.max(1, Number(product?.validity_days || 1) + Number(product?.grace_days || 0));
  const defaultTotal = action === "reenroll" ? Number(product?.total_sessions || ticket?.total || 0) : Number(record?.total_sessions ?? ticket?.total ?? 0);
  const defaultUsed = action === "reenroll" ? 0 : Number(record?.used_sessions ?? ticket?.used ?? 0);
  const defaultRemaining = action === "reenroll" ? defaultTotal : Number(record?.remaining_sessions ?? ticket?.remaining ?? 0);
  const defaultStartsOn = action === "reenroll" ? today : memberManagementDate(record?.lesson_start_on || ticket?.purchased);
  const defaultExpiresOn = action === "reenroll" ? addMemberManagementDays(today, validityDays - 1) : memberManagementDate(ticket?.expires);
  const ticketStatus = ["active", "paused", "pending_payment", "expired"].includes(ticket?.status) ? ticket.status : "expired";
  const destructive = ["expire", "close", "force_delete", "deactivate", "permanent_delete"].includes(action);
  const submitLabel = action === "profile"
    ? "기본정보 저장"
    : action === "app_link"
      ? (memberAuthConnection(member).linked ? "선택 계정으로 교체" : "앱 계정 연결")
      : `${memberManagementActionLabel(action)} 확정`;
  let actionFields = "";

  if (action === "link_existing") {
    const connection = memberAuthConnection(member);
    const linkQuery = memberManagementModalState.linkQuery || "";
    const candidates = memberMembershipLinkTargets(member, linkQuery);
    const recommended = candidates.find((candidate) => candidate.recommended)?.serverUserId || "";
    actionFields = `
      <div class="member-link-control member-existing-link-control">
        <div class="member-link-status is-linked"><strong>${escapeHtml(member.name)} 앱 계정</strong><span>${escapeHtml(connection.summary)} · 운동일지와 가입정보를 함께 연결합니다.</span></div>
        <label class="form-field"><span>기존 수강회원 검색</span><div class="member-link-search-row">
          <input name="existingMemberLinkQuery" type="search" value="${escapeHtml(linkQuery)}" placeholder="이름·닉네임·전화번호 뒤 4자리" autocomplete="off" />
          <button class="secondary-button" type="button" data-search-existing-member-link>검색</button>
        </div></label>
        ${candidates.length ? `<label class="form-field"><span>연결할 기존 수강 DB</span><select name="targetMembershipUserId" required>
          <option value="">선택하세요</option>
          ${candidates.map((candidate) => `<option value="${escapeHtml(candidate.serverUserId)}" ${candidate.serverUserId === recommended ? "selected" : ""}>${escapeHtml(memberMembershipTargetLabel(candidate))}</option>`).join("")}
        </select><small>연결 후 기존 회원권·시간표는 유지되고 이 앱 계정과 운동일지가 합쳐집니다.</small></label>`
          : `<div class="member-link-status"><strong>${linkQuery ? "검색 결과 없음" : "기존 수강회원을 검색해 주세요"}</strong><span>수강 DB의 이름·닉네임·전화번호 뒤 4자리로 찾을 수 있습니다.</span></div>`}
      </div>
      <p class="member-management-rule">연결 후 운동노트 회원은 중복 목록에서 정리되고 기존 수강회원 계정으로 앱을 이용합니다.</p>`;
  } else if (action === "profile") {
    actionFields = `
      <p class="member-create-step-help"><strong>기본정보만 수정</strong> 회원권·횟수·결제·파트너·시간표는 변경되지 않습니다.</p>
          ${memberManagementModalState.canRestore && memberManagementModalState.restoreScope === singleMemberRestoreScope(member) &&
            singleMemberRestoreEligible(member, adminMemberDetailEntry(member)?.data?.user)
            ? `<button class="ghost-button" type="button" data-open-member-management="restore" data-member-management-member-id="${escapeHtml(String(member.id))}">회원 복원</button>`
            : ""}
      ${renderProfileGroupConversion(member)}
      <div class="member-management-form-grid member-basic-profile-form">
        ${memberBasicProfileFields(member)}
      </div>`;
  } else if (action === "app_link") {
    const connection = memberAuthConnection(member);
    const directReplacementRequired = connection.linked && (
      !connection.providers.length
      || normalizedMemberPhone(member.phone).length < 10
      || member.authManagementLoadFailed
    );
    const candidates = memberManagementModalState.linkCandidates || [];
    const recommended = candidates.find((candidate) => candidate.recommended)?.userId || "";
    const linkQuery = memberManagementModalState.linkQuery || "";
    const candidateControl = memberManagementModalState.linkCandidatesLoading
      ? '<div class="member-link-status"><strong>앱 가입 계정 찾는 중</strong><span>잠시만 기다려 주세요.</span></div>'
      : candidates.length
        ? `<label class="form-field"><span>연결할 앱 가입 계정</span><select name="sourceSignupUserId">
            <option value="">선택하세요</option>
            ${candidates.map((candidate) => `<option value="${escapeHtml(candidate.userId)}" ${candidate.userId === recommended ? "selected" : ""}>${escapeHtml(memberLinkCandidateLabel(candidate))}</option>`).join("")}
          </select><small>연결하면 기존 회원권과 시간표는 유지되고 선택한 앱 로그인이 기존 로그인을 대체합니다.</small></label>`
        : `<div class="member-link-status"><strong>${linkQuery ? "검색 결과 없음" : "자동 일치 계정 없음"}</strong><span>${linkQuery ? "이름·닉네임·전화번호 뒤 4자리를 다시 확인해 주세요." : "아래 검색으로 앱 가입 계정을 직접 찾을 수 있습니다."}</span></div>`;
    const existingConnectionNotice = connection.linked
      ? `<div class="member-link-status is-linked"><strong>연결된 로그인</strong><span>${escapeHtml(connection.summary)} · 다른 수단을 연결하면 현재 로그인을 교체합니다.</span></div>`
      : "";
    const linkControl = `<div class="member-link-control span-2">
          <label class="form-field"><span>앱 가입 계정 수동 연결</span><div class="member-link-search-row">
            <input name="memberLinkQuery" type="search" value="${escapeHtml(linkQuery)}" placeholder="이름·닉네임·전화번호 뒤 4자리" autocomplete="off" />
            <button class="secondary-button" type="button" data-search-member-link>검색</button>
          </div></label>
          ${candidateControl}
        </div>`;
    const providerSwitchControl = connection.linked ? `
      <section class="member-link-control span-2" aria-label="로그인 수단 변경">
        <div class="member-link-status is-linked">
          <strong>로그인 수단 변경</strong>
          <span>회원권·수업·결제 기록은 그대로 두고 새 로그인만 교체합니다.</span>
        </div>
        ${member.authManagementLoadFailed ? '<p class="form-message danger">로그인 연결 정보를 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요.</p>' : ""}
        ${renderAuthProviderManagement(member)}
      </section>` : "";
    const directReplacementControl = connection.linked ? `
      <details class="member-admin-more member-technical-details span-2" ${directReplacementRequired ? "open" : ""}>
        <summary>가입 계정 직접 교체 (예외 처리)</summary>
        ${linkControl}
      </details>` : linkControl;
    actionFields = `
      <div class="member-management-form-grid">${existingConnectionNotice}${providerSwitchControl}${directReplacementControl}</div>
      <p class="member-management-rule">새 로그인 성공 전까지 현재 연결은 유지됩니다. 같은 이름만으로 자동 연결하지 않으며, 전화번호가 일치하는 한 명만 전환할 수 있습니다.</p>`;
  } else if (isCreate) {
    actionFields = products.length && coachRoles.length ? `
      <p class="member-create-step-help"><strong>신규 회원 등록</strong> 이름·휴대전화·회원권·코치·결제만 확인하고 한 번에 저장합니다.</p>
      <div class="member-management-form-grid member-manual-create-identity">
        ${memberManualRegistrationFields()}
      </div>
      ${memberSimpleTicketFields(product, coachRoles, coachRoleId, partnerOptions)}
      <section class="member-registration-summary" data-member-registration-summary aria-live="polite"></section>
      <p class="member-management-rule">정규권은 선택한 전체 횟수의 요일·시간을 모두 입력해야 저장됩니다. 예외일 때만 ‘시간표는 나중에 설정’을 선택하세요.</p>` : `<p class="form-message danger">사용 가능한 회원권 상품과 승인 코치를 먼저 등록해 주세요.</p>`;
  } else if (action === "assign") {
    actionFields = products.length && coachRoles.length ? `
      <p class="member-create-step-help"><strong>${escapeHtml(member.name)} 회원권 추가</strong> ${separatePair
        ? "개인권 잔여와 기존 예약은 유지됩니다. 2대1은 파트너를 지정해 별도 공동권으로 등록합니다."
        : "회원권, 시작일과 정규 요일·시간을 선택해 함께 저장합니다."}</p>
      ${memberSimpleTicketFields(product, coachRoles, coachRoleId, partnerOptions, {
        existingPayment: unlinkedPayment,
        separatePair,
        preferExistingPartner: true,
      })}
      <section class="member-registration-summary" data-member-registration-summary aria-live="polite"></section>
      <p class="member-management-rule">결제 확인 전에는 회원권이 활성화되지 않습니다. 쿠폰은 시간표 없이 등록하고, 정규권은 주 횟수만큼 시간을 선택합니다.</p>` : `<p class="form-message danger">사용 가능한 회원권 상품과 승인 코치를 먼저 등록해 주세요.</p>`;
  } else if (action === "correct") {
    actionFields = operationsRole() === "admin" ? `
      ${memberManagementDatabaseFields({ member, ticket, record, product, coachRoles, coachRoleId, partnerOptions, existingPayment: memberTicketLinkedPayment(member, ticket), includeTicketStatus: true })}
      <p class="member-management-rule">레슨 방식·종류·요일·횟수·결제 메모를 한 번에 수정합니다. 기존 결제 증빙은 변경하지 않습니다.</p>` : `
      <div class="member-management-form-grid">
        <label class="form-field"><span>총횟수</span><input name="totalSessions" type="number" min="1" step="1" value="${defaultTotal}" required /></label>
        <label class="form-field"><span>소진횟수</span><input name="usedSessions" type="number" min="0" step="1" value="${defaultUsed}" required /></label>
        <label class="form-field"><span>잔여횟수</span><input name="remainingSessions" type="number" min="0" step="1" value="${defaultRemaining}" readonly aria-readonly="true" required /><small>자동 계산</small></label>
        <label class="form-field"><span>시작일</span><input name="startsOn" type="date" value="${defaultStartsOn}" required /></label>
        <label class="form-field"><span>만료일</span><input name="expiresOn" type="date" value="${defaultExpiresOn}" required /></label>
        <label class="form-field"><span>이용 구분</span><select name="scheduleScope" required>
          <option value="weekday" ${scheduleScope === "weekday" ? "selected" : ""}>평일권 (월~금)</option>
          <option value="weekend" ${scheduleScope === "weekend" ? "selected" : ""}>주말권 (토·일)</option>
          <option value="mixed" ${scheduleScope === "mixed" ? "selected" : ""}>혼합권 (월~일)</option>
        </select></label>
        <label class="form-field"><span>회원권 상태</span><select name="ticketStatus" ${operationsRole() === "admin" ? "" : "disabled"} required>
          <option value="active" ${ticketStatus === "active" ? "selected" : ""}>사용 중</option>
          <option value="paused" ${ticketStatus === "paused" ? "selected" : ""}>일시정지</option>
          ${ticketStatus === "pending_payment" ? '<option value="pending_payment" selected>결제 대기 유지</option>' : ""}
          <option value="expired" ${ticketStatus === "expired" ? "selected" : ""}>만료</option>
        </select></label>
      </div>
      <p class="member-management-rule">총횟수는 소진횟수와 잔여횟수의 합이어야 합니다. 상태·기간·횟수·평일/주말 변경은 미래 시간표에도 함께 반영됩니다.</p>`;
  } else if (action === "extend") {
    const minimumExtensionDate = addMemberManagementDays(defaultExpiresOn, 1);
    const suggestedExtensionDate = addMemberManagementDays(defaultExpiresOn, 30);
    actionFields = `
      <section class="member-ticket-extension-card">
        <div class="member-ticket-extension-preview" aria-live="polite">
          <span>현재 만료일<strong>${escapeHtml(memberDetailDateLabel(defaultExpiresOn))}</strong></span>
          <b aria-hidden="true">→</b>
          <span>연장 후<strong data-member-ticket-extension-result>${escapeHtml(memberDetailDateLabel(suggestedExtensionDate))}</strong></span>
        </div>
        <div class="member-ticket-extension-presets" aria-label="회원권 기간 빠른 연장">
          ${[7, 14, 30].map((days) => `<button class="small-button ${days === 30 ? "is-active" : ""}" type="button" data-ticket-extension-days="${days}">+${days}일</button>`).join("")}
        </div>
        <label class="form-field"><span>새 만료일</span><input name="extendedExpiresOn" type="date" min="${escapeHtml(minimumExtensionDate)}" value="${escapeHtml(suggestedExtensionDate)}" required /></label>
      </section>
      <p class="member-management-rule">횟수·결제 정보는 그대로 두고 기간만 늘립니다. 기존 고정시간이 있으면 남은 횟수 범위에서 연장 기간까지 이어지며, 열린 회원 앱에도 자동 반영됩니다.</p>`;
  } else if (action === "reenroll") {
    actionFields = products.length && coachRoles.length ? `
      <div class="member-management-form-grid">
        <label class="form-field span-2"><span>추가할 회원권</span><select name="productId" required>
          ${products.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === product?.id ? "selected" : ""}>${escapeHtml(item.name || "회원권")}</option>`).join("")}
        </select></label>
        <div class="member-link-status is-linked span-2"><strong>현재 회원권에 바로 충전</strong><span>현재 총 ${Number(ticket?.total || 0)} / 사용 ${Number(ticket?.used || 0)} / 잔여 ${Number(ticket?.remaining || 0)}회 · 담당 ${escapeHtml(coachRoles.find((role) => role.id === ticket?.coachRoleId)?.display_name || "코치 확인")}</span></div>
        <input name="coachRoleId" type="hidden" value="${escapeHtml(ticket?.coachRoleId || coachRoleId)}" />
        <input name="reenrollScheduleMode" type="hidden" value="keep" />
        <input name="totalSessions" type="hidden" value="${defaultTotal}" />
        <input name="usedSessions" type="hidden" value="0" />
        <input name="remainingSessions" type="hidden" value="${defaultRemaining}" />
        <input name="startsOn" type="hidden" value="${defaultStartsOn}" />
        <input name="expiresOn" type="hidden" value="${defaultExpiresOn}" />
        <label class="form-field"><span>추가 횟수</span><input name="addedSessions" type="number" min="1" step="1" value="${defaultTotal}" required /><small>선택 상품 기본 ${defaultTotal}회</small></label>
        <label class="form-field"><span>등록 금액</span><input name="purchasedPrice" type="number" min="0" step="1" value="${Number(product?.cash_price || product?.card_price || ticket?.amount || 0)}" required /></label>
      </div>
      <p class="member-management-rule">새 회원권을 따로 만들지 않습니다. 결제·상품 변경 이력은 보존하고, 추가 횟수는 현재 회원권에 즉시 합산됩니다. 시간표 변경은 시간표 화면에서 별도로 처리합니다.</p>` : `<p class="form-message danger">같은 지점의 사용 가능한 회원권 상품을 먼저 등록해 주세요.</p>`;
  } else if (action === "expire") {
    actionFields = `<div class="member-management-warning"><strong>남은 횟수는 이력으로 보존됩니다.</strong><span>앞으로 예정된 수업은 취소되고 회원은 만료회원으로 이동합니다.</span></div>`;
  } else if (action === "close") {
    actionFields = `${memberTicketFutureClosePreviewMarkup()}
      <label class="form-field"><span>종료 사유</span><input name="closeReason" type="text" minlength="5" maxlength="200" value="재등록하지 않아 회원권·미래수업 종료" required /></label>`;
  } else if (action === "force_delete") {
    actionFields = `<div class="member-management-warning danger"><strong>회원권과 연결 수업을 강제 삭제합니다.</strong><span>완료 수업의 차감 횟수는 복원한 뒤 수업·회원권 행을 제거합니다. 결제·환불 증빙과 감사 기록은 분리 보존합니다.</span></div>${memberTicketForceDeletePreviewMarkup()}`;
  } else if (action === "deactivate") {
    actionFields = `<div class="member-management-warning danger"><strong>운영 목록에서 삭제합니다.</strong><span>결제·수업·감사 기록은 보존되며 삭제회원 탭에서 다시 복원할 수 있습니다.</span></div>`;
  } else if (action === "permanent_delete") {
    actionFields = `<div class="member-management-warning danger"><strong>삭제회원 목록에서 완전히 제거합니다.</strong><span>개인정보와 앱 연결은 삭제하고 결제·환불·감사 증빙은 익명 상태로 보존합니다. 이 작업은 되돌릴 수 없습니다.</span></div>`;
  } else if (action === "restore") {
    actionFields = `<div class="member-management-warning member-restore-notice"><strong>회원 카드를 운영 목록으로 복원합니다.</strong><span>기존 회원권과 수업 기록은 그대로 유지됩니다.</span></div>`;
  }

  target.innerHTML = `
    <div class="member-management-summary">
      <span>${escapeHtml(member.name)}</span>
      <strong>${memberManagementActionLabel(action)}</strong>
      <small>${ticket ? `${escapeHtml(getTicketDisplayProduct(ticket) || ticket.product)} · ${ticketUsageLabel(ticket)}` : isCreate ? "실서버 회원·회원권 동시 등록" : memberStatusLabel(member)}</small>
    </div>
    ${isCreate ? `<section class="member-link-control" data-onsite-member-lookup>
      <label class="form-field"><span>기존 회원 이름 검색</span><div class="member-link-search-row">
        <input type="search" autocomplete="off" placeholder="이름 또는 전화번호 끝 4자리" />
        <button class="secondary-button" type="button" data-onsite-member-search>검색</button>
      </div></label>
      <div class="member-partner-search-results" data-onsite-member-results role="status"></div>
    </section>` : ""}
    <form id="memberManagementForm" class="member-management-form" data-ticket-id="${escapeHtml(ticket?.serverTicketId || "")}" data-initial-payment="${escapeHtml(memberPaymentInitialSnapshot(memberTicketPaymentProjection(member, ticket)))}" ${action === "extend" ? `data-current-expires-on="${escapeHtml(defaultExpiresOn)}"` : ""}>
      ${actionFields}
      <div id="memberManagementMessage" class="form-message danger" role="status">${escapeHtml(memberManagementModalState.message || "")}</div>
      <div class="modal-actions">
        <button class="ghost-button" type="button" data-close-member-management>취소</button>
        <button class="${isCreate && (!products.length || !coachRoles.length) ? "ghost-button" : destructive ? "danger-button" : "primary-button"}" type="submit" ${(((["assign", "reenroll"].includes(action) || isCreate) && (!products.length || !coachRoles.length)) || (action === "force_delete" && !memberManagementModalState.forceDeletePreview?.ok) || (action === "close" && !memberManagementModalState.closePreview?.ok)) ? "disabled" : ""}>${isCreate && (!products.length || !coachRoles.length) ? "등록 준비 필요" : isCreate ? "회원 등록 확정" : submitLabel}</button>
      </div>
    </form>`;
  if (isCreate) bindOnsiteMemberLookup(target);
}

function renderMemberEditorModeBar() {
  const bar = $("#memberEditorModeBar");
  if (!bar) return;
  bar.hidden = operationsRole() !== "admin" || ["journal", "app_link"].includes(state.memberFilter);
  const button = $("#toggleMemberAdminEdit");
  if (button) {
    button.classList.toggle("is-active", memberAdminEditEnabled);
    button.setAttribute("aria-pressed", String(memberAdminEditEnabled));
    button.textContent = memberAdminEditEnabled ? "회원 수정 잠그기" : "회원 수정 잠금 해제";
  }
  const summary = $("#memberEditorModeSummary");
  if (summary) summary.textContent = memberAdminEditEnabled
    ? "회원권별 행의 수정 버튼을 누르면 그 자리에서 바로 저장·삭제할 수 있습니다."
    : "수정을 누르면 PIN 확인 후 선택한 행만 바로 편집합니다.";
  updateMemberInlineToolbar();
}

function renderMemberManagementPolicySettings() {
  if (state.view !== "settings") return;
  const target = $("#memberManagementPolicySettings");
  if (!target) return;
  target.innerHTML = `
    <div class="member-management-policy-grid">
      <label class="toggle-row"><input type="checkbox" data-member-policy="coachCanCorrectTicket" ${memberManagementPolicy.coachCanCorrectTicket ? "checked" : ""} /><span>코치가 본인 담당 회원권 숫자·기간 수정</span></label>
      <label class="toggle-row"><input type="checkbox" data-member-policy="coachCanExpireTicket" ${memberManagementPolicy.coachCanExpireTicket ? "checked" : ""} /><span>코치가 본인 담당 회원권 만료 처리</span></label>
      <label class="toggle-row"><input type="checkbox" data-member-policy="coachCanReenroll" ${memberManagementPolicy.coachCanReenroll ? "checked" : ""} /><span>코치가 본인 담당 만료회원 재등록</span></label>
    </div>
    <div class="data-action-row">
      <button id="saveMemberManagementPolicy" class="primary-button" type="button" ${adminApprovalReady() ? "" : "disabled"}>권한 저장</button>
    </div>
    <small>회원 삭제·복원은 항상 관리자만 가능합니다. 관리자는 추가 PIN이나 사유 입력 없이 처리하며, 계정·시각·이전 값은 자동으로 감사 이력에 남습니다.</small>`;
}

function renderMemberCoachAssignment(ticket) {
  if (!ticket?.serverTicketId) return "";
  const memberId = Number(state.selectedMemberId || 0);
  return `
    <div class="member-coach-assignment">
      <div>
        <strong>코치 변경</strong>
        <small>${adminApprovalReady() ? "새 코치와 가능한 정규시간을 함께 확인한 뒤 한 번에 저장합니다." : "관리자 로그인 후 변경할 수 있습니다."}</small>
      </div>
      <button class="primary-button" type="button" data-open-member-inline="${memberId}" data-member-inline-ticket="${escapeHtml(ticket.serverTicketId)}" ${adminApprovalReady() && memberId ? "" : "disabled"}>코치·시간 변경</button>
    </div>`;
}

function renderMemberTicketLessonSetup(member, ticket, allLiveData = adminLiveDataState) {
  if (!ticket?.serverTicketId) return "";
  const groupSize = Number(ticket.groupSize) === 2 || ticket.lessonKind === "2대1" ? 2 : 1;
  const durationMinutes = getTicketDurationMinutes(ticket);
  const owner = (allLiveData.users || []).find((user) => user.id === ticket.serverUserId);
  const selectedIsOwner = memberOwnsTicket(ticket, member);
  const partnerUserId = memberTicketPartnerUserId(ticket, member);
  const partner = (allLiveData.users || []).find((user) => user.id === partnerUserId);
  const candidates = selectedIsOwner
    ? (allLiveData.users || [])
      .filter((user) => user.id !== ticket.serverUserId && (user.status === "active" || user.id === partnerUserId))
      .sort((left, right) => String(left.name || "").localeCompare(String(right.name || ""), "ko"))
    : [partner].filter(Boolean);
  const editable = adminApprovalReady() && selectedIsOwner;
  const partnerName = partner?.name || ticketPartnerNames(ticket, member)[0] || "확인 필요";
  const relationshipLabel = groupSize === 2
    ? `파트너 ${partnerName}${selectedIsOwner ? "" : " · 대표 이용권 연결"}`
    : `대표 회원 ${owner?.name || member.name || "확인 필요"}`;
  return `
    <div class="member-ticket-lesson-setup" data-ticket-lesson-setup="${escapeHtml(ticket.serverTicketId)}" data-ticket-owner-view="${selectedIsOwner ? "true" : "false"}">
      <div class="member-ticket-lesson-setup-heading">
        <strong>수업 설정</strong>
        <span>${escapeHtml(relationshipLabel)}</span>
      </div>
      <div class="member-ticket-lesson-setup-fields">
        <label>
          <span>수업 형태</span>
          <select data-ticket-group-size ${editable ? "" : "disabled"}>
            <option value="1" ${groupSize === 1 ? "selected" : ""}>개인 1대1</option>
            <option value="2" ${groupSize === 2 ? "selected" : ""}>2대1 그룹</option>
          </select>
        </label>
        <label>
          <span>수업 시간</span>
          <select data-ticket-duration-minutes ${editable ? "" : "disabled"}>
            ${[20, 30, 40].map((minutes) => `<option value="${minutes}" ${durationMinutes === minutes ? "selected" : ""}>${minutes}분</option>`).join("")}
          </select>
        </label>
        <label class="member-ticket-partner-field" data-ticket-partner-field ${groupSize === 2 ? "" : "hidden"}>
          <span>파트너</span>
          <div class="member-ticket-partner-control">
            <input type="search" data-ticket-partner-search placeholder="이름 또는 연락처 검색" autocomplete="off" ${editable && groupSize === 2 ? "" : "disabled"}>
            <select data-ticket-partner-user ${editable && groupSize === 2 ? "" : "disabled"}>
              <option value="">파트너 선택</option>
              ${candidates.map((user) => `<option value="${escapeHtml(user.id)}" data-partner-search="${escapeHtml(`${user.name || ""} ${user.phone || ""}`.trim())}" ${user.id === partnerUserId ? "selected" : ""}>${escapeHtml(user.name || "이름 확인 필요")}${user.phone ? ` · ${escapeHtml(user.phone)}` : ""}</option>`).join("")}
            </select>
            <small class="member-ticket-partner-result" data-ticket-partner-result aria-live="polite" hidden></small>
          </div>
        </label>
        <button class="primary-button" type="button" data-save-ticket-lesson-setup="${escapeHtml(ticket.serverTicketId)}" ${editable ? "" : "disabled"}>${selectedIsOwner ? "저장" : "대표 회원에서 수정"}</button>
      </div>
      <small>${editable
        ? "저장하면 2대1 팀, 두 회원 정보와 예정된 시간표가 함께 연결됩니다. 완료된 수업은 유지됩니다."
        : selectedIsOwner
          ? "관리자 로그인 후 변경할 수 있습니다."
          : `${escapeHtml(owner?.name || "대표 회원")} 이용권에 연결된 그룹입니다. 파트너 변경은 대표 회원 상세에서 진행해주세요.`}</small>
    </div>`;
}

function renderMemberBulkToolbar(visibleMembers = [], filteredSelectionIds = null) {
  const selected = selectedMemberIdSet();
  const validIds = new Set(members.map((member) => Number(member.id)));
  state.selectedMemberIds = [...selected].filter((id) => validIds.has(id));
  const selectedMembers = members.filter((member) => selectedMemberIdSet().has(Number(member.id)));
  const selectedMembersAreInactive = selectedMembers.length > 0
    && selectedMembers.every((member) => memberListStatus(member) === "inactive" && member.authRole !== "admin");
  const toolbar = $("#memberBulkToolbar");
  if (toolbar) toolbar.hidden = operationsRole() !== "admin" || ["journal", "app_link"].includes(state.memberFilter);
  if ($("#memberBulkCount")) $("#memberBulkCount").textContent = String(state.selectedMemberIds.length);
  ["runMemberBulkAction", "deleteSelectedMembers", "clearMemberBulkSelection"].forEach((id) => {
    if ($(`#${id}`)) $(`#${id}`).disabled = !state.selectedMemberIds.length;
  });
  const filteredIds = Array.isArray(filteredSelectionIds)
    ? filteredSelectionIds.map(Number)
    : null;
  if ($("#selectAllFilteredMembers")) {
    const allFilteredSelected = filteredIds
      ? filteredIds.length > 0 && filteredIds.every((id) => selectedMemberIdSet().has(id))
      : state.selectedMemberIds.length > 0 && state.selectedMemberIds.length === adminMemberDirectoryState.total;
    $("#selectAllFilteredMembers").textContent = allFilteredSelected
      ? "전체 해제"
      : "전체 선택";
  }
  const selectAll = $("#selectVisibleMembers");
  if (selectAll) {
    const visibleIds = visibleMembers.map((member) => Number(member.id));
    const selectedCount = visibleIds.filter((id) => selected.has(id)).length;
    selectAll.checked = Boolean(visibleIds.length && selectedCount === visibleIds.length);
    selectAll.indeterminate = selectedCount > 0 && selectedCount < visibleIds.length;
    selectAll.disabled = operationsRole() !== "admin" || !visibleIds.length;
  }
  const permanentDeleteOption = $('#memberBulkAction option[value="permanent_delete"]');
  if (permanentDeleteOption) {
    permanentDeleteOption.hidden = state.memberFilter !== "inactive";
    permanentDeleteOption.disabled = !selectedMembersAreInactive;
    if (permanentDeleteOption.hidden && $("#memberBulkAction")?.value === "permanent_delete") {
      $("#memberBulkAction").value = "";
    }
  }
  const deleteButton = $("#deleteSelectedMembers");
  if (deleteButton) {
    deleteButton.textContent = selectedMembersAreInactive ? "선택 영구 삭제" : "선택 삭제";
  }
  syncMemberBulkRenewalFields();
}

function renderMemberQuickEditPopover() {
  const popover = $("#memberQuickEditPopover");
  if (!popover) return;
  const member = memberAdminEditEnabled
    ? members.find((item) => item.id === state.inlineMemberId)
    : null;
  if (!member) {
    popover.hidden = true;
    popover.innerHTML = "";
    return;
  }
  popover.innerHTML = memberQuickEditorMarkup(member, memberCurrentTicket(member));
  popover.hidden = false;
  syncMemberQuickEditorProduct(popover.querySelector("[data-member-inline-form]"));
  window.requestAnimationFrame(positionMemberQuickEditPopover);
}

function setupBranchReviewQueue() {
  const panel = $("#branchReviewPanel");
  const queue = $("#branchReviewQueue");
  const load = $("#branchReviewLoad");
  const filter = $("#branchReviewScope");
  const select = $("#branchReviewBranch");
  if (!panel || !queue || !load || !filter || !select) return;
  function scope() {
    const client = window.TennisNoteDataClient;
    const auth = adminImportAuthState.user?.id;
    const session = client?.getSession?.();
    const currentAuth = session?.user?.id || (session && client?.sessionSubject?.(session));
    if (!currentAuth || currentAuth !== auth) return "";
    const profile = adminImportAuthState.profile?.id;
    return state.view === "members" && !adminLocalPreviewMode && !adminImportAuthState.loading
      && operationsAccessReady() && operationsRole() === "admin" && auth && profile
      ? [auth, profile].join(":") : "";
  }
  const key = scope();
  const client = window.TennisNoteDataClient;
  const legacyBranch = activeOperationBranchId() || "";
  const prior = panel.reviewContext;
  panel.hidden = !key;
  if (prior && prior.key === key && prior.client === client
    && (prior.branches !== null || prior.legacyBranch === legacyBranch)) return;
  const context = { key, client, legacyBranch, branch: legacyBranch, branches: null, sequence: 0 };
  panel.reviewContext = context;
  queue.replaceChildren();
  select.replaceChildren();
  select.disabled = false;
  select.onchange = null;
  filter.hidden = true;
  load.disabled = false;
  load.onclick = null;
  if (!key) return;
  const current = (sequence = context.sequence) => panel.reviewContext === context
    && scope() === key && window.TennisNoteDataClient === client && load.onclick === refresh
    && sequence === context.sequence
    && (context.branches !== null || (activeOperationBranchId() || "") === legacyBranch);
  function setBranches(branches, branch) {
    context.branches = branches;
    context.branch = branch;
    filter.hidden = !branches?.length;
    select.replaceChildren();
    if (filter.hidden) return;
    select.add(new Option("전체 담당 범위", ""));
    for (const option of branches) select.add(new Option(option.name, option.id));
    select.value = branch;
  }
  function message(text, kind) {
    const line = document.createElement("p");
    line.textContent = text;
    line.setAttribute("data-review-" + kind, "");
    queue.replaceChildren(line);
  }
  function stamp(value) {
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) return "";
    return date.toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }
  function addSummary(text, kind) {
    const line = document.createElement("p");
    line.style.cssText = "margin:10px 0;overflow-wrap:anywhere";
    line.setAttribute("data-review-" + kind, "");
    line.textContent = text;
    queue.append(line);
  }
  async function readFeed(sequence, decision = null) {
    const branch = context.branch;
    const result = await client.rpc("tn_branch_link_review_feed", { target_branch_id: branch || null },
      { requireCurrentSession: true, retryAuth: false });
    if (!current(sequence)) return;
    const { pending, history, reviewBranches } = result || {};
    if (reviewBranches === undefined && context.branches !== null) {
      setBranches(null, legacyBranch);
      throw new Error("review_unconfirmed");
    }
    const branches = reviewBranches === undefined ? null : reviewBranches;
    if (branches !== null || reviewBranches !== undefined) {
      if (!Array.isArray(branches) || branches.some((item) => !isUuid(item?.id)
        || typeof item.name !== "string" || !item.name.trim())
        || new Set(branches.map((item) => item.id)).size !== branches.length) {
        setBranches(null, legacyBranch);
        throw new Error("review_unconfirmed");
      }
    }
    if (!Array.isArray(pending) || !Array.isArray(history)
      || [...pending, ...history].some((item) => !item?.id || !item.branchId || (branch && item.branchId !== branch)
        || (branches && !branches.some((option) => option.id === item.branchId)))
      || history.some((item) => !["approved", "rejected"].includes(item.status) || !stamp(item.reviewedAt))
      || new Set([...pending, ...history].map((item) => item.id)).size !== pending.length + history.length) {
      throw new Error("review_unconfirmed");
    }
    if (branches) {
      const initial = context.branches === null;
      const allowed = branches.some((option) => option.id === branch);
      const selected = allowed ? branch : initial && branches.length === 1 ? branches[0].id : "";
      setBranches(branches, selected);
      if (branch && !allowed && branches.length) {
        // 기존 기본 지점이 담당 범위 밖이면, 서버가 돌려준 범위로 한 번만 읽는다.
        if (initial && !decision) return readFeed(sequence);
        throw new Error("review_unconfirmed");
      }
    }
    queue.replaceChildren();
    if (decision) {
      const saved = history.find((item) => item.id === decision.id && item.branchId === decision.branchId);
      if (saved) {
        const label = saved.status === "approved" ? "승인" : "거절";
        addSummary((saved.status === decision.expected ? "처리 결과 확인 · " : "이미 다른 결과로 처리됐습니다 · ") + label,
          saved.status === decision.expected ? "success" : "conflict");
      } else {
        addSummary("처리 결과를 확인하지 못했습니다. 다시 처리하기 전에 목록을 새로 확인해 주세요.", "error");
      }
    }
    void showChecks08(queue,client,branch,branches,()=>current(sequence),()=>refresh(null,true));
    addSummary(pending.length ? "연결 승인 대기 " + pending.length + "건" : "연결 승인 대기 0건", "count");
    for (const entry of pending) {
      if (entry.id === decision?.id) continue;
      renderRequest(entry);
    }
    addSummary("최근 처리 내역 · 최대 20건", "history");
    if (!history.length) addSummary("처리한 요청이 없습니다.", "empty");
    for (const item of history) {
      const row = document.createElement("article");
      row.setAttribute("data-review-outcome", item.status);
      row.style.cssText = "display:grid;gap:4px;min-width:0;padding:10px 0;overflow-wrap:anywhere";
      const title = document.createElement("strong");
      title.textContent = (item.status === "approved" ? "승인" : "거절") + " · " + item.name;
      const info = document.createElement("span");
      info.textContent = item.branchName + " · " + stamp(item.reviewedAt);
      row.append(title, info);
      queue.append(row);
    }
  }

  function renderRequest(entry) {
    const row = document.createElement("article");
    row.setAttribute("data-review-row", "");
    row.style.cssText = "display:grid;gap:10px;min-width:0;padding:12px 0;overflow-wrap:anywhere";
    row.innerHTML = '<strong></strong><span></span>'
      + '<label>직접 확인한 등록 휴대전화<input data-review-phone type="tel" autocomplete="off" inputmode="numeric" style="display:block;width:100%;min-width:0;min-height:44px"></label>'
      + '<label style="min-height:44px"><input data-review-confirm type="checkbox"> 신청자와 등록 회원이 같은 분임을 직접 확인했습니다.</label>'
      + '<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="primary-button" style="min-height:44px" data-review-action="approve" disabled>연결 승인</button>'
      + '<button type="button" class="ghost-button" style="min-height:44px" data-review-action="reject">거절</button></div>';
    row.querySelector("strong").textContent = entry.name;
    row.querySelector("span").textContent = entry.branchName + " · 등록 번호 끝 " + entry.lastFour + " · " + stamp(entry.createdAt);
    const phone = row.querySelector("[data-review-phone]");
    const checked = row.querySelector("[data-review-confirm]");
    const approve = row.querySelector("[data-review-action=approve]");
    const valid = () => checked.checked && /^01[0-9]{8,9}$/.test(phone.value.replace(/[\s-]/g, ""));
    phone.oninput = checked.onchange = () => { approve.disabled = !valid(); };
    for (const button of row.querySelectorAll("[data-review-action]")) {
      button.onclick = async () => {
        const accept = button === approve;
        if (!current() || !queue.contains(row) || load.disabled || (accept && !valid())) return;
        const sequence = ++context.sequence;
        load.disabled = true;
        select.disabled = true;
        const args = { target_request_id: entry.id, decision: accept ? "approve" : "reject",
          confirmed_phone: accept ? phone.value : null, identity_checked: accept && checked.checked };
        message("처리 결과를 확인하고 있습니다.", "loading");
        try {
          // Submit once. Even a lost response is reconciled by the read path only.
          await client.rpc("tn_decide_branch_link_review", args, { requireCurrentSession: true, retryAuth: false });
        } catch {
          // A timeout does not establish whether the server committed.
        }
        if (!current(sequence)) return;
        try {
          await readFeed(sequence, { id: entry.id, branchId: entry.branchId, expected: accept ? "approved" : "rejected" });
        } catch {
          if (current(sequence)) message("처리 결과를 확인하지 못했습니다. 다시 처리하기 전에 목록을 새로 확인해 주세요.", "error");
        } finally {
          if (current(sequence)) {
            load.disabled = false;
            select.disabled = false;
          } else if (panel.reviewContext === context && sequence === context.sequence) {
            setupBranchReviewQueue();
          }
        }
      };
    }
    queue.append(row);
  }
  async function refresh(event, replaceRead = false) {
    if ((load.disabled && !replaceRead) || load.onclick !== refresh) return;
    if (!current()) {
      // 로그인 직후 기본 지점이 늦게 정해진 경우에만 같은 관리자의 조회를 이어간다.
      const initialBranchReady = context.branches === null && !legacyBranch
        && scope() === key && window.TennisNoteDataClient === client;
      const next = setupBranchReviewQueue();
      if (initialBranchReady && next) return next();
      return;
    }
    const sequence = ++context.sequence;
    load.disabled = true;
    message("검토 요청을 불러오고 있습니다.", "loading");
    try {
      await readFeed(sequence);
    } catch {
      if (current(sequence)) message("요청을 불러오지 못했습니다. 다시 확인해 주세요.", "error");
    } finally {
      if (current(sequence)) load.disabled = false;
      else if (panel.reviewContext === context && sequence === context.sequence) setupBranchReviewQueue();
    }
  }
  select.onchange = () => {
    if (!current() || select.disabled || !context.branches) return;
    const branch = select.value;
    if (branch === context.branch || (branch && !context.branches.some((option) => option.id === branch))) return;
    context.branch = branch;
    void refresh(null, true);
  };
  load.onclick = refresh;
  return refresh;
}

function renderMembers(options = {}) {
  setupBranchReviewQueue();
  const branchMembers = operationBranchMembers();
  const coachFilter = $("#memberCoachFilter");
  if (coachFilter) {
    const coachNames = [...new Set(branchMembers.flatMap((member) => memberCoachNames(member)))];
    coachFilter.innerHTML = `<option value="all">전체 코치</option>${coachNames.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}`;
    coachFilter.value = coachNames.includes(state.memberCoachFilter) ? state.memberCoachFilter : "all";
    state.memberCoachFilter = coachFilter.value;
  }
  if ($("#memberListSearch") && $("#memberListSearch").value !== state.memberSearch) $("#memberListSearch").value = state.memberSearch || "";
  if ($("#memberTicketFilter")) $("#memberTicketFilter").value = state.memberTicketFilter || "all";
  if ($("#memberTicketGridFilter")) $("#memberTicketGridFilter").value = state.memberTicketGridFilter || "all";

  const serverDirectoryReady = operationsRole() === "admin"
    && adminMemberDirectoryState.loaded
    && adminMemberDirectoryState.signature === adminMemberDirectorySignature();
  const serverDirectoryExpected = operationsRole() === "admin"
    && Boolean(window.TennisNoteDataClient?.rpc);
  const serverDirectoryPending = serverDirectoryExpected
    && !serverDirectoryReady
    && !adminMemberDirectoryState.error;
  let filtered;
  let filteredTotal;
  if (serverDirectoryReady) {
    const directoryMembers = state.memberFilter === "journal" ? members : branchMembers;
    const membersByServerUserId = new Map(directoryMembers.map((member) => [String(member.serverUserId || ""), member]));
    filtered = adminMemberDirectoryState.rows
      .map((row) => membersByServerUserId.get(String(row.user_id || "")))
      .filter(Boolean);
    filteredTotal = adminMemberDirectoryState.total;
  } else if (serverDirectoryPending) {
    filtered = [];
    // Keep the last confirmed total while the requested page is loading.
    // Resetting the total to zero normalizes every page click back to page 1.
    filteredTotal = adminMemberDirectoryState.total;
  } else {
    filtered = filteredMembers();
    filteredTotal = filtered.length;
  }
  const filterCopy = memberFilterCopy[state.memberFilter] || memberFilterCopy.active;
  if ($("#memberFilterSummary")) {
    $("#memberFilterSummary").textContent = serverDirectoryPending
      ? `${filteredTotal}명 · ${state.memberListPage + 1}페이지 불러오는 중`
      : `${filteredTotal}${filterCopy.summary}`;
  }
  const hasMemberListFilter = Boolean(
    String(state.memberSearch || "").trim()
    || state.memberCoachFilter !== "all"
    || state.memberTicketFilter !== "all"
    || state.memberTicketGridFilter !== "all"
  );
  if ($("#resetMemberFilters")) $("#resetMemberFilters").hidden = !hasMemberListFilter;
  renderMemberStatusCounts();
  renderMemberFilterSections();
  renderMemberEditorModeBar();
  renderMemberTableViewMode();

  const selectedIndex = filtered.findIndex((member) => member.id === state.selectedMemberId);
  if (!serverDirectoryReady && selectedIndex >= 0) state.memberListPage = Math.floor(selectedIndex / memberListPageSize);
  if (!serverDirectoryPending) {
    state.memberListPage = normalizeDashboardPage(filteredTotal, state.memberListPage, memberListPageSize);
  }
  const visibleMembers = serverDirectoryReady
    ? filtered
    : filtered.slice(
      state.memberListPage * memberListPageSize,
      (state.memberListPage + 1) * memberListPageSize,
    );
  renderDashboardPager("#memberListPager", filteredTotal, state.memberListPage, "member-directory", memberListPageSize);
  renderMemberBulkToolbar(
    visibleMembers,
    serverDirectoryReady || serverDirectoryPending ? null : filtered.map((member) => Number(member.id)),
  );

  const memberRows = $("#memberRows");
  memberRows?.setAttribute("aria-busy", String(serverDirectoryPending));
  const preserveList = options.preserveList === true && memberRows?.children.length;
  if (!preserveList) {
    memberRows.innerHTML = serverDirectoryPending
      ? '<tr><td colspan="16" class="empty-text">서버 회원 목록을 확인하고 있습니다.</td></tr>'
      : visibleMembers.length ? visibleMembers
      .map((member) => {
      const editableTickets = memberDirectoryTickets(member);
      const displayedTickets = (editableTickets.length ? editableTickets : [null])
        .filter((ticket) => memberTicketGridMatches(member, ticket));
      const possibleDuplicateTicketIds = memberPossibleDuplicateTicketIds(editableTickets);
      const renewalOverlapTicketIds = memberRenewalOverlapTicketIds(editableTickets);
      const selectedIds = selectedMemberIdSet();
      const listStatus = memberListStatus(member);
      if (listStatus === "journal") {
        return `<tr class="app-signup-member-row" data-member-id="${member.id}">
          <td colspan="16">
            <article class="app-signup-member-card">
              <button class="app-signup-member-identity" type="button" data-select-member="${member.id}">
                ${avatarMarkup(member, "small")}
                <span><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(maskMemberPhone(member.phone))}</small></span>
              </button>
              <div class="app-signup-member-state">
                ${badge("neutral", "앱가입")}
                <strong>${member.authLinked ? "로그인 연결됨" : "로그인 연결 확인 필요"}</strong>
                <span>회원권·수업 없음</span>
              </div>
              <div class="app-signup-member-actions">
                ${operationsRole() === "admin" && member.serverUserId
                  ? `<button class="small-button primary-button" type="button" data-open-member-management="assign" data-member-management-member-id="${member.id}">수강 등록</button>`
                  : ""}
                ${operationsRole() === "admin" && member.serverUserId && member.authLinked
                  ? `<button class="ghost-button" type="button" data-open-member-management="link_existing" data-member-management-member-id="${member.id}">기존 회원 연결</button>`
                  : ""}
              </div>
            </article>
          </td>
        </tr>`;
      }
      return displayedTickets.map((rowTicket, ticketIndex) => {
        const ticketId = String(rowTicket?.serverTicketId || "");
        const possibleDuplicate = possibleDuplicateTicketIds.has(ticketId);
        const renewalOverlap = renewalOverlapTicketIds.has(ticketId);
        const editingNewTicket = memberAdminEditEnabled
          && Number(state.inlineMemberId) === Number(member.id)
          && String(state.inlineMemberTicketId || "") === ""
          && ticketIndex === 0;
        const editingThisRow = memberAdminEditEnabled
          && Number(state.inlineMemberId) === Number(member.id)
          && String(state.inlineMemberTicketId || "") === ticketId
          && !editingNewTicket;
        if (editingThisRow || editingNewTicket) {
          const editorTicket = editingNewTicket ? null : rowTicket;
          return `<tr class="member-inline-editor-row member-inline-sheet-row" data-member-id="${member.id}" data-member-editor-row="${member.id}" data-member-editor-ticket="${escapeHtml(ticketId)}">
             <td colspan="16">${memberQuickEditorMarkup(member, editorTicket, {
              embedded: true,
              ticketPosition: editingNewTicket ? editableTickets.length + 1 : ticketIndex + 1,
              ticketCount: editableTickets.length,
            })}</td>
          </tr>`;
        }
        const permanentDeleteButton = operationsRole() === "admin"
          && listStatus === "inactive"
          && member.authRole !== "admin"
          && member.serverUserId
          && ticketIndex === 0
            ? `<button class="small-button danger-button member-row-permanent-delete" type="button" data-open-member-management="permanent_delete" data-member-management-member-id="${member.id}">영구 삭제</button>`
            : "";
        const ticketStatus = rowTicket
          ? `<span class="member-ticket-status status-${escapeHtml(window.TennisNoteTicketState?.derive(rowTicket) || rowTicket.status || "unknown")}">${escapeHtml(memberTicketStatusLabel(rowTicket))}</span>`
          : memberStatusBadge(member);
        const paymentGrid = memberTicketPaymentGrid(member, rowTicket);
        const reviewReasons = memberTicketGridReviewReasons(member, rowTicket);
        return `<tr class="member-ticket-table-row ${possibleDuplicate || renewalOverlap ? "is-possible-duplicate" : ""} ${reviewReasons.length ? "is-review-needed" : ""} ${member.id === state.selectedMemberId ? "is-selected" : ""}" data-member-id="${member.id}" data-member-ticket-row="${escapeHtml(ticketId)}" ${reviewReasons.length ? `title="${escapeHtml(reviewReasons.join(" · "))}"` : ""}>
          <td class="row-select-cell member-select-column">${ticketIndex === 0
            ? `<input type="checkbox" data-select-member-row="${member.id}" aria-label="${escapeHtml(member.name)} 선택" ${selectedIds.has(Number(member.id)) ? "checked" : ""} ${operationsRole() !== "admin" ? "disabled" : ""} />`
            : '<span class="member-secondary-ticket-mark" aria-hidden="true">↳</span>'}</td>
          <td class="member-status-column"><div class="member-status-actions">${ticketStatus}${reviewReasons.length ? `<small class="member-grid-review-reason">${escapeHtml(reviewReasons[0])}</small>` : ""}${permanentDeleteButton}</div></td>
          <td class="member-name-column">
            <button class="member-link-button ${possibleDuplicate || renewalOverlap ? "is-possible-duplicate" : ""}" type="button" data-select-member="${member.id}" ${ticketId ? `data-member-ticket="${escapeHtml(ticketId)}"` : ""}>
              ${avatarMarkup(member, "small")}
              <span>${escapeHtml(member.name)}</span>
            </button>
          </td>
          <td class="member-auth-column">${ticketIndex === 0 ? memberAuthStatusMarkup(member) : '<span class="member-table-muted">같은 회원</span>'}</td>
          <td class="member-ticket-column">${memberTicketRowMarkup(member, rowTicket, ticketIndex + 1, editableTickets.length, possibleDuplicate, renewalOverlap)}</td>
          <td class="member-scope-column">${escapeHtml(memberTicketScheduleScopeLabel(rowTicket))}</td>
          <td class="member-coach-column">${escapeHtml(memberTicketCoachLabel(member, rowTicket))}</td>
          <td class="member-partner-column">${escapeHtml(memberTicketPartnerLabel(member, rowTicket))}</td>
          <td class="member-date-column">${escapeHtml(rowTicket?.actualLessonStart || rowTicket?.purchased ? memberDetailDateLabel(rowTicket.actualLessonStart || rowTicket.purchased) : "-")}</td>
          <td class="member-date-column">${escapeHtml(rowTicket?.expires ? memberDetailDateLabel(rowTicket.expires) : "-")}</td>
          <td class="member-usage-column">${rowTicket ? escapeHtml(ticketUsageLabel(rowTicket)) : '<span class="member-table-muted">-</span>'}</td>
          <td class="member-payment-date-column">${escapeHtml(paymentGrid.date)}</td>
          <td class="member-payment-method-column">${memberTicketPaymentStatusMarkup(paymentGrid)}</td>
          <td class="member-payment-amount-column"><span class="member-payment-amount-summary"><strong>${escapeHtml(paymentGrid.amount)}</strong><small>${escapeHtml(memberTicketSettlementGridLabel(rowTicket))}</small></span></td>
          <td class="member-settlement-column">${escapeHtml(memberTicketSettlementGridLabel(rowTicket))}</td>
          <td class="member-actions-column"><div class="member-row-actions">
            <button class="small-button primary-button member-row-manage" type="button" data-select-member="${member.id}" ${ticketId ? `data-member-ticket="${escapeHtml(ticketId)}"` : ""}>확인·수정</button>
            ${operationsRole() === "admin" && member.serverUserId && listStatus !== "inactive" && rowTicket && ["active", "paused"].includes(rowTicket.status)
              ? `<button class="small-button primary-button member-row-ticket-extend" type="button" data-open-member-management="extend" data-member-management-member-id="${member.id}" data-member-management-ticket="${escapeHtml(ticketId)}" aria-label="${escapeHtml(member.name)} ${escapeHtml(getTicketDisplayProduct(rowTicket) || rowTicket.product || "회원권")} 기간 연장">기간 연장</button>`
              : ""}
            ${operationsRole() === "admin" && rowTicket ? `<button class="small-button" type="button" data-open-member-inline="${member.id}" data-member-inline-ticket="${escapeHtml(ticketId)}">회원권 수정</button>` : ""}
            ${operationsRole() === "admin" && !rowTicket ? `<button class="small-button primary-button" type="button" data-open-member-management="assign" data-member-management-member-id="${member.id}">${listStatus === "journal" ? "수강 등록" : "회원권 등록"}</button>` : ""}
            ${operationsRole() === "admin" && listStatus === "journal" && member.authLinked
              ? `<button class="ghost-button" type="button" data-open-member-management="link_existing" data-member-management-member-id="${member.id}">기존 회원 연결</button>`
              : ""}
            ${operationsRole() === "admin" && rowTicket && rowTicket.status !== "voided"
              ? `<button class="small-button danger-button member-row-ticket-delete" type="button" data-open-member-management="force_delete" data-member-management-member-id="${member.id}" data-member-management-ticket="${escapeHtml(ticketId)}" aria-label="${escapeHtml(member.name)} ${escapeHtml(getTicketDisplayProduct(rowTicket) || rowTicket.product || "회원권")} 삭제">회원권 삭제</button>`
              : ""}
            ${operationsRole() === "admin" && ticketIndex === 0 && rowTicket ? `<button class="ghost-button member-add-ticket-button" type="button" data-open-member-management="assign" data-member-management-member-id="${member.id}">+ 다른 회원권</button>` : ""}
          </div></td>
        </tr>`;
      }).join("");
      })
      .join("") : `<tr><td colspan="16" class="empty-text">${filterCopy.empty}</td></tr>`;
    if (!memberRows.children.length) {
      memberRows.innerHTML = '<tr><td colspan="16" class="empty-text">선택한 처리 상태에 해당하는 회원권이 없습니다.</td></tr>';
    }
  } else {
    memberRows.querySelectorAll("tr[data-member-id]").forEach((row) => {
      row.classList.toggle("is-selected", Number(row.dataset.memberId) === Number(state.selectedMemberId));
    });
  }
  if (memberAdminEditEnabled) {
    $("#showChangedMemberRows")?.removeAttribute("hidden");
    const failedButton = $("#showFailedMemberRows");
    if (failedButton) failedButton.hidden = !document.querySelector("[data-member-inline-form].is-save-error");
    applyMemberInlineRowFilter();
  } else {
    memberInlineRowFilter = "all";
  }

  const popover = $("#memberQuickEditPopover");
  if (popover) {
    popover.hidden = true;
    popover.innerHTML = "";
  }

  const detailPanel = $("#memberDetail");
  if (!detailPanel) {
    state.selectedMemberId = null;
    return;
  }
  const detailLayout = detailPanel?.closest(".member-directory-layout");
  const selected = visibleMembers.find((member) => member.id === state.selectedMemberId);
  detailPanel.hidden = !selected;
  detailLayout?.classList.toggle("is-detail-open", Boolean(selected));
  if (!selected) {
    state.selectedMemberId = null;
    detailPanel.innerHTML = "";
  }
  if (selected) {
    const detailEntry = adminMemberDetailEntry(selected);
    if (operationsRole() === "admin" && selected.serverUserId && detailEntry?.status !== "loaded") {
      if (!detailEntry) window.setTimeout(() => void loadAdminMemberDetail(selected), 0);
      detailPanel.innerHTML = detailEntry?.status === "failed"
        ? `<div class="empty-state compact">
            <strong>회원 상세정보를 불러오지 못했습니다.</strong>
            <span>목록은 그대로 사용할 수 있습니다.</span>
            <button class="small-button" type="button" data-retry-member-detail="${escapeHtml(selected.serverUserId)}">다시 불러오기</button>
          </div>`
        : '<div class="empty-state compact"><strong>회원 상세정보 불러오는 중</strong><span>선택한 회원 정보만 안전하게 확인하고 있습니다.</span></div>';
      return;
    }
    const selectedStatus = memberListStatus(selected);
    const selectedHasClosableTickets = memberManagementTickets(selected).some((ticket) => (
      ["active", "paused", "pending_payment"].includes(ticket.status)
    ));
    const selectedRecordCandidate = memberDatabaseRecord(selected, null);
    const selectedTicket = memberCurrentTicket(selected)
      || expiredTickets.find((ticket) => ticket.serverTicketId === selectedRecordCandidate?.current_ticket_id)
      || expiredTickets.find((ticket) => ticketBelongsToMember(ticket, selected))
      || null;
    const selectedRecord = memberDatabaseRecord(selected, selectedTicket);
    const selectedPayment = memberTicketPaymentProjection(selected, selectedTicket);
    const selectedPaymentGrid = memberTicketPaymentGrid(selected, selectedTicket);
    const enrollment = selected.enrollment || {};
    const recentPayment = latestMemberPayment(selected);
    const ticketName = selectedTicket
      ? getTicketDisplayProduct(selectedTicket) || selectedTicket.product
      : selectedStatus === "expired" ? "현재 회원권 없음" : selected.lessonType || "회원권 없음";
    const hasRecordedPayment = Boolean(selectedPayment && (
      selectedPayment.payment_recorded_on
      || selectedPayment.payment_method
      || Number(selectedPayment.payment_amount) > 0
    ));
    const paymentDate = selectedPayment
      ? selectedPayment.payment_recorded_on ? memberDetailDateLabel(selectedPayment.payment_recorded_on) : "미입력"
      : recentPayment ? memberDetailDateLabel(recentPayment.paidAt || recentPayment.verifiedAt || recentPayment.requestedAt) : "없음";
    const paymentSummary = selectedPayment
      ? hasRecordedPayment
        ? `${selectedPayment.payment_method ? paymentMethodLabel(selectedPayment.payment_method) : "미입력"} · ${money.format(Number(selectedPayment.payment_amount) || 0)}원`
        : "미입력"
      : recentPayment
        ? `${paymentMethodLabel(recentPayment.method)} · ${money.format(recentPayment.finalAmount || recentPayment.amount || 0)}원`
        : "결제 이력 없음";
    const lessonStart = selectedTicket
      ? selectedRecord?.lesson_start_on || selectedTicket.actualLessonStart || selectedTicket.purchased || ""
      : "";
    const totalSessions = selectedTicket ? selectedTicket.total ?? selectedRecord?.total_sessions : null;
    const usedSessions = selectedTicket ? selectedTicket.used ?? selectedRecord?.used_sessions : null;
    const remainingSessions = selectedTicket ? selectedTicket.remaining ?? selectedRecord?.remaining_sessions : null;
    detailPanel.innerHTML = `
      <div class="detail-header member-db-header">
        <div class="profile-line large">
          ${avatarMarkup(selected, "large")}
          <div>
            <h2>${escapeHtml(selected.name)}</h2>
            <span>회원 기본정보</span>
          </div>
        </div>
        <div class="member-detail-header-actions">
          ${memberStatusBadge(selected)}
          ${operationsRole() === "admin" ? '<button class="small-button" type="button" data-open-member-management="profile">기본정보 수정</button>' : ""}
          ${operationsRole() === "admin" ? '<button class="ghost-button" type="button" data-open-member-management="app_link">앱 연결</button>' : ""}
          ${operationsRole() === "admin" && selectedStatus === "journal" && selected.authLinked
            ? '<button class="primary-button" type="button" data-open-member-management="link_existing">수강 DB 연결</button>'
            : ""}
          ${operationsRole() === "admin" && selectedHasClosableTickets && !["admin", "coach"].includes(selected.authRole)
            ? '<button class="danger-button" type="button" data-open-member-management="close">회원권·미래수업 종료</button>'
            : ""}
          ${operationsRole() === "admin" && !selectedHasClosableTickets && selectedStatus !== "inactive" && !["admin", "coach"].includes(selected.authRole)
            ? '<button class="ghost-button danger-button" type="button" data-open-member-management="deactivate">삭제회원으로 이동</button>'
            : ""}
          ${operationsRole() === "admin" && selectedStatus === "inactive" && selected.authRole !== "admin"
            ? '<button class="ghost-button danger-button" type="button" data-open-member-management="permanent_delete">영구 삭제</button>'
            : ""}
          <button class="icon-button" type="button" data-close-member-detail aria-label="회원 상세 닫기" title="닫기">×</button>
        </div>
      </div>
      <section class="member-db-section member-db-section--profile">
        <h3>기본 정보</h3>
        <dl class="member-db-grid">
          <div><dt>연락처</dt><dd>${escapeHtml(selected.phone || enrollment.phone || "미입력")}</dd></div>
          <div><dt>출생연도</dt><dd>${escapeHtml(String(selected.birthYear || enrollment.birth_year || "미입력"))}</dd></div>
          <div><dt>거주동</dt><dd>${escapeHtml(selected.neighborhood || enrollment.neighborhood || "미입력")}</dd></div>
          <div><dt>성별</dt><dd>${escapeHtml(memberGenderLabel(selected.gender || enrollment.gender))}</dd></div>
          <div><dt>주사용 손</dt><dd>${escapeHtml(({ right: "오른손", left: "왼손", ambidextrous: "양손" })[selected.dominantHand] || "미입력")}</dd></div>
          <div><dt>백핸드</dt><dd>${escapeHtml(({ two_handed: "투핸드", one_handed: "원핸드" })[selected.backhandStyle] || "미입력")}</dd></div>
          <div><dt>테니스 시작일</dt><dd>${escapeHtml(selected.tennisStartedOn || "미입력")}</dd></div>
          <div><dt>자가/코치 NTRP</dt><dd>${escapeHtml(`${selected.selfNtrp || "-"} / ${selected.coachNtrp || "-"}`)}</dd></div>
          <div class="wide"><dt>테니스 목표</dt><dd>${escapeHtml(selected.tennisGoal || "미입력")}</dd></div>
          <div class="wide"><dt>플레이 스타일·관리 메모</dt><dd>${escapeHtml(selected.playStyleMemo || "미입력")}</dd></div>
        </dl>
      </section>
      <section class="member-db-section member-db-section--lesson">
        <h3>수업·회원권</h3>
        <dl class="member-db-grid">
          <div><dt>담당 코치</dt><dd>${escapeHtml(selected.coach || "미배정")}</dd></div>
          <div><dt>레슨 방식</dt><dd>${escapeHtml(memberManagementLessonMethodLabel(selectedRecord, selectedTicket))}</dd></div>
          <div><dt>레슨 종류</dt><dd>${escapeHtml(memberManagementLessonTypeLabel(selectedRecord?.lesson_type || selectedTicket?.lessonTypeCode))}</dd></div>
          <div><dt>레슨 요일</dt><dd>${escapeHtml(memberManagementLessonDaysLabel(selectedRecord, selectedTicket))}</dd></div>
          <div class="wide"><dt>회원권</dt><dd>${escapeHtml(ticketName)}</dd></div>
          <div><dt>레슨 시작일</dt><dd>${escapeHtml(memberDetailDateLabel(lessonStart))}</dd></div>
          <div><dt>만료일</dt><dd>${selectedTicket ? escapeHtml(memberDetailDateLabel(selectedTicket.expires)) : "없음"}</dd></div>
          <div><dt>총 회차</dt><dd>${selectedTicket ? escapeHtml(memberManagementRecordNumber(totalSessions)) : "-"}</dd></div>
          <div><dt>소진 회차</dt><dd>${selectedTicket ? escapeHtml(memberManagementRecordNumber(usedSessions)) : "-"}</dd></div>
          <div><dt>잔여 회차</dt><dd class="member-remaining-value">${selectedTicket ? escapeHtml(memberManagementRecordNumber(remainingSessions)) : "-"}</dd></div>
        </dl>
        ${renderMemberCoachAssignment(selectedTicket)}
        ${renderMemberTicketLessonSetup(selected, selectedTicket)}
        ${renderMemberGroupAccountSettings(selected, selectedTicket)}
        ${renderMemberManagementControls(selected)}
      </section>
      <section class="member-db-section member-db-section--billing">
        <h3>결제·비고</h3>
        <dl class="member-db-grid">
          <div><dt>결제 상태</dt><dd>${memberTicketPaymentStatusMarkup(selectedPaymentGrid)}</dd></div>
          <div><dt>결제일자</dt><dd>${escapeHtml(paymentDate)}</dd></div>
          <div><dt>결제수단·금액</dt><dd>${escapeHtml(paymentSummary)}</dd></div>
          <div class="wide"><dt>비고</dt><dd>${escapeHtml(selectedRecord ? selectedRecord.admin_note || "없음" : selected.note || "없음")}</dd></div>
        </dl>
        ${operationsRole() === "admin" ? `<div class="member-simple-admin-actions">
          ${selectedTicket ? `<button class="primary-button" type="button" data-open-member-inline="${selected.id}" data-member-inline-ticket="${escapeHtml(selectedTicket.serverTicketId || "")}">회원권·결제 수정</button>` : `<button class="primary-button" type="button" data-open-member-management="assign" data-member-management-member-id="${selected.id}">회원권 등록</button>`}
          <button class="ghost-button" type="button" data-jump="billing">결제·환불 전체보기</button>
        </div>` : ""}
      </section>
      ${renderMemberApprovalCard(selected)}
      ${renderMemberEnrollmentDetails(selected)}
      <details class="member-admin-more member-technical-details">
        <summary>앱 계정 관리 · ${escapeHtml(memberAuthConnection(selected).summary)}</summary>
        ${renderMemberAuthLinkCard(selected)}
      </details>
    `;
  }
}

function renderScheduleMemberSearch() {
  const input = $("#adminScheduleMemberSearch");
  const clearButton = $("#clearAdminScheduleMemberSearch");
  const result = $("#adminScheduleMemberSearchResult");
  if (!input || !result) return;
  if (input.value !== state.scheduleMemberSearch) input.value = state.scheduleMemberSearch || "";
  const keyword = normalizedScheduleMemberSearch(state.scheduleMemberSearch);
  if (clearButton) clearButton.hidden = !keyword;
  if (!keyword) {
    result.innerHTML = "";
    return;
  }
  const matches = scheduleMemberSearchMatches();
  const currentWeekMatches = matches.filter((lesson) => lessonMatchesActiveScheduleWeek(lesson, lesson.day));
  const resultLessons = (currentWeekMatches.length ? currentWeekMatches : matches).slice(0, 6);
  result.innerHTML = matches.length
    ? `<span>${currentWeekMatches.length ? `현재 주 ${currentWeekMatches.length}건` : `다른 주 ${matches.length}건`}</span>${resultLessons.map((lesson) => `<button type="button" data-jump-schedule-date="${escapeHtml(lesson.lessonDate || "")}" data-jump-schedule-day="${escapeHtml(lesson.day || "")}" data-jump-schedule-lesson="${escapeHtml(String(lesson.id || ""))}">${escapeHtml(lesson.lessonDate || lesson.day)} · ${escapeHtml(lesson.time)} · ${escapeHtml(getCoachName(lesson.coachId))}</button>`).join("")}`
    : "<span>일치하는 수업이 없습니다.</span>";
}

function renderCurrentLessonMembers(lesson = null) {
  const target = $("#lessonCurrentMembers");
  if (!target) return;
  const selectedTicket = getSelectedTicket();
  const participantNames = lesson
    ? getLessonParticipantNames(lesson)
    : ticketParticipantNames(selectedTicket);
  target.hidden = !participantNames.length;
  target.innerHTML = participantNames.length
    ? `<span class="lesson-participant-heading">${participantNames.length === 2 ? "2대1 참가자" : "수업 참가자"}</span><span class="lesson-participant-list">${participantNames.map((name, index) => `<span class="lesson-participant-row"><small>참가자 ${index + 1}</small><strong>${escapeHtml(name)}</strong></span>`).join("")}</span>`
    : "";
}

async function showChecks08(queue, client, branch, branches, current, refresh) {
  const section = document.createElement("section");
  section.setAttribute("role","status");
  section.textContent = "지점 확인 요청 조회 중";
  queue.append(section);
  const controller = new AbortController();
  const options = {signal:controller.signal};
  const observer = new MutationObserver(check);
  const timer = window.setInterval(check,300);
  function discard() {
    if (controller.signal.aborted) return;
    controller.abort();
    observer.disconnect();
    window.clearInterval(timer);
    for (const input of section.querySelectorAll("input")) input.value = "";
    section.replaceChildren();
    if (section.isConnected && current()) {
      section.textContent = "지점 확인 요청은 위의 새로 조회 버튼으로 다시 확인해 주세요.";
    } else section.remove();
  }
  function live() {
    if (controller.signal.aborted || !section.isConnected || document.hidden ||
        navigator.onLine === false || !current() ||
        section.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    for (let el=section; el; el=el.parentElement) {
      const style=getComputedStyle(el);
      if (style.display==="none" || style.visibility==="hidden") return false;
    }
    return true;
  }
  function check() {
    if (!live()) discard();
  }
  document.addEventListener("visibilitychange",check,options);
  window.addEventListener("offline",discard,options);
  window.addEventListener("pagehide",discard,options);
  window.addEventListener("storage",check,options);
  for (let el=section; el; el=el.parentElement) {
    observer.observe(el,{childList:true,attributes:true,attributeFilter:["hidden","inert","aria-hidden","class","style"]});
  }
  if (!live()) return discard();
  try {
    const rows = await client.rpc("tn_check08_admin",{target_branch_id:branch || null},
      {requireCurrentSession:true,retryAuth:false});
    if (!live()) return discard();
    if (!Array.isArray(rows) || !branches || !rows.every(row =>
      branches.some(b=>b.id===row.branchId) && (!branch || branch===row.branchId) &&
      /^[a-f0-9-]{36}$/.test(row.id))) throw Error();
    section.textContent = "지점 확인 대기 " + rows.length + "건";
    for (const row of rows) {
      const item = document.createElement("p");
      item.className = "branch-check08";
      item.style.cssText = "display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-width:0;overflow-wrap:anywhere";
      item.textContent = row.label + " · 접수 " + row.id.slice(0,8) + " · " + row.masked + " · 끝 " + row.last4 +
        " · " + new Date(row.created).toLocaleDateString("ko-KR") + " · 본인과 원장을 대면 대조한 후 입력하세요. 가입 번호만 정정되며 연결 승인은 별도입니다.";
      const field = (label,type) => {
        const input = document.createElement("input");
        input.placeholder = label;
        input.setAttribute("aria-label",label);
        input.autocomplete = "off";
        input.setAttribute("data-tn-draft-ignore","");
        input.type = type;
        input.className = type === "tel" ? "branch-check08-phone" : "branch-check08-code";
        input.style.cssText = "min-height:44px;width:min(100%,22rem);min-width:0;box-sizing:border-box";
        input.maxLength = type === "tel" ? 13 : 8;
        item.append(input);
        return input;
      };
      const code = field("회원 화면 확인 코드","text");
      const phone = field("원장에 등록된 휴대전화 번호","tel");
      const note = document.createElement("span");
      item.append(note);
      let busy = false;
      function action(label, sendBack) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "small-button branch-check08-action";
        button.style.cssText = "min-height:44px;width:min(100%,22rem);min-width:0;box-sizing:border-box;white-space:normal";
        button.textContent = label;
        button.onclick = async () => {
          if (!live() || busy) return;
          const digits = phone.value.replace(/[ -]/g,"");
          if (!sendBack && (!/^[0-9a-f]{8}$/.test(code.value) || !/^01[0-9]{8,9}$/.test(digits))) {
            note.textContent = "코드 8자리와 등록 번호를 확인하세요.";
            return;
          }
          busy = true;
          const args = {target_branch_id:row.branchId,finish_id:row.id,return_request:sendBack,
            check_code:sendBack?null:code.value, registered_phone:sendBack?null:digits};
          phone.value = code.value = "";
          try {
            await client.rpc("tn_check08_admin",args,{requireCurrentSession:true,retryAuth:false});
            if (live()) await refresh();
          } catch {
            if (live()) note.textContent = "처리 결과가 확인되지 않았습니다. 먼저 위에서 새로 조회하세요. 같은 접수번호가 남아 있으면 담당 지점과 회원 화면의 코드, 원장 번호를 대조하세요. 정보가 다르면 재확인 요청을 선택하세요.";
          } finally {busy = false;}
        };
        item.append(button);
      }
      action("본인 확인 후 번호 반영",false);
      action("재확인 요청",true);
      section.append(item);
    }
  } catch {
    if (live()) section.textContent = "지점 확인 요청 건수는 확인되지 않았습니다. 담당 지점을 선택하고 위에서 새로 조회해 주세요.";
  }
}
