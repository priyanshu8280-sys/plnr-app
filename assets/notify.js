// plnr notifications:
//  - in-app alerts drawn like a phone notification card (glass, app icon, name, time, title, message)
//  - real phone / desktop notifications through the service worker when the app is in the background
//  - reminders: today's tasks, overdue tasks, tasks at their set time, budget at 80% / 100% spent
(() => {
  const STATE_KEY = "notify-state-v1"; // not "plnr-…": device-only, never in backups
  const ICON = "./icons/plnr-192.png";
  const CHECK_EVERY = 10 * 60 * 1000;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const loadState = () => { try { return { enabled: false, sent: {}, ...(JSON.parse(localStorage.getItem(STATE_KEY)) || {}) }; } catch { return { enabled: false, sent: {} }; } };
  const saveState = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch {} };
  let state = loadState();
  const timers = new Map();

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const rupees = (n) => "₹" + Math.round(Math.abs(n)).toLocaleString("en-IN");
  // Inside the Android app (window.PlnrAndroid) notifications are native; in a browser they use the Notification API.
  const android = window.PlnrAndroid && typeof window.PlnrAndroid.notify === "function" ? window.PlnrAndroid : null;
  const supported = () => !!android || "Notification" in window;
  const permission = () => (android ? (android.notificationsAllowed() ? "granted" : "default") : Notification.permission);
  const canSystem = () => supported() && permission() === "granted" && state.enabled;

  /* ── Phone-style card (in app) ─────────────────────────── */
  function stack() {
    let s = document.getElementById("pnStack");
    if (!s) {
      s = document.createElement("div");
      s.id = "pnStack";
      s.className = "pn-stack";
      s.setAttribute("aria-live", "polite");
      document.body.appendChild(s);
    }
    return s;
  }

  const TONE_ICON = {
    good: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.2 12.3l2.6 2.6 5-5.2"/></svg>',
    warn: '<svg viewBox="0 0 24 24"><path d="M12 3.5l9 15.5H3z"/><path d="M12 10v4"/><path d="M12 16.8v.1"/></svg>',
    bad: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8v.1"/></svg>',
  };
  const desk = () => matchMedia("(min-width: 66rem) and (hover: hover) and (pointer: fine)").matches;
  const LIFE = 5000;

  function showCard({ title, body, tone = "info", onTap }) {
    const card = document.createElement("div");
    card.className = `pn-card pn-${tone}`;
    card.setAttribute("role", "status");
    // "₹2,000 received from …": the amount stands out
    const t = esc(title).replace(/^(₹[\d,]+(?:\.\d+)?)/, '<span class="pn-amt">$1</span>');
    card.innerHTML = `
      <img class="pn-icon" src="${ICON}" alt="">
      <span class="pn-tone" aria-hidden="true">${TONE_ICON[tone] || TONE_ICON.info}</span>
      <div class="pn-main">
        <div class="pn-top"><span class="pn-app">plnr.</span><span class="pn-time">now</span></div>
        <div class="pn-title">${t}</div>
        <div class="pn-body">${esc(body)}</div>
      </div>
      <button type="button" class="pn-x" aria-label="Dismiss">✕</button>
      <i class="pn-bar" aria-hidden="true" style="animation-duration:${LIFE}ms"></i>`;
    const s = stack();
    s.prepend(card);
    while (s.children.length > 3) s.lastElementChild.remove();
    requestAnimationFrame(() => card.classList.add("in"));

    let gone = false;
    // Fly away in the direction given ("up", "left" or "right"), starting from wherever the finger left it.
    const dismiss = (dir = "up") => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      if (dir === "up" && desk()) dir = "right";
      const to = dir === "left" ? "translate(-115%, 0)" : dir === "right" ? "translate(115%, 0)" : "translate(0, -130%)";
      card.style.transition = "transform .32s cubic-bezier(.3, 0, .2, 1), opacity .28s ease";
      card.style.transform = to;
      card.style.opacity = "0";
      setTimeout(() => card.remove(), 360);
    };
    let timer = setTimeout(() => dismiss("up"), LIFE);
    // PC: hovering keeps it; leaving gives a few more seconds
    card.addEventListener("mouseenter", () => { clearTimeout(timer); card.classList.add("paused"); });
    card.addEventListener("mouseleave", () => {
      if (gone) return;
      card.classList.remove("paused");
      const bar = card.querySelector(".pn-bar"); if (bar) { bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = ""; bar.style.animationDuration = "3000ms"; }
      timer = setTimeout(() => dismiss("up"), 3000);
    });
    card.querySelector(".pn-x").addEventListener("pointerdown", (e) => { e.stopPropagation(); });
    card.querySelector(".pn-x").addEventListener("click", (e) => { e.stopPropagation(); dismiss(desk() ? "right" : "up"); });

    // Swipe left, right or up to dismiss (a quick flick is enough); tap to open.
    let sx = 0, sy = 0, dx = 0, dy = 0, t0 = 0, dragging = false, axis = null;
    card.addEventListener("pointerdown", (e) => {
      dragging = true; axis = null; sx = e.clientX; sy = e.clientY; dx = dy = 0; t0 = performance.now();
      card.setPointerCapture(e.pointerId);
      card.style.transition = "none";
    });
    card.addEventListener("pointermove", (e) => {
      if (!dragging || gone) return;
      dx = e.clientX - sx;
      dy = e.clientY - sy;
      if (!axis && Math.hypot(dx, dy) > 6) axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      const tx = axis === "x" ? dx : 0;
      const ty = axis === "y" ? (dy < 0 ? dy : dy * 0.25) : 0; // pulling down resists
      card.style.transform = `translate(${tx}px, ${ty}px)`;
      card.style.opacity = String(1 - Math.min(0.6, Math.abs(axis === "x" ? dx : Math.min(0, dy)) / 220));
    });
    const end = () => {
      if (!dragging || gone) return;
      dragging = false;
      const ms = Math.max(1, performance.now() - t0);
      const fast = (d) => Math.abs(d) / ms > 0.5; // px per ms
      if (axis === "x" && (Math.abs(dx) > 70 || (fast(dx) && Math.abs(dx) > 20))) return dismiss(dx < 0 ? "left" : "right");
      if (axis === "y" && (dy < -36 || (fast(dy) && dy < -12))) return dismiss("up");
      card.style.transition = "transform .35s cubic-bezier(.2, 1.2, .35, 1), opacity .25s ease";
      card.style.transform = "";
      card.style.opacity = "";
      if (!axis) { dismiss("up"); onTap?.(); }
    };
    card.addEventListener("pointerup", end);
    card.addEventListener("pointercancel", end);
    return card;
  }

  /* ── Deliver: card when the app is on screen, phone notification when it isn't ── */
  async function deliver({ id, title, body, tone, view }) {
    const onTap = () => view && document.querySelector(`.tab-item[data-view="${view}"]`)?.click();
    if (document.visibilityState === "visible" || !canSystem()) {
      showCard({ title, body, tone, onTap });
    }
    if (document.visibilityState !== "visible" && canSystem() && android) {
      android.notify(id, title, body, view || "");
      return;
    }
    if (document.visibilityState !== "visible" && canSystem()) {
      try {
        const reg = await navigator.serviceWorker?.ready;
        if (reg) await reg.showNotification(title, { body, icon: ICON, badge: ICON, tag: id, renotify: false, data: { view } });
        else new Notification(title, { body, icon: ICON, tag: id });
      } catch (e) { console.warn("System notification failed", e); }
    }
  }

  function once(id, payload) {
    if (state.sent[id]) return;
    state.sent[id] = Date.now();
    // forget entries older than 60 days
    const cutoff = Date.now() - 60 * 864e5;
    for (const k in state.sent) if (state.sent[k] < cutoff) delete state.sent[k];
    saveState();
    deliver({ id, ...payload });
  }

  /* ── Reminder rules ───────────────────────────────────── */
  function snapshot() { try { return window.plnrLocalData?.getSnapshot?.() || null; } catch { return null; } }

  function monthTotals(s, now) {
    const ym = iso(now).slice(0, 7);
    let income = 0, spent = 0;
    for (const t of s.transactions || []) {
      if ((t.date || "").slice(0, 7) !== ym) continue;
      if (/income/i.test(t.kind)) income += +t.amount || 0; else spent += +t.amount || 0;
    }
    for (const r of s.recurring || []) {
      if ((r.startMonth && r.startMonth > ym) || (r.endMonth && r.endMonth < ym)) continue;
      if (/income/i.test(r.kind)) income += +r.amount || 0; else spent += +r.amount || 0;
    }
    return { income, spent, ym };
  }

  function check() {
    const s = snapshot();
    if (!s) return;
    const now = new Date();
    const today = iso(now);
    const tasks = (s.tasks || []).filter((t) => !t.completed);

    // 1. Today's plan (once a day)
    const todays = tasks.filter((t) => t.date === today);
    if (todays.length) {
      const urgent = todays.filter((t) => t.priority === "high").length;
      once(`today:${today}`, {
        title: `${todays.length} task${todays.length > 1 ? "s" : ""} today`,
        body: todays.slice(0, 3).map((t) => (t.time ? `${t.time} · ` : "") + t.text).join("  •  ") + (todays.length > 3 ? `  +${todays.length - 3} more` : "") + (urgent ? `  (${urgent} urgent)` : ""),
        tone: urgent ? "warn" : "info",
        view: "tasks",
      });
    }

    // 2. Overdue (once a day)
    const overdue = tasks.filter((t) => t.date && t.date < today);
    if (overdue.length) {
      once(`overdue:${today}`, {
        title: `${overdue.length} overdue task${overdue.length > 1 ? "s" : ""}`,
        body: overdue.slice(0, 2).map((t) => `${t.text} (${+t.date.slice(8)} ${MONTHS[+t.date.slice(5, 7) - 1]})`).join("  •  ") + (overdue.length > 2 ? `  +${overdue.length - 2} more` : ""),
        tone: "warn",
        view: "tasks",
      });
    }

    // 3. Budget alerts (once per month per level)
    const { income, spent, ym } = monthTotals(s, now);
    if (income > 0) {
      const pct = (spent / income) * 100;
      if (pct >= 100) {
        once(`budget100:${ym}`, { title: "You've overspent this month", body: `Spent ${rupees(spent)} of ${rupees(income)} income — ${rupees(spent - income)} over.`, tone: "bad", view: "budget" });
      } else if (pct >= 80) {
        once(`budget80:${ym}`, { title: `${Math.round(pct)}% of income spent`, body: `${rupees(income - spent)} left for the rest of the month.`, tone: "warn", view: "budget" });
      }
    }

    scheduleTimed(tasks, today);
    syncBackground(tasks, today);
    scheduleAndroid(tasks, now);
  }

  // Android app: hand the next two weeks of reminders to the phone, so they fire even when plnr. is closed.
  function scheduleAndroid(tasks, now) {
    if (!android || !state.enabled) return;
    const list = [];
    const at = (dateStr, hhmm) => { const [y, m, d] = dateStr.split("-").map(Number); const [h, mi] = hhmm.split(":").map(Number); return new Date(y, m - 1, d, h, mi, 0, 0).getTime(); };
    const byDay = {};
    for (const t of tasks) {
      if (!t.date) continue;
      (byDay[t.date] ||= []).push(t);
      if (/^\d{2}:\d{2}$/.test(t.time || "")) {
        const when = at(t.date, t.time);
        if (when > Date.now() && when < Date.now() + 14 * 864e5) {
          list.push({ id: `at:${t.id}`, at: when, title: t.text, body: `Scheduled for ${t.time}${t.priority === "high" ? " · Urgent" : ""}`, view: "tasks" });
        }
      }
    }
    for (let i = 0; i < 14; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i);
      const key = iso(d);
      const items = byDay[key];
      if (!items?.length) continue;
      const when = at(key, "09:00");
      if (when <= Date.now()) continue;
      list.push({
        id: `morning:${key}`, at: when, view: "tasks",
        title: `${items.length} task${items.length > 1 ? "s" : ""} today`,
        body: items.slice(0, 3).map((t) => (t.time ? `${t.time} · ` : "") + t.text).join("  •  ") + (items.length > 3 ? `  +${items.length - 3} more` : ""),
      });
    }
    try { list.push(...(window.plnrExtraReminders?.(now) || [])); } catch {}   // EMI / bills, evening check-in, weekly recap
    list.sort((a, b) => a.at - b.at);
    try { android.schedule(JSON.stringify(list.slice(0, 60))); } catch {}
  }

  // 4. Task at its set time (while the app is open)
  function scheduleTimed(tasks, today) {
    const wanted = new Set();
    for (const t of tasks) {
      if (t.date !== today || !/^\d{2}:\d{2}$/.test(t.time || "")) continue;
      const [h, m] = t.time.split(":").map(Number);
      const at = new Date(); at.setHours(h, m, 0, 0);
      const ms = at - Date.now();
      const id = `at:${t.id}:${today}`;
      if (ms < -60000 || ms > 24 * 3600e3 || state.sent[id]) continue;
      wanted.add(id);
      if (!timers.has(id)) {
        timers.set(id, setTimeout(() => {
          timers.delete(id);
          once(id, { title: t.text, body: `Scheduled for ${t.time}${t.priority === "high" ? " · Urgent" : ""}`, tone: t.priority === "high" ? "warn" : "info", view: "tasks" });
        }, Math.max(0, ms)));
      }
    }
    for (const [id, h] of timers) if (!wanted.has(id)) { clearTimeout(h); timers.delete(id); }
  }

  // Background reminders on Android Chrome when installed: the service worker reads today's tasks from a cache.
  async function syncBackground(tasks, today) {
    if (!("caches" in window) || !state.enabled) return;
    try {
      const cache = await caches.open("plnr-reminders");
      const payload = { today, tasks: tasks.filter((t) => t.date <= today).map((t) => ({ id: t.id, text: t.text, date: t.date, time: t.time || "" })) };
      await cache.put("./__reminders.json", new Response(JSON.stringify(payload), { headers: { "Content-Type": "application/json" } }));
    } catch {}
  }

  async function registerPeriodic() {
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (!reg?.periodicSync) return;
      const perm = await navigator.permissions.query({ name: "periodic-background-sync" });
      if (perm.state === "granted") await reg.periodicSync.register("plnr-reminders", { minInterval: 4 * 3600e3 });
    } catch {}
  }

  /* ── Settings row ─────────────────────────────────────── */
  function settingsLabel() {
    if (!supported()) return "Not supported here";
    if (permission() === "denied") return android ? "Blocked in phone settings" : "Blocked in browser";
    return state.enabled && permission() === "granted" ? "On" : "Off";
  }

  async function toggle() {
    if (!supported()) { showCard({ title: "Notifications unavailable", body: "This browser doesn't support notifications. On iPhone, add plnr. to your Home Screen first.", tone: "warn" }); return; }
    if (state.enabled && permission() === "granted") {
      state.enabled = false; saveState(); refreshRow();
      try { android?.schedule("[]"); } catch {}
      showCard({ title: "Notifications off", body: "You'll still see reminders inside the app." });
      return;
    }
    const perm = permission() === "granted" ? "granted" : android ? await askAndroid() : await Notification.requestPermission();
    if (perm !== "granted") {
      refreshRow();
      showCard({ title: "Permission needed", body: "Allow notifications for this site in your browser settings to get phone reminders.", tone: "warn" });
      return;
    }
    state.enabled = true; saveState(); refreshRow();
    registerPeriodic();
    showCard({ title: "Notifications on", body: "You'll get reminders for tasks and budget alerts, even when plnr. is in the background.", tone: "good" });
    if (android) { android.notify("welcome", "plnr. notifications are on", "This is how reminders will look on your phone.", ""); check(); return; }
    try {
      const reg = await navigator.serviceWorker?.ready;
      reg?.showNotification("plnr. notifications are on", { body: "This is how reminders will look on your phone.", icon: ICON, badge: ICON, tag: "plnr-welcome" });
    } catch {}
    check();
  }

  function askAndroid() {
    return new Promise((resolve) => {
      const on = (e) => {
        if (e.detail?.event !== "notifyPermission") return;
        window.removeEventListener("plnr-android", on);
        resolve(e.detail.value === "granted" ? "granted" : "denied");
      };
      window.addEventListener("plnr-android", on);
      android.requestNotifications();
      setTimeout(() => { window.removeEventListener("plnr-android", on); resolve(permission()); }, 60000);
    });
  }

  function refreshRow() {
    const v = document.getElementById("settingsNotifyVal");
    if (v) v.textContent = settingsLabel();
  }

  function addSettingsRow() {
    const anchor = document.getElementById("settingsCats");
    if (!anchor || document.getElementById("settingsNotify")) return;
    const row = document.createElement("div");
    row.className = "settings-item";
    row.id = "settingsNotify";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Notifications</span><span class="si-arrow"><span id="settingsNotifyVal" class="si-sub"></span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    row.addEventListener("click", toggle);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    refreshRow();
  }

  /* ── App toasts become phone-style cards too ───────────── */
  function upgradeToasts() {
    const toast = document.getElementById("toast");
    if (!toast) return;
    let lastShown = "";
    new MutationObserver(() => {
      const unhide = () => { if (toast.classList.contains("pn-hidden-toast")) toast.classList.remove("pn-hidden-toast"); };
      if (!toast.classList.contains("show")) { unhide(); lastShown = ""; return; }
      const text = toast.textContent.trim();
      if (!text || toast.onclick) { unhide(); return; } // keep actionable toasts (e.g. undo) as they are
      if (text === lastShown) return;
      lastShown = text;
      if (!toast.classList.contains("pn-hidden-toast")) toast.classList.add("pn-hidden-toast");
      showCard({ title: text, body: "", tone: /could not|failed|error/i.test(text) ? "bad" : "info" });
    }).observe(toast, { attributes: true, attributeFilter: ["class"] });
  }

  document.addEventListener("DOMContentLoaded", () => {
    addSettingsRow();
    upgradeToasts();
    setTimeout(check, 1800);
    setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { refreshRow(); check(); } });
    if (state.enabled) registerPeriodic();
    // re-check budget soon after entries change
    let t = 0;
    const sum = document.getElementById("sumExpenses");
    if (sum) new MutationObserver(() => { clearTimeout(t); t = setTimeout(check, 800); }).observe(sum, { childList: true, characterData: true, subtree: true });
  });

  window.plnrNotify = { show: showCard, check };
})();
