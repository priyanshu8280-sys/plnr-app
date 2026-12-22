/* plnr. Daily driver: a "Today" card at the top of Budget, a day streak, a gentle evening reminder,
   EMI / bill reminders, and a weekly recap. Everything is worked out on the device from your own data. */
(() => {
  const PREFS = "plnr-daily-v1";        // {nudge: "21:00" | "off"}  (this device)
  const STREAK = "plnr-streak-v1";      // {last, count, best}         (this device)
  const RECAP = "plnr-recap-v1";        // last week shown
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ymOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const rupees = (n) => "₹" + Math.round(Math.abs(Number(n) || 0)).toLocaleString("en-IN");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const json = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } };
  const prefs = () => ({ nudge: "21:00", ...json(PREFS, {}) });
  const sum = (a) => (a || []).reduce((s, t) => s + (+t.amount || 0), 0);
  const card = (o) => window.plnrNotify?.show(o);

  /* ── Numbers ── */
  function month(ym) {
    const v = json("plnr-v5", {}), m = v.months?.[ym] || {};
    const active = (f) => (!f.startMonth || f.startMonth <= ym) && (!f.endMonth || f.endMonth >= ym);
    const fixedIn = (v.fixedIncomes || []).filter(active), fixedOut = (v.fixedExpenses || []).filter(active);
    return { income: sum(m.incomes) + sum(fixedIn), spent: sum(m.expenses) + sum(fixedOut), expenses: m.expenses || [], fixedOut };
  }
  function tasksToday(today) {
    const t = json("plnr-tasks-v1", []);
    return (Array.isArray(t) ? t : []).filter((x) => x && x.date === today && !x.done && !x.completed);
  }
  /** Fixed expenses (EMI, rent, bills) due in the next `days` days: [{f, date}] */
  function dueSoon(days = 7, from = new Date()) {
    const out = [], v = json("plnr-v5", {});
    for (let i = 0; i <= days; i++) {
      const d = new Date(from); d.setDate(d.getDate() + i);
      const ym = ymOf(d), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      for (const f of v.fixedExpenses || []) {
        if ((f.startMonth && f.startMonth > ym) || (f.endMonth && f.endMonth < ym)) continue;
        if (Math.min(+f.day || 1, last) === d.getDate()) out.push({ f, date: iso(d), inDays: i });
      }
    }
    return out;
  }
  const labelOf = (f) => (f.desc || "").replace(/^UPI~.*?---\s*/, "").trim() || f.category || "Payment";

  function week(offset = 0) {   // Monday..Sunday, offset 0 = this week, -1 = last week
    const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + offset * 7);
    const end = new Date(start); end.setDate(start.getDate() + 6);
    const a = iso(start), b = iso(end);
    const list = (window.plnrTxList?.() || []).filter((t) => t.kind === "expense" && t.date >= a && t.date <= b);
    const byCat = {};
    for (const t of list) byCat[t.category || "Other"] = (byCat[t.category || "Other"] || 0) + (+t.amount || 0);
    const top = Object.entries(byCat).sort((x, y) => y[1] - x[1])[0];
    return { a, b, total: sum(list), count: list.length, top };
  }

  /* ── Streak: one day counted for every day you open plnr. ── */
  function touchStreak() {
    const today = iso(new Date()), y = new Date(); y.setDate(y.getDate() - 1);
    const s = json(STREAK, { last: "", count: 0, best: 0 });
    if (s.last === today) return s;
    s.count = s.last === iso(y) ? s.count + 1 : 1;
    s.best = Math.max(s.best || 0, s.count); s.last = today;
    localStorage.setItem(STREAK, JSON.stringify(s));
    if ([3, 7, 14, 30, 50, 100].includes(s.count)) setTimeout(() => card({ title: `🔥 ${s.count}-day streak!`, body: "You've opened plnr. every day. Keep it going.", tone: "good" }), 2500);
    return s;
  }

  /* ── Today card ── */
  function render() {
    const anchor = document.getElementById("accCard") || document.getElementById("incomeCard");
    if (!anchor) return;
    let el = document.getElementById("todayCard");
    if (!el) {
      el = document.createElement("section");
      el.id = "todayCard"; el.className = "card today-card"; el.setAttribute("aria-label", "Today");
      anchor.parentNode.insertBefore(el, anchor);
      el.addEventListener("click", onClick);
    } else if (anchor.id === "accCard" && el.nextElementSibling !== anchor) {
      anchor.parentNode.insertBefore(el, anchor);   // keep Today above Bank accounts
    }
    const now = new Date(), today = iso(now), m = month(ymOf(now));
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    const left = m.income - m.spent, perDay = left > 0 ? left / daysLeft : 0;
    const spentToday = sum(m.expenses.filter((t) => t.date === today));
    const nToday = m.expenses.filter((t) => t.date === today).length;
    const tasks = tasksToday(today);
    const due = dueSoon(7, now);
    const s = json(STREAK, { count: 0 });
    const w = week(0), lw = week(-1);
    const showWeek = now.getDay() === 0 || now.getDay() === 1;   // Sunday / Monday
    const rows = [];
    if (tasks.length) rows.push(`<button type="button" class="td-row" data-go="tasks"><span class="td-ico">✓</span><span class="td-txt"><b>${tasks.length} task${tasks.length > 1 ? "s" : ""} today</b><small>${esc(tasks.slice(0, 2).map((t) => t.text).join(" · "))}</small></span><span class="td-chev">›</span></button>`);
    for (const d of due.slice(0, 2)) rows.push(`<div class="td-row due"><span class="td-ico">⏰</span><span class="td-txt"><b>${esc(labelOf(d.f))} · ${rupees(d.f.amount)}</b><small>${d.inDays === 0 ? "Due today" : d.inDays === 1 ? "Due tomorrow" : "Due in " + d.inDays + " days"}</small></span></div>`);
    if (showWeek && (w.total || lw.total)) {
      const base = now.getDay() === 1 ? lw : w, prev = now.getDay() === 1 ? week(-2) : lw;
      const diff = prev.total ? Math.round(((base.total - prev.total) / prev.total) * 100) : 0;
      rows.push(`<button type="button" class="td-row" data-go="recap"><span class="td-ico">📊</span><span class="td-txt"><b>${now.getDay() === 1 ? "Last week" : "This week"}: ${rupees(base.total)} spent</b><small>${base.top ? "Most on " + esc(base.top[0]) + " · " : ""}${prev.total ? (diff > 0 ? `↑ ${diff}%` : diff < 0 ? `↓ ${-diff}%` : "same as") + " vs the week before" : base.count + " payments"}</small></span><span class="td-chev">›</span></button>`);
    }
    el.innerHTML = `<div class="td-head"><span class="td-h">Today · ${now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>${s.count >= 2 ? `<span class="td-streak" title="Days in a row">🔥 ${s.count}</span>` : ""}</div>
      <div class="td-main">
        <div class="td-big"><small>Safe to spend today</small><b>${rupees(perDay)}</b></div>
        <div class="td-side"><small>Spent today</small><b>${rupees(spentToday)}</b><span>${nToday ? nToday + " payment" + (nToday > 1 ? "s" : "") : "nothing yet"}</span></div>
      </div>
      ${rows.join("")}
      <button type="button" class="td-add" data-go="add">+ Add what you spent</button>`;
  }

  function onClick(e) {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    const go = b.dataset.go;
    if (go === "tasks") document.querySelector('.tab-item[data-view="tasks"]')?.click();
    else if (go === "add") document.getElementById("addExpenseBtn")?.click();
    else if (go === "recap") showRecap();
  }

  function showRecap(auto = false) {
    const now = new Date(), w = now.getDay() === 1 ? week(-1) : week(0), prev = now.getDay() === 1 ? week(-2) : week(-1);
    if (!w.total && auto) return;
    const diff = prev.total ? Math.round(((w.total - prev.total) / prev.total) * 100) : null;
    card({
      title: `Your week: ${rupees(w.total)} spent`,
      body: [w.top ? `Most on ${w.top[0]} (${rupees(w.top[1])})` : "", diff == null ? "" : diff > 0 ? `${diff}% more than the week before` : diff < 0 ? `${-diff}% less than the week before 👏` : "Same as the week before", `${w.count} payments`].filter(Boolean).join(" · "),
      tone: diff != null && diff < 0 ? "good" : "info",
    });
  }
  function autoRecap() {
    const now = new Date();
    if (!(now.getDay() === 0 && now.getHours() >= 18) && now.getDay() !== 1) return;
    const id = now.getDay() === 1 ? week(-1).a : week(0).a;
    if (localStorage.getItem(RECAP) === id) return;
    localStorage.setItem(RECAP, id);
    setTimeout(() => showRecap(true), 3500);
  }

  /* ── Phone reminders (added to the list notify.js hands to Android) ── */
  function reminders(now = new Date()) {
    const out = [], p = prefs(), s = json(STREAK, { count: 0 });
    const at = (dateStr, hhmm) => { const [y, mo, d] = dateStr.split("-").map(Number); const [h, mi] = hhmm.split(":").map(Number); return new Date(y, mo - 1, d, h, mi).getTime(); };
    // EMI / bills: the evening before and the morning of.
    for (const d of dueSoon(14, now)) {
      const amt = rupees(d.f.amount), name = labelOf(d.f);
      const prev = new Date(at(d.date, "19:00")); prev.setDate(prev.getDate() - 1);
      if (prev.getTime() > Date.now()) out.push({ id: `due1:${d.f.id}:${d.date}`, at: prev.getTime(), title: `Tomorrow: ${name} ${amt}`, body: "Keep the money ready in the right account.", view: "budget" });
      const day = at(d.date, "09:00");
      if (day > Date.now()) out.push({ id: `due0:${d.f.id}:${d.date}`, at: day, title: `Due today: ${name} ${amt}`, body: "Tap to open plnr.", view: "budget" });
    }
    // Evening check-in.
    if (p.nudge !== "off") {
      for (let i = 0; i < 14; i++) {
        const d = new Date(now); d.setDate(d.getDate() + i);
        const when = at(iso(d), p.nudge);
        if (when <= Date.now()) continue;
        out.push({ id: `daily:${iso(d)}`, at: when, view: "budget", title: "Anything to add today?", body: `Add what you spent so plnr. stays right${s.count >= 2 ? ` · 🔥 ${s.count}-day streak` : ""}` });
      }
    }
    // Weekly recap, Sunday 7 pm.
    const sun = new Date(now); sun.setDate(now.getDate() + ((7 - now.getDay()) % 7));
    const sAt = at(iso(sun), "19:00");
    if (sAt > Date.now()) out.push({ id: `recap:${iso(sun)}`, at: sAt, title: "Your week in plnr.", body: "Tap to see what you spent this week.", view: "budget" });
    return out;
  }
  window.plnrExtraReminders = reminders;

  /* ── Settings row: Daily reminder ── */
  function nudgeLabel() { const n = prefs().nudge; if (n === "off") return "Off"; const [h, m] = n.split(":").map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? "am" : "pm"}`; }
  function addRow() {
    if (document.getElementById("settingsDaily")) return true;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsDaily"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Daily reminder</span><span class="si-arrow"><span id="settingsDailyVal" class="si-sub">${nudgeLabel()}</span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    const openIt = () => {
      document.getElementById("dlOverlay")?.remove();
      const o = document.createElement("div");
      o.id = "dlOverlay"; o.className = "nm-overlay";
      const cur = prefs().nudge;
      o.innerHTML = `<div class="nm-card" role="dialog" aria-modal="true" aria-label="Daily reminder">
        <div class="nm-badge" aria-hidden="true" style="animation:none">🔔</div>
        <h2 class="nm-title">Daily reminder</h2>
        <p class="nm-sub">A gentle note each evening to add what you spent. On the phone app, with notifications on.</p>
        <div class="ask-cats" style="justify-content:center">${[["20:00", "8 pm"], ["21:00", "9 pm"], ["22:00", "10 pm"], ["off", "Off"]].map(([v, t]) => `<button type="button" class="al-chip ${cur === v ? "on" : ""}" data-v="${v}">${t}</button>`).join("")}</div>
        <button class="nm-skip" type="button" id="dlClose">Close</button></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
      o.querySelectorAll(".al-chip").forEach((c) => c.onclick = () => {
        localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), nudge: c.dataset.v }));
        document.getElementById("settingsDailyVal").textContent = nudgeLabel();
        window.plnrNotify?.check?.();
        close();
      });
      o.querySelector("#dlClose").onclick = close;
      o.addEventListener("click", (e) => { if (e.target === o) close(); });
    };
    row.addEventListener("click", openIt);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } });
    return true;
  }

  window.plnrToday = { render, showRecap, week, dueSoon };

  function init() {
    touchStreak();
    let tries = 0;
    const t = setInterval(() => { render(); const ok = addRow(); if ((document.getElementById("todayCard") && ok) || ++tries > 40) clearInterval(t); }, 250);
    autoRecap();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { touchStreak(); render(); autoRecap(); } });
  // Re-draw when your data changes (a save, a synced change).
  let pending = 0;
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === localStorage && (k === "plnr-v5" || k === "plnr-tasks-v1") && !pending) pending = setTimeout(() => { pending = 0; render(); }, 60);
  };
  setInterval(() => { if (document.visibilityState === "visible") render(); }, 60000);   // new day, due dates
})();
