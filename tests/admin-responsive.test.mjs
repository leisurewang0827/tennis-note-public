import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../app/", import.meta.url));
const origin = "http://127.0.0.1:8879";
const title = "주말 2대1 정규 테니스 레슨 회원권 12회 연장";
const memberName = "알렉산드라마리아테스트회원";
const lessonNames = "알렉산드라 · 산토스마리아";

async function serveFixture(route) {
  const request = route.request();
  const url = new URL(request.url());
  const asset = path.resolve(root, "." + decodeURIComponent(url.pathname));
  if (request.method() !== "GET" || url.origin !== origin || !asset.startsWith(root) ||
      !existsSync(asset) || !statSync(asset).isFile()) {
    return route.abort();
  }
  return route.fulfill({ path: asset });
}

async function fillMemberRow(page) {
  await page.evaluate(({ product, name }) => {
    const headings = document.querySelectorAll("#memberDirectoryTable th");
    const cells = Array.from(headings, heading => {
      const cell = document.createElement("td");
      cell.className = heading.className;
      if (cell.classList.contains("member-ticket-column")) {
        cell.innerHTML = memberTicketRowMarkup({ name: "예시 회원" }, {
          product, total: 12, used: 3, purchased: "2026-12-06", expires: "2027-02-28",
        });
      } else if (cell.classList.contains("member-name-column")) {
        const button = document.createElement("button");
        button.className = "member-link-button";
        button.innerHTML = '<span class="profile-avatar" aria-hidden="true"></span><span></span>';
        button.lastElementChild.textContent = name;
        cell.append(button);
      } else {
        cell.textContent = "—";
      }
      return cell;
    });
    const row = document.createElement("tr");
    row.append(...cells);
    document.querySelector("#memberRows").replaceChildren(row);
  }, { product: title, name: memberName });
}

async function assertMemberNameOnScroll(page) {
  const name = page.locator("#memberRows .member-link-button > span:last-child");
  await name.scrollIntoViewIfNeeded();
  const checks = await name.evaluate(async node => {
    const scroller = node.closest(".member-table-scroll");
    window.scrollBy(0, node.getBoundingClientRect().top - innerHeight / 2);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const range = document.createRange();
    range.selectNodeContents(node);
    const limit = scroller.scrollWidth - scroller.clientWidth;
    const results = [];
    for (const left of [0, limit / 2, limit]) {
      scroller.scrollLeft = left;
      await new Promise(resolve => requestAnimationFrame(resolve));
      const viewport = scroller.getBoundingClientRect();
      const parts = [...range.getClientRects()].map(rect => {
        const target = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
        return { x: Math.round(rect.left), right: Math.round(rect.right), y: Math.round(rect.top),
          hit: target?.className, visible: rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1 &&
          node.closest("td").contains(target) };
      });
      results.push({ left, bounds: [viewport.left, viewport.right], parts });
    }
    scroller.scrollLeft = 0;
    return { actual: node.textContent, results };
  });
  assert.equal(checks.actual, memberName);
  assert(checks.results.every(result => result.parts.length && result.parts.every(part => part.visible)),
    "가로 스크롤 시작·중간·끝에서 회원 이름이 전부 보인다 " + JSON.stringify(checks.results));
}

async function assertWeekNameOnScroll(page, narrow = false) {
  const scroller = page.locator(".schedule-v2-week-scroll").first();
  await scroller.scrollIntoViewIfNeeded();
  const check = await scroller.evaluate(async (scroll, { names, narrow }) => {
    if (narrow) scroll.style.width = "min(100%, 314px)";
    const grid = scroll.querySelector(".schedule-v2-week-sheet");
    const columns = getComputedStyle(grid).gridTemplateColumns.split(" ");
    const card = document.createElement("button");
    card.className = "schedule-v2-lesson schedule-v2-week-lesson kind-regular";
    card.style.gridColumn = columns.length;
    card.style.gridRow = "3 / span 2";
    const text = document.createElement("strong");
    text.textContent = names;
    card.append(text);
    const history = document.createElement("div");
    history.className = "tn-origin-cell tn-history-cell";
    history.style.gridColumn = columns.length;
    history.style.gridRow = "5 / span 2";
    const trigger = document.createElement("button");
    trigger.className = "tn-history-trigger";
    const historyName = text.cloneNode(true);
    historyName.className = "tn-move-names";
    trigger.append(historyName);
    history.append(trigger);
    const adjacent = history.cloneNode(true);
    adjacent.style.gridColumn = columns.length - 1;
    const pair = adjacent.querySelector("strong");
    pair.innerHTML = "가나다 ·<wbr> 라마바";
    const caption = document.createElement("span");
    caption.textContent = "09:00 → 10:00";
    pair.after(caption);
    grid.append(card, history, adjacent);
    scroll.scrollLeft = scroll.scrollWidth;
    await new Promise(resolve => requestAnimationFrame(resolve));
    const viewport = scroll.getBoundingClientRect();
    const edge = grid.querySelector(".schedule-v2-week-time").getBoundingClientRect().right;
    const targets = [text, historyName, pair];
    const visible = targets.every(name => {
      const box = name.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(name);
      const lines = [...range.getClientRects()];
      const fullNameFits = lines.length > 0 && lines.every(rect =>
        rect.left >= box.left - 1 && rect.right <= box.right + 1 && rect.bottom <= box.bottom + 1);
      return fullNameFits && box.left >= edge - 0.5 && box.right <= viewport.right + 1;
    });
    const range = document.createRange();
    range.selectNodeContents(pair);
    const first = range.getBoundingClientRect().left;
    const result = {
      width: innerWidth, outer: viewport.width, client: scroll.clientWidth,
      scrollbar: scroll.offsetWidth - scroll.clientWidth - 2,
      lane: parseFloat(columns.at(-1)), first, edge, visible,
    };
    adjacent.remove();
    if (narrow) scroll.style.removeProperty("width");
    card.remove();
    history.remove();
    scroll.scrollLeft = 0;
    return result;
  }, { names: lessonNames, narrow });
  console.log(JSON.stringify(check));
  assert(check.visible, "주간표 오른쪽 끝에서 수업과 변경 이력의 두 이름이 시간 열에 가려지지 않는다 " + JSON.stringify(check));
  return check;
}

