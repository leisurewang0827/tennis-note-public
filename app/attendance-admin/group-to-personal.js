(() => {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const date = /^\d{4}-\d{2}-\d{2}$/;
  const element = (tag, text, classes) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (classes) node.className = classes;
    return node;
  };
  const button = (label, classes) => {
    const result = element("button", label, classes);
    result.type = "button";
    return result;
  };
  const visible = () => !adminLocalPreviewMode && operationsRole() === "admin" && operationsAccessReady();
  let openOperation = null;

  function renderField(list, labelText, control) {
    const label = element("label", "", "form-field");
    label.append(element("span", labelText), control);
    list.append(label);
    return control;
  }

  function seoulDay() {
    const parts = new Intl.DateTimeFormat("en", {timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts();
    const byType = Object.fromEntries(parts.map(part=>[part.type,part.value]));
    return `${byType.year}-${byType.month}-${byType.day}`;
  }

  function contractFields(member, products, offline) {
    const box = element("fieldset", "", "group-personal-contract");
    box.append(element("legend", member.name));
    const fields = element("div", "", "group-personal-fields");
    const product = element("select");
    const prompt = element("option", "상품 선택");
    prompt.value = "";
    product.append(prompt);
    for (const item of products) {
      const opt = element("option", item.name);
      opt.value = item.id;
      product.append(opt);
    }
    product.required = true;
    const input = (title, type, max) => {
      const field = element("input");
      field.type = type;
      field.required = true;
      if (type === "number") {
        field.min = title === "계약 총횟수" ? "1" : "0";
        field.max = String(max);
        field.step = "1";
        field.inputMode = "numeric";
      }
      return renderField(fields, title, field);
    };
    renderField(fields, "개인권 상품", product);
    const starts = input(offline ? "앱 이용 시작일" : "개인권 시작일", "date");
    const expires = input("이용 종료일", "date");
    const total = input("계약 총횟수", "number", 1000);
    if (offline) {
      starts.value = seoulDay();
      starts.readOnly = true;
      const remaining = input("이관할 잔여 횟수", "number", 1000);
      box.append(fields);
      return {box,read:() => ({userId:member.userId,productId:product.value,startsOn:starts.value,
        expiresOn:expires.value,total:total.valueAsNumber,remaining:remaining.valueAsNumber,
        basis:"offline_balance",operatorConfirmed:true})};
    }
    const used = input("사용횟수", "number", 1000);
    const file = label => {
      const field = element("input");
      field.type = "file";
      field.required = true;
      const item = renderField(fields, label, field);
      item.closest("label").classList.add("group-personal-evidence");
      return item;
    };
    const contract = file("계약 근거 파일");
    const usage = file("출석·차감 근거 파일");
    box.append(fields);
    return { box, read: () => ({ userId: member.userId, productId: product.value, startsOn: starts.value,
      expiresOn: expires.value, total: total.valueAsNumber, used: used.valueAsNumber }),
      evidence: () => [contract.files[0],usage.files[0]] };
  }

  function validContract(row) {
    const balance = row.basis === "offline_balance" ? row.remaining : row.used;
    return uuid.test(row.productId) && date.test(row.startsOn) && date.test(row.expiresOn)
      && row.startsOn <= row.expiresOn && Number.isInteger(row.total) && row.total >= 1 && row.total <= 1000
      && Number.isInteger(balance) && balance >= 0 && balance <= row.total;
  }

  const usedCount = row => row.basis === "offline_balance" ? row.total-row.remaining : row.used;
  const remainingCount = row => row.basis === "offline_balance" ? row.remaining : row.total-row.used;

  const hex = value => Array.from(value,byte=>byte.toString(16).padStart(2,"0")).join("");
  const hashFile = async file => hex(new Uint8Array(await window.crypto.subtle.digest("SHA-256",await file.arrayBuffer())));

  const groupScopes = new WeakMap();
  const profileRoot = document.getElementById("memberManagementModal");

  function groupScopeCurrent(section, source) {
    const scope = groupScopes.get(section);
    return !!scope && visible() && state.view === "members" && !profileRoot?.hidden
      && scope.client === window.TennisNoteDataClient && scope.branch === activeOperationBranchId()
      && scope.token === scope.client.getSession?.()?.access_token
      && scope.memberId === String(memberManagementModalState.memberId)
      && memberManagementModalState.action === "profile" && scope.sources.get(source) > Date.now();
  }

  async function loadGroupScope() {
    if (!visible() || state.view !== "members" || profileRoot?.hidden || memberManagementModalState.action !== "profile") return;
    const section = profileRoot?.querySelector("[data-group-personal-profile]");
    if (!section || groupScopes.has(section)) return;
    const memberId = section.dataset.groupPersonalProfile;
    if (memberId !== String(memberManagementModalState.memberId)) return;
    const member = members.find(item => String(item.id) === memberId);
    const client = window.TennisNoteDataClient;
    const branch = activeOperationBranchId();
    const token = client?.getSession?.()?.access_token;
    if (!uuid.test(member?.serverUserId) || !uuid.test(branch) || !token) return;
    const scope = {client, branch, token, memberId, sources: new Map()};
    groupScopes.set(section, scope);
    let result;
    try {
      result = await client.rpc("tn_admin_group_personal_ready", {
        target_branch_id:branch,target_member_id:member.serverUserId,
      }, {requireCurrentSession:true,retryAuth:false});
    } catch {
      return;
    }
    if (!section.isConnected || result?.ready !== true || !Array.isArray(result.scopes)) return;
    for (const item of result.scopes) {
      if (uuid.test(item?.sourceTicketId)) scope.sources.set(item.sourceTicketId, Date.parse(item.expiresAt));
    }
    for (const row of section.querySelectorAll("[data-group-personal-candidate]")) {
      const source = row.dataset.groupPersonalCandidate;
      if (!groupScopeCurrent(section,source)) continue;
      const action = button("개인권 이관","small-button ghost-button");
      action.dataset.groupToPersonalTicket = source;
      action.dataset.groupToPersonalMember = memberId;
      row.append(action);
      row.hidden = false;
      section.hidden = false;
    }
  }

  if (profileRoot) {
    new MutationObserver(() => { void loadGroupScope(); })
      .observe(profileRoot,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden"]});
  }

  async function open(buttonNode) {
    if (!visible() || openOperation || !uuid.test(buttonNode.dataset.groupToPersonalTicket)) return;
    const target = buttonNode.dataset.groupToPersonalTicket;
    const profileForm = buttonNode.closest("#memberManagementForm");
    const profile = profileForm?.closest("#memberManagementModal");
    const memberId = buttonNode.dataset.groupToPersonalMember;
    const matchingMembers = members.filter(member => String(member.id) === memberId);
    if (matchingMembers.length !== 1) return;
    const member = matchingMembers[0];
    const ticket = memberManagementTickets(member).find(item => item.serverTicketId === target);
    if (!memberGroupConversionEligible(member,ticket)) return;
    const expectedOwners = [...ticket.participantUserIds];
    const conversionOwnersMatch = rows => Array.isArray(rows) && rows.length === 2
      && expectedOwners.every(id => rows.some(row => row?.userId === id));
    const profileCurrent = () => state.view === "members" && buttonNode.isConnected
      && !!profile && !profile.hidden && document.getElementById("memberManagementForm") === profileForm
      && memberManagementModalState.action === "profile" && memberManagementModalState.memberId === member.id
      && memberManagementModalState.purchaseTargetUserId === member.serverUserId
      && !profileForm.dataset.purchaseSubmitting && !window.TennisNoteInputGuard?.isDirty?.(profile)
      && groupScopeCurrent(buttonNode.closest("[data-group-personal-profile]"), target)
      && memberGroupConversionEligible(member,memberManagementTickets(member).find(item => item.serverTicketId === target));
    if (!profileCurrent()) {
      showToast("기본정보 편집을 마친 뒤 개인권 이관을 열어 주세요.");
      return;
    }
    const branch = activeOperationBranchId();
    const client = window.TennisNoteDataClient;
    const token = client?.getSession?.()?.access_token;
    if (!uuid.test(branch) || !token || !window.crypto?.subtle || !window.crypto?.getRandomValues) return;
    const operation = hex(window.crypto.getRandomValues(new Uint8Array(32)));
    const dialog = element("dialog", "", "modal-panel group-personal-dialog");
    const title = element("h2", "그룹권에서 개인권으로 이관");
    title.id = "groupPersonalTitle";
    dialog.setAttribute("aria-labelledby", title.id);
    const form = element("form", "", "group-personal-form");
    const modeBox = element("div", "", "group-personal-mode");
    const mode = element("select");
    const offlineChoice = element("option", "오프라인에서 남은 횟수 이관");
    offlineChoice.value = "offline";
    const documentedChoice = element("option", "사용 기록이 있는 계약 이관");
    documentedChoice.value = "documented";
    mode.append(offlineChoice,documentedChoice);
    renderField(modeBox,"이관 기준",mode);
    modeBox.hidden = true;
    const modeHelp = element("p", "", "group-personal-mode-help");
    modeBox.append(modeHelp);
    const inputs = element("div", "", "group-personal-inputs");
    const confirm = element("input");
    confirm.type = "checkbox";
    const attestation = element("label", "", "group-personal-attestation");
    attestation.append(confirm,element("span","두 회원의 잔여 횟수와 종료일을 확인했습니다."));
    attestation.hidden = true;
    const feedback = element("p", "그룹권과 참여 회원을 확인하는 중입니다.");
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");
    const review = element("ul", "", "group-personal-summary");
    review.hidden = true;
    const actions = element("div", "", "group-personal-actions");
    const close = button("닫기", "ghost-button");
    const main = button("미리보기", "primary-button");
    main.type = "submit";
    main.disabled = true;
    actions.append(close, main);
    form.append(modeBox,inputs,attestation,review,feedback,actions);
    dialog.append(title, form);
    document.body.append(dialog);
    openOperation = dialog;
    const contractSets = new Map();
    let proof = null;
    let busy = false;
    let readOnly = false;
    let unknown = false;
    let version = 0;
    const sessionMatches = () => visible() && client === window.TennisNoteDataClient
      && client.getSession?.()?.access_token === token && branch === activeOperationBranchId();
    const current = () => openOperation === dialog && dialog.open && sessionMatches() && profileCurrent();
    const args = rows => ({ target_group_ticket_id: target, target_rows: rows });
    const preview = rows => client.rpc("tn_admin_preview_group_to_personal",args(rows),{requireCurrentSession:true,retryAuth:false});
    const offline = () => mode.value === "offline";
    const activeContracts = () => contractSets.get(mode.value) || [];
    const invalidate = () => {
      version++;
      proof = null;
      review.replaceChildren();
      review.hidden = true;
      main.textContent = "미리보기";
    };
    const finish = () => {
      readOnly = true;
      inputs.querySelectorAll("fieldset").forEach(f => { f.disabled = true; });
      mode.disabled = true;
      confirm.disabled = true;
      main.hidden = true;
      feedback.textContent = "개인권 2건의 이관 영수증을 확인했습니다. 현재 상태와 잔여는 회원권 상세에서 확인하세요.";
    };
    const isApplied = result => result?.status === "APPLIED" && result.branchId === branch && result.sourceTicketId === target
      && uuid.test(result.receiptId) && conversionOwnersMatch(result.rows)
      && result.rows.every(ticket => uuid.test(ticket?.ticketId) && uuid.test(ticket?.userId) && ticket.ticketId !== target)
      && new Set(result.rows.map(ticket => ticket.ticketId)).size === 2
      && new Set(result.rows.map(ticket => ticket.userId)).size === 2;
    const sameReceipt = (written, verified) => verified.receiptId === written.receiptId
      && written.rows.every(row => verified.rows.some(ticket => ticket.ticketId === row.ticketId && ticket.userId === row.userId));
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("keydown", event => {
      if (event.key === "Escape") event.stopPropagation();
    });
    dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      openOperation = null;
      dialog.remove();
      if (buttonNode.isConnected) buttonNode.focus();
    }, {once:true});
    form.addEventListener("input", event => {
      if (readOnly || unknown) return;
      if (event.target !== confirm && offline()) confirm.checked = false;
      invalidate();
      feedback.textContent = offline() ? "개인권별 계약 총횟수와 실제로 남은 횟수를 입력하세요." : "개인권별 계약 기간과 사용 횟수를 확인해 입력하세요.";
    });
    function showMode() {
      if (busy || readOnly || unknown) return;
      inputs.replaceChildren(...activeContracts().map(contract=>contract.box));
      attestation.hidden = !offline();
      confirm.checked = false;
      modeHelp.textContent = offline()
        ? "앱 시작일에 남은 권리만 이어받습니다. 이전 그룹 수업은 기존 이력에 남습니다."
        : "각 개인 계약과 실제 사용 횟수를 확인한 자료를 선택하세요.";
    }
    mode.addEventListener("change",showMode);
    dialog.showModal();

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (busy || readOnly || !current()) return;
      const contracts = activeContracts();
      const rows = contracts.map(item => item.read());
      const evidence = offline() ? null : contracts.map(item => item.evidence());
      const snapshot = JSON.stringify(rows);
      const editingVersion = version;
      if (!unknown && (rows.length !== 2 || !rows.every(validContract)
        || (offline() ? !confirm.checked : !evidence.every(pair => pair.every(file => file?.size > 0 && file.size <= 20 * 1024 * 1024))))) {
        feedback.textContent = offline()
          ? "두 개인권의 기간과 잔여 횟수를 입력하고 확인란을 체크해 주세요."
          : "두 개인권의 기간과 횟수, 계약·출석 근거 파일을 확인해 주세요. 파일당 최대 20MB입니다.";
        return;
      }
      const savedProof = proof;
      const saving = !unknown && savedProof?.input === snapshot && Date.parse(savedProof.expiresAt) > Date.now();
      busy = true;
      main.disabled = true;
      close.disabled = true;
      mode.disabled = true;
      confirm.disabled = true;
      feedback.textContent = unknown ? "등록 기록을 다시 확인하는 중입니다." : saving ? "개인권 2건을 이관하는 중입니다." : "두 개인권을 확인하는 중입니다.";
      inputs.querySelectorAll("fieldset").forEach(f => { f.disabled = true; });
      try {
        if (unknown) {
          const readback = await preview([]);
          if (!current()) return;
          if (isApplied(readback)) finish();
          else feedback.textContent = "등록이 확인되지 않았습니다. 같은 화면에서 다시 쓰기 전에 운영 기록을 확인해 주세요.";
          return;
        }
        if (saving) {
          const written = await client.rpc("tn_admin_apply_group_to_personal",{
            ...args(savedProof.rows),expected_revision:savedProof.revision,target_operation_key:operation,
          },{requireCurrentSession:true,retryAuth:false});
          if (!current()) return;
          if (!isApplied(written)) throw new Error("group_personal_apply_unconfirmed");
          const verified = await preview([]);
          if (!current()) return;
          if (!isApplied(verified) || !sameReceipt(written, verified) || !rows.every(row => verified.rows.some(ticket => ticket.userId === row.userId
            && Number(ticket.total) === row.total && Number(ticket.used) === usedCount(row)
            && Number(ticket.remaining) === remainingCount(row) && ticket.productId === row.productId
            && ticket.startsOn === row.startsOn && ticket.expiresOn === row.expiresOn
            && (row.basis !== "offline_balance" || ticket.basis === row.basis)))) throw new Error("group_personal_readback_unconfirmed");
          finish();
          if (typeof syncAdminLiveData === "function") void syncAdminLiveData(true).catch(() => {});
          return;
        }
        const confirmedRows = offline() ? rows : await Promise.all(rows.map(async (row,i) => {
          const [contractEvidence,usageEvidence] = await Promise.all(evidence[i].map(hashFile));
          return {...row,contractEvidence,usageEvidence};
        }));
        if (!current() || editingVersion !== version) return;
        const result = await preview(confirmedRows);
        if (!current() || version !== editingVersion) return;
        if (isApplied(result)) { finish(); return; }
        if (result?.status !== "READY" || result.branchId !== branch || result.sourceTicketId !== target || !uuid.test(result.revision)
          || !(Date.parse(result.expiresAt) > Date.now())) {
          feedback.textContent = "기존 권리와 개인권 계약을 확인해 주세요. 이관 가능한 계획이 아직 없습니다.";
          return;
        }
        proof = {revision:result.revision,expiresAt:result.expiresAt,input:snapshot,rows:confirmedRows};
        const names = contracts.map(item => item.box.querySelector("legend").textContent);
        review.replaceChildren(...rows.map((row,i) => element("li",`${names[i]} · 총 ${row.total}회 · ${row.basis === "offline_balance" ? "이관 전 사용 합계" : "사용"} ${usedCount(row)}회 · 잔여 ${remainingCount(row)}회`)));
        review.hidden = false;
        feedback.textContent = offline() ? "확인한 잔여 횟수로 개인권 2건을 등록합니다." : "파일 내용은 전송하지 않습니다. 검토한 개인권 2건을 추가합니다.";
        main.textContent = "개인권 2건 이관";
        const hiddenByActions=review.getBoundingClientRect().bottom+8-actions.getBoundingClientRect().top;
        if (hiddenByActions>0) dialog.scrollTop+=hiddenByActions;
      } catch {
        if (!current()) return;
        if (saving || unknown) {
          unknown = true;
          main.textContent = "등록 결과 확인";
          feedback.textContent = "저장 결과가 확인되지 않았습니다. 같은 등록을 다시 보내지 않고 결과를 조회합니다.";
        } else {
          invalidate();
          feedback.textContent = "미리보기를 완료하지 못했습니다. 회원권, 계약 기간과 권한을 확인해 주세요.";
        }
      } finally {
        busy = false;
        if (!current()) dialog.close();
        else {
          close.disabled = false;
          main.disabled = readOnly;
          if (!readOnly && !unknown) {
            mode.disabled = false;
            confirm.disabled = false;
            inputs.querySelectorAll("fieldset").forEach(f => { f.disabled = false; });
          }
        }
      }
    });

    try {
      const result = await preview([]);
      if (!current()) { dialog.close(); return; }
      if (isApplied(result)) { finish(); return; }
      if (result?.status !== "DRAFT" || result.branchId !== branch || !conversionOwnersMatch(result.members)
        || !result.members.every(member => uuid.test(member.userId) && typeof member.name === "string")
        || result.members[0].userId === result.members[1].userId || !result.products?.length
        || !result.products.every(product => uuid.test(product.id) && typeof product.name === "string")) {
        feedback.textContent = "이 그룹권에서는 두 개인권 이관을 시작할 수 없습니다.";
        return;
      }
      contractSets.set("offline",result.members.map(member=>contractFields(member,result.products,true)));
      contractSets.set("documented",result.members.map(member=>contractFields(member,result.products,false)));
      modeBox.hidden = false;
      showMode();
      feedback.textContent = "개인권별 계약 총횟수와 실제로 남은 횟수를 입력하세요.";
      main.disabled = false;
    } catch {
      if (current()) feedback.textContent = "그룹권을 확인하지 못했습니다. 권한과 등록 가능 상태를 확인해 주세요.";
    }
  }

  document.addEventListener("click", event => {
    const entry = event.target.closest?.("[data-group-to-personal-ticket]");
    if (entry) void open(entry);
  });
})();
