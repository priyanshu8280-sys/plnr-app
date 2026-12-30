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

  /* ── Is this a calculator screenshot? → {total, expr, guessed?} or null ──
     Works for any calculator app: sum + result (most), result only after "=", history lines above,
     long sums wrapped over two lines, Indian grouping (1,98,220), spaces (19 822), "=19,822", keypad
     read as single keys or as whole rows ("7 8 9 ×"), and the usual reader slips (x/X for ×, — for −). */
  const OPS = "+\\-−–—×xX*÷/";
  const KEY_TOKEN = /^(AC|C|CE|CLR|DEL|⌫|<|%|÷|×|x|X|\*|\/|−|–|—|-|\+|=|\.|,|\d|00|000|\(\)|\(|\)|\+\/-|±|M\+|M-|MR|MC|√|π|e|RAD|DEG|INV|sin|cos|tan|ln|log|x²|\^|!)$/i;
  const num = (s) => parseFloat(String(s).replace(/[,\s]/g, ""));
  const tidy = (l) => l.replace(/[−–—]/g, "-").replace(/[×xX]/g, "*").replace(/÷/g, "/");
  function read(text) {
    const t = String(text || "");
    // payment / bank screens are never calculators
    if (/\b(upi|paid|received|debited|credited|transaction|txn|a\/c|avl|balance|payment|rupees|wallet|bank)\b/i.test(t)) return null;
    const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const tokens = lines.flatMap((l) => l.split(/\s+/));
    const keyCount = tokens.filter((w) => KEY_TOKEN.test(w)).length;
    const isKeyRow = (l) => l.split(/\s+/).every((w) => KEY_TOKEN.test(w));
    // a sum: numbers joined by operators ("250-1,300+2,000", "1 , 000 × 3", "(12+3)÷5")
    const isExpr = (l) => {
      if (isKeyRow(l)) return false;
      const s = tidy(l).replace(/^[^\d(\-]+/, "").replace(/\s+/g, "").replace(/[|Il]$/, "").replace(/=$/, "");
      return /\d[\d,.]*%?[+\-*/]\(?-?[\d,.(]/.test(s) && /^[\d,.()%+\-*/]+$/.test(s);
    };
    // a shown number: ≥2 digits, not a keypad key, not a time (11:48) or battery/percent
    const asNumber = (raw) => {
      // reader slips in big thin fonts: "19, 172", "19,l72", "I9,172", "19 ,172", "O" for 0
      let l = raw.replace(/(\d)\s*;(?=\s*\d)/g, "$1,").replace(/\s*([,.])\s*/g, "$1").trim();   // "19;172" → "19,172"
      if (/^[=≈\-−–]?\s*[\dlI|!Oo,.\s]+$/.test(l) && (l.match(/\d/g) || []).length >= 2) l = l.replace(/[lI|!]/g, "1").replace(/[Oo]/g, "0");
      const m = /^(?:=|≈)?\s*(-|−|–)?\s*(\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)$/.exec(l);
      if (!m || isKeyRow(l) || /^0+$/.test(m[2].replace(/\D/g, ""))) return null;
      if (m[2].replace(/\D/g, "").length < 2) return null;
      return (m[1] ? -1 : 1) * num(m[2]);
    };
    const exprIdx = lines.map((l, i) => (isExpr(l) ? i : -1)).filter((i) => i >= 0);
    const looksCalc = keyCount >= 5 || /(^|\s)AC(\s|$)/m.test(t) || (exprIdx.length && keyCount >= 2);
    if (!looksCalc) return null;

    if (exprIdx.length) {
      // the latest sum (history sits above it); join a sum wrapped over the next line(s)
      let e = exprIdx[exprIdx.length - 1], start = e;
      while (start > 0 && /[+\-*/]$/.test(tidy(lines[start - 1]).replace(/\s+/g, "")) && !isKeyRow(lines[start - 1])) start--;
      const expr = lines.slice(start, e + 1).join("").replace(/[|]\s*$/, "");
      // the result: first shown number after the sum…
      // phone readers may list the result after the keypad keys: prefer a real-looking number
      // (with a separator, or 3+ digits) over a 2-digit fragment like "88" read off the keys
      const after = lines.slice(e + 1).map((l) => ({ l, v: asNumber(l) })).filter((x) => x.v != null);
      const strong = after.find((x) => /[,.;]/.test(x.l) || String(Math.abs(Math.trunc(x.v))).length >= 3);
      if (strong) return { total: strong.v, expr };
      if (after.length) return { total: after[0].v, expr, guessed: true };
      // …or an "=" line just above it (some apps put the answer on top)
      const above = start > 0 ? lines[start - 1] : "";
      if (/^(=|≈)/.test(above)) { const v = asNumber(above); if (v != null) return { total: v, expr }; }
      for (let i = start - 1; i >= 0 && i >= start - 3; i--) {
        const v = asNumber(lines[i]);
        if (v != null && (Math.abs(v) >= 100 || /[,.]/.test(lines[i]))) return { total: v, expr };
      }
      // nothing shown: work it out (may be cut off at the start, so it gets confirmed)
      const sx = tidy(expr).replace(/\s+/g, "").replace(/,/g, "").replace(/=$/, "").replace(/(\d+(?:\.\d+)?)%/g, "($1/100)");
      if (/^[\d(]/.test(sx) && /^[\d.+\-*/()]+$/.test(sx)) {
        try { const v = Function(`"use strict";return (${sx})`)(); if (isFinite(v) && v) return { total: round(v), expr, guessed: true }; } catch {}
      }
      return { total: null, expr };
    }
    // no sum on screen (after "=" some apps show only the answer): the biggest shown number above the keypad
    const firstKey = lines.findIndex(isKeyRow);
    const area = firstKey > 0 ? lines.slice(0, firstKey) : lines;
    const nums = area.map(asNumber).filter((v) => v != null && !/^\d{1,2}$/.test(String(Math.abs(v))));
    if (nums.length) { const v = nums.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)); return { total: v, expr: "", guessed: nums.length > 1 }; }
    return { total: null, expr: "" };
  }

  /* ── The check ── */
  function check(text) {
    const r = read(text);
    if (!r) return null;
    // total not shown, or only worked out from a sum that may be cut off: let the person type / confirm it
    if (!r.total || r.guessed) { ask(r.expr, r.guessed && r.total > 0 ? r.total : null, text); return { result: "calculator", total: null }; }
    open(r.total, r.expr);
    // look for bank messages plnr missed first; if any turn up, this check redraws with them
    window.plnrSmsImport?.catchUp?.(true);
    return { result: "calculator", total: r.total };
  }

  let shown = null;   // {total, expr} of the check on screen
  const ago = (t) => {
    if (!t) return "";
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 60) return m <= 1 ? "just now" : `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return `${d} day${d > 1 ? "s" : ""} ago`;
  };
  /** Every bank with its balance, and payments that went into no bank yet. */
  function bankCheck() {
    const A = window.plnrAccounts, accs = A?.load?.() || [];
    let al = [];
    try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    const rows = accs.map((a) => ({ a, b: A.balanceOf(a) }))
      .sort((x, y) => (Number(x.a.status === "frozen") - Number(y.a.status === "frozen")) || (Number(y.b.known) - Number(x.b.known)) || (y.b.amount - x.b.amount));
    const loose = al.filter((x) => !x.bank && !x.acct && !x.self && Date.now() - x.time < 14 * 86400000 && !A?.accountFor?.(x))
      .sort((x, y) => y.time - x.time).slice(0, 5);
    const logo = (b) => window.plnrBanks?.logo?.(b, "xs") || "";
    const name = (a) => `${esc(a.bank)}${a.acct ? ` ••${esc(String(a.acct).slice(-4))}` : ""}`;
    const list = rows.map(({ a, b }) => {
      const note = a.status === "frozen" ? "frozen · not counted" : !b.known ? "no balance yet" : b.fromSms ? `bank SMS ${ago(b.since)}` : `you set it ${ago(b.since)}`;
      return `<li class="${a.status === "frozen" || !b.known ? "dim" : ""}"><span class="calc-bn">${logo(a.bank)}<span>${name(a)}<small>${note}</small></span></span><b>${b.known ? rupees(b.amount) : "—"}</b></li>`;
    }).join("");
    const pick = (x) => `<div class="calc-loose-one"><p><b>${rupees(x.amount)}</b> ${x.kind === "income" ? "from" : "to"} ${esc(x.party || "someone")} · ${esc(new Date(x.time).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</p>
      <div class="calc-banks">${accs.filter((a) => a.status !== "frozen").map((a) => `<button type="button" data-loose="${esc(x.id)}" data-acc="${esc(a.id)}">${logo(a.bank)}<span>${name(a)}</span></button>`).join("")}</div></div>`;
    return {
      list: accs.length ? `<ul class="calc-banklist">${list}</ul>` : "",
      loose: loose.length ? `<div class="calc-loose"><p class="calc-loose-h">${loose.length === 1 ? "This payment isn't in a bank yet" : `${loose.length} payments aren't in a bank yet`}. Which bank was it?</p>${loose.map(pick).join("")}</div>` : "",
      n: loose.length,
    };
  }

  function open(total, expr) {
    shown = { total, expr };
    const k = known();
    const bc = bankCheck();
    const diff = round(total - k.total);
    const ok = Math.abs(diff) <= Math.max(100, Math.abs(total) * 0.005);
    setState({ total, at: Date.now(), base: k.total, debts: round((k.lent || 0) + (k.cash || 0)), adj: 0 });
    document.getElementById("calcOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "calcOverlay"; o.className = "nm-overlay";
    const line = (label, v, cls = "") => `<li class="${cls}"><span>${label}</span><b>${rupees(v)}</b></li>`;
    o.innerHTML = `<div class="nm-card al-card acc-sheet calc-sheet" role="dialog" aria-modal="true" aria-labelledby="calcTitle">
      <div class="al-head"><h2 id="calcTitle" class="nm-title">Calculator check</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <div class="calc-top"><small>Your calculator</small><div class="calc-total"><b>${rupees(total)}</b><button type="button" class="calc-edit" data-edit>Not right? Edit</button></div>${expr ? `<span class="calc-expr">${esc(expr)}</span>` : ""}</div>
      ${bc.loose}
      <ul class="calc-lines">
        <li class="calc-bankrow"><details${ok && !bc.n ? "" : " open"}><summary><span>All banks${k.n ? ` (${k.n})` : ""} <i class="calc-more">see each</i></span><b>${rupees(k.banks)}</b></summary>${bc.list}</details></li>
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
      if (e.target.closest("[data-edit]")) { close(); setTimeout(() => ask(expr, total), 330); return; }
      const lb = e.target.closest("[data-loose]");
      if (lb) {
        // a payment that named no bank: put it in the bank you picked, then check again with it counted
        window.plnrAlerts?.assignBank?.(lb.dataset.loose, lb.dataset.acc);
        window.plnrBanks?.render?.();
        redo();
        return;
      }
      const sb = e.target.closest("[data-spentbank]");
      if (sb) {
        const gapAmt = Math.abs(diff), d = new Date(), p = (n) => String(n).padStart(2, "0");
        const acc = (window.plnrAccounts?.load?.() || []).find((a) => a.id === sb.dataset.spentbank);
        const bankName = acc?.bank || "";
        window.plnrAddTx?.([{ kind: "expense", amount: gapAmt, date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, desc: bankName ? `UPI~${bankName}--- Found by calculator check` : "Found by calculator check", category: "Other" }]);
        if (acc) {
          // a bank payment plnr never got a message for: it lowers that bank's balance
          try {
            const al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"), t = Date.now();
            al.unshift({ id: `${t}-calc-${Math.round(gapAmt * 100)}`, kind: "expense", amount: gapAmt, party: "Found by calculator check", bank: acc.bank, acct: acc.acct || "", app: "Manual", ref: "", time: t, read: true });
            localStorage.setItem("plnr-alerts-v1", JSON.stringify(al));
            window.plnrAlerts?.refresh?.();
          } catch {}
          explained(-gapAmt);   // the gap is now in plnr's count: Remaining stays the calculator total
        }
        window.plnrRedraw?.(); window.plnrBanks?.render?.(); refresh();
        card({ title: `${rupees(gapAmt)} ${bankName ? "from " + bankName : "cash"} added`, body: bankName ? `${bankName}'s balance and your expenses now include it.` : "Added to expenses.", tone: "info" });
        close(); return;
      }
      const go = e.target.closest("[data-go]")?.dataset.go; if (!go) return;
      const gap = Math.abs(diff);
      if (go === "lent") { close(); window.plnrDebts?.open?.({ kind: "lent", amount: gap, note: "calculator check", fromCalc: true }); }
      else if (go === "cash") { close(); window.plnrDebts?.open?.({ kind: "cash", amount: gap, who: "On hold", note: "calculator check", fromCalc: true }); }
      else if (go === "bank") { close(); window.plnrAccounts?.open?.(); }
      else if (go === "spent") {
        // which bank did it go out of? Then it comes off that bank too (not only the expenses)
        const accs = window.plnrAccounts?.load?.() || [];
        const opts = o.querySelector(".calc-opts");
        opts.innerHTML = `<p class="acc-help">Which bank was it paid from?</p>
          <div class="calc-banks">${accs.map((a) => `<button type="button" data-spentbank="${esc(a.id)}">${window.plnrBanks?.logo?.(a.bank, "xs") || ""}<span>${esc(a.bank)}${a.acct ? ` ••${esc(String(a.acct).slice(-4))}` : ""}</span></button>`).join("")}
          <button type="button" data-spentbank="" class="ghost"><span>Cash (not from a bank)</span></button></div>`;
        return;
      } else { close(); card({ title: "Calculator total kept", body: `Remaining shows ${rupees(total)}.`, tone: "info" }); }
    });
  }

  /** Draw the check on screen again (a bank was picked, or missed bank messages were found). */
  function redo() {
    const o = document.getElementById("calcOverlay");
    if (!o || !shown) return;
    const st = o.querySelector(".calc-sheet")?.scrollTop || 0;
    open(shown.total, shown.expr);
    const n = document.getElementById("calcOverlay");
    n?.classList.add("open");
    const sh = n?.querySelector(".calc-sheet"); if (sh) sh.scrollTop = st;
    refresh();
  }
  window.addEventListener("plnr-caughtup", () => redo());

  /** The total couldn't be read (or was wrong): type it. */
  function ask(expr, was, rawText) {
    document.getElementById("calcOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "calcOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet calc-sheet" role="dialog" aria-modal="true" aria-labelledby="calcTitle">
      <div class="al-head"><h2 id="calcTitle" class="nm-title">Calculator check</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">${was != null ? "Check the total from your calculator (fix it if needed):" : "This looks like your calculator, but plnr couldn't read its total. Type it:"}</p>
      ${expr ? `<span class="calc-expr">${esc(expr)}</span>` : ""}
      <form class="calc-ask"><label class="acc-in">Total ₹<input name="t" type="number" inputmode="decimal" step="0.01" required value="${was != null ? esc(was) : ""}"></label>
      <div class="acc-actions"><button class="nm-save" type="submit">Check</button></div></form>
      ${rawText ? `<details class="calc-raw"><summary>What plnr read</summary><pre>${esc(String(rawText).slice(0, 600))}</pre></details>` : ""}
    </div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest(".al-x")) close(); });
    o.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = round(+new FormData(e.target).get("t"));
      if (!isFinite(v) || !v) return;
      close(); setTimeout(() => open(v, expr), 330);
    });
    setTimeout(() => o.querySelector("input")?.focus(), 350);
  }

  /** A gap was explained in Debts (lent / cash): it was already part of your money, not new money. */
  function explained(amount) {
    const s = state(); if (!s) return;
    s.base = round((+s.base || 0) + (+amount || 0));
    s.adj = round((+s.adj || 0) + (+amount || 0));
    setState(s);
  }

  /** Money in / out of your (not frozen) banks from payments made after the check. Goes by when each payment
      happened, so a late SMS or a bank picked later for an earlier payment isn't taken off a second time. */
  function flowSince(at) {
    const A = window.plnrAccounts; if (!A) return 0;
    const list = A.load();
    let al = []; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    let f = 0;
    for (const x of al) {
      if (!(x.time > at)) continue;
      const acc = A.accountFor(x, list);
      if (!acc || acc.status === "frozen") continue;
      f += x.kind === "income" ? +x.amount : -x.amount;
    }
    return round(f);
  }

  const born = (d) => { const m = /^debt-([a-z0-9]{8})/.exec(d.id || ""); return m ? parseInt(m[1], 36) : 0; };   // when the entry was added
  /** Lent / on-hold changes since the check. The calculator total is the truth: clearing an entry it already
      covered changes nothing, unless that money came into a bank after the check (already in flowSince: not twice). */
  function debtsSince(s) {
    const at = +s.at || 0, A = window.plnrAccounts, day = new Date(at), p = (n) => String(n).padStart(2, "0");
    const checkDay = `${day.getFullYear()}-${p(day.getMonth() + 1)}-${p(day.getDate())}`;
    const all = (window.plnrDebts?.load?.() || []).filter((d) => d.kind !== "owe");
    const sum = (l) => round(l.reduce((t, d) => t + (+d.amount || 0), 0));
    const before = all.filter((d) => born(d) <= at), old = sum(before.filter((d) => !d.paid));
    const cleared = before.filter((d) => d.paid && (d.paidAt || "") >= checkDay);
    const then = s.debts != null ? +s.debts || 0 : round(old + sum(cleared));   // lent + cash at the check
    const adj = +s.adj || 0, added = sum(all.filter((d) => born(d) > at && !d.paid));
    const fresh = adj > 0 ? Math.max(0, added - adj) : added - adj;   // adj: gaps explained at the check, already in the total
    let gone = round(then - old);
    if (gone <= 0) return round(fresh - gone);
    // of what was cleared, how much came back into a bank?
    const list = A?.load?.() || [];
    let al = []; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    const inn = al.filter((x) => { if (x.kind !== "income" || x.self || !(x.time > at)) return false; const a = A?.accountFor(x, list); return a && a.status !== "frozen"; });
    const take = (amount, who) => {
      const i = inn.findIndex((x) => Math.abs(+x.amount - amount) < 1);
      if (i >= 0) return +inn.splice(i, 1)[0].amount;
      const w = String(who || "").trim().toLowerCase().split(/\s+/)[0];
      if (w.length < 3) return 0;
      let got = 0;   // paid back in parts by the same person
      for (let j = inn.length - 1; j >= 0; j--) if (String(inn[j].party || "").toLowerCase().split(/[^a-z0-9]+/).includes(w) && got + +inn[j].amount <= amount + 1) got += +inn.splice(j, 1)[0].amount;
      return got;
    };
    let back = 0;
    for (const d of cleared) { back += take(+d.amount || 0, d.who); gone -= +d.amount || 0; }
    if (gone >= 1) back += take(round(gone), "");   // an entry deleted or lowered
    return round(fresh - Math.min(back, then - old));
  }

  /** Remaining = the calculator total, moved by the payments after the check and by changes in lent / cash. */
  function remaining() {
    const s = state(); if (!s || !isFinite(+s.total) || !+s.total) return null;
    return round(+s.total + flowSince(+s.at || 0) + debtsSince(s));
  }

  /* The "spent but not added" line is switched off: Income − Expenses of one month can't be compared with your
     money (what you had before the month, and money moved between months, make huge false gaps). */
  const SHOW_GAP = false;
  function gapRow(legend, income, spent, money) {
    if (!SHOW_GAP) { document.getElementById("calcGap")?.remove(); return; }
    const bn = window.plnrBudgetNow?.();
    let row = document.getElementById("calcGap");
    const here = bn && Math.abs(bn.income - income) < 0.5 && Math.abs(bn.spent - spent) < 0.5;   // the circle shows this month
    const gap = round((income - spent) - money);
    if (!legend || !here || Math.abs(gap) < 1) { row?.remove(); return; }
    if (!row) { row = document.createElement("div"); row.id = "calcGap"; row.className = "calc-gap"; legend.after(row); }
    row.innerHTML = `<b class="${gap > 0 ? "neg" : "pos"}">${rupees(Math.abs(gap))} ${gap > 0 ? "spent but not added" : "received but not added"}</b>
      <small>plnr expects ${rupees(income - spent)}, you have ${rupees(money)}</small>
      <button type="button" data-gaprec="${gap}">${gap > 0 ? "Add as spent" : "Add as income"}</button>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-gaprec]"); if (!b) return;
    const gap = +b.dataset.gaprec, amt = Math.abs(gap), out = gap > 0;
    if (!confirm(out
      ? `Add ${rupees(amt)} to this month's expenses as "Not recorded (cash or other)"?\n\nYour banks and Remaining stay the same; Income − Expenses will match Remaining.`
      : `Add ${rupees(amt)} to this month's income as "Not recorded money in"?\n\nYour banks and Remaining stay the same; Income − Expenses will match Remaining.`)) return;
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    window.plnrAddTx?.([{ kind: out ? "expense" : "income", amount: amt, date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      desc: out ? "Not recorded (cash or other) · calculator check" : "Not recorded money in · calculator check", category: out ? "Other" : "One-time", addCategory: true }]);
    window.plnrRedraw?.(); refresh();
    card({ title: `${rupees(amt)} recorded`, body: "Income − Expenses now matches Remaining.", tone: "good" });
  });

  window.plnrDonut = ({ lbl, val, legend, income, spent }) => {
    if (!lbl || !val) return;
    // the same figure as Safe to spend: your calculator check, else banks + lent out + cash on hold
    const mn = window.plnrMoneyNow?.();
    if (!mn || mn.from === "budget") return;
    const r = round(mn.total), s = state();
    lbl.textContent = r >= 0 ? "Remaining" : "Short";
    val.textContent = rupees(r);
    val.title = mn.from === "calc" ? `From your calculator check (${new Date(s.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })})` : "All banks + lent out + cash on hold";
    legend?.querySelectorAll(".leg-item").forEach((it) => { if (/^(Remaining|Over)\b/.test(it.textContent.trim())) it.lastChild.textContent = `Remaining ${rupees(r)}${mn.from === "calc" ? " · calculator" : " · banks"}`; });
    const bn = window.plnrBudgetNow?.();
    gapRow(legend, income ?? bn?.income ?? 0, spent ?? bn?.spent ?? 0, r);
  };
  function refresh() {
    const lbl = document.getElementById("donutLbl"), val = document.getElementById("donutVal");
    if (lbl && val) window.plnrDonut({ lbl, val, legend: document.getElementById("donutLegend") });
    window.plnrDaily?.render?.();   // Safe to spend uses the same figure
  }
  window.addEventListener("storage", (e) => { if (e.key === KEY) refresh(); });
  // the circle is drawn before this file loads: put the right figure in once everything is ready
  const settle = () => { refresh(); setTimeout(refresh, 800); setTimeout(refresh, 2500); };
  if (document.readyState === "complete") settle(); else window.addEventListener("load", settle);

  window.plnrCalc = { read, check, open, ask, known, remaining, explained, refresh, state };
})();
