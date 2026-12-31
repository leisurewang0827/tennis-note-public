// 대시보드 화면을 그리는 함수들.
//
// app.js 에서 본문 그대로 옮겨왔다. 전역 함수 선언이라 호출부는 예전과 같고
// renderAll() 도 그대로 이 함수들을 부른다.
// DOM 을 만지므로 domain/ 과 달리 단위 테스트 대상은 아니다.

function renderFrontDeskQueue(desk, admin, showBilling) {
  let queue = desk.querySelector(".front-desk-queue");
  if (!queue) {
    queue = document.createElement("section");
    queue.className = "front-desk-queue";
    queue.setAttribute("aria-label", "오늘 운영 바로가기");
    desk.append(queue);
  }
  const visible = admin && adminLayoutSettings.dashboardMode === "summary"
    && !adminLayoutSettings.hiddenGroups.includes("metrics")
    && !adminLayoutSettings.hiddenGroups.includes("operations");
  queue.hidden = !visible;
  if (!visible) { queue.replaceChildren(); queue.renderedContent = ""; return; }
  const today = currentBillingMonthKst();
  const locked = isAdminLockActive() && adminLockSettings.lockedViews.includes("billing") && !isAdminUnlocked();
  const ready = showBilling && !locked && deskPaymentState807() === "rows";
  const items = ready ? deskBranchPayments() : [];
  const pending = ready ? billingGroupsForMonth(items.filter(item => billingOperationalMonthMatches(item, today))).deposit.length : 0;
  const previous = ready ? billingPreviousMonthOptions(items, today, "") : new Map();
  const waiting = locked ? "잠금 해제 후 확인" : serverPaymentSyncState.loading ? "확인 중" : "자료 확인 필요";
  const lessons = deskReadable("schedule") && !adminLayoutSettings.hiddenWidgets.includes("metric-lessons");
  const lessonCount = adminDemoMode || (state.liveScheduleLoaded && !state.liveScheduleLoading && !String(state.liveScheduleMessage || "").startsWith("실서버 시간표 확인 실패"))
    ? adminTodayLessonRows().length + "회" : "확인 중";
  const markup = (showBilling ? `
    <button type="button" data-desk-deposit><span>이번 달 입금 확인</span><strong>${ready ? pending + "건" : waiting}</strong></button>
    <label><span>지난 미처리</span><select aria-label="지난 미처리 월과 상태 선택" ${previous.size ? "" : "disabled"}>
      <option value="">${!ready ? waiting : previous.size ? "월·상태별 건수 보기" : "없음"}</option>
      ${[...previous].map(([key, label]) => `<option value="${escapeHtml(key)}">${escapeHtml(label)}</option>`).join("")}
    </select></label>` : "") + (lessons ? `
    <button type="button" data-desk-lessons><span>오늘 수업</span><strong>${lessonCount}</strong></button>` : "");
  const context = deskScope();
  queue.renderedContent = markup;
  queue.innerHTML = markup;
  queue.querySelector("[data-desk-lessons]")?.addEventListener("click", () => $("#metricLessons")?.parentElement?.click());
  const open = (month, filter) => {
    const groups = ready && deskPaymentState807() === "rows" && month ? billingGroupsForMonth(items.filter(item => billingOperationalMonthMatches(item,month))) : null;
    deskOpenBilling(context, month, filter, groups?.[filter]?.length ?? null);
  };
  queue.querySelector("[data-desk-deposit]")?.addEventListener("click", () => open(today, "deposit"));
  queue.querySelector("select")?.addEventListener("change", event => {
    const [month, filter] = event.target.value.split("|");
    event.target.value = "";
    open(month, filter);
  });
}

