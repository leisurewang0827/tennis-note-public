// Seoul development only. All membership and discount decisions belong to the RPC.
const clubSchedule = (() => {
  const safe = value => escapeHtml(String(value ?? ""));
  const amount = item => Number(item.value).toLocaleString("ko-KR") + (item.kind === "percent" ? "%" : "원");
  const day = value => localDateKey(new Date(value));
  const time = value => new Date(value).toLocaleTimeString("ko-KR", {hour:"2-digit", minute:"2-digit"});
  const active = () => location.hostname === "tennisnote-app-dev.pages.dev" &&
    document.documentElement.dataset.tennisnoteEnvironment === "development" && state.dataMode==="live" && hasLiveMemberSession();
  let data, busy = false, selected = "", identity, epoch = 0;
  const inviteKey = "tn-club-invite";
  function invitation() {
    const key = new URL(location.href).searchParams.get("clubInvite");
    if (key && /^[0-9a-f-]{36}$/i.test(key)) {
      sessionStorage.setItem(inviteKey,key);
      const clean=new URL(location.href);
      clean.searchParams.delete("clubInvite");
      history.replaceState(history.state,"",clean);
    }
    return sessionStorage.getItem(inviteKey);
  }
  function button(action, label, values = {}) {
    const attrs = Object.entries(values).map(([k,v]) => ' data-'+k+'="'+safe(v)+'"').join("");
    return '<button type="button" class="small-button" data-club-action="'+action+'"'+attrs+'>'+safe(label)+'</button>';
  }
  function form(action, fields, label) {
    return '<form data-club-form="'+action+'">'+fields+'<button class="primary-button" type="submit">'+label+'</button></form>';
  }
  function setup() {
    if (document.querySelectorAll("#clubPanel")) return;
    document.querySelectorAll("#scheduleView .member-schedule-mode").insertAdjacentHTML("afterend",
      '<section id="clubPanel" class="tn-club"><div id="clubMenu"></div><p role="status" id="clubStatus"></p><div id="clubBody"></div></section>');
    document.querySelectorAll("#journalCalendarDisclosure").insertAdjacentHTML("beforebegin",'<section id="clubJournal" class="tn-club"></section>');
    for (const panel of [document.querySelectorAll("#clubPanel"),document.querySelectorAll("#clubJournal"),document.querySelectorAll("#scheduleGrid")]) {
      panel.addEventListener("click", handleClubAction);
      if (panel.id === "scheduleGrid") continue;
      bindClubForms(panel);
    }
  }
  function handleClubAction(event) {
    const btn = event.target.closest("[data-club-action]");
    if (!btn || busy) return;
    const {clubAction:action,...args} = btn.dataset;
    if (action === "log") {
      applyJournalNavigationDate(args.date);
      setView("lessonLogView");
      if (args.write) {
        document.querySelectorAll("#journalMode").value = "practice";
        openJournalComposer(args.date);
      }
    } else if (action === "copy") {
      const url = new URL(location.pathname,location.origin);
      url.searchParams.set("clubInvite",args.invite);
      navigator.clipboard.writeText(url.href).then(() => message("초대 링크를 복사했습니다.")).catch(() => window.prompt("초대 링크 복사",url.href));
    } else if (action === "select") {
      selected = args.club;
      draw();
    } else if (action === "manage") {
      document.querySelectorAll("#clubManage").hidden = !document.querySelectorAll("#clubManage").hidden;
    } else if (action === "renew" && !confirm("기존 링크를 만료하고 새 링크를 만들까요?")) return;
    else if (action==="dismiss") {
      sessionStorage.removeItem(inviteKey);
      message("");
    } else void sync(action,args);
  }
  function bindClubForms(panel) {
      panel.addEventListener("submit", event => {
        const target = event.target.closest("[data-club-form]");
        if (!target) return;
        event.preventDefault();
        if (busy) return;
        const args = Object.fromEntries(new FormData(target));
        if (target.dataset.clubForm === "event") {
          if (args.end <= args.start) return message("종료 시간을 시작 시간보다 늦게 선택하세요.");
          args.starts = args.date+"T"+args.start+":00+09:00";
          args.ends = args.date+"T"+args.end+":00+09:00";
        }
        void sync(target.dataset.clubForm,{club:selected || null,...args});
      });
      panel.addEventListener("change",event => {
        const el = event.target;
        if (el.name === "kind") {
          el.form.elements.value.max = el.value === "percent" ? "100" : "1000000";
          el.form.elements.value.value = "";
        }
        if (el.name === "enabled") el.form.querySelector("fieldset").disabled = el.value !== "true";
      });
  }
  function message(value) { document.querySelectorAll("#clubStatus").textContent = value; }
  function draw() {
    if (!data || !active()) return;
    const clubs = data.clubs || [];
    const date = memberWeekDateForDay(selectedMemberScheduleDay()) || localDateKey();
    const journalDay = state.selectedJournalDate || localDateKey();
    const events = clubs.flatMap(c => (c.events || []).map(e => ({...e,club:c.id,source:c.title})))
      .sort((a,b) => Date.parse(a.starts)-Date.parse(b.starts));
    const current = clubs.find(c => c.id === selected) || clubs.find(c => c.leader) || clubs[0];
    selected = current?.id || "";
    document.querySelectorAll("#clubMenu").innerHTML = button("manage","내 클럽 · "+clubs.filter(c => c.state==="approved").length) +
      button("log",date.slice(5).replace("-","/")+" 운동일지",{date}) + button("read","새로고침");
    const journalEvents = events.filter(e => e.mine && Date.parse(e.ends)<=Date.now() && day(e.starts) === journalDay &&
      journalMatchesSearch({title:e.title,subtitle:e.source,kind:"클럽"},state.journalSearchQuery));
    document.querySelectorAll("#clubJournal").innerHTML = journalEvents.map(e => '<p>'+safe(e.source)+' · '+safe(e.title)+' '+time(e.starts)+'</p>').join("") +
      (journalEvents.length ? button("log","참석한 모임 기록",{date:journalDay,write:"yes"}) : "");
    document.querySelectorAll("#clubJournal").hidden = !journalEvents.length;
    const agenda = events.filter(e => day(e.starts) === date && state.memberScheduleMode === "availability").map(e => {
      const ended = Date.parse(e.ends) <= Date.now();
      return '<article><strong>'+time(e.starts)+' – '+time(e.ends)+' · '+safe(e.title)+'</strong><p>'+safe(e.source)+' · '+e.count+'/'+e.capacity+'명</p>'+
        (ended ? button("log","운동일지 쓰기",{date,write:"yes"}) :
        !e.mine && e.count >= e.capacity ? "정원 마감" : button(e.mine?"cancel":"attend",e.mine?"참석 취소":"참석",{club:e.club,event:e.id}))+'</article>';
    });
    const expanded = !document.querySelectorAll("#clubManage")?.hidden && !!document.querySelectorAll("#clubManage");
    if (expanded && document.querySelectorAll("#clubManage form:focus-within")) return;
    const wallet = (data.wallet || []).map(w => '<p>'+safe(w.name)+' · '+amount(w)+' · '+
      safe(w.title)+' · '+(w.status==="issued" ? Date.parse(w.expires)<=Date.now()?"만료":day(w.expires)+"까지":safe(w.status))+'</p>').join("");
    document.querySelectorAll("#clubBody").innerHTML = agenda.join("") + '<div id="clubManage" '+(expanded?"":"hidden")+'>'+
      '<h3>내 레슨 할인권</h3>'+(wallet || "발급된 할인권이 없습니다.")+
      '<div>'+clubs.map(c => button("select",(c.leader?"모임장 · ":"")+c.title,{club:c.id})).join("")+'</div>'+
      (current ? detail(current,date) : "")+
      '<details><summary>클럽 만들기</summary>'+form("create",'<input name="title" aria-label="클럽 이름" minlength="2" maxlength="40" required placeholder="클럽 이름">',"클럽 만들기")+'</details></div>';
  }
  function detail(c,date) {
    let html = '<h3>'+safe(c.title)+'</h3>';
    if (c.state==="pending") html+="승인 대기 중";
    if (c.state==="rejected") html+="가입 거절";
    if (c.leader) {
      html += button("copy","초대 링크 복사",{invite:c.invite})+button("renew","링크 갱신",{club:c.id})+
        '<p>'+day(c.deadline)+'까지 · 승인 시 선택된 지점별로 한 장씩 발급</p>';
      for (const q of c.requests || []) html+='<p>'+safe(q.name)+button("approve","승인",{club:c.id,person:q.person})+button("reject","거절",{club:c.id,person:q.person})+'</p>';
      html+='<details><summary>모임 등록</summary>'+form("event",
        '<input name="title" aria-label="모임명" maxlength="50" required placeholder="모임명"><input type="date" name="date" aria-label="날짜" required value="'+date+'"><label>시작<input type="time" name="start" required></label><label>종료<input type="time" name="end" required></label><label>정원<input type="number" name="capacity" min="2" max="100" required value="8"></label>',"일정표에 추가")+'</details>';
    }
    for (const o of c.offers || []) {
      html += '<p>'+safe(o.name)+' · '+(o.value ? amount(o)+' · '+o.days+'일 · '+(o.chosen?"발급 중":"미발급"):"발급 꺼짐")+
        (c.leader && o.value ? button("choose",o.chosen?"발급 중지":"발급 선택",{club:c.id,branch:o.branch,chosen:String(!o.chosen)}) : "")+'</p>';
    }
    if (data.admin) html+='<details><summary>지점별 가입 혜택 설정</summary>'+form("policy",
      '<label>지점<select name="branch" required>'+(data.branches||[]).map(b=>'<option value="'+b.id+'">'+safe(b.name)+'</option>').join("")+'</select></label>'+
      '<select name="enabled" aria-label="발급 여부"><option value="false">발급 안 함</option><option value="true">발급 허용</option></select>'+
      '<fieldset disabled><select name="kind" aria-label="할인 방식"><option value="percent">정률 (%)</option><option value="amount">정액 (원)</option></select><label>할인율 또는 금액<input name="value" type="number" min="1" max="100" required></label><label>유효 일수<input name="days" type="number" min="1" max="365" value="30" required></label></fieldset><p>저장 후 모임장이 다시 선택해야 신규 승인부터 발급됩니다.</p>',"지점 정책 저장")+'</details>';
    return html;
  }
  async function sync(action="read",args={}) {
    if (busy || !active()) return;
    busy=true;
    const version=epoch;
    message("확인 중…");
    try {
      const rpc = (action_name,args) => window.TennisNoteDataClient.rpc("tn_club_schedule",{action_name,args});
      const next = await rpc(action,args);
      if (version!==epoch || !active()) return;
      if (action==="join") {
        sessionStorage.removeItem(inviteKey);
        const url=new URL(location.href);
        url.searchParams.delete("clubInvite");
        history.replaceState(history.state,"",url);
      }
      if (action!=="read") document.querySelectorAll("#clubManage")?.setAttribute("hidden","");
      data=next;
      if (action==="create") selected=next.clubs.find(c => !identity?.has(c.id) && c.leader)?.id || "";
      identity=new Set((data.clubs||[]).map(c=>c.id));
      if (activeMemberViewId()==="scheduleView") renderSchedule();
      else draw();
      if (action!=="read" && action!=="attend" && action!=="cancel") document.querySelectorAll("#clubManage").hidden=false;
      if (activeMemberViewId()==="lessonLogView") renderSelectedJournalDayPanel();
      message(action==="read"?"":"저장했습니다.");
      const token=invitation();
      if (token && action==="read") {
        const preview=await rpc("invite",{invite:token});
        if (version!==epoch || !active()) return;
        document.querySelectorAll("#clubStatus").textContent=preview.title;
        document.querySelectorAll("#clubStatus").insertAdjacentHTML("beforeend",button("join","가입 신청",{invite:token})+button("dismiss","닫기"));
      }
    } catch {
      if (version===epoch) message("처리 결과를 확인할 수 없습니다. 새로고침 후 초대 기한과 권한을 확인해 주세요.");
    } finally {
      if (version===epoch) busy=false;
    }
  }
  function refresh() {
    if (!active()) {
      reset();
      return;
    }
    setup();
    if (data) draw();
    else void sync();
  }
  function reset() {
    epoch++;
    document.querySelectorAll("#scheduleGrid")?.removeEventListener("click",handleClubAction);
    $document.querySelectorAll("#scheduleGrid .tn-club-event").forEach(node=>node.remove());
    busy=false;
    selected="";
    identity=null;
    data=null;
    document.querySelectorAll("#clubPanel")?.remove();
    document.querySelectorAll("#clubJournal")?.remove();
  }
  if (location.hostname==="tennisnote-app-dev.pages.dev") invitation();
  function timeline(week,lessons) {
    if (!data || !active()) return lessons;
    const rows = (data.clubs || []).flatMap(c => (c.events || []).map(e => {
      const date = day(e.starts);
      if (date < week.startDate || date > week.endDate) return null;
      const past = Date.parse(e.ends) <= Date.now();
      const action = past ? button("log","기록",{date,write:"yes"}) :
        !e.mine && e.count >= e.capacity ? "마감" :
        button(e.mine?"cancel":"attend",e.mine?"취소":"참석",{club:c.id,event:e.id});
      const clubMarkup = `<article class="member-own-lesson tn-club-event">
        <span class="member-own-lesson-date">${date.slice(5)}<br>${time(e.starts)}</span>
        <span class="member-own-lesson-detail"><strong>${safe(e.title)}</strong>
          <small>${safe(c.title)} · ${time(e.ends)} 종료 · ${e.count}/${e.capacity}명</small>
        </span>${action}</article>`;
      return {lessonDate:date,time:new Date(e.starts).toTimeString().slice(0,5),clubMarkup};
    })).filter(Boolean);
    if (!rows.length) return lessons;
    const key = item => (item.lessonDate || memberWeekDateForDay(item.day))+" "+item.time;
    const ordered = [...lessons,...rows].sort((a,b) => key(a).localeCompare(key(b)));
    const past = ordered.filter(item => key(item).slice(0,10)<localDateKey());
    if (!past.length) return ordered;
    const upcoming = ordered.slice(past.length);
    return [...upcoming,...past];
  }
  function hasJournalEvent() {
    return !!data && active() && document.querySelectorAll("#clubJournal")?.hidden===false;
  }
  return {refresh, reset, timeline, hasJournalEvent, pending:()=>active() && !!invitation()};
})();
