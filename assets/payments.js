// Auto-track payments (Android app only): payments read from UPI / bank app notifications are added
// to the budget automatically, with date, time, who and which app. Everything stays on this phone.
(() => {
  const app = window.PlnrAndroid && typeof window.PlnrAndroid.paymentsStatus === "function" ? window.PlnrAndroid : null;
  if (!app) return;
  // The standard APK doesn't include Auto-track (Google blocks notification access in sideloaded apps); hide it there.
  // Instead it explains the ways that need no special permission: share or paste a bank SMS, or a screenshot.
  try { if (JSON.parse(app.paymentsStatus()).supported === false) { standardHelp(); return; } } catch {}
  function standardHelp() {
    const open = () => {
      document.getElementById("payOverlay")?.remove();
      const o = document.createElement("div");
      o.id = "payOverlay"; o.className = "nm-overlay";
      o.innerHTML = `<div class="nm-card pay-card" role="dialog" aria-modal="true" aria-labelledby="payTitle">
        <h2 id="payTitle" class="nm-title">Add payments fast</h2>
        <p class="nm-sub">Android lets only Play Store apps read SMS by themselves. These work on every phone, with no extra permission:</p>
        <ol class="pay-steps">
          <li><b>Bank SMS:</b> in Messages, long-press the message → <b>Share</b> → <b>plnr.</b></li>
          <li><b>Copied SMS:</b> tap <b>+</b> → <b>Paste bank SMS</b></li>
          <li><b>Screenshot:</b> in Google Pay / PhonePe, <b>Share</b> the receipt → <b>plnr.</b></li>
        </ol>
        <button class="nm-save" type="button" id="payPaste">Paste bank SMS</button>
        <button class="nm-skip" type="button" id="payClose">Close</button></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
      o.querySelector("#payPaste").addEventListener("click", () => { close(); window.plnrScan?.pasteSms?.(); });
      o.querySelector("#payClose").addEventListener("click", close);
      o.addEventListener("click", (e) => { if (e.target === o) close(); });
    };
    document.addEventListener("DOMContentLoaded", () => {
      const anchor = document.getElementById("settingsCats");
      if (!anchor || document.getElementById("settingsPay")) return;
      const row = document.createElement("div");
      row.className = "settings-item"; row.id = "settingsPay"; row.tabIndex = 0; row.setAttribute("role", "button");
      row.innerHTML = `<span class="si-label">Add payments from SMS</span><span class="si-arrow"><span class="si-sub">Share or paste</span> ›</span>`;
      anchor.parentNode.insertBefore(row, anchor);
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  }

  const status = () => { try { return JSON.parse(app.paymentsStatus()); } catch { return { on: false, access: false }; } };
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const card = (o) => window.plnrNotify?.show(o);
  const pad = (n) => String(n).padStart(2, "0");

  // Guess a category from who was paid; only categories that exist in your list are used.
  const RULES = {
    expense: [
      ["Food", /zomato|swiggy|domino|pizza|kfc|mcdonald|burger|cafe|café|chai|tea|restaurant|dhaba|bakery|biryani|food|eats|starbucks|haldiram|blinkit|zepto|instamart|bigbasket|grocer|kirana|dmart|milk/i],
      ["Shopping", /amazon|flipkart|myntra|ajio|meesho|nykaa|tata ?cliq|croma|reliance|decathlon|ikea|store|mart|shop|fashion|lenskart/i],
      ["Bills", /jio|airtel|\bvi\b|vodafone|bsnl|electric|bescom|tneb|msedcl|power|gas|water|recharge|dth|tata ?play|bill|insurance|lic\b/i],
      ["Internet", /broadband|fibernet|fiber|internet|wifi|wi-fi|act\b|hathway|excitel/i],
      ["Rent", /\brent\b|landlord|\bpg\b|hostel|nobroker|housing|society|maintenance/i],
    ],
    income: [
      ["Salary", /salary|payroll|wages|stipend/i],
      ["Business", /business|client|invoice|order|sale/i],
    ],
  };
  function guessCategory(kind, party) {
    const cats = window.plnrCategories?.(kind) || [];
    for (const [name, re] of RULES[kind] || []) if (re.test(party || "") && cats.includes(name)) return name;
    return "";
  }

  function bankLabel(p) { return p.bank ? p.bank + (p.acct ? " ••" + String(p.acct).slice(-4) : "") : ""; }

  const GENERIC = new Set(["", "Other", "One-time", "Self transfer"]);
  const partyOf = (desc) => { const m = /^UPI~.*?---\s*(.+)$/.exec(desc || ""); return m ? m[1].trim().toLowerCase() : ""; };

  /** The category you last gave this person/shop (any month), e.g. you once set "Zomato" to Food. */
  function learnedCategory(kind, party) {
    const key = String(party || "").trim().toLowerCase();
    if (!key || /^unknown/.test(key)) return "";
    const past = (window.plnrTxList?.() || []).filter((t) => t.kind === kind && partyOf(t.desc) === key && !GENERIC.has(t.category || ""));
    past.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return past[0]?.category || "";
  }

  /** Money moved between your own two banks: a debit and a credit of the same amount, different banks, within 15 min. */
  function transferPartner(p, pool) {
    if (!p.bank) return null;
    return pool.find((q) => q !== p && q.kind !== p.kind && q.bank && q.bank !== p.bank
      && Math.abs((+q.amount || 0) - (+p.amount || 0)) < 0.005 && Math.abs((q.time || 0) - (p.time || 0)) <= 15 * 60000) || null;
  }

  /** A payment → a budget entry, the same way Auto-track adds it (also used by the bank message import). */
  function toEntry(p, extra) {
    const d = new Date(p.time || Date.now());
    const inc = p.kind === "income";
    const guessed = p.selfTransfer ? "Self transfer" : (learnedCategory(inc ? "income" : "expense", p.party) || guessCategory(inc ? "income" : "expense", p.party));
    return {
      kind: inc ? "income" : "expense",
      amount: p.amount,
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      desc: `UPI~${p.bank || (p.app && p.app !== "Bank SMS" ? p.app : "Bank")}--- ${p.party || (inc ? "Unknown sender" : "Unknown")}`,
      category: guessed || (inc ? "One-time" : "Other"),
      addCategory: !guessed || p.selfTransfer,
      ...(p.ref || extra ? { info: { ...(p.ref ? { ref: p.ref } : {}), ...(extra || {}) } } : {}),
    };
  }
  window.plnrPayments = { toEntry, transferPartner, linkBank: (u) => linkBank(u) };

  /** Put an already-listed payment into its bank (from the bank SMS), fix its budget entry, learn the app's bank. */
  function linkBank(u) {
    const a = window.plnrAlerts?.fill?.(u, u.windowMs || undefined);
    if (!a) return;
    const acc = window.plnrAccounts?.accountFor?.(a);
    const bank = acc?.bank || a.bank;
    if (acc) window.plnrAccounts.learnApp?.(a.app, acc.id);
    window.plnrAccounts?.relabelAlerts?.();
    // The budget entry said "UPI~Google Pay--- …": name the bank instead
    const day = (() => { const d = new Date(a.time); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
    let done = false;
    if (bank && window.plnrEachTx) window.plnrEachTx((t, kind) => {
      if (done || kind !== a.kind || Math.abs(t.amount - a.amount) > 0.005 || t.date !== day) return false;
      const m = /^UPI~([^-]*)---/.exec(t.desc || "");
      if (!m || m[1] === bank || (m[1] !== a.app && m[1] !== "Bank")) return false;
      t.desc = t.desc.replace(/^UPI~[^-]*---/, `UPI~${bank}---`);
      if (a.ref && !t.info?.ref) t.info = { ...(t.info || {}), ref: a.ref };
      done = true; return true;
    });
    window.plnrAccounts?.redraw?.();
    const left = acc ? window.plnrAccounts.afterPayment?.(a) || "" : "";
    if (bank) card({ title: `${rupees(a.amount)} ${a.kind === "income" ? "into" : "from"} ${bankLabel({ bank, acct: a.acct })}`, body: [u.manual ? (a.app && a.app !== "Bank SMS" ? `${a.app} payments will go here from now on` : "Put in this bank") : a.app && a.app !== "Bank SMS" ? `${a.app} payment matched to your bank SMS` : "Matched to your bank SMS", left].filter(Boolean).join(" · "), tone: "info" });
  }

  function collect() {
    if (typeof window.plnrAddTx !== "function") return;
    const s = status();
    if (!s.on) return;
    let list = [];
    try { list = JSON.parse(app.takePayments() || "[]"); } catch { list = []; }
    // Already added from a screenshot (same UPI ref, or same amount within 15 min): don't add it twice.
    try {
      const known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      list = list.filter((p) => !known.some((a) => (a.ref && p.ref && String(a.ref).toUpperCase() === String(p.ref).toUpperCase())
        || (a.source === "screenshot" && a.kind === p.kind && Math.abs(a.amount - p.amount) < 0.005 && Math.abs(a.time - (p.time || 0)) <= 15 * 60000)));
    } catch {}
    // Updates: the bank SMS for a payment already shown from an app notification that named no bank
    // (from the phone, or a bank SMS up to 15 min after the Google Pay one): put that payment in its bank.
    let updates = list.filter((p) => p.update);
    list = list.filter((p) => !p.update);
    try {
      const known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      list = list.filter((p) => {
        if (!p.bank && !p.acct) return true;
        if (p.merchant) return true;
        // A shop's "payment done" SMS can come hours before the bank's: match those up to 6 h apart.
        const twin = known.find((a) => !a.bank && !a.self && a.app && a.app !== p.app && a.kind === p.kind
          && Math.abs(a.amount - p.amount) < 0.005 && Math.abs(a.time - (p.time || 0)) <= (a.merchant ? 6 * 3600000 : 15 * 60000));
        if (twin) { if (twin.merchant) p.windowMs = 6 * 3600000; updates.push(p); return false; }
        return true;
      });
    } catch {}
    for (const u of updates) linkBank(u);
    // The other order: an app notification that names no bank, for a payment the bank SMS already showed
    // (up to 15 min apart). Same payment: don't add it again (plnr would guess a bank from the app and count it twice).
    try {
      const known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      const used = new Set(), named = [];
      list = list.filter((p) => {
        if ((p.bank || p.acct) && !p.merchant) return true;
        const twin = known.find((a) => !used.has(a.id) && (a.bank || a.acct) && !a.self && a.app !== p.app && a.kind === p.kind
          && Math.abs(a.amount - p.amount) < 0.005 && Math.abs(a.time - (p.time || 0)) <= (p.merchant ? 6 * 3600000 : 15 * 60000));
        if (!twin) return true;
        used.add(twin.id);
        if (p.app && (!twin.app || twin.app === "Bank SMS" || twin.app === "UPI")) { twin.app = p.app; named.push(twin); }
        return false;
      });
      if (named.length) { localStorage.setItem("plnr-alerts-v1", JSON.stringify(known)); window.plnrAlerts?.refresh?.(); }
    } catch {}
    // The bank's alert email and its SMS / app notification for one payment. Emails can come hours late (or
    // early): same kind and amount, same bank (or one names none), within 6 h, refs not different → one payment.
    try {
      const known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      const bk = (b) => window.plnrAccounts?.bankKey?.(b) || String(b || "").toLowerCase();
      const isMail = (x) => x.app === "Bank email";
      const same = (x, y) => x !== y && isMail(x) !== isMail(y) && x.kind === y.kind && Math.abs(x.amount - y.amount) < 0.005
        && (!x.bank || !y.bank || bk(x.bank) === bk(y.bank)) && Math.abs((x.time || 0) - (y.time || 0)) <= 6 * 3600000
        && !(x.ref && y.ref && String(x.ref).toUpperCase() !== String(y.ref).toUpperCase());
      let touched = false;
      const keep = [];
      for (const p of list) {
        const t = known.find((a) => !a.self && same(a, p)) || keep.find((a) => same(a, p));
        if (!t) { keep.push(p); continue; }
        // keep one: the earlier one, with the details of both (the SMS's own wording wins for the name)
        if (!t.ref && p.ref) t.ref = p.ref;
        if ((t.bal == null || t.bal === "" || +t.bal < 0) && +p.bal >= 0) t.bal = +p.bal;
        if (!t.acct && p.acct) t.acct = String(p.acct).slice(-4);
        if (!t.bank && p.bank) t.bank = p.bank;
        if ((!t.party || isMail(t)) && p.party && !isMail(p)) t.party = p.party;
        if (isMail(t) && !isMail(p) && p.app) t.app = p.app;
        if (known.includes(t)) touched = true;
      }
      list = keep;
      if (touched) { localStorage.setItem("plnr-alerts-v1", JSON.stringify(known)); window.plnrAlerts?.refresh?.(); window.plnrAccounts?.redraw?.(); }
    } catch {}
    // One payment, two SMS from the bank (Utkarsh): one with the UPI ref, one a few minutes later with only the
    // balance. Same bank, kind and amount within 15 min, one of each kind: keep one with both details.
    try {
      const known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      const hasBal = (x) => x.bal != null && x.bal !== "" && +x.bal >= 0;
      const bk = (b) => window.plnrAccounts?.bankKey?.(b) || String(b || "").toLowerCase();
      const pair = (x, y) => x !== y && x.kind === y.kind && Math.abs(x.amount - y.amount) < 0.005 && x.bank && y.bank && bk(x.bank) === bk(y.bank)
        && Math.abs((x.time || 0) - (y.time || 0)) <= 15 * 60000
        && ((x.ref && !hasBal(x) && !y.ref && hasBal(y)) || (y.ref && !hasBal(y) && !x.ref && hasBal(x)));
      let touched = false;
      const keep = [];
      for (const p of list) {
        const t = known.find((a) => pair(a, p)) || keep.find((a) => pair(a, p));
        if (!t) { keep.push(p); continue; }
        if (!t.ref && p.ref) t.ref = p.ref;
        if (!hasBal(t) && hasBal(p)) t.bal = +p.bal;
        if (!t.party && p.party) t.party = p.party;
        if (known.includes(t)) touched = true;
      }
      list = keep;
      if (touched) { localStorage.setItem("plnr-alerts-v1", JSON.stringify(known)); window.plnrAlerts?.refresh?.(); }
    } catch {}
    // A late bank SMS for a payment you already added from a calculator check (same bank and amount,
    // within 3 days): the same payment. Keep one, take the SMS's balance and ref.
    try {
      const known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      let touched = false;
      list = list.filter((p) => {
        if (!p.bank && !p.acct) return true;
        const acc = window.plnrAccounts?.accountFor?.(p);
        const m = known.find((a) => a.app === "Manual" && /calculator check/i.test(a.party || "") && a.kind === p.kind
          && Math.abs(a.amount - p.amount) < 0.005 && Math.abs(a.time - (p.time || 0)) <= 3 * 86400000
          && (acc ? window.plnrAccounts.accountFor(a)?.id === acc.id : a.bank === p.bank));
        if (!m) return true;
        if (p.bal != null && p.bal !== "") m.bal = p.bal;
        if (p.ref) m.ref = p.ref;
        if (p.party) m.party = p.party;
        m.app = p.app || "Bank SMS"; touched = true;
        return false;
      });
      if (touched) { localStorage.setItem("plnr-alerts-v1", JSON.stringify(known)); window.plnrAlerts?.refresh?.(); }
    } catch {}
    if (!list.length) return;
    // Self transfers: your own name on the other side, or both halves of a move between your banks
    // (look in this batch and in recent alerts: the other half may have arrived earlier).
    const S = window.plnrSelf;
    const counted = S ? S.counted() : true;
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]").filter((a) => Date.now() - a.time < 86400000); } catch {}
    const selfPairs = [];
    for (const p of list) {
      if (S && S.isOwn(p.party)) p.selfTransfer = true;
      const q = transferPartner(p, [...list, ...recent]);
      if (q) { p.selfTransfer = true; if (!list.includes(q) && !q.self) { q.selfTransfer = true; selfPairs.push(q); } else q.selfTransfer = true; }   // an alert already marked self was never added
    }
    if (!counted && S) {
      // Late second half: the first half was already added to your totals; take it out (saved, restorable).
      if (selfPairs.length) {
        const dateOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
        const used = new Set();
        S.remove((t, kind) => {
          if (!/^UPI~/.test(t.desc || "") || used.has(t.id)) return false;
          const q = selfPairs.find((q) => !q.taken && q.kind === kind && Math.abs(q.amount - t.amount) < 0.005 && t.date === dateOf(q.time));
          if (!q) return false;
          q.taken = true; used.add(t.id); return true;
        });
        window.plnrAlerts?.markSelf(selfPairs.map((q) => q.id));
      }
    } else if (selfPairs.length && window.plnrEachTx) {
      window.plnrEnsureCategory?.("income", "Self transfer"); window.plnrEnsureCategory?.("expense", "Self transfer");
      window.plnrEachTx((t, kind) => {
        const hit = selfPairs.find((q) => q.kind === kind && Math.abs(q.amount - t.amount) < 0.005 && /^UPI~/.test(t.desc || "")
          && t.date === (() => { const d = new Date(q.time); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })() && GENERIC.has(t.category || ""));
        if (hit && t.category !== "Self transfer") { t.category = "Self transfer"; return true; }
        return false;
      });
    }
    // Your account's bank wins over the bank named in the message (matched by account digits)
    for (const p of list) { const a = window.plnrAccounts?.accountFor?.(p); if (a?.bank && p.bank !== a.bank) p.bank = a.bank; }
    const counting = counted ? list : list.filter((p) => !p.selfTransfer);
    const entries = counting.map((p) => {
      const d = new Date(p.time || Date.now());
      const inc = p.kind === "income";
      // Money received is one-time income (unless it looks like salary / business); payments keep their guessed category.
      const guessed = p.selfTransfer ? "Self transfer" : (learnedCategory(inc ? "income" : "expense", p.party) || guessCategory(inc ? "income" : "expense", p.party));
      const fallback = inc ? "One-time" : "Other";
      return {
        kind: inc ? "income" : "expense",
        amount: p.amount,
        date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        // Format asked for: UPI~BANK NAME--- who I paid / who paid me
        desc: `UPI~${p.bank || (p.app && p.app !== "Bank SMS" ? p.app : "Bank")}--- ${p.party || (inc ? "Unknown sender" : "Unknown")}`,
        category: guessed || fallback,
        addCategory: !guessed || p.selfTransfer,
      };
    });
    const added = entries.length ? window.plnrAddTx(entries) : 0;
    window.plnrAlerts?.add(list);
    if (added) window.plnrAsk?.queue(entries);   // "What was this for?" (its card follows the payment card)
    const selfOnly = list.filter((p) => p.selfTransfer && !counted);
    if (!added) {
      if (selfOnly.length) {
        const sum = selfOnly.reduce((a, p) => a + p.amount, 0);
        // after alerts.add the halves are paired: name the two banks
        let routeTxt = "";
        try { const al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); const x = al.find((a) => a.self && selfOnly.some((p) => a.kind === p.kind && Math.abs(a.amount - p.amount) < 0.005 && Math.abs(a.time - (p.time || 0)) < 60000)); if (x) routeTxt = window.plnrAlerts?.route?.(x) || ""; } catch {}
        card({ title: `${rupees(sum)} moved between your accounts`, body: [routeTxt, "Self transfer · both balances updated · not counted as income or spending"].filter(Boolean).join(" · "), tone: "info" });
      }
      return;
    }
    if (added === 1) {
      const p = counting[0], left = window.plnrAccounts?.afterPayment(p) || "";
      card({
        title: p.kind === "income" ? `${rupees(p.amount)} received${p.party ? " from " + p.party : ""}` : `${rupees(p.amount)} paid${p.party ? " to " + p.party : ""}`,
        body: (p.kind === "income"
          ? `Added to Monthly Income · one-time${bankLabel(p) ? " · into " + bankLabel(p) : ""}`
          : `Added to Monthly Expenses${bankLabel(p) ? " · from " + bankLabel(p) : ""}`) + (left ? " · " + left : ""),
        tone: "good",
      });
    } else {
      const spent = counting.filter((p) => p.kind !== "income").reduce((a, p) => a + p.amount, 0);
      const got = counting.filter((p) => p.kind === "income").reduce((a, p) => a + p.amount, 0);
      card({ title: `${added} payments added`, body: [spent ? `${rupees(spent)} spent` : "", got ? `${rupees(got)} received` : ""].filter(Boolean).join(" · "), tone: "good" });
    }
  }

  /* ── Settings row ───────────────────────────────────── */
  function label() {
    const s = status();
    if (!s.access) return s.on ? "Allow access ›" : "Off";
    return s.on ? "On" : "Off";
  }
  function refreshRow() {
    const v = document.getElementById("settingsPayVal");
    if (v) v.textContent = label();
  }

  let waitingForAccess = false;
  function explainAccess() {
    document.getElementById("payOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "payOverlay";
    o.className = "nm-overlay";
    o.innerHTML = `
      <div class="nm-card pay-card" role="dialog" aria-modal="true" aria-labelledby="payTitle">
        <div class="nm-badge" aria-hidden="true" style="animation:none">₹</div>
        <h2 id="payTitle" class="nm-title">Auto-track payments</h2>
        <p class="nm-sub">plnr. reads payment notifications from Google Pay, PhonePe, Paytm, BHIM and bank apps, and adds them with date and time. It reads nothing else, and nothing leaves your phone.</p>
        <ol class="pay-steps">
          <li>Tap <b>Open settings</b></li>
          <li>Find <b>plnr.</b> and turn it on, then tap <b>Allow</b></li>
          <li>Come back to plnr.</li>
        </ol>
        <p class="pay-note">Switch greyed out? Open <b>Settings → Apps → plnr.</b>, tap <b>⋮</b> (top right) → <b>Allow restricted settings</b>, then try again.</p>
        <button class="nm-save" type="button" id="payOpen">Open settings</button>
        <button class="nm-skip" type="button" id="payLater">Not now</button>
      </div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.querySelector("#payOpen").addEventListener("click", () => {
      app.setAutoTrack(true);
      waitingForAccess = true;
      close();
      app.openPaymentsAccess();
    });
    o.querySelector("#payLater").addEventListener("click", close);
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // Status, on/off switch, and the last payment alerts plnr. saw (so you can see why something was or wasn't added).
  function showPanel() {
    document.getElementById("payOverlay")?.remove();
    const s = status();
    let list = [];
    try { list = JSON.parse(app.recentPayments ? app.recentPayments() : "[]"); } catch {}
    const rows = list.length ? list.map((r) => {
      const d = new Date(r.time);
      const when = d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      const good = /^added/.test(r.result);
      return `<li class="pay-log-item"><div class="pay-log-top"><b>${esc(r.app)}</b><span class="${good ? "ok" : "no"}">${esc(r.result)}</span></div><div class="pay-log-text">${esc(r.text)}</div><div class="pay-log-when">${when}</div></li>`;
    }).join("") : '<li class="pay-log-empty">No payments seen yet. Make a UPI payment and come back.</li>';
    const smsBox = (app.requestSms && !s.sms)
      ? `<div class="pay-sms"><b>Bank SMS</b><span>Some phones hide bank SMS from plnr. Allow SMS so plnr can read your bank's debit/credit alerts. Only payment messages are used; every other SMS is ignored.</span><button type="button" id="paySms">Allow bank SMS</button></div>`
      : "";
    const o = document.createElement("div");
    o.id = "payOverlay";
    o.className = "nm-overlay";
    o.innerHTML = `
      <div class="nm-card pay-card" role="dialog" aria-modal="true" aria-labelledby="payTitle">
        <h2 id="payTitle" class="nm-title">Auto-track payments</h2>
        <p class="nm-sub">${s.on ? "On — payments from your UPI and bank apps are added automatically." : "Off — payments aren't being added."}</p>
        ${smsBox}
        <h3 class="pay-log-h">Recent payments</h3>
        <ul class="pay-log">${rows}</ul>
        <button class="nm-save" type="button" id="payToggle">${s.on ? "Turn off" : "Turn on"}</button>
        <button class="nm-skip" type="button" id="payClose">Close</button>
      </div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.querySelector("#payToggle").addEventListener("click", () => {
      app.setAutoTrack(!s.on);
      refreshRow();
      close();
      card(!s.on
        ? { title: "Auto-track is on", body: "UPI payments will be added automatically.", tone: "good" }
        : { title: "Auto-track is off", body: "Payments won't be added automatically.", tone: "info" });
    });
    o.querySelector("#payClose").addEventListener("click", close);
    o.querySelector("#paySms")?.addEventListener("click", () => { close(); app.requestSms(); });
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
  }

  function onTap() {
    const s = status();
    if (!s.access) { explainAccess(); return; }
    showPanel();
  }

  function addRow() {
    const anchor = document.getElementById("settingsCats");
    if (!anchor || document.getElementById("settingsPay")) return;
    const row = document.createElement("div");
    row.className = "settings-item";
    row.id = "settingsPay";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Auto-track payments</span><span class="si-arrow"><span id="settingsPayVal" class="si-sub"></span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    row.addEventListener("click", onTap);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } });
    refreshRow();
  }

  window.addEventListener("plnr-android", (e) => {
    if (e.detail?.event !== "smsPermission") return;
    card(e.detail.value === "granted"
      ? { title: "Bank SMS allowed", body: "Payment SMS from your bank will be added automatically.", tone: "good" }
      : { title: "SMS not allowed", body: "plnr. can only use payment app notifications.", tone: "warn" });
  });

  // Coming back from Android settings: confirm access, then start.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    refreshRow();
    if (waitingForAccess) {
      waitingForAccess = false;
      const s = status();
      card(s.access
        ? { title: "Auto-track is on", body: "New UPI payments will appear here automatically.", tone: "good" }
        : { title: "Access not allowed yet", body: "Turn on plnr. in Notification access to start.", tone: "warn" });
    }
    collect();
  });
  window.addEventListener("plnr-android", (e) => { if (e.detail?.event === "payments") setTimeout(collect, 300); });
  document.addEventListener("click", (e) => { if (e.target.closest?.("#settingsBtn")) setTimeout(refreshRow, 50); });
  /* Health check: Auto-track was on, but Android took its access away (app data cleared, update, OS cleanup).
     Say so loudly instead of silently missing payments. Once per day at most. */
  function healthCheck() {
    const s = status();
    if (!s.on || s.access) return;
    const key = "plnr-pay-warned", today = new Date().toDateString();
    if (localStorage.getItem(key) === today) return;
    localStorage.setItem(key, today);
    card({ title: "Auto-track has stopped", body: "Android turned off plnr.'s notification access, so payments aren't being added. Tap to turn it back on.", tone: "warn", onTap: explainAccess });
  }

  document.addEventListener("DOMContentLoaded", () => { addRow(); setTimeout(collect, 1200); setTimeout(healthCheck, 2500); });
})();
