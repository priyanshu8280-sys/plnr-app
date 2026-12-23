/* plnr. Debts: money you gave someone that comes back (or money you owe).
   Synced like the rest (plnr-debts-v1). Shown on the name card and in Settings → Debts.
   It doesn't touch your budget or bank balances: the money already left (or will leave) a bank. */
(() => {
  const KEY = "plnr-debts-v1";   // [{id, who, amount, kind: "lent"|"owe"|"cash", date: "YYYY-MM-DD", note, paid, paidAt}]
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rupees = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const pad = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const nice = (s) => { try { return new Date(s + "T12:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }); } catch { return s; } };
  const toast = (title, body) => window.plnrNotify?.show?.({ title, body, tone: "good" });

  const load = () => { try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  const save = (list) => { localStorage.setItem(KEY, JSON.stringify(list)); refresh(); };
  const open = () => load().filter((d) => !d.paid);
  function totals() {
    let lent = 0, owe = 0, cash = 0;
    for (const d of open()) { const v = +d.amount || 0; if (d.kind === "owe") owe += v; else if (d.kind === "cash") cash += v; else lent += v; }
    return { lent, owe, cash, n: open().length };
  }

  /** One line under the name card: "₹2,130 lent out · comes back". */
  function heroHtml() {
    const t = totals();
    if (!t.n) return "";
    const parts = [];
    if (t.lent) parts.push(`<b>${rupees(t.lent)}</b> lent out`);
    if (t.cash) parts.push(`<b>${rupees(t.cash)}</b> cash / on hold`);
    if (t.owe) parts.push(`<b>${rupees(t.owe)}</b> you owe`);
    return `<button type="button" class="debt-line" data-debts><span class="debt-main">${parts.join(" · ")}</span><span class="debt-sub">not in banks</span><span class="debt-go" aria-hidden="true">›</span></button>`;
  }

  const KIND = { lent: "Owes you", owe: "You owe", cash: "Cash / on hold" };
  function sheet(pre) {
    document.getElementById("debtOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "debtOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet debt-sheet" role="dialog" aria-modal="true" aria-labelledby="debtTitle"></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const box = o.querySelector(".debt-sheet");
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    let kind = pre?.kind || "lent", showPaid = false, editing = null, preset = pre || null;

    const row = (d) => `<li class="debt-row ${d.paid ? "paid" : ""}" data-id="${esc(d.id)}">
        <div class="debt-who"><span class="debt-av">${esc((d.who || "?").trim().charAt(0).toUpperCase())}</span>
          <span><b>${esc(d.who || "Someone")}</b><small>${KIND[d.kind] || KIND.lent} · ${esc(nice(d.date))}${d.note ? " · " + esc(d.note) : ""}${d.paid ? (d.kind === "cash" ? " · used " : " · paid back ") + esc(nice(d.paidAt || d.date)) : ""}</small></span></div>
        <div class="debt-right"><span class="debt-amt ${d.kind === "owe" ? "owe" : d.kind === "cash" ? "cash" : "lent"}">${rupees(d.amount)}</span>
          ${d.paid ? `<button type="button" class="debt-btn ghost" data-undo="${esc(d.id)}">Undo</button>` : `<button type="button" class="debt-btn" data-paid="${esc(d.id)}">${d.kind === "cash" ? "Used / banked" : "Paid back"}</button>`}
          <button type="button" class="debt-btn ghost" data-edit="${esc(d.id)}" aria-label="Edit">Edit</button></div></li>`;

    const draw = () => {
      const all = load(), op = all.filter((d) => !d.paid), done = all.filter((d) => d.paid), t = totals();
      const e = editing ? all.find((d) => d.id === editing) : null;
      if (e) kind = e.kind || "lent";
      box.innerHTML = `<div class="al-head"><h2 id="debtTitle" class="nm-title">Debts</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <div class="debt-sum"><div><small>Owed to you</small><b class="lent">${rupees(t.lent)}</b></div><div><small>You owe</small><b class="owe">${rupees(t.owe)}</b></div>${t.cash ? `<div class="wide"><small>Cash / on hold</small><b class="cash">${rupees(t.cash)}</b></div>` : ""}</div>
        ${op.length ? `<ul class="debt-list">${op.map(row).join("")}</ul>` : `<p class="acc-help">No open debts.</p>`}
        ${done.length ? `<button type="button" class="debt-toggle" data-toggle>${showPaid ? "Hide" : "Show"} paid back (${done.length})</button>${showPaid ? `<ul class="debt-list">${done.map(row).join("")}</ul>` : ""}` : ""}
        <form class="debt-form" autocomplete="off">
          <div class="debt-form-title">${e ? "Edit" : "Add a debt"}</div>
          <div class="debt-kind" role="radiogroup">
            <button type="button" role="radio" aria-checked="${kind === "lent"}" class="${kind === "lent" ? "on" : ""}" data-kind="lent">They owe me</button>
            <button type="button" role="radio" aria-checked="${kind === "owe"}" class="${kind === "owe" ? "on" : ""}" data-kind="owe">I owe them</button>
            <button type="button" role="radio" aria-checked="${kind === "cash"}" class="${kind === "cash" ? "on" : ""}" data-kind="cash">Cash / on hold</button>
          </div>
          <label class="acc-in">Who <input name="who" maxlength="40" required value="${esc(e?.who || preset?.who || "")}" placeholder="name or where (e.g. on hold)"></label>
          <label class="acc-in">Amount ₹<input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${e ? esc(e.amount) : preset?.amount != null ? esc(preset.amount) : ""}"></label>
          <label class="acc-in">Date <input name="date" type="date" value="${esc(e?.date || today())}"></label>
          <label class="acc-in">Note <input name="note" maxlength="120" value="${esc(e?.note || preset?.note || "")}" placeholder="optional"></label>
          <div class="acc-actions">${e ? `<button type="button" class="debt-btn ghost danger" data-del="${esc(e.id)}">Delete</button><button type="button" class="debt-btn ghost" data-cancel>Cancel</button>` : ""}<button class="nm-save" type="submit">${e ? "Save" : "Add"}</button></div>
        </form>`;
    };

    o.addEventListener("click", (ev) => {
      const t = ev.target;
      if (t === o || t.closest(".al-x")) { close(); return; }
      const k = t.closest("[data-kind]"); if (k) { kind = k.dataset.kind; box.querySelectorAll("[data-kind]").forEach((b) => { const on = b.dataset.kind === kind; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); }); return; }
      if (t.closest("[data-toggle]")) { showPaid = !showPaid; draw(); return; }
      if (t.closest("[data-cancel]")) { editing = null; kind = "lent"; draw(); return; }
      const ed = t.closest("[data-edit]"); if (ed) { editing = ed.dataset.edit; draw(); box.querySelector(".debt-form")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
      const pd = t.closest("[data-paid]"); if (pd) { const all = load(), d = all.find((x) => x.id === pd.dataset.paid); if (d) { d.paid = true; d.paidAt = today(); save(all); toast(`${d.who} · ${rupees(d.amount)} settled`, "Moved to paid back."); draw(); } return; }
      const un = t.closest("[data-undo]"); if (un) { const all = load(), d = all.find((x) => x.id === un.dataset.undo); if (d) { d.paid = false; delete d.paidAt; save(all); draw(); } return; }
      const dl = t.closest("[data-del]"); if (dl) { if (!confirm("Delete this debt?")) return; save(load().filter((x) => x.id !== dl.dataset.del)); editing = null; draw(); return; }
    });
    o.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      const who = String(f.get("who") || "").trim(), amount = Math.round((+f.get("amount") || 0) * 100) / 100;
      if (!who || !(amount > 0)) return;
      const all = load();
      const item = { who, amount, kind, date: String(f.get("date") || today()), note: String(f.get("note") || "").trim() };
      if (editing) { const d = all.find((x) => x.id === editing); if (d) Object.assign(d, item); }
      else all.unshift({ id: "debt-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), paid: false, ...item });
      save(all);
      if (!editing && preset?.fromCalc && kind !== "owe") window.plnrCalc?.explained?.(amount);   // explains the calculator gap: not new money
      toast(editing ? "Saved" : `${rupees(amount)} · ${who}`, kind === "owe" ? "You owe this." : kind === "cash" ? "Counted as cash / on hold." : "Owed to you. Tap \"Paid back\" when it comes back.");
      editing = null; preset = null; kind = "lent"; draw();
      window.plnrCalc?.refresh?.();
    });
    draw();
    if (preset) setTimeout(() => box.querySelector(".debt-form")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 350);
  }

  /* Settings → "Debts" */
  function settingsRow() {
    let row = document.getElementById("settingsDebts");
    const t = totals();
    const sub = t.n ? [t.lent ? rupees(t.lent) + " owed to you" : "", t.cash ? rupees(t.cash) + " cash" : "", t.owe ? rupees(t.owe) + " you owe" : ""].filter(Boolean).join(" · ") : "Money lent or owed";
    if (row) { row.querySelector(".si-sub").textContent = sub; return true; }
    const anchor = document.getElementById("settingsPayApps") || document.getElementById("settingsClear");
    if (!anchor) return false;
    row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsDebts"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Debts</span><span class="si-arrow"><span class="si-sub">${esc(sub)}</span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
    row.addEventListener("click", () => sheet());
    return true;
  }
  if (!settingsRow()) { const mo = new MutationObserver(() => { if (settingsRow()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }

  function refresh() {
    settingsRow();
    window.plnrBanks?.render?.();
    window.plnrCalc?.refresh?.();
  }
  document.addEventListener("click", (e) => { if (e.target.closest?.("[data-debts]")) sheet(); });
  // Synced from the other device: show it
  window.addEventListener("storage", (e) => { if (e.key === KEY) refresh(); });

  window.plnrDebts = { load, totals, heroHtml, open: sheet, refresh };
})();
