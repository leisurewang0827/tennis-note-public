import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = readFileSync("app/tennis-note-coach-app/domain/schedule.js", "utf8");
const start = script.indexOf("function applyCoachScheduleChangeLabels(");
const end = script.indexOf("\n}\n", start) + 3;
const apply = vm.runInNewContext(`${script.slice(start, end)}\napplyCoachScheduleChangeLabels`, {
  lessonAssignedToCurrentCoachForTasks: (lesson) => lesson.assigned,
});

const lesson = (overrides = {}) => ({
  serverLessonId: "fixture", lessonDate: "2026-12-12", time: "09:20", assigned: true, ...overrides,
});
const move = (overrides = {}) => ({
  lesson_id: "fixture", status: "admin_moved", requested_lesson_date: "2026-12-12",
  requested_start_time: "09:20:00", original_lesson_date: "2026-12-05", original_start_time: "09:00:00",
  decided_at: "2026-12-04T09:00:00+00:00", ...overrides,
});

test("관리자가 옮긴 수업은 담당 코치에게 원래 날짜와 시간을 보인다", () => {
  const moved = lesson({ lessonSource: "coach_change" });
  const unassigned = lesson({ assigned: false });
  const stale = lesson({ time: "10:00" });
  apply([moved, unassigned, stale], [], [move()]);
  assert.equal(moved.scheduleChange?.label, "관리자 변경");
  assert.equal(moved.scheduleChange?.previous, "2026-12-05 09:00");
  assert.equal(unassigned.scheduleChange, undefined);
  assert.equal(stale.scheduleChange, undefined);
});

test("회원 요청 승인과 관리자 직접 이동은 최신 변경 기록을 따르고 같은 처리의 승인은 유지한다", () => {
  const approved = move({ status: "approved" });
  const previous = move({ decided_at: "2026-12-04T08:00:00+00:00" });
  const newest = move({ decided_at: "2026-12-04T10:00:00+00:00" });
  for (const [row, label] of [[previous, "회원 요청 승인"], [move(), "회원 요청 승인"], [newest, "관리자 변경"]]) {
    const target = lesson();
    apply([target], [approved], [row]);
    assert.equal(target.scheduleChange?.label, label);
  }
});

test("변경 요청 이력 중 현재 슬롯에 해당하는 확정 기록을 표시한다", () => {
  const actual = move({ status: "auto_approved" });
  const olderSlot = move({ status: "approved", requested_start_time: "09:40:00", decided_at: "2026-12-04T10:00:00+00:00" });
  const pending = move({ status: "pending", decided_at: "2026-12-04T10:30:00+00:00" });
  const target = lesson();
  const coachMoved = lesson({ lessonSource: "coach_change" });
  apply([target, coachMoved], [actual, olderSlot, pending]);
  assert.equal(target.scheduleChange?.label, "회원 자동 변경");
  assert.equal(coachMoved.scheduleChange, undefined);
});

test("원래 칸과 중간 칸은 최종 수업만 대조하며 다른 담당자나 취소된 수업은 표시하지 않는다", async () => {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync("app/shared/tennisnote-schedule-lanes.js", "utf8"), ctx);
  const { resolveMoveOrigins } = ctx.window.TennisNoteScheduleLanes;
  const ws = { branchId: "b", actor: { coachRoleId: "c", userId: "a" }, lessons: [] };
  const final = { id: "fixture", coachRoleId: "c", lessonDate: "2026-12-19", startTime: "11:00",
    status: "scheduled", participants: [{ name: "A" }] };
  const first = move({ coach_role_id: "c", status: "auto_approved", is_current_move: false,
    original_lesson_date: "2026-12-06", current_lesson_date: final.lessonDate, current_start_time: "11:00:00" });
  const last = { ...first, original_lesson_date: first.requested_lesson_date, is_current_move: true };
  const dates = [];
  const scope = { branchId: "b", from: "2026-12-06", to: "2026-12-12", coachRoleId: "c",
    readDay: async (date) => { dates.push(date); return { ...ws, lessons: [final] }; } };
  const rows = await resolveMoveOrigins([first, last], ws, scope);
  assert.deepEqual(dates, [final.lessonDate]);
  assert.deepEqual(rows.map((x) => x.originLabel), ["A · 이동", "A · 이동"]);
  assert.deepEqual(ws.lessons, []);
  assert.equal(first.originLabel, undefined);
  for (const change of [{ id: "other" }, { coachRoleId: "other" }, { startTime: "10:00" },
    { lessonDate: "2026-12-12" }, { permissions: { canProcess: false } }, { status: "cancelled" },
    { substitute: { coachRoleId: "other" } }, { participants: [] }]) {
    const [row] = await resolveMoveOrigins([first], ws, { ...scope,
      readDay: async () => ({ ...ws, lessons: [{ ...final, ...change }] }) });
    assert.equal(row.originLabel, "");
  }
  for (const readDay of [async () => { throw Error("denied"); },
    async () => ({ ...ws, branchId: "other", lessons: [final] }),
    async () => ({ ...ws, actor: { coachRoleId: "c", userId: "other" }, lessons: [final] })]) {
    const [row] = await resolveMoveOrigins([first], ws, { ...scope, readDay });
    assert.equal(row.originLabel, "");
  }
});

