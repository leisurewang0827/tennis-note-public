const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const file = path.resolve(__dirname, "../app/tennis-note-member-app/views/club-schedule.js");
const moduleText = fs.readFileSync(path.resolve(__dirname, "../app/tennis-note-member-app/data/club-schedule.js"),"utf8")+"\n"+fs.readFileSync(file,"utf8");
const invitation = "12345678-1234-1234-1234-123456789012";
async function contract(env) {
  const fields = new Map();
  const calls = [];
  const registry = new Map();
  function create(id) {
    const node = {
      id, hidden: true, textContent:"", innerHTML:"", listeners:{},
      addEventListener(type,cb) {this.listeners[type]=cb;},
      removeEventListener(type) {delete this.listeners[type];},
      remove(){registry.delete("#"+id);},
      insertAdjacentHTML(position,html) {
        this.innerHTML += html;
        for(const m of html.matchAll(/ id="([^"]+)"/g)) create(m[1]);
      }
    };
    registry.set("#"+id,node);
    return node;
  }
  for(const id of ["scheduleGrid","journalCalendarDisclosure"]) create(id);
  registry.set("#scheduleView .member-schedule-mode", create("mode"));
  const day = "2027-01-02";
  const fixture = {
    clubs:[{id:"leader",title:"<qa>",state:"approved",leader:true,
      offers:[{name:"B",kind:"percent",value:15,days:30,chosen:true,branch:"qa"}],
      events:[{starts:day+"T12:00:00",ends:day+"T13:00:00",mine:true,title:"Q",capacity:8,count:5,id:"session"}]}],
    wallet:[{value:5000,kind:"amount",title:"B",name:"QA",expires:"2099-10-01",status:"issued"}],
  };
  const location = {hostname:"tennisnote-app-dev.pages.dev",href:"https://tennisnote-app-dev.pages.dev/?clubInvite="+invitation};
  const context = {
    location,URL,history:{replaceState(_,__,url){location.href=url.href;}},
    document:{documentElement:{dataset:{tennisnoteEnvironment:env}}},
    sessionStorage:{setItem:(k,v)=>fields.set(k,v),getItem:k=>fields.get(k),removeItem:k=>fields.delete(k)},
    window:{TennisNoteDataClient:{async rpc(name,{action_name,args}){
      calls.push(action_name);
      assert.equal(name,"tn_club_schedule");
      if(action_name==="invite") {assert.equal(args.invite,invitation);return {title:"초대 확인"};}
      return fixture;
    }}},
    state:{dataMode:"live",selectedJournalDate:day},hasLiveMemberSession:()=>true,
    $:s=>registry.get(s), $$:()=>[], escapeHtml:s=>s.replaceAll("<","&lt;"),
    activeMemberViewId:()=>"scheduleView",renderSchedule:()=>context.test.refresh(),
    memberWeekDateForDay:()=>day, selectedMemberScheduleDay:()=>"Sat",
    journalMatchesSearch:()=>true,localDateKey:()=>day
  };
  vm.runInNewContext(moduleText+"\nthis.test=clubSchedule;",context);
  context.test.refresh();
  await new Promise(resolve=>setImmediate(resolve));
  if (env==="production") {
    assert.equal(calls.length,0);
    assert.ok(!registry.has("#clubPanel"));
    return;
  }
  assert.deepEqual(calls,["read","invite"]);
  assert.match(registry.get("#clubStatus").innerHTML,/data-club-action="join"/);
  assert.match(registry.get("#clubBody").innerHTML,/15%/);
  assert.match(registry.get("#clubBody").innerHTML,/5,000/);
  assert.ok(!registry.get("#clubBody").innerHTML.includes("<qa>"));
  const list=context.test.timeline({startDate:day,endDate:day},[{lessonDate:day,time:"10:00"}]);
  assert.equal(list.length,2);
  assert.match(list[1].clubMarkup,/5\/8/);
  assert.match(registry.get("#clubBody").innerHTML,/name="minutes" value="25"/);
  assert.match(registry.get("#clubBody").innerHTML,/목표 미달 시 무승부/);
  const match=fixture.clubs[0].events[0];
  Object.assign(match,{minutes:25,target:6,capacity:2,count:2,a:4,b:1,outcome:"draw",rule:"draw",
    ends:day+"T12:25:00",players:[{mine:true,name:"A"},{mine:false,name:"B"}]});
  const row=()=>context.test.timeline({startDate:day,endDate:day},[])[0].clubMarkup;
  assert.match(row(),/4:1 무승부/);
  match.rule="lead"; match.outcome="A";
  assert.match(row(),/4:1 승/);
  match.players.reverse();
  assert.match(row(),/1:4 패/);
  match.outcome="draw"; match.b=4;
  assert.match(row(),/4:4 무승부/);
  context.test.refresh();
  assert.match(registry.get("#clubBody").innerHTML,/data-club-form="score"/);
  assert.match(registry.get("#clubJournal").innerHTML,/4:4 무승부/);
  assert.ok(registry.get("#clubBody").innerHTML.includes('name="revision"'));
  context.test.reset();
  assert.ok(!registry.has("#clubPanel"));
}
(async () => {
  await contract("production");
  await contract("development");
  console.log("Club source UI contract passed (isolated DOM and RPC doubles).");
})().catch(error => { console.error(error); process.exitCode=1; });
