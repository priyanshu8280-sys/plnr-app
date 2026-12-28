/* plnr. Import older bank messages (Android app, autotrack build).
   Reads bank debit/credit SMS on the phone from a chosen date. Every payment goes into bank history
   (Payment alerts + bank pages + balances). Then a review list shows the ones not in your budget yet:
   you tick which to add. Ones that look like something you already typed are left unticked. */
(() => {
  const app = window.PlnrAndroid && typeof window.PlnrAndroid.smsHistoryStatus === "function" ? window.PlnrAndroid : null;
  if (!app) return;
  const status = () => { try { return JSON.parse(app.smsHistoryStatus()); } catch { return { supported: false }; } };
  if (!status().supported) return;

  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const card = (o) => window.plnrNotify?.show(o);
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const dayMs = 86400000;
  const LAST = "plnr-smsimport-v1";   // this phone: when you last imported (so the next one can start there)

  /* ── 1. Ask: from which date? ── */
  function firstOfMonth() { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth(), 1).getTime()); }
  function openStart() {
    document.getElementById("siOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "siOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card" role="dialog" aria-modal="true" aria-label="Import bank messages">
      <div class="nm-badge" aria-hidden="true" style="animation:none">🏦</div>
      <h2 class="nm-title">Import bank messages</h2>
      <p class="nm-sub">plnr. reads your bank SMS on this phone from the date below and keeps only debit and credit messages. Every other message is skipped and never saved. Nothing is uploaded.</p>
      <label class="si-date">From <input type="date" id="siFrom" value="${firstOfMonth()}" max="${ymd(Date.now())}"></label>
      <p class="si-note">You'll see the list before anything is added to your budget. Android will ask to allow SMS for plnr. the first time.</p>
      <button class="nm-save" type="button" id="siGo">Read bank messages</button>
      <button class="nm-skip" type="button" id="siClose">Not now</button></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    o.querySelector("#siClose").onclick = close;
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
    o.querySelector("#siGo").onclick = () => {
      const v = o.querySelector("#siFrom").value || firstOfMonth();
      const [y, m, d] = v.split("-").map(Number);
      const since = new Date(y, m - 1, d).getTime();
      close();
      card({ title: "Reading bank messages…", body: "This takes a few seconds.", tone: "info" });
      app.importSms(String(since));
    };
  }

  /* ── 2. The phone found the payments ── */
  window.addEventListener("plnr-android", (e) => {
    if (e.detail?.event !== "smsHistory") return;
    const v = e.detail.value;
    const silent = silentRun; silentRun = false;
    if (v === "denied") return silent ? null : card({ title: "SMS not allowed", body: "plnr. can't read bank messages without it. You can allow SMS in Settings → Apps → plnr. → Permissions.", tone: "warn" });
    if (v !== "ready") return silent ? null : card({ title: "Couldn't read messages", body: "Try again in a moment.", tone: "warn" });
    let res = [];
    try { res = JSON.parse(app.takeSmsHistory() || "[]"); } catch { res = []; }
    const list = Array.isArray(res) ? res : (res.payments || []);
    const unread = Array.isArray(res) ? [] : (res.unread || []);
    if (unread.length) window.plnrChecks?.addUnread?.(unread);
    if (silent) { try { localStorage.setItem(CATCH, String(Date.now())); } catch {} }
    else { try { localStorage.setItem(LAST, String(Date.now())); } catch {} }
    handle(list, { silent, unreadN: unread.length });
  });

  const sameRef = (a, b) => a && b && String(a).toUpperCase() === String(b).toUpperCase();

  function handle(list, opts = {}) {
    const silent = !!opts.silent;
    if (!list.length) { if (!silent) card({ title: "No bank payments found", body: "No debit or credit messages from your banks since that date.", tone: "info" }); window.plnrChecks?.run?.(); return; }
    // Your account's bank wins over the bank named in the message (matched by account digits)
    for (const p of list) { const a = window.plnrAccounts?.accountFor?.(p); if (a?.bank && p.bank !== a.bank) p.bank = a.bank; }
    // One payment, two messages (e.g. SBI UPI + Canara for the same account): same reference, or same
    // amount in the same bank within 3 min when one has no reference. Keep one, with the best details.
    const bk = (b) => window.plnrAccounts?.bankKey?.(b) || String(b || "").toLowerCase();
    const merged = [];
    for (const p of list.sort((a, b) => a.time - b.time)) {
      const twin = merged.find((q) => q.kind === p.kind && Math.abs(q.amount - p.amount) < 0.005 && (
        sameRef(q.ref, p.ref) || ((!q.ref || !p.ref) && bk(q.bank) === bk(p.bank) && Math.abs(q.time - p.time) <= 180000)
        // the bank sent the same message twice: same amount, same bank, same balance after it
        || (bk(q.bank) === bk(p.bank) && q.bal >= 0 && p.bal >= 0 && Math.abs(q.bal - p.bal) < 0.01 && Math.abs(q.time - p.time) <= 3 * dayMs)
        // the shop's "payment done" SMS and the bank's SMS for it (up to 6 h apart)
        || (!!q.merchant !== !!p.merchant && Math.abs(q.time - p.time) <= 6 * 3600000)
        // one bank, two SMS for one payment: one with the UPI ref, one with only the balance (Utkarsh)
        || (bk(q.bank) === bk(p.bank) && Math.abs(q.time - p.time) <= 15 * 60000
          && ((q.ref && !(q.bal >= 0) && !p.ref && p.bal >= 0) || (p.ref && !(p.bal >= 0) && !q.ref && q.bal >= 0)))));
      if (!twin) { merged.push(p); continue; }
      if (!!twin.merchant !== !!p.merchant) {
        const shop = twin.merchant ? twin : p, bank = twin.merchant ? p : twin;
        Object.assign(twin, { ...bank, party: shop.party || bank.party, app: bank.app || shop.app, merchant: false });
        continue;
      }
      if (!twin.ref && p.ref) twin.ref = p.ref;
      if ((p.party || "").length > (twin.party || "").length) twin.party = p.party;
      if (!(twin.bal >= 0) && p.bal >= 0) twin.bal = p.bal;
      if (!twin.acct && p.acct) twin.acct = p.acct;
    }
    list = merged;
    // Self transfers: your own name, or both halves of a move between your banks
    const S = window.plnrSelf, pair = window.plnrPayments?.transferPartner;
    for (const p of list) {
      if (S?.isOwn?.(p.party)) p.selfTransfer = true;
      const q = pair?.(p, list); if (q) { p.selfTransfer = true; q.selfTransfer = true; }
    }

    // Bank history: add what isn't there yet (same reference, or same amount within a few minutes = same payment)
    let known = [];
    try { known = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    // (live alerts can come from the app's notification a few minutes before the SMS: same bank, 10 min)
    const sameBank = (a, p) => !a.bank || !p.bank || (window.plnrAccounts?.bankKey?.(a.bank) || a.bank) === (window.plnrAccounts?.bankKey?.(p.bank) || p.bank);
    const inHistory = (p) => known.some((a) => sameRef(a.ref, p.ref) || (a.kind === p.kind && Math.abs(a.amount - p.amount) < 0.005
      && (Math.abs(a.time - p.time) <= 180000 || (a.app === "Bank email" && sameBank(a, p) && Math.abs(a.time - p.time) <= 6 * 3600000) || ((a.merchant || p.merchant) && !(a.merchant && p.merchant) && Math.abs(a.time - p.time) <= 6 * 3600000) || (sameBank(a, p) && Math.abs(a.time - p.time) <= 600000)
        || (sameBank(a, p) && a.bal != null && a.bal !== "" && p.bal >= 0 && Math.abs(+a.bal - p.bal) < 0.01 && Math.abs(a.time - p.time) <= 3 * dayMs)
        // a payment you added from a calculator check before its (late) SMS came
        || (a.app === "Manual" && /calculator check/i.test(a.party || "") && a.bank && sameBank(a, p) && Math.abs(a.time - p.time) <= 3 * dayMs))));
    const newHist = list.filter((p) => !inHistory(p));
    // Already listed but without a bank (from a Google Pay notification): the SMS names it now
    let linked = 0;
    for (const p of list) {
      if (newHist.includes(p) || (!p.bank && !p.acct)) continue;
      if (p.merchant) continue;
      const twin = known.find((a) => !a.bank && a.kind === p.kind && Math.abs(a.amount - p.amount) < 0.005 && (sameRef(a.ref, p.ref) || Math.abs(a.time - p.time) <= (a.merchant ? 6 * 3600000 : 600000)));
      if (!twin) continue;
      const a = window.plnrAlerts?.fill?.(p, twin.merchant ? 6 * 3600000 : 600000);
      const acc = a && window.plnrAccounts?.accountFor?.(a);
      if (acc) { window.plnrAccounts.learnApp?.(a.app, acc.id); linked++; }
    }
    if (linked) window.plnrAccounts?.relabelAlerts?.();
    if (newHist.length) window.plnrAlerts?.add(newHist, { sound: false, read: true });

    // Budget: which ones are already there?
    const counted = S ? S.counted() : true;
    const txs = window.plnrTxList?.() || [];
    const used = new Set();
    const rows = [];
    let selfN = 0, haveN = 0;
    for (const p of list) {
      if (p.selfTransfer && !counted) { selfN++; continue; }
      const kind = p.kind === "income" ? "income" : "expense", day = ymd(p.time);
      const near = (t) => t.kind === kind && Math.abs(t.amount - p.amount) < 0.005 && !used.has(t.id);
      // Exactly this payment: same reference, or an auto-added entry (UPI~…) of the same amount that day
      const exact = txs.find((t) => near(t) && (sameRef(t.info?.ref, p.ref) || (/^UPI~/.test(t.desc || "") && t.date === day)));
      if (exact) { used.add(exact.id); haveN++; continue; }
      // Something you typed yourself: same amount within a day either side
      // …but not when both name someone and the names differ (Rahman ₹2,000 is not Sampa ₹2,000)
      const nameOf = (t) => String(t.info?.party || (/^UPI~.*?---\s*(.+)$/.exec(t.desc || "") || [])[1] || "").trim().toLowerCase();
      const first = (n) => n.split(/\s+/)[0] || "";
      const otherName = (t) => { const a = first(nameOf(t)), b = first(String(p.party || "").toLowerCase()); return a && b && !/^unknown/.test(a) && a !== b; };
      const maybe = txs.find((t) => near(t) && t.date && !otherName(t) && Math.abs(new Date(t.date + "T12:00").getTime() - new Date(day + "T12:00").getTime()) <= dayMs);
      if (maybe) used.add(maybe.id);
      rows.push({ p, maybe });
    }
    // Banks seen in the messages that aren't in your list (never added on their own: you choose)
    const mine = window.plnrAccounts?.load?.() || [];
    const key = (b) => window.plnrAccounts?.bankKey?.(b) || String(b || "").toLowerCase();
    const missing = [...new Set(list.filter((p) => p.bank && !window.plnrAccounts?.accountFor?.(p, mine)).map((p) => p.bank))]
      .filter((b, i, a) => a.findIndex((x) => key(x) === key(b)) === i);
    if (silent) return quietAdd(rows);
    openReview(rows, { total: list.length, haveN, selfN, histN: newHist.length, missing, unreadN: opts.unreadN || 0 });
  }

  /* ── Catch-up: on every open, re-read the last few days of bank SMS and add what plnr missed (a message
     can be lost while the phone had plnr closed). Same checks as the import; likely duplicates are left out. ── */
  const CATCH = "plnr-catchup-v1";   // this phone: when the last catch-up ran
  let silentRun = false, lastTry = 0;
  function quietAdd(rows) {
    const auto = (() => { try { return JSON.parse(app.paymentsStatus()).on; } catch { return false; } })();
    const pick = rows.filter((r) => !r.maybe).map((r) => r.p);
    let n = 0;
    if (auto && pick.length && window.plnrPayments?.toEntry && typeof window.plnrAddTx === "function") {
      if (pick.some((p) => p.selfTransfer)) { window.plnrEnsureCategory?.("income", "Self transfer"); window.plnrEnsureCategory?.("expense", "Self transfer"); }
      n = window.plnrAddTx(pick.map((p) => { const d = new Date(p.time); return window.plnrPayments.toEntry(p, { source: "sms", time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }); }));
    }
    if (n) card({ title: `Caught up: ${n} payment${n === 1 ? "" : "s"} plnr had missed`, body: "Found in your bank messages and added.", tone: "info" });
    if (n) window.dispatchEvent(new Event("plnr-caughtup"));
    window.plnrChecks?.run?.();
  }
  function catchUp(now) {
    const st = status();
    if (!st.allowed || st.running || silentRun) { window.plnrChecks?.run?.(); return; }
    if (now !== true && Date.now() - lastTry < 10 * 60000) return;   // at most every 10 minutes (a calculator check asks now)
    lastTry = Date.now();
    const lastRun = +localStorage.getItem(CATCH) || 0;
    const since = Math.max(Date.now() - 3 * dayMs, lastRun - 2 * 3600000);   // overlap 2 h; never more than 3 days back
    silentRun = true;
    app.importSms(String(since));
  }
  setTimeout(catchUp, 3500);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(catchUp, 1500); });

  /* ── 3. Review list: tick what goes into the budget ── */
  function openReview(rows, info) {
    document.getElementById("siReview")?.remove();
    const o = document.createElement("div");
    o.id = "siReview"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet si-sheet" role="dialog" aria-modal="true" aria-labelledby="siTitle"></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
    const box = o.querySelector(".si-sheet");

    const sorted = rows.slice().sort((a, b) => b.p.time - a.p.time);
    const facts = [`${info.total} payment${info.total === 1 ? "" : "s"} found`, info.haveN ? `${info.haveN} already in your budget` : "", info.selfN ? `${info.selfN} self transfer${info.selfN === 1 ? "" : "s"} (not counted)` : ""].filter(Boolean).join(" · ");
    const dayName = (t) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " · " + new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    const row = ({ p, maybe }, i) => {
      const inc = p.kind === "income";
      const bank = p.bank ? p.bank + (p.acct ? " ••" + String(p.acct).slice(-4) : "") : "Bank";
      return `<label class="si-row ${maybe ? "maybe" : ""}">
        <input type="checkbox" data-i="${i}" ${maybe ? "" : "checked"}>
        <span class="si-ico ${inc ? "in" : "out"}" aria-hidden="true">${inc ? "↙" : "↗"}</span>
        <span class="si-mid"><span class="si-party">${esc(p.party || (inc ? "Money in" : "Money out"))}${p.selfTransfer ? " · self" : ""}</span>
          <span class="si-sub">${esc(bank)} · ${dayName(p.time)}</span>
          ${maybe ? `<span class="si-maybe">Maybe already added: ${esc(String(maybe.desc || maybe.category || "").replace(/^UPI~[^-]*---\s*/, ""))} · ${esc(maybe.date)}</span>` : ""}</span>
        <span class="si-amt ${inc ? "in" : "out"}">${inc ? "+" : "−"}${rupees(p.amount)}</span></label>`;
    };
    box.innerHTML = `<div class="al-head"><h2 id="siTitle" class="nm-title">Bank messages</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">${facts}. All of them are in your bank history now.${sorted.length ? " Tick the ones to add to your budget; ones that look like something you typed are left unticked." : ""}</p>
      ${info.missing?.length ? `<div class="si-banks"><span>Also in your messages: <b>${info.missing.map(esc).join(", ")}</b>. Not in your banks yet.</span><button type="button" class="acc-link" id="siBanks">Add banks ›</button></div>` : ""}
      ${sorted.length ? `<div class="si-tools"><button type="button" class="acc-link" id="siAll">Select all</button><button type="button" class="acc-link" id="siNone">Select none</button></div>
      <div class="acc-picks si-list">${sorted.map(row).join("")}</div>` : `<p class="si-empty">Nothing new for your budget. 🎉</p>`}
      <div class="acc-actions">${sorted.length ? `<button class="nm-save" type="button" id="siAdd"></button>` : ""}
      <button class="nm-skip" type="button" id="siSkip">${sorted.length ? "Not now" : "Done"}</button></div>`;
    box.querySelector(".al-x").onclick = close;
    box.querySelector("#siSkip").onclick = close;
    const bk = box.querySelector("#siBanks"); if (bk) bk.onclick = () => window.plnrAccounts?.open?.("pick");
    if (!sorted.length) return;
    const boxes = () => [...box.querySelectorAll(".si-row input")];
    const btn = box.querySelector("#siAdd");
    const sync = () => {
      const on = boxes().filter((b) => b.checked).map((b) => sorted[+b.dataset.i].p);
      const out = on.filter((p) => p.kind !== "income").reduce((a, p) => a + p.amount, 0), got = on.filter((p) => p.kind === "income").reduce((a, p) => a + p.amount, 0);
      btn.textContent = on.length ? `Add ${on.length} to budget` : "Pick payments to add";
      btn.disabled = !on.length;
      btn.title = [out ? rupees(out) + " spent" : "", got ? rupees(got) + " received" : ""].filter(Boolean).join(" · ");
    };
    box.addEventListener("change", sync);
    box.querySelector("#siAll").onclick = () => { boxes().forEach((b) => b.checked = true); sync(); };
    box.querySelector("#siNone").onclick = () => { boxes().forEach((b) => b.checked = false); sync(); };
    sync();
    btn.onclick = () => {
      const pick = boxes().filter((b) => b.checked).map((b) => sorted[+b.dataset.i].p);
      const toEntry = window.plnrPayments?.toEntry;
      if (!pick.length || !toEntry || typeof window.plnrAddTx !== "function") return;
      if (pick.some((p) => p.selfTransfer)) { window.plnrEnsureCategory?.("income", "Self transfer"); window.plnrEnsureCategory?.("expense", "Self transfer"); }
      const n = window.plnrAddTx(pick.map((p) => { const d = new Date(p.time); return toEntry(p, { source: "sms", time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }); }));
      close();
      const out = pick.filter((p) => p.kind !== "income").reduce((a, p) => a + p.amount, 0), got = pick.filter((p) => p.kind === "income").reduce((a, p) => a + p.amount, 0);
      card({ title: `${n} payment${n === 1 ? "" : "s"} added`, body: [out ? `${rupees(out)} spent` : "", got ? `${rupees(got)} received` : ""].filter(Boolean).join(" · ") || "Added to your budget.", tone: "good" });
    };
  }

  /* ── Settings → "Import bank messages" ── */
  function addRow() {
    if (document.getElementById("settingsSmsImport")) return true;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsSmsImport"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Import bank messages</span><span class="si-arrow"><span class="si-sub">From SMS</span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    row.addEventListener("click", openStart);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openStart(); } });
    return true;
  }
  if (!addRow()) {
    const mo = new MutationObserver(() => { if (addRow()) mo.disconnect(); });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  window.plnrSmsImport = { open: openStart, handle, catchUp };
})();
