const {test}=require("node:test");
const {spawnSync}=require("node:child_process");
const path=require("node:path");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {functions}=require("../scripts/tennisnote_cross_device_ast.cjs");
test("CD01/02/03/04 actual source cross-device regression",()=>{
  const result=spawnSync(process.execPath,[path.join(__dirname,"fixtures/cross-device-browser.cjs")],{encoding:"utf8",timeout:90000,env:process.env});
  assert.equal(result.status,0,result.stdout+result.stderr);
});
test("CD06 ticket authority separates loading, empty, error and existing rights",()=>{
  const source=fs.readFileSync(path.join(__dirname,"../app/tennis-note-member-app/views/home.js"),"utf8");
  const nodes=new Map();
  const $=selector=>{
    if(!nodes.has(selector))nodes.set(selector,{hidden:false,dataset:{},textContent:"",classList:{add(){},remove(){},toggle(){}},setAttribute(){}});
    return nodes.get(selector);
  };
  let tickets=[],authority=false;
  const box={$ ,state:{dataMode:"live",member:{id:"SYNTH"},ticketSyncStatus:{tone:"wait",text:"로그인 후 실제 회원권을 확인합니다"}},currentLiveTickets:()=>tickets,upcomingLiveTickets:()=>[],upcomingMemberLessons:()=>[],latestMemberFeedbackLog:()=>null,pendingMemberFeedbackLog:()=>null,memberHasPendingPaymentOnly:()=>false,memberHomeScheduleAuthority:()=>authority,isMemberRenewalNoticeTicket:()=>false,currentScheduledLessonsForChange:()=>[],memberHomeUpcomingLessonsMarkup:()=>""};
  vm.createContext(box);vm.runInContext(functions(source).renderMemberHomeOverview.text,box);
  box.renderMemberHomeOverview();assert.equal($("#remainingCount").textContent,"확인 중");
  box.state.ticketSyncStatus={phase:"ready",tone:"wait"};box.renderMemberHomeOverview();assert.equal($("#remainingCount").textContent,"구매 필요");
  box.state.ticketSyncStatus={phase:"error",tone:"alert"};box.renderMemberHomeOverview();assert.equal($("#remainingCount").textContent,"확인 필요");
  authority=true;box.state.ticketSyncStatus={phase:"ready",tone:"wait"};box.renderMemberHomeOverview();assert.equal($("#homeOnboarding").hidden,false);
  authority=false;box.state.ticketSyncStatus={phase:"loading",tone:"wait"};box.renderMemberHomeOverview();assert.equal($("#homeOnboarding").hidden,true);
  tickets=[{id:"T1",remaining:5,title:"합성 정규5회권"}];box.state.ticketSyncStatus={phase:"ready",tone:"ok"};box.renderMemberHomeOverview();assert.equal($("#remainingCount").textContent,"5회");
});

test("CD02 classic19 longest metadata remains visible without forcing two-line names",()=>{
  const result=spawnSync(process.execPath,[path.join(__dirname,"fixtures/cross-device-browser.cjs"),"--boundary-only","--fit-only","--classic-only"],{encoding:"utf8",timeout:30000,env:process.env});
  assert.equal(result.status,0,result.stdout+result.stderr);
});