function renderDashboardFrontDesk() {
  const desk = $("#dashboardFrontDesk");
  if (!desk) return;
  const admin = operationsAccessReady() && operationsRole() === "admin";
  if (deskList && (deskList.context !== deskScope() || !deskReadable(deskList.view || (deskList.key === "records" ? "notes" : "schedule")) ||
      ((deskList.key === "records" || deskList.view === "billing") && deskPaymentState807() !== "rows"))) deskClearList();
  desk.hidden = !admin;
  const sales = $("#dashboardSales");
  sales.hidden = !admin || !operationsViewAllowed("billing")
    || adminLayoutSettings.hiddenGroups.includes("metrics")
    || adminLayoutSettings.hiddenWidgets.includes("metric-payments");
  renderFrontDeskQueue(desk, admin, !sales.hidden && !!deskScope());
  sales.hidden ||= !deskCan("sales.total") || !deskScope();
  const amount = $("#dashboardSalesAmount");
  amount.textContent = "확인 중";
  if (sales.hidden) { sales.onclick = null; return; }
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(state.billingMonth) ? state.billingMonth : currentBillingMonthKst();
  $("#dashboardSalesMonth").textContent = billingMonthLabel(month);
  const context = deskScope();
  sales.onclick = () => deskOpenBilling(context,month,"sales");
  if (isAdminLockActive() && adminLockSettings.lockedViews.includes("billing") && !isAdminUnlocked()) {
    amount.textContent = "잠금 해제 후 확인";
  } else if (deskPaymentState807() === "rows") {
    const { monthPaidAmount, excluded } = billingMonthSales(deskBranchPayments(), month);
    amount.textContent = deskSalesAmountLabel(monthPaidAmount,excluded);
  } else if (deskPaymentState807() !== "loading") {
    amount.textContent = "결제 내역 확인 필요";
  }
}

function renderDashboard() {
  renderDashboardFrontDesk();
  const dashboardReady = dashboardOperationalDataReady();
  const branchMembers = operationBranchMembers();
  const branchCoaches = operationBranchCoaches();
  const branchLessons = operationBranchLessons();

  const todayLessonRows = adminTodayLessonRows()
    .slice(0, 5);
  $("#todayLessons").innerHTML = !dashboardReady
    ? '<p class="dashboard-loading-row" role="status">오늘 수업을 불러오는 중입니다.</p>'
    : todayLessonRows.length
      ? todayLessonRows.map(
      (lesson) => `
        <article class="lesson-item duration-${durationTone(lesson)}">
          <div class="time-chip">${lesson.time}</div>
          <div>
            <strong>${lesson.member}</strong>
            <span>${lesson.day}요일 · ${getCoachName(lesson.coachId)} · ${lessonTypeLabel(lesson)}</span>
          </div>
          ${durationBadge(lesson)}
          ${badge(lesson.status, getLessonStatusLabel(lesson))}
        </article>`,
      ).join("")
      : '<p class="empty-text">오늘 예정된 수업이 없습니다.</p>';


  const reportTarget = $("#dashboardReportSummary");
  if (reportTarget) {
    reportTarget.classList.toggle("is-loading", !dashboardReady);
    reportTarget.setAttribute("aria-busy", String(!dashboardReady));
    const recordGroups = adminRecordGroups();
    const records = deskVisibleRecords(recordGroups);
    const liveReportMetrics = [
      { label: "활성 회원", value: `${branchMembers.filter((member) => member.status === "active").length}명`, detail: "회원권 기준", tone: "" },
      { label: "현재 주 수업", value: `${branchLessons.length}개`, detail: "레슨표 기준", tone: "calm" },
      { label: "완료 기록", deskRecord:true, value: records ? `${records.done.length}건` : "—", detail: deskRecordSummary(records), tone: records && records.issue.some(row => deskRecordKind(row).endsWith("오류")) ? "warning" : "" },
      { label: "활성 코치", value: `${branchCoaches.filter((coach) => coach.status === "active").length}명`, detail: "승인된 코치 권한 기준", tone: "accent" },
    ];
    reportTarget.innerHTML = (adminDemoMode ? reportMetrics.slice(0, 4) : liveReportMetrics)
      .map(
        (item) => `
          <article>
            <span>${item.label}</span>
            <strong>${dashboardReady ? item.value : "—"}</strong>
            <small${item.deskRecord ? " data-desk-record-detail" : ""}>${dashboardReady ? item.detail : "최신 자료를 불러오는 중"}</small>
          </article>`,
      )
      .join("");
  }
  renderDashboardNoticeSummary();
}

