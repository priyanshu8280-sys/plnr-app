/* Double-tap a category in Monthly Expenses / Income: a page with every transaction in it, line by line.
   Tap a transaction for a card with all its details. */
(() => {
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthName = (ym) => { const [y, m] = ym.split("-"); return `${MONTHS[+m - 1]} ${y}`; };
  const longDate = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  /** "UPI~YES Bank--- Amit" -> { upi:true, bank:"YES Bank", name:"Amit" } */
  function parseDesc(desc) {
    const m = /^UPI~(.*?)---\s*(.*)$/.exec(desc || "");
    return m ? { upi: true, bank: m[1].trim(), name: m[2].trim() } : { upi: false, bank: "", name: desc || "" };
  }

  // Extra details kept by Alerts (time, account, UPI ref, app), matched by kind + amount + date.
  function alertFor(t) {
    try {
      const list = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      return list.find((a) => a.kind === t.kind && Math.abs(a.amount - t.amount) < 0.001 && (() => {
        const d = new Date(a.time); const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        return ds === t.date;
      })());
    } catch { return null; }
  }

  let state = null;   // { kind, category, ym, scope }

  function rows() {
    const all = (window.plnrTxList?.() || []).filter((t) => t.kind === state.kind && (t.category || "") === state.category);
    const list = state.scope === "month" ? all.filter((t) => t.ym === state.ym) : all;
    return list.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }

  function render() {
    const page = document.getElementById("cpPage");
    if (!page) return;
    const list = rows();
    const total = list.reduce((s, t) => s + (+t.amount || 0), 0);
    page.querySelector(".cp-total").textContent = rupees(total);
    page.querySelector(".cp-count").textContent = `${list.length} transaction${list.length === 1 ? "" : "s"} · ${state.scope === "month" ? monthName(state.ym) : "all months"}`;
    page.querySelectorAll(".cp-chip").forEach((c) => c.classList.toggle("on", c.dataset.s === state.scope));
    let html = "", lastDay = "";
    list.forEach((t, i) => {
      if (t.date !== lastDay) { html += `<li class="cp-day">${esc(longDate(t.date))}</li>`; lastDay = t.date; }
      const d = parseDesc(t.desc);
      html += `<li><button type="button" class="cp-row" data-i="${i}">
        <span class="cp-ico ${t.kind}">${t.kind === "income" ? "↓" : "↑"}</span>
        <span class="cp-mid"><span class="cp-name">${esc(d.name || (t.kind === "income" ? "Income" : "Expense"))}</span><span class="cp-sub">${esc(d.upi ? "UPI · " + d.bank : "Added by you")}</span></span>
        <span class="cp-amt ${t.kind}">${t.kind === "income" ? "+" : "−"}${rupees(t.amount)}</span></button></li>`;
    });
    page.querySelector(".cp-list").innerHTML = html || `<li class="cp-empty">No transactions in ${esc(state.category)}${state.scope === "month" ? " this month" : ""}.</li>`;
    page._list = list;
  }

  function openPage(kind, category, ym) {
    state = { kind, category, ym, scope: "month" };
    document.getElementById("cpPage")?.remove();
    const page = document.createElement("div");
    page.id = "cpPage";
    page.className = "cp-page";
    page.setAttribute("role", "dialog");
    page.setAttribute("aria-label", category);
    page.innerHTML = `
      <header class="cp-head">
        <button type="button" class="cp-back" aria-label="Back">‹</button>
        <div class="cp-titles"><div class="cp-kicker">${kind === "income" ? "Monthly Income" : "Monthly Expenses"}</div><h2 class="cp-title">${esc(category || "Uncategorised")}</h2></div>
      </header>
      <div class="cp-hero"><div class="cp-total"></div><div class="cp-count"></div>
        <div class="cp-chips"><button type="button" class="cp-chip" data-s="month">${esc(monthName(ym))}</button><button type="button" class="cp-chip" data-s="all">All months</button></div>
      </div>
      <ul class="cp-list"></ul>`;
    document.body.appendChild(page);
    document.documentElement.classList.add("cp-lock");
    render();
    requestAnimationFrame(() => page.classList.add("open"));
    page.querySelector(".cp-back").addEventListener("click", closePage);
    page.querySelectorAll(".cp-chip").forEach((c) => c.addEventListener("click", () => { state.scope = c.dataset.s; render(); }));
    page.querySelector(".cp-list").addEventListener("click", (e) => {
      const b = e.target.closest(".cp-row");
      if (b) showCard(page._list[+b.dataset.i]);
    });
    history.pushState({ cpPage: 1 }, "");
  }

  function closePage(fromHistory) {
    const page = document.getElementById("cpPage");
    if (!page) return;
    document.getElementById("cpCard")?.remove();
    page.classList.remove("open");
    page.classList.add("closing");
    document.documentElement.classList.remove("cp-lock");
    setTimeout(() => page.remove(), 280);
    if (fromHistory !== true && history.state?.cpPage) history.back();
  }
  window.addEventListener("popstate", () => {
    if (document.getElementById("cpCard")) { document.getElementById("cpCard").remove(); history.pushState({ cpPage: 1 }, ""); return; }
    closePage(true);
  });

  function showCard(t) {
    if (!t) return;
    document.getElementById("cpCard")?.remove();
    const d = parseDesc(t.desc);
    const al = alertFor(t);
    const inc = t.kind === "income";
    const time = al ? new Date(al.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : t.info?.time ? new Date("2000-01-01T" + t.info.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "";
    const bank = d.bank || al?.bank || "";
    const rows = [
      [inc ? "From" : "Paid to", d.name || "—"],
      ["Date", longDate(t.date) + (time ? " · " + time : "")],
      ["Category", t.category || "Uncategorised"],
      ["Type", inc ? "Income · one-time" : "Expense · one-time"],
      d.upi || al ? ["Method", "UPI" + (al?.app && al.app !== "Bank SMS" ? " · " + al.app : "")] : null,
      bank ? [inc ? "Into bank" : "From bank", bank + (al?.acct ? " ••" + al.acct : "")] : null,
      al?.ref || t.info?.ref ? ["UPI ref", al?.ref || t.info.ref] : null,
      t.info?.vpa ? ["UPI ID", t.info.vpa] : null,
      t.info?.phone ? ["Phone", t.info.phone] : null,
      al?.bal != null && al.bal !== "" ? ["Balance after", rupees(al.bal)] : null,
      t.info?.note || t.note ? ["Note", t.info?.note || t.note] : (!d.upi && t.desc ? ["Note", t.desc] : null),
      ["Added", t.info?.source === "screenshot" ? "From a screenshot" : t.info?.source === "sms" ? "From your bank SMS" : d.upi ? "Automatically (Auto-track)" : "By you"],
    ].filter(Boolean);
    const o = document.createElement("div");
    o.id = "cpCard";
    o.className = "nm-overlay";
    const canEdit = state && t.ym === state.ym && typeof window.plnrEditTx === "function";
    o.innerHTML = `
      <div class="nm-card cp-card" role="dialog" aria-modal="true" aria-label="Transaction details">
        <div class="cp-card-top">
          <div class="cp-card-ico ${t.kind}">${inc ? "↓" : "↑"}</div>
          <div class="cp-card-head">
            <div class="cp-card-amt ${t.kind}">${inc ? "+" : "−"}${rupees(t.amount)}</div>
            <div class="cp-card-sub">${inc ? "Received" : "Paid"}${d.name ? (inc ? " from " : " to ") + esc(d.name) : ""}</div>
          </div>
          <button type="button" class="cp-x" aria-label="Close">✕</button>
        </div>
        <dl class="cp-dl">${rows.filter(([k]) => k !== (inc ? "From" : "Paid to")).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
        <div class="cp-shot" hidden></div>
        <div class="cp-actions">
          ${al?.ref ? `<button type="button" class="cp-btn cp-copy">Copy UPI ref</button>` : ""}
          ${canEdit ? `<button type="button" class="cp-btn primary cp-edit">Edit</button>` : ""}
        </div>
      </div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    // "View screenshot": kept on this device, by entry id (or its alert's id)
    (async () => {
      const rec = (await window.plnrShots?.get?.(t.id)) || (al ? await window.plnrShots?.get?.(al.id) : null);
      const box = o.querySelector(".cp-shot");
      if (!rec?.blob || !box) return;
      const url = URL.createObjectURL(rec.blob);
      box.hidden = false;
      box.innerHTML = `<button type="button" class="cp-shotbtn"><img src="${url}" alt="Payment screenshot"><span>View screenshot</span></button>`;
      box.querySelector("button").onclick = () => { const big = document.createElement("div"); big.className = "tx-big"; big.innerHTML = `<img src="${url}" alt="Payment screenshot">`; big.onclick = () => big.remove(); document.body.appendChild(big); };
    })();
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    o.querySelector(".cp-x").addEventListener("click", close);
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
    o.querySelector(".cp-copy")?.addEventListener("click", (e) => {
      navigator.clipboard?.writeText(al.ref).then(() => { e.target.textContent = "Copied ✓"; }).catch(() => {});
    });
    o.querySelector(".cp-edit")?.addEventListener("click", () => { o.remove(); closePage(); setTimeout(() => window.plnrEditTx(t.kind, t.id), 320); });
  }

  /* Double-tap (or double-click) on a category row. A single tap still opens/closes the row as before. */
  let last = { key: "", at: 0 };
  document.addEventListener("click", (e) => {
    const head = e.target.closest("[data-transaction-group]");
    if (!head) return;
    const key = head.dataset.transactionGroup;          // "2026-12:expense:2026-12-10:other"
    const now = Date.now();
    if (last.key === key && now - last.at < 380) {
      last = { key: "", at: 0 };
      const [ym, kind] = key.split(":");
      const nameEl = head.querySelector(".expense-cat-title > span:last-child, [class*='cat-title'] > span:last-child");
      let category = nameEl ? [...nameEl.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() : "";
      if (!category) category = key.split(":").slice(3).join(":");
      openPage(kind === "income" ? "income" : "expense", category, ym);
      return;
    }
    last = { key, at: now };
  }, true);

  /* A visible way in: every opened category row gets "See all transactions ›" (double-tap still works). */
  function addSeeAll() {
    document.querySelectorAll("[data-transaction-group]").forEach((head) => {
      const group = head.parentElement;
      const items = group?.querySelector(".expense-cat-items, [class*='cat-items']");
      if (!items || items.querySelector(".cp-see")) return;
      const key = head.dataset.transactionGroup;
      const [ym, kind] = key.split(":");
      const nameEl = head.querySelector(".expense-cat-title > span:last-child, [class*='cat-title'] > span:last-child");
      const category = nameEl ? [...nameEl.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() : key.split(":").slice(3).join(":");
      const b = document.createElement("button");
      b.type = "button"; b.className = "cp-see";
      b.textContent = `See all ${category} transactions ›`;
      b.addEventListener("click", (e) => { e.stopPropagation(); openPage(kind === "income" ? "income" : "expense", category, ym); });
      items.appendChild(b);
    });
  }
  let queued = false;
  const watch = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; addSeeAll(); }); };
  const hook = () => ["expenseList", "incomeList"].forEach((id) => { const el = document.getElementById(id); if (el && !el._cpSee) { el._cpSee = true; new MutationObserver(watch).observe(el, { childList: true, subtree: true }); } });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { hook(); watch(); }); else { hook(); watch(); }

  window.plnrOpenCategory = openPage;
})();