test("다른 주의 이동 이름을 표시해도 원래 주의 수업은 늘지 않고 계정 전환 중 응답은 버린다", async () => {
  const source = readFileSync("app/tennis-note-coach-app/data/sync.js", "utf8").replaceAll("\r", "");
  const offset = source.indexOf("async function syncCoachScheduleV2(");
  const week = { startDate: "2026-11-30", endDate: "2026-12-06" };
  const actor = { userId: "a", coachRoleId: "c" };
  const state = { coach: { branchId: "b", coachRoleId: "c" }, liveProfileId: "a" };
  const row = move({ coach_role_id: "c", status: "auto_approved", original_lesson_date: week.endDate,
    current_lesson_date: "2026-12-19", current_start_time: "11:00:00", is_current_move: false });
  const existing = { id: "other", lessonDate: week.endDate, startTime: "09:00", status: "scheduled" };
  const applied = [];
  let switchAccount = false;
  const client = {
    getSession: () => ({ access_token: true }), selectRows: async () => [],
    rpc: async (name, params) => {
      if (name === "tn_schedule_v2_member_lesson_moves") return [row];
      if (name === "tn_schedule_v2_origin_history") throw Error("legacy server");
      if (name !== "tn_schedule_v2_coach_workspace") return [];
      if (params.target_from === week.startDate) return { branchId: "b", actor, lessons: [existing] };
      assert.equal(params.target_from, row.current_lesson_date);
      assert.equal(params.target_to, params.target_from);
      if (switchAccount) state.liveProfileId = "b";
      return { branchId: "b", actor, lessons: [{ id: row.lesson_id, lessonDate: row.current_lesson_date,
        coachRoleId: "c", status: "scheduled", startTime: "11:00", participants: [{ name: "A" }] }] };
    },
  };
  const ctx = vm.createContext({ window: { TennisNoteDataClient: client }, state,
    coachScheduleV2RequestSequence: 0, coachScheduleV2WorkspaceCache: null,
    beginCoachPastAbsenceScope: () => null, activateCoachPastAbsenceScope: () => false,
    activeScheduleWeek: () => week, coachScheduleV2SyncRange: () => week,
    hydrateCoachWorkspaceParticipantProcessingState: async () => {},
    applyScheduleV2CoachWorkspace: (ws) => { applied.push(ws); return true; } });
  vm.runInContext(readFileSync("app/shared/tennisnote-schedule-lanes.js", "utf8"), ctx);
  const sync = vm.runInContext(source.slice(offset, source.indexOf("\n}\n", offset) + 3) + "syncCoachScheduleV2", ctx);
  assert.equal(await sync(), true);
  assert.deepEqual(applied[0].lessons, [existing]);
  assert.equal(applied[0].memberMoves[0].originLabel, "A · 이동");
  switchAccount = true;
  assert.equal(await sync({ force: true }), false);
  assert.equal(applied.length, 1);
});