function renderDashboardPager(selector, total, page, kind, pageSize = dashboardPageSize) {
  const target = $(selector);
  if (!target) return;
  const pageCount = Math.ceil(total / pageSize);
  const currentPage = normalizeDashboardPage(total, page, pageSize);
  target.hidden = pageCount <= 1;
  target.innerHTML = pageCount <= 1
    ? ""
    : `
      <button class="dashboard-page-number pager-nav-button" type="button" data-dashboard-page="${kind}" data-dashboard-page-index="${currentPage - 1}" aria-label="이전 페이지" ${currentPage === 0 ? "disabled" : ""}>&lsaquo;</button>
      ${compactDashboardPageIndexes(pageCount, currentPage)
        .map((index) =>
          index === "ellipsis"
            ? '<span class="dashboard-page-ellipsis" aria-hidden="true">&hellip;</span>'
            : `<button class="dashboard-page-number ${index === currentPage ? "is-current" : ""}" type="button" data-dashboard-page="${kind}" data-dashboard-page-index="${index}" aria-label="${index + 1}페이지" ${index === currentPage ? 'aria-current="page"' : ""}>${index + 1}</button>`,
        )
        .join("")}
      <button class="dashboard-page-number pager-nav-button" type="button" data-dashboard-page="${kind}" data-dashboard-page-index="${currentPage + 1}" aria-label="다음 페이지" ${currentPage === pageCount - 1 ? "disabled" : ""}>&rsaquo;</button>
    `;
}

function deskCan(operation) {
  if (!["payment.collect", "refund.approve", "sales.total", "settlement.read"].includes(operation)) return false;
  if (adminLocalPreviewMode) return true;
  if (!deskReadable("billing")) return false;
  if (typeof adminAccess !== "undefined" && adminAccess?.can?.(operation) !== true) return false;
  if (operation === "settlement.read") return adminSettlementHistoryAccessReady();
  if (operation === "refund.approve") return adminPaymentCancelReady();
  return adminApprovalReady();
}

function deskScope() {
  if (!operationsAccessReady() || operationsRole() !== "admin") return "";
  const subject = adminOperationsSubject();
  const branch = activeOperationBranchId();
  if (adminLocalPreviewMode) return JSON.stringify([subject,branch,operationsRole(),"preview"]);
  const auth = adminImportAuthState;
  const proof = auth.deskProof;
  if (!branch || !subject || !adminApprovalReady() || auth.loading || !auth.loaded ||
      !auth.profile?.id || auth.profile.status !== "active" || !auth.deskVerifiedSerial ||
      auth.deskVerifiedSerial !== adminProfileReadSerial || proof?.serial !== auth.deskVerifiedSerial ||
      proof.client !== window.TennisNoteDataClient || proof.subject !== subject || proof.profile !== auth.profile ||
      (proof.branch && proof.branch !== branch) ||
      !state.liveScheduleLoaded || !Array.isArray(adminLiveDataState.branches)) return "";
  const sites = adminLiveDataState.branches.filter(site => site?.status === "active");
  if (sites.length !== 1 || sites[0].id !== branch) return "";
  if (!proof.branch) proof.branch = branch; // bind an already selected branch, never choose one
  const extra = typeof adminAccess === "undefined" ? "" : adminAccess?.cacheScope?.();
  if (typeof adminAccess !== "undefined" && !extra) return "";
  return JSON.stringify([subject,auth.profile.id,branch,operationsRole(),extra]);
}

function deskReadable(view) {
  return Boolean(deskScope() && operationsViewAllowed(view) &&
    !(isAdminLockActive() && adminLockSettings.lockedViews.includes(view) &&
      (adminPinNeedsSetup() || !isAdminUnlocked())));
}

function deskBranchPayments() {
  if (deskPaymentState807() !== "rows") return [];
  const branch = activeOperationBranchId();
  return operationBranchBillings().filter(item => adminDemoMode || (branch && item.branchId === branch));
}

function deskRecordKind(record) {
  if (record.group === "issue") {
    if (record.source === "수업 피드백" && record.deskDeductionMismatch) return "차감 오류";
    if (record.source === "회원권 점검" || record.source === "1:2 연결 점검") return "연결 점검";
    return "기록 오류";
  }
  if (record.group === "pending") return ({payment:"회원권 연결", makeup:"변경·보강 요청",
    lesson:"출결 미처리", feedback:"피드백 요청"})[record.pendingType] || "운영 요청";
  if (record.source === "피드백 미작성") return "피드백 미작성";
  if (record.source === "수업 피드백") return "피드백 초안";
  return record.source === "회원 피드" ? "회원 운동일지" : "피드백 요청";
}

