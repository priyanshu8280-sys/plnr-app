// Theme picker (colour + Auto / Dark / Light) and the opening animation.
(() => {
  const PREFS_KEY = "plnr-look-v1";
  const ACCENTS = [
    { id: "azure", name: "Azure", color: "#4f8cff" },
    { id: "emerald", name: "Emerald", color: "#10b981" },
    { id: "violet", name: "Violet", color: "#8b5cf6" },
    { id: "sunset", name: "Sunset", color: "#ff7a45" },
    { id: "rose", name: "Rose", color: "#f43f6e" },
    { id: "gold", name: "Classic", color: "#e8c547" },
  ];
  const root = document.documentElement;
  const sysDark = matchMedia("(prefers-color-scheme: dark)");
  let look = (() => { try { return { mode: "manual", accent: "azure", ...(JSON.parse(localStorage.getItem(PREFS_KEY)) || {}) }; } catch { return { mode: "manual", accent: "azure" }; } })();
  let selfToggle = false;

  const save = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(look)); } catch {} };
  const redraw = () => { try { window.plnrRedraw?.(); } catch {} };

  function glide() {
    root.classList.add("look-changing");
    clearTimeout(glide.t);
    glide.t = setTimeout(() => root.classList.remove("look-changing"), 650);
  }

  // Flip dark/light through the app's own button so its charts and storage stay in step.
  function setDark(dark) {
    if ((root.dataset.theme === "dark") === dark) return;
    glide();
    selfToggle = true;
    document.getElementById("themeBtn")?.click();
    selfToggle = false;
  }

  function setAccent(id) {
    look.accent = id;
    save();
    glide();
    root.dataset.accent = id;
    requestAnimationFrame(redraw);
    render();
  }

  function setMode(mode) {
    look.mode = mode === "auto" ? "auto" : "manual";
    save();
    if (mode === "auto") setDark(sysDark.matches);
    else setDark(mode === "dark");
    render();
  }

  /* ── Panel ─────────────────────────────────────────── */
  function build() {
    document.body.insertAdjacentHTML("beforeend", `
      <div class="th-overlay" id="thOverlay" aria-hidden="true">
        <section class="th-panel" role="dialog" aria-modal="true" aria-labelledby="thTitle">
          <div class="th-handle"></div>
          <h2 class="th-title" id="thTitle">Theme</h2>
          <p class="th-sub">Make plnr. yours</p>
          <div class="th-label">Appearance</div>
          <div class="th-modes" role="radiogroup" aria-label="Appearance">
            <button type="button" data-th-mode="auto" role="radio">Auto</button>
            <button type="button" data-th-mode="dark" role="radio">Dark</button>
            <button type="button" data-th-mode="light" role="radio">Light</button>
          </div>
          <div class="th-label">Colour</div>
          <div class="th-swatches" role="radiogroup" aria-label="Colour">
            ${ACCENTS.map((a) => `<button type="button" class="th-sw" role="radio" data-th-accent="${a.id}" style="--sw:${a.color}"><span class="th-dot"></span>${a.name}</button>`).join("")}
          </div>
          <div class="th-preview" aria-hidden="true">
            <div><small>Left to spend</small><b>₹24,500</b></div>
            <span class="th-pill">Save</span>
          </div>
          <button type="button" class="th-done" id="thDone">Done</button>
        </section>
      </div>`);
    const overlay = document.getElementById("thOverlay");
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
      const m = e.target.closest("[data-th-mode]");
      if (m) setMode(m.dataset.thMode);
      const a = e.target.closest("[data-th-accent]");
      if (a) setAccent(a.dataset.thAccent);
    });
    document.getElementById("thDone").addEventListener("click", close);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay.classList.contains("open")) close(); });
  }

  function render() {
    const mode = look.mode === "auto" ? "auto" : root.dataset.theme;
    document.querySelectorAll("[data-th-mode]").forEach((b) => {
      const on = b.dataset.thMode === mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
    });
    document.querySelectorAll("[data-th-accent]").forEach((b) => {
      const on = b.dataset.thAccent === (look.accent || "azure");
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
    });
    const v = document.getElementById("settingsThemeVal");
    if (v) v.textContent = `${ACCENTS.find((a) => a.id === look.accent)?.name || "Azure"} · ${look.mode === "auto" ? "Auto" : root.dataset.theme === "dark" ? "Dark" : "Light"}`;
  }

  function open() {
    document.getElementById("settingsClose")?.click(); // close Settings underneath
    render();
    const o = document.getElementById("thOverlay");
    o.classList.add("open");
    o.setAttribute("aria-hidden", "false");
  }
  function close() {
    const o = document.getElementById("thOverlay");
    o.classList.remove("open");
    o.setAttribute("aria-hidden", "true");
  }

  function addSettingsRow() {
    const anchor = document.getElementById("settingsName") || document.getElementById("settingsCats");
    if (!anchor || document.getElementById("settingsTheme")) return;
    const row = document.createElement("div");
    row.className = "settings-item";
    row.id = "settingsTheme";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Theme</span><span class="si-arrow"><span id="settingsThemeVal" class="si-sub"></span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  }

  /* ── Opening animation ─────────────────────────────── */
  function endSplash() {
    const s = document.getElementById("plnrSplash");
    if (!s || s.classList.contains("done")) return;
    s.classList.add("done");
    root.classList.add("plnr-revealing"); // the app settles in as the logo lifts away
    setTimeout(() => s.remove(), 800);
    setTimeout(() => root.classList.remove("plnr-revealing"), 900);
  }

  document.addEventListener("DOMContentLoaded", () => {
    build();
    addSettingsRow();
    render();
    // The app's own sun/moon button means "I choose", so it leaves Auto.
    document.getElementById("themeBtn")?.addEventListener("click", () => {
      if (!selfToggle && look.mode === "auto") { look.mode = "manual"; save(); }
      requestAnimationFrame(render);
    });
    sysDark.addEventListener?.("change", (e) => { if (look.mode === "auto") { setDark(e.matches); render(); } });
    if (look.mode === "auto") setDark(sysDark.matches);
  });

  // After a silent update the app reloads with ?updated: skip the opening animation so the switch is seamless.
  if (new URLSearchParams(location.search).has("updated")) {
    document.getElementById("plnrSplash")?.remove();
    try { history.replaceState(history.state, "", location.pathname + location.hash); } catch {}
  }

  // Keep the splash up long enough to enjoy, then reveal the app.
  const shownAt = performance.now();
  const MIN_MS = 1850; // long enough for the progress line to fill
  const finish = () => setTimeout(endSplash, Math.max(0, MIN_MS - (performance.now() - shownAt)));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", finish); else finish();
  setTimeout(endSplash, 4000); // never block the app

  // Android app: match the phone's status and navigation bars to the current look.
  function syncBars() {
    if (!window.PlnrAndroid?.setBars) return;
    const bg = getComputedStyle(root).getPropertyValue("--bg").trim() || (root.dataset.theme === "dark" ? "#0a0a0c" : "#f4f4f6");
    try { window.PlnrAndroid.setBars(bg, root.dataset.theme === "dark"); } catch {}
  }
  new MutationObserver(syncBars).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });
  document.addEventListener("DOMContentLoaded", syncBars);

  window.plnrTheme = { open, setAccent, setMode };
})();
