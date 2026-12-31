// Shared table preferences. Pass only columns permitted by the current capability.
(() => {
  "use strict";
  function unique(rows, key) {
    const distinct = new Map();
    for (const row of rows) {
      const id = key(row);
      if (id == null || !String(id).trim()) throw new Error("Missing table row identity");
      if (!distinct.has(id)) distinct.set(id, row);
    }
    return [...distinct.values()];
  }

  // Deduplicate before grouping. The summary never consumes subtotal rows.
  function group(rows, identity, bucket, summarize) {
    const items = unique(rows, identity);
    const grouped = new Map();
    for (const item of items) {
      const key = bucket(item);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(item);
    }
    return {
      total: summarize(items),
      groups: Array.from(grouped, ([key, values]) => ({ key, rows: values, subtotal: summarize(values) })),
    };
  }

  function scopeKey(scope) {
    const values = [scope?.user, scope?.branch, scope?.role, scope?.table];
    return values.every(v => typeof v === "string" && v.trim()) ? JSON.stringify(values) : "";
  }

  async function storageKey(scope) {
    if (!scope || !window.crypto?.subtle) return "";
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope));
    return "tn.columns.v1." + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
  }

  // The host contains only this picker. Re-mount when the policy or dataset changes.
  function mount(host, { scope, current, columns, allowed, apply, drafts }) {
    const key = scopeKey(scope);
    const permitted = new Set(allowed);
    const schema = unique(columns.filter(c => permitted.has(c.id)), c => c.id);
    const defaults = schema.filter(c => c.initial || c.fixed).map(c => c.id);
    const normalize = ids => schema.filter(c => c.fixed || ids.includes(c.id)).map(c => c.id);
    host.replaceChildren();
    if (!schema.length || !defaults.length) { apply([]); return; }
    const picker = document.createElement("details");
    picker.className = "tn-columns";
    const summary = document.createElement("summary");
    summary.textContent = "표시 열";
    const panel = document.createElement("div");
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    picker.append(summary, panel);
    host.append(picker, status);
    const live = () => host.isConnected && picker.parentNode === host && scopeKey(current()) === key;
    const inputs = schema.map(c => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = c.id;
      input.disabled = !!c.fixed;
      label.append(input, c.label);
      panel.append(label);
      return input;
    });
    // Only the current roster can carry an edit across a page redraw
    // while its storage key resolves. Ledger callers omit drafts.
    let store = "", pending = drafts?.get(key) || null;
    function display(ids) {
      if (!live()) return;
      const selected = normalize(ids);
      inputs.forEach(el => { el.checked = selected.includes(el.value); });
      apply(selected);
    }
    function save(ids, reset = false) {
      if (!live()) return;
      const selected = normalize(ids);
      if (!selected.length) {
        status.textContent = "열을 하나 이상 선택하세요.";
        return;
      }
      pending = { selected, reset };
      if (key && !store) drafts?.set(key, pending);
      display(selected);
      status.textContent = "";
      try {
        if (!store) throw new Error();
        if (reset) localStorage.removeItem(store);
        else localStorage.setItem(store, JSON.stringify(selected));
        drafts?.delete(key);
        status.textContent = reset ? "기본값으로 복원했습니다." : "저장했습니다.";
      } catch { status.textContent = "이 화면에만 적용됩니다."; }
    }
    panel.addEventListener("change", () => save(inputs.filter(el => el.checked).map(el => el.value)));
    for (const [title, ids, reset] of [
      ["전체 선택", schema.map(c => c.id)], ["선택 해제", []], ["기본값", defaults, true],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = title;
      button.onclick = () => save(ids, reset);
      panel.append(button);
    }
    display(pending?.selected || defaults);
    return storageKey(key).then(value => {
      if (!live() || !value) return;
      store = value;
      if (pending) { save(pending.selected, pending.reset); return; }
      try {
        const saved = JSON.parse(localStorage.getItem(store) || "null");
        if (Array.isArray(saved) && saved.every(id => typeof id === "string") &&
            saved.some(id => schema.some(c => c.id === id))) display(saved);
      } catch { status.textContent = "저장된 열을 불러오지 못했습니다."; }
    }).catch(() => { if (live()) status.textContent = "이 화면에만 적용됩니다."; });
  }
  // A06 desk and reports call after their existing authorized renderers.
  // This adapter can only remove columns. Never unhide cells hidden by the renderer.
  function ledger(kind, policy) {
    const billing = kind === "desk";
    if (!billing && kind !== "reports") throw new Error("Unknown roster table");
    const ids = billing ? ["status","member","product","paid","review","actions","coach"]
      : ["member","coach","paid","base","method","net"];
    const fixed = billing ? ["status","member","actions"] : ["coach","net"];
    const body = document.getElementById(billing ? "billingRows" : "coachSettlementPreviewRows");
    const table = body?.closest("table");
    if (!table?.tHead) return;
    const header = Array.from(table.tHead.rows[0].cells);
    let host = table.previousElementSibling;
    if (host?.dataset.rosterLedger !== kind) {
      host = document.createElement("div");
      host.dataset.rosterLedger = kind;
      table.before(host);
    }
    host.replaceChildren();
    const cells = () => [table.tHead.rows[0], ...body.rows].filter(r => r.cells.length === ids.length);
    cells().forEach(r => Array.from(r.cells).forEach(c => c.removeAttribute("data-ledger-off")));
    if (header.length !== ids.length) return;
    const currentPolicy = () => policy?.(kind);
    const access = currentPolicy();
    if (!scopeKey({ ...access, table: kind }) || !Array.isArray(access.allowed)) return;
    const permitted = access.allowed.filter(id => ids.includes(id));
    const signature = JSON.stringify(permitted);
    const current = () => {
      const next = currentPolicy();
      return JSON.stringify(next?.allowed?.filter(id => ids.includes(id))) === signature ? { ...next, table: kind } : null;
    };
    const apply = selected => {
      for (const row of cells()) Array.from(row.cells).forEach((c,i) => c.toggleAttribute("data-ledger-off", !selected.includes(ids[i])));
    };
    if (!fixed.every(id => permitted.includes(id))) { apply([]); return; }
    const columns = header.map((cell,i) => ({ id: ids[i], label: cell.textContent.trim(), initial: true, fixed: fixed.includes(ids[i]) }));
    return mount(host, { scope: { ...access, table: kind }, current, columns, allowed: permitted, apply });
  }
  window.TNRosterTable = Object.freeze({ unique, group, mount, ledger });
})();
