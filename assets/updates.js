// Settings → "App updates" (Android app only): shows the version on this phone and checks GitHub on tap.
(() => {
  const app = window.PlnrAndroid && typeof window.PlnrAndroid.appInfo === "function" ? window.PlnrAndroid : null;
  if (!app) return;

  let ready = false; // a newer version has been downloaded and is waiting to load

  const info = () => { try { return JSON.parse(app.appInfo()); } catch { return {}; } };
  const short = (sha) => (sha || "").slice(0, 7) || "—";

  function setRow(text, state = "") {
    const v = document.getElementById("settingsUpdateVal");
    const row = document.getElementById("settingsUpdate");
    if (v) v.textContent = text;
    if (row) row.dataset.state = state;
  }

  function idleText() {
    const i = info();
    if (!i.updates) return "Off in this build";
    if (i.sha && i.loaded && i.sha !== i.loaded) { ready = true; return "Update ready · tap to load"; }
    return `v${i.version || "1"} · ${short(i.loaded || i.sha)}`;
  }

  function onTap() {
    if (ready) { setRow("Loading…", "busy"); app.reloadApp(); return; }
    setRow("Checking…", "busy");
    app.checkForUpdates();
  }

  window.addEventListener("plnr-android", (e) => {
    if (e.detail?.event !== "updateStatus") return;
    const [status] = String(e.detail.value || "").split(":");
    if (status === "checking") return setRow("Checking…", "busy");
    // Updates apply by themselves (the app reloads quietly when nothing is open), so no cards here.
    if (status === "uptodate") { setRow("Up to date ✓"); setTimeout(() => setRow(idleText()), 2500); return; }
    if (status === "updated") { ready = true; setRow("Updating…", "busy"); return; }
    if (status === "failed") { setRow("Couldn't check · tap to retry"); return; }
    if (status === "disabled") setRow("Off in this build");
  });

  function addRow() {
    const anchor = document.getElementById("settingsClear");
    if (!anchor || document.getElementById("settingsUpdate")) return;
    const row = document.createElement("div");
    row.className = "settings-item";
    row.id = "settingsUpdate";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">App updates</span><span class="si-arrow"><span id="settingsUpdateVal" class="si-sub"></span> ↻</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    row.addEventListener("click", onTap);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); } });
    setRow(idleText(), ready ? "ready" : "");
  }

  document.addEventListener("DOMContentLoaded", addRow);
  // refresh the label whenever Settings opens
  document.addEventListener("click", (e) => { if (e.target.closest?.("#settingsBtn")) setTimeout(() => { if (!document.querySelector('#settingsUpdate[data-state="busy"]')) setRow(idleText(), ready ? "ready" : ""); }, 50); });
})();
