/* plnr. Calculator check: share a screenshot of your calculator (your own money count) and plnr compares
   its total with what plnr knows: all bank balances + money lent out + cash / on hold (Debts).
   About the same → fine. Otherwise it asks where the difference is (lent, cash/hold, a wrong bank balance, spent).
   The last check also sets "Remaining" on the Income vs Expenses circle: the calculator total, moved by
   whatever changed in your banks since (so it stays right as you spend). Synced: plnr-calc-v1. */
(() => {
  const KEY = "plnr-calc-v1";   // {total, at, base}: base = plnr's count (banks + lent + cash) at the check, plus explained gaps
  const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rupees = (n) => (n < 0 ? "−" : "") + "₹" + Math.abs(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const round = (n) => Math.round(n * 100) / 100;
  const card = (o) => window.plnrNotify?.show?.(o);
  const state = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
  const setState = (s) => { localStorage.setItem(KEY, JSON.stringify(s)); refresh(); };

  /** What plnr knows you have right now. */
  function known() {
    const A = window.plnrAccounts, D = window.plnrDebts?.totals?.() || { lent: 0, cash: 0, owe: 0 };
    let banks = 0, frozen = 0, n = 0, unknown = 0;
    for (const a of A?.load?.() || []) {
      const b = A.balanceOf(a);
      if (!b.known) { unknown++; continue; }
      if (a.status === "frozen") frozen += b.amount; else { banks += b.amount; n++; }
    }
    return { banks: round(banks), frozen: round(frozen), n, unknown, lent: D.lent || 0, cash: D.cash || 0, owe: D.owe || 0, total: round(banks + (D.lent || 0) + (D.cash || 0)) };
  }

  /* ── Is this a calculator screenshot? → {total, expr} or null ── */
  const OP = "+\\-−–×x*÷/";
  const num = (s) => parseFloat(String(s).replace(/[,\s]/g, ""));
  function read(text) {
    const t = String(text || "");
    if (/\b(upi|paid|received|debited|credited|transaction|txn|a\/c|avl|balance|payment|rupees)\b/i.test(t)) return null;
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const isExpr = (l) => {
      const s = l.replace(/^[^\d(−-]+/, "").replace(/\s+/g, "");
      return new RegExp(`\\d[\\d,.]*[${OP}]\\(?[\\d,.]`).test(s) && new RegExp(`^[\\d,.()%${OP}=]+$`).test(s);
    };
    let e = -1;
    lines.forEach((l, i) => { if (isExpr(l)) e = i; });
    if (e < 0) return null;
    const keys = lines.filter((l) => /^(AC|C|CE|%|÷|×|=|00|\d|\.|\+|−|-|⌫|DEL)$/i.test(l)).length;
    if (keys < 2 && !/(^|\s)AC(\s|$)/m.test(t)) return null;
    // the result: first plain number shown after the sum (keypad digits are single characters)
    for (const l of lines.slice(e + 1)) {
      const m = /^=?\s*(−|-)?\s*([\d,]+(?:\.\d+)?)$/.exec(l);
      if (m && m[2].replace(/\D/g, "").length >= 2) return { total: (m[1] ? -1 : 1) * num(m[2]), expr: lines[e] };
    }
    // no result line: work the sum out ourselves (only when it starts with a number, i.e. nothing cut off)
    const s = lines[e].replace(/\s+/g, "").replace(/[−–]/g, "-").replace(/[×x]/g, "*").replace(/÷/g, "/").replace(/,/g, "").replace(/=$/, "");
    if (/^\d/.test(s) && /^[\d.+\-*/()]+$/.test(s)) {
      try { const v = Function(`"use strict";return (${s})`)(); if (isFinite(v)) return { total: round(v), expr: lines[e] }; } catch {}
    }
    return null;
  }

  /* ── The check ── */
  function check(text) {
    const r = read(text);
    if (!r) return null;
    open(r.total, r.expr);
    return { result: "calculator", total: r.total };
  }

  function open(total, expr) {
    const k = known();
    const diff = round(total - k.total);
    const ok = Math.abs(diff) <= Math.max(100, Math.abs(total) * 0.005);
    setState({ total, at: Date.now(), base: k.total });
    document.getElementById("calcOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "calcOverlay"; o.className = "nm-overlay";
    const line = (label, v, cls = "") => `<li class="${cls}"><span>${label}</span><b>${rupees(v)}</b></li>`;
    o.innerHTML = `<div class="nm-card al-card acc-sheet calc-sheet" role="dialog" aria-modal="true" aria-labelledby="calcTitle">
      <div class="al-head"><h2 id="calcTitle" class="nm-title">Calculator check</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <div class="calc-top"><small>Your calculator</small><b>${rupees(total)}</b>${expr ? `<span class="calc-expr">${esc(expr)}</span>` : ""}</div>
      <ul class="calc-lines">
        ${line(`All banks${k.n ? ` (${k.n})` : ""}`, k.banks)}
        ${k.lent ? line("Lent out", k.lent) : ""}
        ${k.cash ? line("Cash / on hold", k.cash) : ""}
        ${line("plnr knows", k.total, "sum")}
      </ul>
      ${k.frozen ? `<p class="acc-help">${rupees(k.frozen)} in frozen banks isn't counted.</p>` : ""}
      ${k.unknown ? `<p class="acc-help">${k.unknown} bank${k.unknown > 1 ? "s have" : " has"} no balance yet.</p>` : ""}
      ${ok ? `<div class="calc-verdict ok">✓ Matches${diff ? ` · ${rupees(Math.abs(diff))} apart` : " exactly"}</div>
             <div class="acc-actions"><button class="nm-save" type="button" data-close>Done</button></div>`
        : diff > 0 ? `<div class="calc-verdict warn"><b>${rupees(diff)} more</b> on your calculator. Where is it?</div>
             <div class="calc-opts">
               <button type="button" data-go="lent">Lent to someone</button>
               <button type="button" data-go="cash">Cash / on hold</button>
               <button type="button" data-go="bank">A bank balance is wrong</button>
               <button type="button" data-go="keep" class="ghost">Just keep the calculator total</button>
             </div>`
        : `<div class="calc-verdict warn"><b>${rupees(-diff)} less</b> on your calculator. What happened?</div>
             <div class="calc-opts">
               <button type="button" data-go="spent">I spent it (add to expenses)</button>
               <button type="button" data-go="bank">A bank balance is wrong</button>
               <button type="button" data-go="keep" class="ghost">Just keep the calculator total</button>
             </div>`}
      <p class="acc-help calc-note">Remaining on the Income vs Expenses circle now starts from ${rupees(total)}.</p>
    </div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => {
      if (e.target === o || e.target.closest(".al-x,[data-close]")) { close(); return; }
      const go = e.target.closest("[data-go]")?.dataset.go; if (!go) return;
      const gap = Math.abs(diff);
      if (go === "lent") { close(); window.plnrDebts?.open?.({ kind: "lent", amount: gap, note: "calculator check", fromCalc: true }); }
      else if (go === "cash") { close(); window.plnrDebts?.open?.({ kind: "cash", amount: gap, who: "On hold", note: "calculator check", fromCalc: true }); }
      else if (go === "bank") { close(); window.plnrAccounts?.open?.(); }
      else if (go === "spent") {
        const d = new Date(), p = (n) => String(n).padStart(2, "0");
        window.plnrAddTx?.([{ kind: "expense", amount: gap, date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, desc: "Not in plnr (calculator check)", category: "Other" }]);
        card({ title: `${rupees(gap)} added to expenses`, body: "From your calculator check.", tone: "info" });
        close();
      } else { close(); card({ title: "Calculator total kept", body: `Remaining shows ${rupees(total)}.`, tone: "info" }); }
    });
  }

  /** A gap was explained in Debts (lent / cash): it was already part of your money, not new money. */
  function explained(amount) {
    const s = state(); if (!s) return;
    s.base = round((+s.base || 0) + (+amount || 0)); setState(s);
  }

  /** Remaining = the calculator total, moved by what changed in plnr's count since the check. */
  function remaining() {
    const s = state(); if (!s || !isFinite(+s.total)) return null;
    return round(+s.total + (known().total - (+s.base || 0)));
  }

  window.plnrDonut = ({ lbl, val, legend }) => {
    const r = remaining(); if (r == null || !lbl || !val) return;
    const s = state();
    lbl.textContent = r >= 0 ? "Remaining" : "Short";
    val.textContent = rupees(r);
    val.title = `From your calculator check (${new Date(s.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })})`;
    legend?.querySelectorAll(".leg-item").forEach((it) => { if (/^(Remaining|Over)\b/.test(it.textContent.trim())) it.lastChild.textContent = `Remaining ${rupees(r)} · calculator`; });
  };
  function refresh() { const lbl = document.getElementById("donutLbl"), val = document.getElementById("donutVal"); if (lbl && val && state()) window.plnrDonut({ lbl, val, legend: document.getElementById("donutLegend") }); }
  window.addEventListener("storage", (e) => { if (e.key === KEY) refresh(); });

  window.plnrCalc = { read, check, open, known, remaining, explained, refresh, state };
})();
