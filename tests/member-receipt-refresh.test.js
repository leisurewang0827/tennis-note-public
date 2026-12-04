"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const memberRoot = path.resolve(__dirname, "../app/tennis-note-member-app");
const load = (context, file) => vm.runInContext(fs.readFileSync(path.join(memberRoot, file), "utf8"), context);

test("a background refresh leaves unchanged receipt controls in place", () => {
  let rendered = "";
  let writes = 0;
  const target = {
    get innerHTML() { return rendered; },
    set innerHTML(value) { rendered = value; writes += 1; },
  };
  const pass = { title: "시험 회원권", receiptPaymentId: "fixture-receipt", paid: "결제 297,000원" };
  const context = vm.createContext({
    $: (selector) => selector === "#paymentRequests" ? target : null,
    renderCurrentTicketPanel() {},
    renderGroupAccountPanel() {},
    renderMemberPaymentAlerts() {},
    renderRegistrationFlow() {},
    renderListPager() {},
    membershipPassRecords: () => [pass],
    normalizePage: () => 0,
    paginateItems: (items) => items,
    escapeHtml: String,
  });
  load(context, "views/products.js");
  vm.runInContext("renderPaymentGatewayStatus = () => {}; renderMembershipPurchaseFlow = () => {};", context);
  context.renderProducts();
  assert.match(rendered, /영수증 확인/);
  rendered = rendered.replace("영수증 확인", "영수증 열기");
  context.renderProducts();
  assert.equal(writes, 1);
  assert.match(rendered, /영수증 열기/);
  pass.paid = "결제 475,200원";
  context.renderProducts();
  assert.equal(writes, 2);
  assert.match(rendered, /475,200원/);
});

test("paid and fully cancelled purchases retain the original payment amount", () => {
  const context = vm.createContext({});
  load(context, "domain/journal.js");
  const ticket = { paymentStatus: "cancelled", paymentAmount: 475200 };
  assert.equal(context.memberRecordedPaidLabel(ticket), "결제 취소");
  assert.equal(context.memberRecordedPaidLabel({ ...ticket, refundStatus: "full", refundedAmount: 475200 }), "결제 475,200원");
  assert.equal(context.memberRecordedPaidLabel({ ...ticket, paymentStatus: "failed" }), "결제 실패");
  assert.equal(context.memberRecordedPaidLabel({ ...ticket, paymentStatus: "refunded" }), "결제 475,200원");
});

test("opening a receipt with the keyboard sends focus to the returned link", async () => {
  const body = {};
  const status = { replaceChildren(link) { this.link = link; } };
  const button = { isConnected: true, dataset: { memberReceipt: "fixture-receipt" }, nextElementSibling: status };
  const document = {
    body,
    activeElement: button,
    createElement: () => ({ focus() { document.activeElement = this; } }),
  };
  Object.defineProperty(button, "disabled", {
    set(value) { if (value && document.activeElement === button) document.activeElement = body; },
  });
  const context = vm.createContext({
    URL,
    document,
    window: {
      TennisNoteDataClient: {
        getSession: () => ({ access_token: "fixture" }),
        invokeFunction: async () => ({ receiptUrl: "https://receipts.example.test/fixture" }),
      },
    },
  });
  load(context, "data/payment.js");
  await context.loadMemberPaymentReceipt(button);
  assert.equal(status.link.textContent, "영수증 열기");
  assert.equal(document.activeElement, status.link);
});