test("원래 칸의 처리 유형과 등록은 분리하고 재점유·권한 변경 시 이력을 숨긴다", async () => {
  let current = true;
  const ctx = { window: {}, document: { addEventListener() {}, removeEventListener() {} }, queueMicrotask };
  vm.runInNewContext(readFileSync("app/shared/tennisnote-schedule-lanes.js", "utf8"), ctx);
  const api = ctx.window.TennisNoteScheduleLanes;
  const day = "2026-12-06";
  const origin = { event: "event", lesson_id: "old", coach_role_id: "c", kind: "auto_approved",
    name: "A", original_lesson_date: day, original_start_time: "10:00:00",
    current_lesson_date: "2026-12-19", current_start_time: "11:00:00" };
  api.useOrigins([origin], async () => assert.fail("render must not load reasons"), () => current);
  const rows = api.originsAt(day, "10:00", "c");
  assert.equal(rows.length, 1);
  assert.equal(api.originsAt(day, "10:00", "other").length, 0);
  assert.equal(api.originsAt(day, "10:00", "c", "replacement").length, 0);
  assert.equal(api.originTracks(["10:00"], [day], "38px", () => false), "");
  const markup = api.originSlot(rows, "", "<button data-register>+</button>", String);
  assert.match(markup, /회원 자동 변경/);
  assert.match(markup, /12\/19 11:00/);
  assert.match(markup, /data-register/);
  assert.match(markup, /tn-origin-reason/);
  assert.match(markup, /사유/);
  assert.doesNotMatch(markup, /lesson-source|data-v2-lesson-id|deductedSessions/);
  current = false;
  await Promise.resolve();
  assert.equal(api.originsAt(day, "10:00", "c").length, 0);
});

test("10분 눈금은 균일하고 같은 불참은 원래 카드의 사유로만 연결한다", () => {
  const ctx = { window: {}, document: { addEventListener() {}, removeEventListener() {} }, queueMicrotask };
  vm.runInNewContext(readFileSync("app/shared/tennisnote-schedule-lanes.js", "utf8"), ctx);
  const api = ctx.window.TennisNoteScheduleLanes;
  const day = "2026-12-06";
  const origin = { event: "first", lesson_id: "a", coach_role_id: "c", kind: "absence",
    name: "A", original_lesson_date: day, original_start_time: "10:20:00" };
  api.useOrigins([origin, { ...origin }, { ...origin, event: "second", name: "B" },
    { ...origin, event: "another", lesson_id: "b" },
    { ...origin, kind: "approved", event: "move1" }, { ...origin, kind: "approved", event: "move2" }],
    async () => assert.fail("no eager read"), () => true);
  const times = ["10:00", "10:10", "10:20", "10:30", "10:40"];
  const tracks = api.originTracks(times, [day], "38px", () => true).split(" ");
  assert.equal(tracks.length, times.length);
  assert.ok(tracks.every(value => value === "38px"));
  const rows = api.originsAt(day, "10:20", "c", "a");
  assert.deepEqual(Array.from(rows, row => row.event), ["first", "second"]);
  assert.equal(api.originsAt(day, "10:20", "c").length, 5);
  const markup = api.originSlot(rows, "", "<button>original</button>", String, true);
  assert.doesNotMatch(markup, /tn-origin-card/);
  assert.match(markup, /original/);
  assert.equal(markup.match(/data-tn-origin=/g).length, 2);
});

test("코치가 이미 그린 종료 불참은 등록 권한과 다른 참가자의 이력을 바꾸지 않는다", () => {
  const index = script.indexOf("function coachQuickAddSlotMarkup(");
  const source = script.slice(index, script.indexOf("\n}\n", index) + 3);
  const rows = [{ kind: "absence", lesson_id: "old" }];
  let allowed = true;
  const render = vm.runInNewContext(source + "\ncoachQuickAddSlotMarkup", {
    window: { TennisNoteScheduleLanes: { originsAt: () => rows, originSlot: list => list.map(r => r.lesson_id).join(",") } },
    coachSlotAccess: () => ({ allowed }), coachWeekDateForDay: () => "2026-12-06",
    shortCoachName: String, scheduleBlockMinutes: 10, state: {}, escapeHtml: String,
  });
  const slot = { day: "일", time: "10:20", coach: { id: "c" }, policy: {}, label: "빈 시간" };
  const history = { time: slot.time, lessonDate: "2026-12-06", status: "cancelled", sourceLessonId: "old" };
  const draw = row => render({ ...slot, renderedLessons: [row] });
  assert.match(draw(history), /data-coach-add-lesson/);
  allowed = false;
  assert.match(draw({ ...history, sourceLessonId: "", serverLessonId: "old" }), /^<div/);
  assert.equal(draw({ ...history, time: "10:30" }), "old");
  assert.equal(draw({ ...history, lessonDate: "2026-12-07" }), "old");
  rows.push({ kind: "absence", lesson_id: "other" }, { kind: "approved", lesson_id: "old" });
  assert.equal(draw(history), "other,old");
});

