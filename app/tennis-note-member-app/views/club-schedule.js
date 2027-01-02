// Seoul development only. All membership and discount decisions belong to the RPC.
const clubSchedule = (() => {
  const safe = value => escapeHtml(String(value ?? ""));
  const amount = item => Number(item.value).toLocaleString("ko-KR") + (item.kind === "percent" ? "%" : "원");
  const day = value => new Date(value).toLocaleDateString("sv-SE",{timeZone:"Asia/Seoul"});
  const time = value => new Date(value).toLocaleTimeString("ko-KR", {hour:"2-digit", minute:"2-digit",timeZone:"Asia/Seoul"});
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
    if ($("#clubPanel")) return;
    $("#scheduleView .member-schedule-mode").insertAdjacentHTML("afterend",
      '<section id="clubPanel" class="tn-club"><div id="clubMenu"></div><p role="status" id="clubStatus"></p><div id="clubBody"></div></section>');
    $("#journalCalendarDisclosure").insertAdjacentHTML("beforebegin",'<section id="clubJournal" class="tn-club"></section>');
    for (const panel of [$("#clubPanel"),$("#clubJournal"),$("#scheduleGrid")]) {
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
        $("#journalMode").value = "practice";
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
      $("#clubManage").hidden = !$("#clubManage").hidden;
    } else if (action === "renew" && !confirm("기존 링크를 만료하고 새 링크를 만들까요?")) return;
    else if (action==="dismiss") {
      sessionStorage.removeItem(inviteKey);
      message("");
    } else void sync(action,args);
  }
  function singlesLabel(e) {
    if (!e.minutes) return "";
    const rule = e.rule === "draw" ? "미완료 무승부" : "종료 시 다승";
    const info = "단식 · "+e.minutes+"분 · "+e.target+"게임 선취 · "+rule;
    if (e.outcome == null) return info+" · "+(Date.parse(e.ends)<=Date.now()?(e.count===2?"결과 대기":"경기 미성립"):"2인");
    if (e.outcome === "draw") return info+" · "+e.a+":"+e.b+" 무승부";
    const second = e.players?.[1]?.mine;
    const result = e.mine ? (e.outcome === (second?"B":"A") ? "승":"패") : e.outcome+" 승";
    return info+" · "+(second?e.b:e.a)+":"+(second?e.a:e.b)+" "+result;
  }
  function singlesSetup(date) {
    return '<details><summary>시간제 단식 등록</summary>'+form("singles",
      '<label>경기명<input name="title" value="단식" maxlength="50" required></label>'+
      '<label>첫 경기 날짜<input name="date" type="date" required value="'+date+'"></label>'+
      '<label>시작 시간<input name="start" type="time" required></label>'+
      '<label>한 경기 시간(분)<input type="number" min="1" max="180" name="minutes" value="25" required></label>'+
      '<label>연속 경기 수<input type="number" name="slots" min="1" max="12" value="1" required></label>'+
      '<label>선취 게임 수<input type="number" name="target" min="1" max="12" value="6" required></label>'+
      '<label>시간이 끝나면<select name="rule"><option value="draw">목표 미달 시 무승부</option>'+
        '<option value="lead">앞선 쪽 승리 · 동점은 무승부</option></select></label>'+
      '<p>경기마다 2명이 참석합니다. 진행 중인 게임은 빼고 끝난 게임만 적으세요.</p>'+
      '<output aria-live="polite" data-preview></output>',"단식 일정 추가")+'</details>';
  }
  function scoreEntry(c,e) {
    const entry = (side,i) => '<label>'+side+' · '+safe(e.players[i].name)+
      '<input required name="'+side.toLowerCase()+'" type="number" inputmode="numeric" min="0" max="'+e.target+'" value="'+(e[side.toLowerCase()]??"")+'"></label>';
    return '<details><summary>'+day(e.starts)+' '+time(e.starts)+' · '+safe(e.title)+' · '+singlesLabel(e)+'</summary>'+
      form("score",'<input type="hidden" name="club" value="'+c.id+'"><input type="hidden" name="event" value="'+e.id+'">'+
        '<input type="hidden" name="revision" value="'+e.revision+'">'+entry("A",0)+entry("B",1)+
        '<output aria-live="polite" data-preview>두 선수의 완료 게임 수를 입력하세요.</output>',
        e.outcome?"결과 수정":"결과 확정")+'</details>';
  }
  function previewMatch(target) {
    const fields = target.elements;
    if (target.dataset.clubForm==="singles") {
      const start = fields.start.value;
      const duration = Number(fields.minutes.value);
      const total = Number(fields.slots.value);
      if (!start || !target.checkValidity()) return "";
      const [hour,minute] = start.split(":").map(Number);
      const finish = hour*60+minute+duration*total;
      const end = [Math.floor(finish/60)%24,finish%60].map(x=>String(x).padStart(2,"0")).join(":");
      return total+"경기 · "+duration*total+"분 · "+(finish>=1440?Math.floor(finish/1440)+"일 후 ":"")+end+" 종료";
    }
    const e = data.clubs.flatMap(c=>c.events||[]).find(row=>row.id===fields.event.value);
    const a=fields.a.valueAsNumber, b=fields.b.valueAsNumber;
    if (!e || !Number.isInteger(a) || !Number.isInteger(b)) return "점수를 모두 입력하세요.";
    if (Math.min(a,b)<0 || Math.max(a,b)>e.target || Math.min(a,b)===e.target) return "점수를 확인하세요.";
    if (Math.max(a,b)<e.target && Date.parse(e.ends)>Date.now()) return "아직 경기 중입니다.";
    return a+":"+b+" · "+(a===b || (Math.max(a,b)<e.target && e.rule==="draw")?"무승부":a>b?"A 승":"B 승");
  }

  function bindClubForms(panel) {
      panel.addEventListener("input",event => {
        const f = event.target.closest("[data-club-form]");
        const preview = f?.querySelector("[data-preview]");
        if (preview) preview.textContent=previewMatch(f);
      });
      panel.addEventListener("submit", event => {
        const target = event.target.closest("[data-club-form]");
        if (!target) return;
        event.preventDefault();
        if (busy) return;
        const args = Object.fromEntries(new FormData(target));
        if (target.dataset.clubForm === "singles") {
          args.starts = args.date+"T"+args.start+":00+09:00";
          if (Date.parse(args.starts)<=Date.now()) return message("앞으로 진행할 경기의 시작 시간을 선택하세요.");
        }
        if (target.dataset.clubForm === "score") {
          const preview = previewMatch(target);
          if (!preview.includes(" · ")) return message(preview);
          if (!confirm(preview+" 결과를 저장할까요?")) return;
        }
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
  function message(value) { $("#clubStatus").textContent = value; }
  function draw() {
    if (!data || !active()) return;
    const clubs = data.clubs || [];
    const date = memberWeekDateForDay(selectedMemberScheduleDay()) || localDateKey();
    const journalDay = state.selectedJournalDate || localDateKey();
    const events = clubs.flatMap(c => (c.events || []).map(e => ({...e,club:c.id,source:c.title})))
      .sort((a,b) => Date.parse(a.starts)-Date.parse(b.starts));
    const current = clubs.find(c => c.id === selected) || clubs.find(c => c.leader) || clubs[0];
    selected = current?.id || "";
    $("#clubMenu").innerHTML = button("manage","내 클럽 · "+clubs.filter(c => c.state==="approved").length) +
      button("log",date.slice(5).replace("-","/")+" 운동일지",{date}) + button("read","새로고침");
    const journalEvents = events.filter(e => e.mine && (e.outcome || Date.parse(e.ends)<=Date.now()) && day(e.starts) === journalDay &&
      journalMatchesSearch({title:e.title,subtitle:e.source,kind:"클럽"},state.journalSearchQuery));
    $("#clubJournal").innerHTML = journalEvents.map(e => '<p>'+safe(e.source)+' · '+safe(e.title)+' '+time(e.starts)+' · '+singlesLabel(e)+'</p>').join("") +
      (journalEvents.length ? button("log","참석한 모임 기록",{date:journalDay,write:"yes"}) : "");
    $("#clubJournal").hidden = !journalEvents.length;
    const agenda = events.filter(e => day(e.starts) === date && state.memberScheduleMode === "availability").map(e => {
      const ended = !!e.outcome || Date.parse(e.ends) <= Date.now();
      return '<article><strong>'+time(e.starts)+' – '+time(e.ends)+' · '+safe(e.title)+'</strong><p>'+safe(e.source)+' · '+e.count+'/'+e.capacity+'명 · '+singlesLabel(e)+'</p>'+
        (ended ? (e.mine ? button("log","운동일지 쓰기",{date,write:"yes"}) : "종료") : e.minutes && Date.parse(e.starts)<=Date.now() ? "경기 중" :
        !e.mine && e.count >= e.capacity ? "정원 마감" : button(e.mine?"cancel":"attend",e.mine?"참석 취소":"참석",{club:e.club,event:e.id}))+'</article>';
    });
    const expanded = !$("#clubManage")?.hidden && !!$("#clubManage");
    if (expanded && $("#clubManage form:focus-within")) return;
    const wallet = (data.wallet || []).map(w => '<p>'+safe(w.name)+' · '+amount(w)+' · '+
      safe(w.title)+' · '+(w.status==="issued" ? Date.parse(w.expires)<=Date.now()?"만료":day(w.expires)+"까지":safe(w.status))+'</p>').join("");
    $("#clubBody").innerHTML = agenda.join("") + '<div id="clubManage" '+(expanded?"":"hidden")+'>'+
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
      html += singlesSetup(date);
      const started = (c.events || []).filter(e=>e.minutes && Date.parse(e.starts)<=Date.now() && e.players?.length===2);
      if (started.length) html += '<h4>단식 점수 입력 · 수정</h4>'+started.map(e=>scoreEntry(c,e)).join("");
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
      const rpc = requestClubSchedule;
      const next = await rpc(action,args);
      if (version!==epoch || !active()) return;
      if (action==="join") {
        sessionStorage.removeItem(inviteKey);
        const url=new URL(location.href);
        url.searchParams.delete("clubInvite");
        history.replaceState(history.state,"",url);
      }
      if (action!=="read") $("#clubManage")?.setAttribute("hidden","");
      data=next;
      if (action==="create") selected=next.clubs.find(c => !identity?.has(c.id) && c.leader)?.id || "";
      identity=new Set((data.clubs||[]).map(c=>c.id));
      if (activeMemberViewId()==="scheduleView") renderSchedule();
      else draw();
      if (action!=="read" && action!=="attend" && action!=="cancel") $("#clubManage").hidden=false;
      if (activeMemberViewId()==="lessonLogView") renderSelectedJournalDayPanel();
      message(action==="read"?"":"저장했습니다.");
      const token=invitation();
      if (token && action==="read") {
        const preview=await rpc("invite",{invite:token});
        if (version!==epoch || !active()) return;
        $("#clubStatus").textContent=preview.title;
        $("#clubStatus").insertAdjacentHTML("beforeend",button("join","가입 신청",{invite:token})+button("dismiss","닫기"));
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
    $("#scheduleGrid")?.removeEventListener("click",handleClubAction);
    $$("#scheduleGrid .tn-club-event").forEach(node=>node.remove());
    busy=false;
    selected="";
    identity=null;
    data=null;
    $("#clubPanel")?.remove();
    $("#clubJournal")?.remove();
  }
  if (location.hostname==="tennisnote-app-dev.pages.dev") invitation();
  function timeline(week,lessons) {
    if (!data || !active()) return lessons;
    const rows = (data.clubs || []).flatMap(c => (c.events || []).map(e => {
      const date = day(e.starts);
      if (date < week.startDate || date > week.endDate) return null;
      const past = !!e.outcome || Date.parse(e.ends) <= Date.now();
      const action = past ? (e.mine ? button("log","기록",{date,write:"yes"}) : "종료") :
        e.minutes && Date.parse(e.starts)<=Date.now() ? "경기 중" :
        !e.mine && e.count >= e.capacity ? "마감" :
        button(e.mine?"cancel":"attend",e.mine?"취소":"참석",{club:c.id,event:e.id});
      const clubMarkup = `<article class="member-own-lesson tn-club-event">
        <span class="member-own-lesson-date">${date.slice(5)}<br>${time(e.starts)}</span>
        <span class="member-own-lesson-detail"><strong>${safe(e.title)}</strong>
          <small>${safe(c.title)} · ${time(e.ends)} 종료 · ${e.count}/${e.capacity}명</small>
          ${e.minutes ? `<small>${singlesLabel(e)}</small>` : ""}
        </span>${action}</article>`;
      return {lessonDate:date,time:new Date(e.starts).toLocaleTimeString("en-GB",{timeZone:"Asia/Seoul",hour:"2-digit", minute:"2-digit"}),clubMarkup};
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
    return !!data && active() && $("#clubJournal")?.hidden===false;
  }
  return {refresh, reset, timeline, hasJournalEvent, pending:()=>active() && !!invitation()};
})();
