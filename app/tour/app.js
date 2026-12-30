(() => {
  "use strict";
  // This public exercise has no service connector or sign-in state.
  const main = document.querySelector('main');
  const nav = document.querySelector('nav');
  const info = document.querySelector('#feedback');
  const entries = {
    member: ['홈', '시간표', '운동일지', '회원권', '내 정보'],
    coach: ['오늘', '레슨표', '회원', '커리큘럼', '내 정보']
  };
  const courts = ['한빛 코트', '달빛 코트'];
  const times = ['09:00', '15:30', '17:00'];
  const calendars = ['오늘', '내일', '다음 주 같은 요일', '2주 뒤 같은 요일'];
  const plan = ['포핸드', '백핸드', '발리', '서브'];
  const body = ['체중 이동 후 라켓을 끝까지 밀어 보세요.', '공이 오기 전에 어깨부터 돌려 보세요.', '라켓을 세우고 앞으로 한 걸음 내디뎌 보세요.', '토스 높이를 일정하게 맞춰 보세요.'];
  const create = () => ({
    branch:0, sessions:[{day:0, slot:0, lesson:0, status:'예약',feedback:''},
      {day:2,slot:0,lesson:1,status:'예약',feedback:''}],
    credit:5, used:1, endDay:2, note:'왼발로 중심을 잡고 앞을 향해 스윙했어요.', skill:0, transfer:'대기',
    returnRequested:false, journalDraft:null, group:'미신청', credits:[], muted:false
  });
  let books,b,role,tab,choice;
  let revision=0;
  function resetTour(){
    books=[create(),create()];
    books[1].branch=1;
    books[1].credit=3;
    books[1].endDay=3;
    books[1].sessions=[{day:1,slot:2,lesson:3,status:'예약',feedback:''}];
    b=books[0];role='member';tab=0;choice=null;
  }
  resetTour();
  const left=()=>b.credit-b.used;
  const future=()=>b.sessions.filter(r=>r.status==='예약');
  const free=()=>left()-future().length;
  const on=(day,slot)=>books.some(x=>x.sessions.some(r=>r.day===day&&r.slot===slot&&r.status==='예약'));
  const title=(name,detail)=>'<h1>'+name+'</h1><small>'+detail+'</small>';
  const card=(head,html)=>'<article><h2>'+head+'</h2>'+html+'</article>';
  const label=t=>'<span class="pill">'+t+'</span>';
  const button=(text,id,arg='',primary=false,disabled=false)=>'<button type="button" data-key="'+id+'" data-v="'+arg+'" data-rev="'+revision+'"'+(primary?' class="primary"':'')+(disabled?' disabled':'')+'>'+text+'</button>';
  const ticket=()=>card('개인 정기권 · '+courts[b.branch],
    '<div class="line">'+label('남은 수업 '+left()+'회')+'<span>총 '+b.credit+'회 · 사용 '+b.used+'회</span></div>'+
    '<p>예약 '+future().length+'회 · 추가 가능 '+free()+'회</p><small>마지막 주: '+calendars[b.endDay]+'</small>');
  function pick(day,slot){
    const other=books.find(x=>x!==b&&x.sessions.some(r=>r.day===day&&r.slot===slot&&r.status==='예약'));
    if(other)return '다른 지점과 겹침';
    return on(day,slot)?'예약 중':free()<=0?'횟수 부족':'';
  }
  function list(onlyToday=false){
    const rows=b.sessions.map((item,id)=>({item,id})).filter(({item})=>!onlyToday||item.day===0)
      .sort((a,c)=>a.item.day-c.item.day||a.item.slot-c.item.slot);
    return rows.map(({item:t,id})=>{
      let ops='';
      if(t.status==='예약'&&role==='member'){
        ops=button('취소하기','cancel-select',id);
      }else if(t.status==='예약'&&role==='coach'){
        ops=(t.day===0?button('출석 기록','attend-select',id,true):'')+button('다음 주로 이월','defer-select',id);
      }else if(t.status==='출석'&&role==='coach'){
        ops=button(t.feedback?'피드백 수정':'피드백 남기기','edit',id,!t.feedback);
      }
      return card(calendars[t.day]+' '+times[t.slot]+' · '+plan[t.lesson],
        '<div class="line"><span>'+(role==='member'?'테니스 코치':'연습 회원')+' · 30분</span>'+label(t.status)+'</div>'+
        (t.feedback?'<p>코치 한마디 · '+t.feedback+'</p>':'')+ops);
    }).join('')||card('수업 없음','레슨표에서 다른 날짜의 수업을 확인하세요.');
  }
  function groupTicket(){
    const canPay=b.group==='결제 대기';
    const base=card('2인 그룹권 · '+courts[b.branch],'<p>연습 회원과 체험 파트너 · 각자 2회</p>'+
      '<small>테스트용 결제 과정을 연습합니다. 실제 금액이나 카드 정보는 사용하지 않습니다.</small>'+
      label(b.group==='발급'?'발급 완료 · 2회':b.group)+
      (b.group==='미신청'?'<div class="pair">'+button('대표 결제 선택','single')+button('각자 결제 선택','split')+'</div>':
       canPay?button('두 사람 몫 모두 결제해 보기','payAll'):
       b.group==='각자 대기'?button('내 몫 결제해 보기','payMe'):
       b.group==='파트너 대기'?button('파트너의 체험 납부 반영','payThem'):'')+
      (b.group!=='미신청'&&b.group!=='발급'?button('결제 요청 취소','abandon'):'')+
      (b.group==='발급'?'<small>개인 수업과 별도로 관리됩니다.</small>':''));
    return base+(b.credits.length?card('신청 내역',b.credits.map(t=>'<p>'+t+'</p>').join('')):'');
  }
  function member(){
    if(tab===0)return ticket()+button('수업 예약하기','tab',1,true)+list();
    if(tab===1)return card('수업 시간 선택','<small>예약할 30분 수업의 시작 시간을 고르세요.</small>'+
       [0,1].map(day=>'<strong>'+calendars[day]+'</strong><div class="pair">'+times.slice(1).map((t,i)=>{
         const reason=pick(day,i+1);
         return button(t+(reason?' · '+reason:''),'choose',day*10+i+1,false,!!reason);
       }).join('')+'</div>').join(''))+list();
    if(tab===2)return card('연습 회원의 운동일지','<label for="memo">오늘의 기록</label><textarea id="memo" maxlength="180" autocomplete="off" placeholder="개인정보 없이 연습 내용을 적어 보세요."></textarea>'+button('일지 저장','save','',true)+'<p id="record"></p>')+
      (b.sessions.some(s=>s.feedback)?b.sessions.filter(s=>s.feedback).map(s=>card(plan[s.lesson]+' 피드백',s.feedback)).join(''):card('코치 피드백','코치 화면에서 오늘 수업에 출석을 기록하고 피드백을 남겨 보세요.'));
    if(tab===3)return ticket()+groupTicket()+card('추가 체험권 · 2회','<p>샘플 이용권입니다. 실제 요금이 청구되지 않습니다.</p>'+button(b.credit>5||b.credit===5&&b.branch===1?'체험권 추가됨':'체험권 추가','extra','',false,b.credit>=(b.branch===1?5:7)));
    return card('연습 회원','<p>연결한 지점 2곳 · 테니스 입문</p>'+button('코치 모드로 전환','coach','',true)+button(b.returnRequested?'지점 확인 요청 취소':'지점에 확인 요청','branch-check')+label(b.returnRequested?'체험 지점 확인 대기':'연결할 기록 확인 전')+'<small>실제 연결은 지점 확인과 별도의 승인이 필요합니다.</small>');
  }
  function coach(){
    if(tab===0)return card('오늘 수업','<div class="line">'+label('출석 '+(b.used-1)+'건')+'<span>확인 대기 '+future().filter(s=>s.day===0).length+'건</span></div>')+list(true);
    if(tab===1)return list();
    if(tab===2)return card('연습 회원','<p>개인 정기 · 30분</p>'+button('레슨표 열기','tab',1))+ticket();
    if(tab===3)return plan.map((t,i)=>card(t,'<p>'+body[i]+'</p>'+button(b.skill===i?'현재 연습 과제':'다음 레슨에 적용','goal',i,false,b.skill===i))).join('');
    return card('테니스 코치','<p>개인 레슨 · '+courts[b.branch]+'</p>'+button('회원으로 돌아가기','member'))+
      card('인계 요청 확인',label(b.transfer==='대기'?'수락 대기':'수락 완료 · 관리자 확정 대기')+'<small>체험 지점의 연습 수업 1건 · 실제 권한 이동 없음</small>'+
        (b.transfer==='대기'?button('인수 수락','receive'):button('상태 다시 확인','status')));
  }
  function decision(){
    const {key,n}=choice,t=b.sessions[n];
    if(key==='choose')return card('예약 확인','<p>'+calendars[Math.floor(n/10)]+' '+times[n%10]+' · '+plan[b.skill]+' 30분</p><p>예약 후 추가 가능 '+(free()-1)+'회</p>'+button('예약 확정','finish',n,true));
    if(key==='edit')return card('수업 피드백',body[t.lesson]+button('피드백 저장','finish',n,true));
    if(key==='receive')return card('인계 내용','회원 1명 · 수업 1건<br>관리자 확정 전에는 담당자가 유지됩니다.'+button('체험 요청 수락','finish',n,true));
    const msg={'cancel-select':'수업을 취소하고 예약 가능 횟수를 되돌릴까요?', 'attend-select':'출석을 기록하고 1회를 사용할까요?', 'defer-select':'이 수업만 마지막 주 뒤 같은 요일에 배치합니다. 체험 회원권도 연장됩니다.'};
    return card(calendars[t.day]+' '+times[t.slot],msg[key]+button('확인','finish',n,true));
  }
  function paint(msg='',jump=true) {
    revision++;
    document.querySelectorAll('[data-role]').forEach(t=>t.setAttribute('aria-pressed',String(t.dataset.role===role)));
    const now=entries[role];
    nav.innerHTML=now.map((t,i)=>button(t,'tab',i)).join('');
    nav.children[tab].setAttribute('aria-current','page');
    main.innerHTML=title(now[tab],(role==='member'?'연습 회원':'테니스 코치')+' · '+courts[b.branch])+
      '<div class="pair">'+courts.map((name,n)=>button(name,'site',n,false,n===b.branch)).join('')+'</div>'+
      (choice?decision()+button('돌아가기','back'):role==='member'?member():coach());
    const memo=document.getElementById('memo');
    if(memo){memo.setAttribute('spellcheck','false');memo.value=b.journalDraft ?? b.note;document.getElementById('record').textContent=b.note;}
    info.textContent=msg;
    if(jump){main.focus({preventScroll:true});window.scrollTo(0,0);}
  }
  function finish(){
    const {key,n}=choice;choice=null;
    if(key==='choose'){
      const day=Math.floor(n/10),slot=n%10;
      if(pick(day,slot))return '다른 시간을 선택하세요.';
      b.sessions.push({day,slot,lesson:b.skill,status:'예약',feedback:''});
      return '체험 시간표에 추가했습니다.';
    }
    if(key==='receive'){b.transfer='수락';return '관리자 확정을 기다리고 있습니다.';}
    const t=b.sessions[n];
    if(key==='edit'){t.feedback=body[t.lesson];return '회원 운동일지에 피드백을 남겼습니다.';}
    if(t.status!=='예약')return '레슨표를 다시 확인하세요.';
    if(key==='cancel-select'){t.status='취소';return '예약을 취소했습니다.';}
    if(key==='attend-select'){b.used++;t.status='출석';return '남은 수업에서 1회가 차감됐습니다.';}
    let d=b.endDay+1;
    while(d<calendars.length&&on(d,t.slot))d++;
    if(d>=calendars.length)return '예시 기간 안에 빈 시간이 없습니다. 기존 수업은 유지됩니다.';
    t.status='코치 취소';b.endDay=d;
    b.sessions.push({...t,day:d,status:'예약'});return calendars[d]+' 수업으로 옮겼습니다.';
  }
  document.addEventListener('input',event=>{
    if(event.target.id==='memo' && b)b.journalDraft=event.target.value.slice(0,180);
  });
  document.body.addEventListener('click',e=>{
    const el=e.target.closest('button');
    if(!el||el.disabled||!el.isConnected)return;
    const key=el.dataset.key,n=Number(el.dataset.v);
    if(el.id==='clear'){resetTour();paint('처음 상태로 돌아왔습니다.');return;}
    if(el.dataset.role){role=el.dataset.role;tab=0;choice=null;paint();return;}
    if(Number(el.dataset.rev)!==revision)return;
    let msg='';
    if(key==='tab'){tab=n;choice=null;}
    else if(key==='site'){b=books[n];choice=null;}
    else if(key==='member'||key==='coach'){role=key;tab=0;choice=null;}
    else if(key==='back')choice=null;
    else if(key==='save'){b.note=document.querySelector('#memo').value.trim();b.journalDraft=null;msg='운동일지를 저장했습니다.';}
    else if(key==='extra'){b.credit+=2;msg='체험권 2회를 추가했습니다.';}
    else if(key==='single'&&b.group==='미신청'){b.group='결제 대기';msg='대표 한 명이 두 사람 몫을 냅니다.';}
    else if(key==='split'&&b.group==='미신청'){b.group='각자 대기';msg='두 사람이 각자 자기 몫을 냅니다.';}
    else if(key==='payMe'&&b.group==='각자 대기'){b.group='파트너 대기';b.credits.unshift('본인 몫 확인 · 발급 대기');}
    else if((key==='payAll'&&b.group==='결제 대기')||(key==='payThem'&&b.group==='파트너 대기')){
      b.group='발급';b.credits.unshift(key==='payAll'?'대표 결제 완료 · 2명':'각자 결제 완료 · 2명');msg='그룹 체험권을 발급했습니다.';
    }
    else if(key==='abandon'&&b.group!=='발급'){b.credits.unshift(b.group==='파트너 대기'?'납부한 내 몫 반환 · 체험 취소':'결제 요청 취소');b.group='미신청';}
    else if(key==='goal'){b.skill=n;msg='다음 수업은 '+plan[n]+'입니다.';}
    else if(key==='branch-check')b.returnRequested=!b.returnRequested;
    else if(key==='status')msg='수락 완료 · 관리자 확정 대기';
    else if(key==='finish')msg=finish();
    else choice={key,n};
    paint(msg);
  });
  function release(){books=[];b=null;choice=null;main.replaceChildren();info.textContent='';}
  window.addEventListener('pagehide', release);
  window.addEventListener('pageshow',event=>{if(event.persisted)document.querySelector('#clear').click()});
  paint('',false);
})();
