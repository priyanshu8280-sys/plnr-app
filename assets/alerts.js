/* plnr. Alerts: every auto-tracked payment (paid / received), newest first, with a cha-ching for money in. */
(() => {
  const KEY = "plnr-alerts-v1";
  const MAX = 1000;   // also the history account balances are worked out from
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let filter = "all";

  const load = () => { try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  const save = (a) => { linkPairs(a); try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, MAX))); } catch {} };

  /* ── Self transfers: pair the two halves (money out of one of your banks, the same amount into another
     of your banks within 15 min) so each knows the other bank. Both banks' balances count their half. ── */
  const lbl = (b, acct) => b ? b + (acct ? " ••" + String(acct).slice(-4) : "") : "";
  function linkPairs(all) {
    const A = window.plnrAccounts;
    const accOf = (x) => A?.accountFor?.(x) || null;
    const key = (x) => accOf(x)?.id || (A?.bankKey?.(x.bank) || String(x.bank || "").toLowerCase());
    const outs = all.filter((x) => x.kind === "expense" && x.bank && !x.peer);
    for (const o of outs) {
      const ko = key(o);
      const i = all.find((x) => x.kind === "income" && x.bank && !x.peer && Math.abs(x.amount - o.amount) < 0.005
        && Math.abs(x.time - o.time) <= 15 * 60000 && key(x) !== ko
        && (x.self || o.self || (accOf(x) && accOf(o))));   // both are your banks, or already known as self
      if (!i) continue;
      o.self = i.self = true;
      o.peer = { bank: i.bank, acct: i.acct || "", id: i.id };
      i.peer = { bank: o.bank, acct: o.acct || "", id: o.id };
    }
  }
  /** "Kotak Bank ••6995 → HDFC Bank ••0381" for a self transfer ("→ your other account" when the other half is unknown). */
  function route(a) {
    const me = lbl(a.bank, a.acct), other = a.peer ? lbl(a.peer.bank, a.peer.acct) : "";
    if (!me && !other) return "Between your accounts";
    if (a.kind === "income") return `${other || "Your other account"} → ${me || "this account"}`;
    return `${me || "This account"} → ${other || "your other account"}`;
  }

  /* ── Sound ── */
  let audio;
  function ring() {
    try {
      audio = audio || new Audio("./assets/sounds/cha-ching.wav");
      audio.currentTime = 0;
      audio.volume = 0.9;
      audio.play().catch(() => {});
    } catch {}
  }

  /* ── Badge on the bell ── */
  function unread() { return load().filter((a) => !a.read).length; }
  function updateBadge() {
    const b = document.getElementById("alertsBadge");
    if (!b) return;
    const n = unread();
    b.textContent = n > 99 ? "99+" : String(n);
    b.hidden = n === 0;
  }

  function addButton() {
    if (document.getElementById("alertsBtn")) return;
    const anchor = document.getElementById("settingsBtn");
    if (!anchor) return;
    const btn = document.createElement("button");
    btn.className = "icon-btn al-btn";
    btn.id = "alertsBtn";
    btn.type = "button";
    btn.setAttribute("aria-label", "Payment alerts");
    btn.title = "Payment alerts";
    btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span class="al-badge" id="alertsBadge" hidden>0</span>`;
    btn.addEventListener("click", open);
    anchor.parentNode.insertBefore(btn, anchor);
    updateBadge();
  }

  /* ── Called by payments.js for every payment that was added ── */
  function add(list, { sound = true, read = false } = {}) {
    if (!Array.isArray(list) || !list.length) return;
    const all = load();
    const fresh = list.map((p) => ({
      id: `${p.time || Date.now()}-${p.kind}-${p.amount}`,
      kind: p.kind === "income" ? "income" : "expense",
      amount: +p.amount || 0,
      party: p.party || "",
      bank: p.bank || "",
      acct: p.acct ? String(p.acct).slice(-4) : "",
      app: p.app || "",
      ref: p.ref || "",
      time: p.time || Date.now(),
      read: !!read,
      ...(p.selfTransfer ? { self: true } : {}),
      ...(p.merchant ? { merchant: true } : {}),   // from the shop's own "payment done" SMS
      ...(+p.bal > 0 || p.bal === 0 ? { bal: +p.bal } : {}),   // "Avl Bal" from the bank SMS
    }));
    const ids = new Set(all.map((a) => a.id));
    const merged = fresh.filter((f) => !ids.has(f.id)).concat(all).sort((a, b) => b.time - a.time);
    save(merged);
    updateBadge();
    if (sound && fresh.some((f) => f.kind === "income" && !f.self) && document.visibilityState === "visible") ring();
    if (document.getElementById("alOverlay")) render();
  }

  /* ── The Alerts sheet ── */
  function dayLabel(t) {
    const d = new Date(t), now = new Date();
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return "Today";
    if (d.toDateString() === y.toDateString()) return "Yesterday";
    return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
  }

  function render() {
    const hasBanks = (window.plnrAccounts?.load?.() || []).length > 0;
    const o = document.getElementById("alOverlay");
    if (!o) return;
    const all = load();
    const now = new Date();
    const thisMonth = all.filter((a) => { const d = new Date(a.time); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    const got = thisMonth.filter((a) => a.kind === "income" && !a.self).reduce((s, a) => s + a.amount, 0);
    const paid = thisMonth.filter((a) => a.kind === "expense" && !a.self).reduce((s, a) => s + a.amount, 0);
    const shown = all.filter((a) => filter === "all" || (!a.self && (filter === "in" ? a.kind === "income" : a.kind === "expense")));
    let html = "", lastDay = "";
    for (const a of shown) {
      const day = dayLabel(a.time);
      if (day !== lastDay) { html += `<li class="al-day">${esc(day)}</li>`; lastDay = day; }
      const inc = a.kind === "income";
      if (a.self && a.kind === "income" && a.peer && shown.some((x) => x.id === a.peer.id)) continue;   // one row per transfer: the "out" half shows the route
      if (a.self) {
        const t = new Date(a.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
        const m = [t, "not counted"].join(" · ");
        html += `<li class="al-item self${a.read ? "" : " new"}">
        <span class="al-ico" aria-hidden="true">⇄</span>
        <div class="al-main"><div class="al-title">Self transfer</div><div class="al-route">${esc(route(a))}</div><div class="al-meta">${esc(m)}</div></div>
        <div class="al-amt">${rupees(a.amount)}</div></li>`;
        continue;
      }
      const time = new Date(a.time).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      const bank = a.bank ? `${a.bank}${a.acct ? " ••" + a.acct : ""}` : "";
      const meta = [time, bank ? (inc ? "into " : "from ") + bank : "", a.app && a.app !== "Bank SMS" ? a.app : ""].filter(Boolean).join(" · ");
      // the app (Google Pay, PhonePe…) or the bank, with a small in / out arrow
      const platName = a.app && !/^(bank sms|sms|upi)$/i.test(a.app) ? a.app : (window.plnrPayApps?.viaFor?.(a) || a.bank);
      const plat = platName ? (window.plnrLogoStack?.(platName) || window.plnrBanks?.logo?.(platName)) : "";
      html += `<li class="al-item ${inc ? "in" : "out"}${a.read ? "" : " new"}">
        ${plat ? `<span class="al-ico al-plat" aria-hidden="true">${plat}<i class="al-dir">${inc ? "↓" : "↑"}</i></span>` : `<span class="al-ico" aria-hidden="true">${inc ? "↓" : "↑"}</span>`}
        <div class="al-main"><div class="al-title">${inc ? "Received" : "Paid"}${a.party ? (inc ? " from " : " to ") + esc(a.party) : ""}</div><div class="al-meta">${esc(meta)}</div>${!a.bank && hasBanks ? `<div class="al-pickwrap" data-for="${esc(a.id)}"><button type="button" class="al-pick" data-pick="${esc(a.id)}">Which bank? ›</button></div>` : ""}</div>
        <div class="al-amt">${inc ? "+" : "−"}${rupees(a.amount)}</div></li>`;
    }
    if (!shown.length) html = `<li class="al-empty">${all.length ? "Nothing here yet." : "When you pay or get paid by UPI, it shows up here."}</li>`;
    o.querySelector(".al-sum").innerHTML = `
      <div class="al-sum-box in"><span>Received · ${now.toLocaleDateString("en-IN", { month: "short" })}</span><b>${rupees(got)}</b></div>
      <div class="al-sum-box out"><span>Paid · ${now.toLocaleDateString("en-IN", { month: "short" })}</span><b>${rupees(paid)}</b></div>`;
    o.querySelector(".al-list").innerHTML = html;
    o.querySelectorAll(".al-chip").forEach((c) => c.classList.toggle("on", c.dataset.f === filter));
  }

  function open() {
    document.getElementById("alOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "alOverlay";
    o.className = "nm-overlay";
    o.innerHTML = `
      <div class="nm-card al-card" role="dialog" aria-modal="true" aria-labelledby="alTitle">
        <div class="al-head"><h2 id="alTitle" class="nm-title">Alerts</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <div class="al-sum"></div>
        <div class="al-chips" role="tablist">
          <button type="button" class="al-chip" data-f="all">All</button>
          <button type="button" class="al-chip" data-f="in">Received</button>
          <button type="button" class="al-chip" data-f="out">Paid</button>
        </div>
        <ul class="al-list"></ul>
        <button type="button" class="al-clear">Clear alerts</button>
      </div>`;
    document.body.appendChild(o);
    render();
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => {
      o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320);
      save(load().map((a) => ({ ...a, read: true }))); updateBadge();
    };
    o.querySelector(".al-x").addEventListener("click", close);
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
    o.querySelectorAll(".al-chip").forEach((c) => c.addEventListener("click", () => { filter = c.dataset.f; render(); }));
    // "Which bank?" for a payment that named no bank (a Google Pay notification with no bank SMS)
    o.addEventListener("click", (e) => {
      const pk = e.target.closest("[data-pick]");
      if (pk) {
        const wrap = pk.parentNode, list = window.plnrAccounts?.load?.() || [];
        wrap.innerHTML = list.map((acc) => `<button type="button" class="al-bankchip" data-assign="${esc(pk.dataset.pick)}" data-acc="${esc(acc.id)}">${window.plnrBanks?.logo?.(acc.bank, "sm") || ""}${esc(acc.bank)}${acc.acct ? " ••" + esc(String(acc.acct).slice(-4)) : ""}</button>`).join("");
        return;
      }
      const as = e.target.closest("[data-assign]");
      if (as) assignBank(as.dataset.assign, as.dataset.acc);
    });
    o.querySelector(".al-clear").addEventListener("click", () => {
      if (!load().length) return;
      if (!confirm("Clear all payment alerts? Your budget entries stay.")) return;
      save([]); render(); updateBadge();
    });
  }

  /** A later message about a payment already listed (the bank SMS after the Google Pay notification):
      fill in its bank, account, reference and balance. Returns the alert, or null if none matches. */
  function fill(u, windowMs = 15 * 60000) {
    const all = load();
    const key = (b) => window.plnrAccounts?.bankKey?.(b) || String(b || "").toLowerCase();
    const kind = u.kind === "income" ? "income" : "expense";
    const same = (a, b) => a && b && String(a).toUpperCase() === String(b).toUpperCase();
    const cand = all.filter((a) => a.kind === kind && Math.abs(a.amount - (+u.amount || 0)) < 0.005
      && (same(a.ref, u.ref) || (Math.abs(a.time - (u.time || 0)) <= windowMs && (!a.bank || !u.bank || key(a.bank) === key(u.bank)))));
    cand.sort((x, y) => (Number(!!x.bank) - Number(!!y.bank)) || (Math.abs(x.time - u.time) - Math.abs(y.time - u.time)));
    const a = cand[0];
    if (!a) return null;
    if (u.bank && (!a.bank || !a.acct)) a.bank = u.bank;
    if (!a.acct && u.acct) a.acct = String(u.acct).slice(-4);
    if (!a.ref && u.ref) a.ref = u.ref;
    if (!a.party && u.party) a.party = u.party;
    if (+u.bal > 0 || u.bal === 0) a.bal = +u.bal;
    save(all);
    updateBadge();
    if (document.getElementById("alOverlay")) render();
    return a;
  }

  /** Put a payment that named no bank into one of your banks (you picked it). */
  function assignBank(id, accId) {
    const acc = (window.plnrAccounts?.load?.() || []).find((x) => x.id === accId);
    const a = load().find((x) => x.id === id);
    if (!acc || !a) return;
    const u = { kind: a.kind, amount: a.amount, time: a.time, ref: a.ref, bank: acc.bank, acct: acc.acct ? String(acc.acct).slice(-4) : "", manual: true };
    if (window.plnrPayments?.linkBank) window.plnrPayments.linkBank(u);   // fills it, renames its budget entry, learns the app's bank
    else {
      const all = load(), x = all.find((y) => y.id === id);
      if (x) { x.bank = u.bank; if (u.acct) x.acct = u.acct; save(all); }
      window.plnrAccounts?.learnApp?.(a.app, acc.id);
      window.plnrAccounts?.redraw?.();
    }
    updateBadge();
    if (document.getElementById("alOverlay")) render();
  }

  /** Mark alerts as self transfers (the other half turned up later). */
  function markSelf(ids) {
    const want = new Set((ids || []).filter(Boolean));
    if (!want.size) return;
    const all = load(); let n = 0;
    for (const a of all) if (want.has(a.id) && !a.self) { a.self = true; n++; }
    if (n) { save(all); if (document.getElementById("alOverlay")) render(); }
  }
  window.plnrAlerts = { add, fill, open, ring, markSelf, route, assignBank, relink: () => { const a = load(); save(a); }, refresh: updateBadge };
  window.plnrOpenAlerts = open;

  /* One-time tidy: a screenshot read wrongly as a self transfer (your name on the "To:" side, before that was
     fixed) left a bank-less "Self transfer" next to the real payment of the same amount that day. Remove it,
     moving its screenshot onto the real payment. The deletion syncs to your other devices. */
  async function dropScreenshotSelfDupes() {
    const all = load();
    const day = (t) => new Date(t).toDateString();
    let n = 0;
    for (const b of all.filter((a) => a.self && a.source === "screenshot" && !a.bank && !a.peer)) {
      const real = all.find((x) => x !== b && !x.self && Math.abs(x.amount - b.amount) < 0.005 && day(x.time) === day(b.time));
      if (!real) continue;
      try {
        const rec = await window.plnrShots?.get?.(b.id);
        if (rec?.blob && !(await window.plnrShots.get(real.id))) await window.plnrShots.put(real.id, rec.blob);
        if (rec) await window.plnrShots.del(b.id);
      } catch {}
      b._drop = true; n++;
    }
    if (!n) return;
    save(load().filter((a) => !all.some((b) => b._drop && b.id === a.id)));
    updateBadge();
    if (document.getElementById("alOverlay")) render();
  }

  function init() {
    addButton();
    if (/view=alerts/.test(location.hash)) setTimeout(open, 600);
    setTimeout(() => { const a = load(); const before = JSON.stringify(a); save(a); if (JSON.stringify(a) !== before && document.getElementById("alOverlay")) render(); dropScreenshotSelfDupes(); }, 1800);   // pair self transfers already saved
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.addEventListener("storage", (e) => { if (e.key === KEY) updateBadge(); });
})();
