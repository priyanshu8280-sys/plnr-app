/* plnr. First open: a short guided start.
   1. Sign in with Google (so data is safe and the same everywhere; a returning user gets their data back here)
   2. Your details (name)
   3. Your bank accounts (which banks you have; nothing is added for you)
   4. What you want plnr. to manage (hide what you don't use; change it any time in Settings)
   Only for a brand-new user. The step is remembered, so a reload during sign-in carries on where it was. */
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
  let o = null, step = 0;
  function overlay() {
    if (o && document.body.contains(o)) return o;
    o = document.createElement("div");
    o.id = "obOverlay"; o.className = "nm-overlay ob-overlay";
    o.innerHTML = `<div class="nm-card ob-card" role="dialog" aria-modal="true" aria-labelledby="obTitle"><div class="ob-dots" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<i data-i="${i}"></i>`).join("")}</div><div class="ob-body"></div></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    return o;
  }
  function hide() { if (!o) return; o.classList.remove("open"); o.classList.add("closing"); const x = o; o = null; setTimeout(() => x.remove(), 320); }

  function go(n, dir = 1) {
    step = n; localStorage.setItem(STEP, String(n));
    const ov = overlay(), body = ov.querySelector(".ob-body");
    ov.querySelectorAll(".ob-dots i").forEach((d) => d.classList.toggle("on", +d.dataset.i <= n));
    body.classList.remove("ob-in", "ob-in-back"); void body.offsetWidth;
    body.classList.add(dir > 0 ? "ob-in" : "ob-in-back");
    [signInStep, detailsStep, accountsStep, manageStep][n](body);
  }

  function signInStep(b) {
    const signedIn = !!window.plnrSync?.meta?.().email;
    b.innerHTML = `<div class="nm-badge" aria-hidden="true">👋</div>
      <h2 id="obTitle" class="nm-title">Welcome to plnr<span>.</span></h2>
      <p class="nm-sub">Your money, plans and tasks in one place. Sign in with Google first: your data is saved privately in your own Google Drive and is the same on your phone and computer. Already used plnr.? Your data comes back.</p>
      ${signedIn ? `<p class="ob-ok">✓ Signed in as ${esc(window.plnrSync.meta().email)}</p><button class="nm-save" type="button" id="obNext">Continue</button>`
        : `<button class="nm-save ob-google" type="button" id="obGoogle"><span class="ob-g">G</span> Continue with Google</button>
      <button class="nm-skip" type="button" id="obSkip">Use without signing in</button>`}
      <p class="ob-fine">Free. plnr. can only see its own file in your Drive.</p>`;
    b.querySelector("#obNext")?.addEventListener("click", () => go(1));
    b.querySelector("#obSkip")?.addEventListener("click", () => go(1));
    b.querySelector("#obGoogle")?.addEventListener("click", async (e) => {
      e.target.disabled = true; e.target.textContent = "Signing in…";
      localStorage.setItem(STEP, "1");          // if syncing reloads the page, carry on at "details"
      await window.plnrSync?.signIn?.();
      if (welcomeBack()) return;
      go(1);
    });
  }

  function detailsStep(b) {
    const p = prof();
    const g = (window.plnrSync?.meta?.().name || "").split(/\s+/)[0] || "";
    b.innerHTML = `<div class="nm-badge" aria-hidden="true" style="animation:none">✦</div>
      <h2 id="obTitle" class="nm-title">About you</h2>
      <p class="nm-sub">What should plnr. call you? Your name also helps spot money you move between your own accounts.</p>
      <input class="nm-input" id="obName" type="text" maxlength="40" placeholder="Your name" value="${esc(p.name || g)}" autocapitalize="words" enterkeyhint="next">
      <button class="nm-save" type="button" id="obNext">Continue</button>
      <button class="nm-skip" type="button" id="obBack">Back</button>`;
    const inp = b.querySelector("#obName");
    setTimeout(() => inp.focus(), 380);
    const next = () => { setProf({ name: inp.value.trim().slice(0, 40), askedName: true }); window.dispatchEvent(new Event("plnr-profile")); go(2); };
    b.querySelector("#obNext").onclick = next;
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); next(); } });
    b.querySelector("#obBack").onclick = () => go(0, -1);
  }

  function accountsStep(b) {
    const n = window.plnrAccounts?.load().length || 0;
    b.innerHTML = `<div class="nm-badge" aria-hidden="true" style="animation:none">🏦</div>
      <h2 id="obTitle" class="nm-title">Your bank accounts</h2>
      <p class="nm-sub">${n ? `${n} account${n === 1 ? "" : "s"} set up. You can change them any time.` : "Pick the banks you have, mark each personal or business, and add what's in it. plnr. keeps the balances up to date from your payments."}</p>
      <button class="nm-save" type="button" id="obAcc">${n ? "Review my banks" : "Choose my banks"}</button>
      <button class="nm-skip" type="button" id="obNext">${n ? "Continue" : "Not now"}</button>
      <button class="nm-skip" type="button" id="obBack">Back</button>`;
    b.querySelector("#obAcc").onclick = () => { hide(); window.plnrAccounts?.open(n ? "list" : "pick", "", { onDone: () => go(3) }); };
    b.querySelector("#obNext").onclick = () => go(3);
    b.querySelector("#obBack").onclick = () => go(1, -1);
  }

  function manageStep(b, standalone = false) {
    const m = prof().manage || AREAS.map(([k]) => k).filter((k) => k !== "alerts" || window.PlnrAndroid);
    const rows = AREAS.filter(([k]) => k !== "alerts" || window.PlnrAndroid).map(([k, name, sub]) => `
      <button type="button" class="ob-opt ${m.includes(k) ? "on" : ""}" data-k="${k}" aria-pressed="${m.includes(k)}">
        <span class="ob-tick" aria-hidden="true">✓</span><span><b>${name}</b><small>${sub}</small></span></button>`).join("");
    b.innerHTML = `<div class="nm-badge" aria-hidden="true" style="animation:none">◎</div>
      <h2 id="obTitle" class="nm-title">What should plnr. manage?</h2>
      <p class="nm-sub">Budget is always on. Keep what you'll use; the rest stays out of your way.</p>
      <div class="ob-opts"><div class="ob-opt on fixed"><span class="ob-tick">✓</span><span><b>Budget</b><small>Income, spending, categories</small></span></div>${rows}</div>
      <button class="nm-save" type="button" id="obDone">${standalone ? "Save" : "Start using plnr."}</button>
      ${standalone ? `<button class="nm-skip" type="button" id="obCancel">Cancel</button>` : `<button class="nm-skip" type="button" id="obBack">Back</button>`}`;
    b.querySelectorAll(".ob-opt[data-k]").forEach((x) => x.onclick = () => { x.classList.toggle("on"); x.setAttribute("aria-pressed", x.classList.contains("on")); });
    b.querySelector("#obBack")?.addEventListener("click", () => go(2, -1));
    b.querySelector("#obCancel")?.addEventListener("click", hide);
    b.querySelector("#obDone").onclick = () => {
      const pick = [...b.querySelectorAll(".ob-opt.on[data-k]")].map((x) => x.dataset.k);
      setProf({ manage: pick, onboarded: prof().onboarded || Date.now() });
      localStorage.removeItem(STEP);
      applyManage(); hide();
      const name = (prof().name || "").split(/\s+/)[0];
      card(standalone ? { title: "Saved", body: "plnr. shows what you manage.", tone: "good" }
        : { title: `You're all set${name ? ", " + name : ""}!`, body: "Add your first income or expense with the + button.", tone: "good" });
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
    const s = +localStorage.getItem(STEP) || 0;
    go(Math.min(3, Math.max(0, s)));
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
    const openIt = () => { document.getElementById("settingsClose")?.click(); const ov = overlay(); ov.querySelector(".ob-dots").hidden = true; const b = ov.querySelector(".ob-body"); b.classList.add("ob-in"); manageStep(b, true); };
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
      if (localStorage.getItem(STEP) && !prof().onboarded && prof().name && !document.getElementById("obOverlay")) start();
      else if (localStorage.getItem(STEP) && prof().onboarded) welcomeBack();
    }, 2200);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.addEventListener("storage", (e) => { if (e.key === PROFILE) applyManage(); });
})();