test("이력 카드의 20분 높이는 원래 두 눈금을 사용하고 주간·일간 행 높이를 키우지 않는다", () => {
  const admin = readFileSync("app/admin/schedule-v2-admin.js", "utf8");
  const css = readFileSync("app/admin/schedule-v2-admin.css", "utf8");
  const coach = readFileSync("app/tennis-note-coach-app/views/schedule.js", "utf8");
  assert.doesNotMatch(css, /\.has-origins\s*\{[^}]*--v2-(week-)?row-height/);
  assert.match(coach, /originTracks\?\.\(times, \[originDay\], "38px"/);
  assert.match(admin, /originSlot\(origins, styleFor\(segment.startOffset, segment.slotCount\)/);
  assert.match(admin, /coveredOrigins\.add\(nextKey\)/);
  assert.match(admin, /data-v2-kind="makeup" data-v2-origin-add/);
  assert.match(admin, /!canRegisterOrigin\(add.dataset.coachRoleId, add.dataset.date, time\)/);
});

test("이동으로 열린 자리도 20분 전부 근무하고 휴무·다른 수업과 겹치지 않아야 한다", () => {
  const admin = readFileSync("app/admin/schedule-v2-admin.js", "utf8");
  const index = admin.indexOf("  function canRegisterOrigin(");
  const operations = [];
  let closed = false, allowed = true;
  const check = vm.runInNewContext(admin.slice(index, admin.indexOf("\n  }", index) + 4) + "\ncanRegisterOrigin", {
    defaultAddDurationMinutes: 20,
    closureAtDate: (_date, _time, duration) => closed && duration === 20,
    timeMinutes: time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)),
    operationDaysForDate: () => operations,
    canStartLessonAt: slot => allowed && !slot.allowLockedTimeOverride,
  });
  const canAdd = () => check("coach", "2026-12-06", "10:00");
  assert.equal(canAdd(), true);
  closed = true;
  assert.equal(canAdd(), false);
  closed = false;
  operations.push({ mode: "shortened", startTime: "09:00", endTime: "10:10" });
  assert.equal(canAdd(), false);
  operations[0] = { mode: "closed", allDay: false, startTime: "10:20", endTime: "11:00" };
  assert.equal(canAdd(), true);
  operations[0].startTime = "10:10";
  assert.equal(canAdd(), false);
  operations.length = 0;
  allowed = false;
  assert.equal(canAdd(), false);
});

test("복원과 기록은 동일 불참 카드의 기존 동작에만 연결한다", () => {
  const admin = readFileSync("app/admin/schedule-v2-admin.js", "utf8");
  const start = admin.indexOf("  function absenceDetailActions(");
  const actions = vm.runInNewContext(admin.slice(start, admin.indexOf("\n  }", start) + 4) + "\nabsenceDetailActions");
  const row = { kind: "absence", lesson_id: "source" };
  const record = { dataset: { v2LessonId: "source" } };
  const restore = { dataset: { v2RestoreAbsence: "source" } };
  const button = { closest: selector => selector === ".tn-origin-cell.is-restorable"
    ? { querySelector: key => key === "[data-v2-lesson-id]" ? record : restore } : null };
  assert.deepEqual(Array.from(actions(row, button), action => action.target), [record, restore]);
  assert.equal(actions(row, { closest: () => null }).length, 0);
  assert.equal(actions({ ...row, kind: "approved" }, button).length, 0);
  restore.dataset.v2RestoreAbsence = "other";
  assert.equal(actions(row, button).length, 0);
  assert.equal(actions({ ...row, lesson_id: "other" }, button).length, 0);
});