async function openWithoutMoving(page, selector, reference) {
  const menu = page.locator(selector);
  const trigger = menu.locator(":scope > summary");
  const panel = menu.locator(":scope > .admin-floating-panel");
  await trigger.scrollIntoViewIfNeeded();
  const readPosition = () => page.locator(reference).evaluate(node => ({
    top: Math.round(node.getBoundingClientRect().top + scrollY),
    scroll: Math.round(scrollY),
    width: document.documentElement.clientWidth,
  }));
  const before = await readPosition();
  await trigger.click();
  await panel.waitFor({ state: "visible" });
  assert.deepEqual(await readPosition(), before, selector + " 메뉴를 열어도 본문과 스크롤은 유지된다");
  assert(await panel.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight + 1 &&
      rect.right <= document.documentElement.clientWidth + 1 && rect.height > 0;
  }), selector + " 메뉴가 브라우저 안에 들어온다");
  return { menu, trigger, panel };
}

test("관리자 좁은 창에서 메뉴와 회원권 표를 읽을 수 있다", { timeout: 45000 }, async () => {
  const { chromium, webkit } = require("playwright");
  for (const engine of [chromium, webkit]) {
    const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
    const browser = await engine.launch(engine === chromium && existsSync(chrome) ? { executablePath: chrome } : {});
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 820 } });
      await page.route("**/*", serveFixture);
      await page.goto(origin + "/admin/index.html?demoAdmin=1");
      await page.waitForFunction(() => !document.querySelector(".brand-splash:not(.is-hidden):not([hidden])"));
      await page.evaluate(() => {
        window.syncAdminLiveData = async () => true;
        window.loadServerPaymentsIntoBilling = async () => true;
      });
      const theme = page.locator("#adminThemeMode");
      assert(await theme.isVisible(), "화면 모드는 더보기를 열기 전에도 보인다");
      await page.locator('[data-view="members"]').click();
      const toggle = page.locator("#toggleMemberTableView");
      for (const mode of ["simple", "detail"]) {
        await page.setViewportSize({ width: 1366, height: 820 });
        if (!await page.locator(".member-directory-table.is-" + mode).count()) await toggle.click();
        await fillMemberRow(page);
        const product = page.locator(".member-ticket-row-summary strong").first();
        assert.equal(await product.getAttribute("title"), title);
        for (const width of [1366, 820, 390, 320]) {
          await page.setViewportSize({ width, height: 640 });
          const result = await product.evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const scroll = node.closest(".member-table-scroll");
            const toolbar = document.querySelector(".member-list-toolbar");
            return {
              lines: new Set(Array.from(range.getClientRects(), rect => Math.round(rect.top))).size,
              title: node.textContent,
              noOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
              controlsOutside: !scroll.contains(toolbar),
              scrollable: scroll.scrollWidth > scroll.clientWidth,
            };
          });
          assert.equal(result.title, title);
          assert.equal(result.lines, 1, engine.name() + " / " + mode + " / " + width);
          assert(result.noOverflow && result.controlsOutside);
          if (width <= 390) assert(result.scrollable);
          await assertMemberNameOnScroll(page);
        }
      }
      for (const width of [820, 390]) {
        await page.setViewportSize({ width, height: 440 });
        await page.locator("#adminMenuButton").click();
        await theme.selectOption("dark");
        assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("#adminMenuButton").getAttribute("aria-expanded"), "false");
      }
      for (const [width, height] of [[1366, 820], [820, 440], [390, 640], [320, 400]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => setView("members"));
        for (const selector of [".member-more-filters", ".member-data-menu"]) {
          const { menu, trigger } = await openWithoutMoving(page, selector, ".member-directory-layout");
          await page.keyboard.press("Escape");
          assert.equal(await menu.getAttribute("open"), null);
          assert(await trigger.evaluate(node => node === document.activeElement));
        }

        await page.evaluate(() => {
          setView("billing", { skipLock: true });
          const pending = paymentPendingMoreActions({}, -1);
          const paid = paymentApprovedMoreActions({ status: "paid", amount: 100000 }, -1);
          document.querySelector("#synthetic-billing-table")?.remove();
          document.querySelector("#billingView").insertAdjacentHTML("beforeend",
            '<table id="synthetic-billing-table" class="payment-sheet-table"><tbody>' +
            `<tr id="synthetic-pending" class="payment-sheet-row"><td colspan="7">${pending}</td></tr>` +
            `<tr id="synthetic-paid" class="payment-sheet-row"><td colspan="7">${paid}</td></tr>` +
            '<tr id="synthetic-end"><td colspan="7">예시 결제</td></tr></tbody></table>');
        });
        for (const row of ["#synthetic-pending", "#synthetic-paid"]) {
          const payment = await openWithoutMoving(page, row + " .payment-row-more", "#synthetic-end");
          assert(await payment.panel.locator("button").first().isDisabled());
          await page.keyboard.press("Escape");
          assert.equal(await payment.menu.getAttribute("open"), null);
        }

        await page.evaluate(() => setView("schedule"));
        const options = await openWithoutMoving(page, ".schedule-v2-view-options", ".schedule-v2-layout");
        assert(await options.panel.locator("[data-v2-view-mode]").evaluateAll(buttons => buttons.every(button => {
          const rgb = getComputedStyle(button).backgroundColor.match(/\d+/g).slice(0, 3).map(Number);
          return Math.max(...rgb) < 130;
        })), "어두운 모드의 보기 옵션도 같은 색상을 사용한다");
        await options.panel.locator('[data-v2-view-mode="daily"]').click();
        assert.equal(await options.menu.getAttribute("open"), null);
        assert.equal(await page.locator('#scheduleV2DayTabs [aria-selected="true"]').count(), 1);
        await page.locator(".schedule-v2-period-scroll").first().waitFor();
        assert(await page.locator(".schedule-v2-period-scroll").first().evaluate(scroll =>
          scroll.querySelector(".schedule-v2-period-grid").offsetWidth >= scroll.clientWidth - 1),
        "하루 보기에서 배치된 열이 가로 여유를 사용한다");

        const advanced = await openWithoutMoving(page, "#scheduleV2AdvancedTools", ".schedule-v2-layout");
        await advanced.panel.locator("#scheduleV2IntegrityPanel > summary").click();
        assert(await advanced.panel.locator("#scheduleV2IntegrityButton").isVisible());
        await advanced.panel.locator("#scheduleV2IntegrityPanel > summary").click();
        await page.keyboard.press("Escape");
        assert.equal(await advanced.menu.getAttribute("open"), null);

        const weekly = await openWithoutMoving(page, ".schedule-v2-view-options", ".schedule-v2-layout");
        await weekly.panel.locator('[data-v2-view-mode="weekly"]').click();
        await assertWeekNameOnScroll(page);
        if (width === 390) {
          await assertWeekNameOnScroll(page, true);
          for (const extra of [411, 768, 1132]) {
            await page.setViewportSize({ width: extra, height });
            await assertWeekNameOnScroll(page);
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
});

test("주간표에서 세로 스크롤바가 차지한 폭을 빼고 끝 두 열을 배치한다", { timeout: 30000 }, async () => {
  const { chromium } = require("playwright");
  const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  const browser = await chromium.launch({
    ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route("**/*", serveFixture);
    await page.goto(origin + "/admin/index.html?demoAdmin=1");
    await page.waitForFunction(() => !document.querySelector(".brand-splash:not(.is-hidden):not([hidden])"));
    await page.addStyleTag({ content: `
      .schedule-v2-week-scroll { width: calc(100vw - 57.227px) !important; max-width: 100%; }
      .schedule-v2-week-scroll::-webkit-scrollbar { width: 19px; height: 19px; }
    ` });
    await page.evaluate(() => {
      window.syncAdminLiveData = async () => true;
      window.loadServerPaymentsIntoBilling = async () => true;
      setView("schedule");
    });
    await page.locator(".schedule-v2-view-options > summary").click();
    await page.locator('button[data-v2-view-mode="weekly"]').click();
    for (const width of [390, 411, 768, 1132, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const check = await assertWeekNameOnScroll(page);
      if (width === 390) {
        assert(Math.abs(check.outer - 332.773) < 0.1);
        assert.equal(check.scrollbar, 19);
        assert.equal(check.client, 312);
        assert(Math.abs(check.lane - 128) < 0.5);
        assert(check.first > check.edge);
      } else {
        assert.equal(check.lane, 136);
      }
    }
  } finally {
    await browser.close();
  }
});