function deskVisibleRecords(groups) {
  if (!deskReadable("notes")) return null;
  const branch = activeOperationBranchId();
  const canReadBilling = deskPaymentState807() === "rows";
  const visible = row => (row.pendingType !== "payment" || canReadBilling) &&
    (!row.branchId || row.branchId === branch);
  return {
    pending:groups.pending.filter(visible), feedback:groups.feedback.filter(visible),
    issue:groups.issue.filter(visible), done:groups.done.filter(visible)
  };
}

function deskRecordSummary(groups) {
  if (!groups) return "잠금 해제 후 확인";
  const errors = groups.issue.filter(row => deskRecordKind(row) !== "연결 점검").length;
  return "운영 요청 " + groups.pending.length + " · 피드·작성 " + groups.feedback.length + " · 오류 " + errors;
}

function deskRecordRows(groups, now) {
  const records = deskVisibleRecords(groups);
  if (!records) return [];
  const rows = [...records.pending,...records.feedback,...records.issue]
    .map(row => ({ kind:deskRecordKind(row), title:row.member, detail:row.title, tab:row.group }));
  // Attendance is a separate lesson axis. Do not infer it by counting unwritten feedback.
  if (deskReadable("schedule")) {
    for (const lesson of operationBranchLessons()) {
      const end = lessonEndTimestamp(lesson);
      if (lesson.serverStatus === "scheduled" && end > 0 && end <= now && !lesson.oneDayBooking)
        rows.push({kind:"출결 미처리",title:lesson.member,detail:lesson.lessonDate + " " + lesson.time,tab:"schedule"});
    }
    for (const ticket of unassignedRegularTickets()) rows.push({
      kind:"시간표 배정",title:ticket.member,detail:ticket.product,tab:"schedule"
    });
  }
  return rows;
}

function renderDeskMetrics(setMetric, groups, ready) {
  const context = deskScope();
  if (!context) {
    deskClearList();
    for (const id of ["#metricLessons","#metricMakeups","#metricNotes","#metricBilling"]) {
      setMetric(id,0,"",false);
      const button = $(id)?.parentElement;
      if (button) button.onclick = null;
    }
    return;
  }
  const now = Date.now();
  const today = adminLocalDateKey(new Date(now));
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(state.billingMonth) ? state.billingMonth : currentBillingMonthKst();
  const schedule = deskReadable("schedule");
  const data = {
    lessons: schedule ? adminTodayLessonRows().map(row => ({kind:"오늘 수업",title:row.member,
      detail:[row.time,getCoachName(row.coachId),lessonTypeLabel(row)].join(" · ")})) : [],
    changes: schedule ? pendingLessonChangeApprovals().map(row => ({kind:"변경 승인",title:row.member,
      detail:[row.original,row.requested].filter(Boolean).join(" → ")})) : [],
    records: deskReadable("notes") ? deskRecordRows(groups, now) : [],
  };
  const canCount = {lessons:schedule,changes:schedule && (adminDemoMode || !adminScheduleV2ApprovalUnavailable()),
    records:deskReadable("notes")};
  const paymentReady = deskPaymentState807() === "rows";
  const pending = paymentReady ? billingGroupsForMonth(deskBranchPayments()
    .filter(item => billingOperationalMonthMatches(item,month))).pending : [];
  const errors = data.records.filter(row => row.kind.endsWith("오류")).length;
  setMetric("#metricLessons",data.lessons.length,today,canCount.lessons);
  setMetric("#metricMakeups",data.changes.length,"접수된 승인 요청",canCount.changes);
  setMetric("#metricNotes",errors,"대기·점검은 별도 보기",canCount.records);
  setMetric("#metricBilling",pending.length,month + " · 지난 미처리 별도",paymentReady);
  const notes = $("#metricNotes")?.parentElement;
  notes?.classList.toggle("warning",Boolean(ready && errors));
  notes?.classList.toggle("accent",false);
  const stamp = new Date(now).toLocaleTimeString("ko-KR",{timeZone:"Asia/Seoul",hour12:false});
  for (const [key,rows] of Object.entries(data)) {
    const button = document.querySelector('[data-dashboard-widget="metric-' + key + '"]');
    if (!button) continue;
    button.onclick = () => {
      if (context !== deskScope()) return;
      const destination = key === "records" ? "notes" : "schedule";
      if (!ready || !canCount[key] || !deskReadable(destination)) { setView(destination); return; }
      deskShowList({context,key,rows,stamp,today,button},key === "records" ? "오류" : "");
    };
  }
  const billing = $("#metricBilling")?.parentElement;
  if (billing) billing.onclick = () => deskOpenBilling(context,month,"pending",paymentReady && deskPaymentState807() === "rows" ? pending.length : null);
  if (deskList && (deskList.context !== context || !ready || !canCount[deskList.key])) deskClearList();
  else if (deskList) deskShowList({...deskList,rows:data[deskList.key],stamp,today},deskList.filter,true);
}

