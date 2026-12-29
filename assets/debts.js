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
  const first = (n) => String(n || "").toLowerCase().replace(/^(mr|mrs|ms|shri|smt|dr)\.?\s+/, "").split(/[^a-z0-9]+/).filter(Boolean)[0] || "";
  const sameWho = (a, b) => { const x = first(a), y = first(b); return x.length > 1 && x === y; };
  const partyOf = (t) => { const m = /^UPI~.*?---\s*(.+)$/.exec(t.desc || ""); return (m ? m[1] : t.info?.party || t.desc || "").trim(); };
  const unknown = (n) => !n || /^(unknown|unknown sender|someone)$/i.test(n);
  const days = (a, b) => Math.round((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 86400000);
  const left = (d) => Math.round(((+d.amount || 0) - (d.backs || []).reduce((s2, x) => s2 + (+x.amount || 0), 0)) * 100) / 100;

  function totals() {
    let lent = 0, owe = 0, cash = 0;
    for (const d of open()) { const v = d.kind === "lent" ? left(d) : +d.amount || 0; if (d.kind === "owe") owe += v; else if (d.kind === "cash") cash += v; else lent += v; }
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
        <div class="debt-right"><span class="debt-amt ${d.kind === "owe" ? "owe" : d.kind === "cash" ? "cash" : "lent"}">${rupees(d.kind === "lent" && !d.paid ? left(d) : d.amount)}${d.kind === "lent" && (d.backs || []).length && !d.paid ? `<small> of ${rupees(d.amount)}</small>` : ""}</span>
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
      const pd = t.closest("[data-paid]"); if (pd) { const all = load(), d = all.find((x) => x.id === pd.dataset.paid); if (d) { if (d.kind === "lent") paidBack(d); else { d.paid = true; d.paidAt = today(); } save(all); toast(`${d.who} · ${rupees(d.amount)} settled`, "Moved to paid back."); draw(); } return; }
      const un = t.closest("[data-undo]"); if (un) { const all = load(), d = all.find((x) => x.id === un.dataset.undo); if (d) { undoBacks(d); d.paid = false; delete d.paidAt; save(all); draw(); } return; }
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

  /* ═════════ I lent · paid back ═════════
     Lending is not spending: the bank payment for it leaves Monthly Expenses and stays in Lent (your bank
     balance still goes down, so your money stays the same). Money back from that person is not income:
     it comes off what they owe. The entries taken out are kept in the debt, so Undo puts them back. */
  function markAlert(t, flag) {
    try {
      const al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"), ref = t.info?.ref;
      const a = al.find((x) => !x.lent && (ref ? x.ref === ref : x.kind === t.kind && Math.abs(x.amount - t.amount) < 0.005 && (() => { const d = new Date(x.time); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` === t.date; })()));
      if (a) { a.lent = flag; localStorage.setItem("plnr-alerts-v1", JSON.stringify(al)); window.plnrAlerts?.refresh?.(); }
    } catch {}
  }
  const keep = (t) => ({ kind: t.kind, amount: t.amount, date: t.date, desc: t.desc, category: t.category, info: t.info });
  const takeOut = (t) => window.plnrRemoveTx?.((x) => x.id === t.id);

  /** Look at new budget entries: a lent payment leaving, or money coming back. */
  function claim(t) {
    if (!t || !/^UPI~/.test(t.desc || "") || t.category === "Self transfer") return false;
    const all = load(), who = partyOf(t);
    if (t.kind === "expense") {
      const d = all.find((x) => x.kind === "lent" && x.waiting && !x.paid && Math.abs(+x.amount - t.amount) < 0.5 && days(t.date, x.date) >= -1 && days(t.date, x.date) <= 3 && (sameWho(x.who, who) || unknown(who)));
      if (!d) return false;
      d.waiting = false; d.out = keep(t);
      takeOut(t); markAlert(t, "out"); save(all);
      window.plnrNotify?.show?.({ title: `${rupees(t.amount)} lent to ${d.who}`, body: "Kept in Lent · not counted as spending", tone: "good", onTap: () => sheet() });
      return true;
    }
    if (t.kind === "income" && !unknown(who)) {
      const d = all.find((x) => x.kind === "lent" && !x.paid && sameWho(x.who, who) && t.amount <= left(x) + 0.5)
        || all.find((x) => x.kind === "lent" && x.paid && x.backWait && sameWho(x.who, who) && Math.abs(+x.amount - t.amount) < 0.5);
      if (!d) return false;
      if (d.backWait) { delete d.backWait; d.backs = [{ amount: t.amount, date: t.date, entry: keep(t) }]; }
      else {
        (d.backs = d.backs || []).push({ amount: t.amount, date: t.date, entry: keep(t) });
        if (left(d) <= 0.5) { d.paid = true; d.paidAt = t.date; }
      }
      takeOut(t); markAlert(t, "back"); save(all);
      window.plnrNotify?.show?.({ title: `${rupees(t.amount)} back from ${d.who}`, body: d.paid ? "All paid back · not counted as income" : `Still lent ${rupees(left(d))} · not counted as income`, tone: "good", onTap: () => sheet() });
      return true;
    }
    return false;
  }

  // Watch the budget for new entries (from a bank SMS, a screenshot or by hand)
  let seen = null, timer = 0;
  const ids = () => new Set((window.plnrTxList?.() || []).map((t) => t.id));
  function reconcile() {
    if (!window.plnrTxList) return;
    const list = window.plnrTxList(), now = new Set(list.map((t) => t.id));
    if (!seen) { seen = now; return; }
    const fresh = list.filter((t) => !seen.has(t.id));
    seen = now;
    let n = 0; for (const t of fresh) if (claim(t)) n++;
    if (n) { seen = ids(); window.plnrRedraw?.(); }
  }
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === localStorage && k === "plnr-v5") { clearTimeout(timer); timer = setTimeout(reconcile, 250); }
  };
  setTimeout(reconcile, 1500);

  /** "I lent": who and how much. A payment already in the budget for it is taken out now; else the next one is. */
  function lend(pre = {}) {
    document.getElementById("lendOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "lendOverlay"; o.className = "nm-overlay";
    const amt = pre.amount != null ? Math.abs(pre.amount) : "";
    o.innerHTML = `<form class="nm-card al-card acc-sheet lend-sheet" role="dialog" aria-modal="true" aria-labelledby="lendTitle" autocomplete="off">
      <div class="al-head"><h2 id="lendTitle" class="nm-title">${pre.fromCalc ? "Put it in Lent" : "I lent money"}</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">${pre.fromCalc ? "Your calculator counts this money but plnr's banks don't show it. If someone has it, say who: it shows as Lent and your total stays the same." : "Not counted as spending. When they pay you back, plnr takes it off what they owe."}</p>
      <label class="acc-in">To whom <input name="who" maxlength="40" required placeholder="Name" value="${esc(pre.who || "")}"></label>
      <label class="acc-in">Amount ₹<input name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${esc(amt)}"></label>
      <label class="acc-in">Date <input name="date" type="date" value="${esc(pre.date || today())}"></label>
      <label class="acc-in">Note <input name="note" maxlength="120" placeholder="optional" value="${esc(pre.note || "")}"></label>
      <div class="acc-actions"><button class="nm-save" type="submit">Save</button></div></form>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest(".al-x")) close(); });
    setTimeout(() => o.querySelector(pre.fromCalc || pre.amount ? 'input[name="who"]' : 'input[name="who"]')?.focus(), 300);
    o.addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target), who = String(f.get("who") || "").trim(), amount = Math.round((+f.get("amount") || 0) * 100) / 100;
      if (!who || !(amount > 0)) return;
      const d = { id: "debt-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), who, amount, kind: "lent", date: String(f.get("date") || today()), note: String(f.get("note") || "").trim(), paid: false, waiting: !pre.fromCalc };
      const all = load(); all.unshift(d); save(all);
      if (pre.fromCalc) window.plnrCalc?.explained?.(amount);      // already part of your money: not new money
      close();
      // the payment may already be in the budget: take it out now
      let took = false;
      if (!pre.fromCalc) {
        const t = (window.plnrTxList?.() || []).filter((x) => x.kind === "expense").sort((a, b) => (b.date || "").localeCompare(a.date || ""))
          .find((x) => /^UPI~/.test(x.desc || "") && Math.abs(x.amount - amount) < 0.5 && days(x.date, d.date) >= -3 && days(x.date, d.date) <= 1 && (sameWho(who, partyOf(x)) || unknown(partyOf(x))));
        if (t) { seen = null; took = claim(t); reconcile(); window.plnrRedraw?.(); }
      }
      if (!took) toast(`${rupees(amount)} lent to ${who}`, pre.fromCalc ? "Shown as Lent · your total stays the same" : "When the bank payment comes in, plnr keeps it out of spending.");
      window.plnrCalc?.refresh?.();
    });
  }

  /** "Paid back" by hand: if the money still has to come in, the next payment from them isn't income either. */
  function paidBack(d) {
    d.paid = true; d.paidAt = today();
    if (!(d.backs || []).length) d.backWait = true;
  }
  /** Undo: put back what was taken out of the budget. */
  function undoBacks(d) {
    const back = (d.backs || []).map((x) => x.entry).filter(Boolean);
    if (back.length) window.plnrAddTx?.(back.map((t) => ({ ...t, addCategory: true })));
    d.backs = []; delete d.backWait;
  }

  window.plnrDebts = { load, totals, heroHtml, open: sheet, refresh, lend, claim, left };
})();
