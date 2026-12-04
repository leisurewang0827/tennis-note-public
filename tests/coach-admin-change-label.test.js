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