let deskList = null;
function deskClearList() {
  deskList = null;
  const host = $("#deskList");
  if (host) { host.replaceChildren(); host.hidden = true; }
}

function deskShowList(snapshot,filter,refresh=false) {
  const {context,key,rows,stamp,today,button} = snapshot;
  const destination = snapshot.view || (key === "records" ? "notes" : "schedule");
  if (destination === "billing" && deskPaymentState807() !== "rows") return deskClearList();
  const host = $("#deskList");
  if (!host || context !== deskScope() || !deskReadable(destination) || state.view !== "dashboard") return deskClearList();
  if (!deskList && !refresh && deskNav.at(-1)?.target !== "list") deskRemember("list",button);
  deskList = {...snapshot,filter};
  const labels = key === "records" ? ["오류","회원권 연결","시간표 배정","변경·보강 요청","출결 미처리",
    "피드백 미작성","피드백 초안","차감 오류",...rows.map(row => row.kind)] : [];
  if (key === "records" && filter) labels.push(filter);
  const match = (row,label) => label === "오류" ? row.kind.endsWith(label) : row.kind === label;
  const entries = rows.filter(row => !filter || match(row,filter));
  const title = filter || (key === "task" ? rows[0].kind : key === "lessons" ? "오늘 수업" : "변경 승인");
  const savedFocus = host.contains(document.activeElement) ? document.activeElement.tagName : "";
  host.hidden = false;
  host.replaceChildren();
  const element = (tag,text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    host.append(node);
    return node;
  };
  const heading = element("h2",title + " · 전체 " + entries.length + "건");
  heading.tabIndex = -1;
  element("small",[activeOperationBranchName(),key === "lessons" ? today : "불러온 전체 기간",stamp + " 기준"].join(" · "));
  const back = element("button","대시보드로 돌아가기");
  back.type = "button"; back.className = "ghost-button";
  back.onclick = deskBack;
  if (labels.length) {
    const select = element("select","");
    select.setAttribute("aria-label","기록과 요청 구분");
    for (const label of new Set(labels)) select.add(new Option(label + " " + rows.filter(row => match(row,label)).length + "건",label));
    select.value = filter;
    select.onchange = () => deskShowList(snapshot,select.value,true);
    element("small","출결은 수업별, 피드백은 참여자별입니다. 차감 오류는 최종 기록과 차감 결과가 다를 때만 표시합니다.");
    if (savedFocus === "SELECT") select.focus({preventScroll:true});
  }
  const list = element("ul","");
  for (const row of entries) {
    const li = document.createElement("li");
    li.textContent = [row.kind,row.title,row.detail].filter(Boolean).join(" · ");
    list.append(li);
  }
  if (!entries.length) element("p","해당 내역이 없습니다.");
  const tab = entries[0]?.tab;
  const view = tab === "schedule" ? "schedule" : destination;
  const open = element("button",({schedule:"레슨시간표",billing:"결제 내역",members:"회원관리",notes:"출결·차감 관리"})[view] + " 열기");
  open.type = "button"; open.className = "ghost-button";
  open.onclick = () => {
    if (context !== deskScope() || !deskReadable(view)) return deskClearList();
    const destinationEntry = deskRemember(view,button);
    destinationEntry.drill = {key,filter,task:button.dataset.deskTask || ""};
    if (view === "notes" && key === "records") Object.assign(state,{recordFilter:filter === "오류" ? "issue" : tab || "pending",
      recordCoachFilter:"all",recordSearch:"",recordPendingType:"all",recordPage:0});
    setView(view,{billingRepairContext:key === "task" && title === "회원권 연결 확인"});
    if (key === "lessons" && state.view === "schedule") goToAdminScheduleToday();
  };
  if (!refresh) { heading.focus({preventScroll:true}); host.scrollIntoView({block:"nearest"}); }
}
