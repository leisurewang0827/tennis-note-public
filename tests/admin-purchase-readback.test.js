import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const root = new URL("../", import.meta.url);
const current = path => readFileSync(new URL(path, root), "utf8").replace(/\r\n/g, "\n");
const sha = value => createHash("sha256").update(value).digest("hex");
const manifest = JSON.parse(current("docs/admin-purchase-readback-source-parity-20261001.json"));

test("저장 후 대상 조회와 기존 결제 검증 VM 계약", () => {
  const report = JSON.parse(execFileSync(process.execPath, ["scripts/check_tennisnote_admin_purchase_readback.cjs"], { cwd: root, encoding: "utf8" }));
  assert.equal(report.result, "PASS");
  assert.equal(report.checks, 19);
  assert.equal(report.purchaseWrites, 0);
});

test("현재 관리자 앱에서 저장한 회원만 다시 읽고 기존 정산 조회를 유지한다", () => {
  const common = current("app/admin/actions/common.js");
  const member = current("app/admin/actions/member.js");
  assert.match(common, /function reconcileAdminBillingLockUi\(\)[\s\S]*?renderAdminSettlementHistory\(\{ refresh: false \}\)/);
  assert.equal((common.match(/reconcileAdminBillingLockUi\(\);/g) || []).length, 3);
  const helper = common.match(/async function loadAdminPostWriteMemberRows\([\s\S]*?\n\}/)[0];
  // 번역된 설명 주석만 제외하고 private 원본과 동일한 실행 소스다.
  assert.equal(sha(helper.replace(/^\s*\/\/.*\n/gm, "")), manifest.helperExecutableSha256);
  assert.match(member, /const memberWriteReadbackUserId = \["create", "assign", "reenroll"\]/);
  assert.match(member, /syncAdminLiveData\(true, \{ memberWriteReadbackUserId \}\)/);
  assert.match(common, /fullAdminAccess \? loadAdminPostWriteMemberRows\(client, options.memberWriteReadbackUserId, "memberDatabaseRecords", "tn_member_database_records"/);
  assert.match(common, /fullAdminAccess \? loadAdminPostWriteMemberRows\(client, options.memberWriteReadbackUserId, "memberMembershipRecords", "tn_member_membership_records"/);
  const html = current("app/admin/index.html");
  assert.ok(html.includes("actions/member.js?v="));
  assert.ok(html.includes("actions/common.js?v="));
});
