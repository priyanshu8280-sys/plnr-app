/* plnr. First open: ONE screen. Your name, and Google sign-in if you want it (a returning user gets their data back).
   Banks, planner and the rest are not asked about here: a new user starts with Budget and Tasks, and turns on
   more in Settings → What plnr. manages. The step is remembered, so a reload during sign-in carries on. */
(() => {
  const STEP = "plnr-onboard-step";
  const PROFILE = "plnr-profile-v1";
  const AREAS = [
    ["accounts", "Bank accounts", "Balance in each bank, personal or business"],
    ["planner", "Planner", "Your days and plans on a calendar"],
    ["tasks", "Tasks", "To-dos with reminders"],
    ["alerts", "Payment alerts", "Every UPI payment in and out"],
  ];
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const prof = () => { try { return JSON.parse(localStorage.getItem(PROFILE) || "{}") || {}; } catch { return {}; } };
  const setProf = (p) => localStorage.setItem(PROFILE, JSON.stringify({ ...prof(), ...p }));
  const card = (o) => window.plnrNotify?.show(o);

  /* ── Show only what you manage ── */
  function applyManage() {
    const m = prof().manage;
    const root = document.documentElement;
    for (const [k] of AREAS) root.classList.toggle("no-" + k, Array.isArray(m) && !m.includes(k));
    // Hidden tab open? go back to Budget.
    const active = document.querySelector(".tab-item.active")?.dataset.view;
    if (active && root.classList.contains("no-" + active)) document.querySelector('.tab-item[data-view="budget"]')?.click();
    const v = document.getElementById("settingsManageVal");
    if (v) v.textContent = Array.isArray(m) ? ["Budget", ...AREAS.filter(([k]) => m.includes(k)).map(([, n]) => n)].join(", ") : "Everything";
  }

  /* ── The guided start ── */
  let o = null;
  function overlay() {
    if (o && document.body.contains(o)) return o;
    o = document.createElement("div");
    o.id = "obOverlay"; o.className = "nm-overlay ob-overlay";
    o.innerHTML = `<div class="nm-card ob-card" role="dialog" aria-modal="true" aria-labelledby="obTitle"><div class="ob-body"></div></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    return o;
  }
  function hide() { if (!o) return; o.classList.remove("open"); o.classList.add("closing"); const x = o; o = null; setTimeout(() => x.remove(), 320); }

  function go() {
    localStorage.setItem(STEP, "0");
    const body = overlay().querySelector(".ob-body");
    body.classList.remove("ob-in"); void body.offsetWidth; body.classList.add("ob-in");
    startStep(body);
  }

  function startStep(b) {
    const g = window.plnrSync?.meta?.() || {}, name = prof().name || (g.name || "").split(/\s+/)[0] || "";
    b.innerHTML = `<h2 id="obTitle" class="nm-title">Welcome to plnr<span>.</span></h2>
      <p class="nm-sub">See how much money you have left. Add what you spend in two taps.</p>
      <input class="nm-input" id="obName" type="text" maxlength="40" placeholder="Your name" aria-label="Your name" value="${esc(name)}" autocapitalize="words" enterkeyhint="done">
      <button class="nm-save" type="button" id="obStart">Start</button>
      ${g.email ? `<p class="ob-ok">✓ Signed in as ${esc(g.email)}</p>`
        : `<button class="nm-skip ob-google" type="button" id="obGoogle"><span class="ob-g">G</span> Used plnr. before? Sign in</button>`}`;
    const inp = b.querySelector("#obName");
    const save = () => { setProf({ name: inp.value.trim().slice(0, 40), askedName: true }); window.dispatchEvent(new Event("plnr-profile")); };
    const finish = () => {
      save();
      setProf({ manage: prof().manage || ["tasks", ...(window.PlnrAndroid ? ["alerts"] : [])], onboarded: Date.now() });
      localStorage.removeItem(STEP);
      applyManage(); hide();
    };
    b.querySelector("#obStart").onclick = finish;
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finish(); } });
    b.querySelector("#obGoogle")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (inp.value.trim()) save();
      btn.disabled = true; btn.textContent = "Signing in…";
      await window.plnrSync?.signIn?.();          // may reload the page; STEP brings this screen back
      if (!welcomeBack()) go();
    });
  }

  function manageStep(b) {
    const m = prof().manage || AREAS.map(([k]) => k).filter((k) => k !== "alerts" || window.PlnrAndroid);
    const rows = AREAS.filter(([k]) => k !== "alerts" || window.PlnrAndroid).map(([k, name, sub]) => `
      <button type="button" class="ob-opt ${m.includes(k) ? "on" : ""}" data-k="${k}" aria-pressed="${m.includes(k)}">
        <span class="ob-tick" aria-hidden="true">✓</span><span><b>${name}</b><small>${sub}</small></span></button>`).join("");
    b.innerHTML = `<div class="nm-badge" aria-hidden="true" style="animation:none">◎</div>
      <h2 id="obTitle" class="nm-title">What should plnr. manage?</h2>
      <p class="nm-sub">Budget is always on. Keep what you'll use; the rest stays out of your way.</p>
      <div class="ob-opts"><div class="ob-opt on fixed"><span class="ob-tick">✓</span><span><b>Budget</b><small>Income, spending, categories</small></span></div>${rows}</div>
      <button class="nm-save" type="button" id="obDone">Save</button>
      <button class="nm-skip" type="button" id="obCancel">Cancel</button>`;
    b.querySelectorAll(".ob-opt[data-k]").forEach((x) => x.onclick = () => { x.classList.toggle("on"); x.setAttribute("aria-pressed", x.classList.contains("on")); });
    b.querySelector("#obCancel")?.addEventListener("click", hide);
    b.querySelector("#obDone").onclick = () => {
      const pick = [...b.querySelectorAll(".ob-opt.on[data-k]")].map((x) => x.dataset.k);
      setProf({ manage: pick, onboarded: prof().onboarded || Date.now() });
      applyManage(); hide(); window.plnrSimple?.render();
      card({ title: "Saved", body: "plnr. shows what you manage.", tone: "good" });
    };
  }

  /** Signed in and your profile came back from Drive: no need to ask again. */
  function welcomeBack() {
    const p = prof();
    if (!p.onboarded) return false;
    localStorage.removeItem(STEP); hide(); applyManage();
    card({ title: `Welcome back${p.name ? ", " + p.name.split(/\s+/)[0] : ""}!`, body: "Your plnr. data is here.", tone: "good" });
    return true;
  }

  function start() {
    if (prof().onboarded) return;
    if (welcomeBack()) return;
    go();
  }

  /* Settings row: "What plnr. manages" */
  function addRow() {
    if (document.getElementById("settingsManage")) return true;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsManage"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">What plnr. manages</span><span class="si-arrow"><span id="settingsManageVal" class="si-sub"></span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    const openIt = () => { document.getElementById("settingsClose")?.click(); const ov = overlay(); const b = ov.querySelector(".ob-body"); b.classList.add("ob-in"); manageStep(b); };
    row.addEventListener("click", openIt);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } });
    applyManage();
    return true;
  }

  window.plnrOnboard = { start, applyManage };

  function init() {
    applyManage();
    let tries = 0;
    const t = setInterval(() => { if (addRow() || ++tries > 40) clearInterval(t); }, 250);
    // A reload in the middle (sign-in sync) and the profile already has a name: carry on, or welcome back.
    setTimeout(() => {
      if (localStorage.getItem(STEP) && !prof().onboarded && !document.getElementById("obOverlay")) start();
      else if (localStorage.getItem(STEP) && prof().onboarded) welcomeBack();
    }, 2200);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.addEventListener("storage", (e) => { if (e.key === PROFILE) applyManage(); });
})();
