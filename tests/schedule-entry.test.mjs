import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import vm from "node:vm";
const root=process.cwd();
const split=existsSync(root+"/app/tennis-note-coach-app/domain/schedule.js");
const src=(split?["domain/schedule.js","domain/coaches.js","forms/coaches.js","domain/common.js","storage.js"].map(f=>root+"/app/tennis-note-coach-app/"+f):[root+"/90-Dashboard/tennis-note-coach-app/app.js"]).map(f=>readFileSync(f,"utf8").replaceAll("\r","")).join("\n");
function fn(n){
 const start=src.indexOf("function "+n+"(");
 return start<0?"":src.slice(start,src.indexOf("\n}\n",start)+3);
}
test("서울 월 경계, 저장된 11월, 탭 재진입, PWA 복귀와 편집 보호",()=>{
 let time="2026-12-04T15:01:00Z";
 class Clock extends Date {static now(){return Date.parse(time)} constructor(...a){super(...(a.length?a:[time]));}}
 const handlers={}, body={dataset:{activeView:"todayView"},classList:{contains:()=>false}};
 const state={}, app={state,Date:Clock,coachSchedulePreferenceTouched:false,storageKey:"old",localStorage:{getItem:()=>JSON.stringify({state:{dataMode:"live",selectedWeekIndex:-2,selectedFullScheduleDay:"수"}})},scheduleDays:[..."월화수목금토일"],scheduleWeeks:[],coachScheduleMinWeekOffset:-20,coachScheduleMaxWeekOffset:20,
 localDateKey:d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"),
 document:{body,hidden:false,querySelector:()=>null,addEventListener:(n,f)=>handlers[n]=f},window:{addEventListener:(n,f)=>handlers[n]=f,setInterval:()=>1,matchMedia:()=>({matches:true})},navigator:{},coachLiveScheduleRefreshTimer:0,COACH_LIVE_REFRESH_INTERVAL_MS:10000,refreshCoachLiveSchedule:async()=>true,renderFullSchedule(){},renderAll(){},refreshSelectedCoachScheduleWeek(){},setView:id=>body.dataset.activeView=id};
 vm.runInNewContext("restoreSnapshot resetCoachScheduleLaunchView coachScheduleToday currentCoachScheduleDay selectedCoachScheduleDay scheduleWeek activeWeekIndex activeScheduleWeek changeScheduleWeek navigateCoachView resumeCoachScheduleToday installCoachLiveScheduleRefresh".split(" ").map(fn).join("\n"),app);
 app.restoreSnapshot();app.resetCoachScheduleLaunchView();
 const check=(day,label)=>{assert.equal(app.activeScheduleWeek().startDate,day);assert.equal(app.activeScheduleWeek().label,label);};
 check("2026-11-30","12월 5일 (토)");
 assert.equal(app.activeScheduleWeek().range,"11/30~12/6");
 app.installCoachLiveScheduleRefresh();
 app.navigateCoachView("fullScheduleView");app.changeScheduleWeek(-2);check("2026-11-16","11월 21일 (토)");
 app.navigateCoachView("fullScheduleView");check("2026-11-16","11월 21일 (토)");
 app.navigateCoachView("todayView");app.navigateCoachView("fullScheduleView");check("2026-11-30","12월 5일 (토)");
 app.changeScheduleWeek(-1);
 const resume=()=>{app.document.hidden=true;handlers.visibilitychange();app.document.hidden=false;handlers.visibilitychange();};
 app.document.querySelector=()=>({});resume();check("2026-11-23","11월 28일 (토)");
 app.document.querySelector=()=>null;resume();check("2026-11-30","12월 5일 (토)");
 state.selectedFullScheduleDay="월";check("2026-11-30","11월 30일 (월)");
 time="2026-12-06T15:01:00Z";resume();check("2026-12-07","12월 7일 (월)");
});
