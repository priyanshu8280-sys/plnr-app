// Export / import all plnr data (budget, planner, tasks, settings) as a JSON file.
(() => {
  const PREFIX = "plnr-";
  const SKIP = new Set(["plnr-sw-auto-reload-v1", "plnr-sync-base-v1"]);

  function toast(msg) {
    const t = document.getElementById("toast");
    if (!t) return alert(msg);
    t.textContent = msg;
    t.classList.add("show");
    setTimeout(() => t.classList.remove("show"), 2000);
  }

  function exportData() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX) && !SKIP.has(key)) data[key] = localStorage.getItem(key);
    }
    const payload = { app: "plnr-local", version: 1, exportedAt: new Date().toISOString(), data };
    const text = JSON.stringify(payload, null, 2);
    const d0 = new Date();
    const fname = `plnr-backup-${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}.json`;
    if (window.PlnrAndroid?.saveFile) {
      const bytes = new TextEncoder().encode(text);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const b64 = btoa(bin);
      toast(window.PlnrAndroid.saveFile(fname, b64, "application/json") ? "Backup saved to Downloads" : "Could not save the backup");
      return;
    }
    const blob = new Blob([text], { type: "application/json" });
    const a = document.createElement("a");
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    a.href = URL.createObjectURL(blob);
    a.download = `plnr-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("Backup downloaded");
  }

  const SYNC = "plnr-sync-v1";
  const parseObj = (s) => { try { const o = JSON.parse(s || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; } };
  /** Every entry id in a backup's budget, tasks, alerts and accounts. */
  function idsIn(data) {
    const out = new Set();
    const add = (list) => { for (const t of list || []) if (t && t.id != null) out.add(String(t.id)); };
    try {
      const v = JSON.parse(data["plnr-v5"] || "{}");
      for (const m of Object.values(v.months || {})) { add(m.incomes); add(m.expenses); }
      add(v.fixedIncomes); add(v.fixedExpenses);
    } catch {}
    for (const k of ["plnr-tasks-v1", "plnr-alerts-v1", "plnr-accounts-v1", "plnr-debts-v1"]) { try { const a = JSON.parse(data[k] || "[]"); if (Array.isArray(a)) add(a); } catch {} }
    return out;
  }

  async function importData(file) {
    try {
      const payload = JSON.parse(await file.text());
      const data = payload && payload.data;
      if (!data || typeof data !== "object") throw new Error("Not a plnr backup");
      const keys = Object.keys(data).filter((k) => k.startsWith(PREFIX) && typeof data[k] === "string");
      if (!keys.length) throw new Error("Backup is empty");
      if (!confirm("Replace all data on this device with this backup?")) return;
      // This device's sign-in and sync state stay as they are: restoring the backup's old sync
      // stamp made sync think Google Drive was newer, and it loaded the old data back over the import.
      const own = (k) => SKIP.has(k) || k === SYNC || k.startsWith("plnr-auth-v1");
      const DEL = "plnr-deleted-v1";
      const delBefore = parseObj(localStorage.getItem(DEL));
      // Write over each key (not remove-then-write): sync notes exactly the entries the backup doesn't have as deleted.
      keys.filter((k) => !own(k) && k !== DEL).forEach((k) => localStorage.setItem(k, data[k]));
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith(PREFIX) && !own(key) && key !== DEL && !(key in data)) localStorage.removeItem(key);
      }
      // Deleted list: this device's (incl. what was just replaced) + the backup's, minus anything the backup still has.
      const del = { ...delBefore, ...parseObj(localStorage.getItem(DEL)), ...parseObj(data[DEL]) };
      for (const id of idsIn(data)) delete del[id];
      localStorage.setItem(DEL, JSON.stringify(del));
      // The import is the newest change: the next sync sends it to Google Drive instead of loading Drive's copy.
      const meta = parseObj(localStorage.getItem(SYNC));
      if (meta.email) localStorage.setItem(SYNC, JSON.stringify({ ...meta, changedAt: Date.now() }));
      location.reload();
    } catch (err) {
      console.error("Import failed", err);
      toast("Could not import that file");
    }
  }

  function bind(el, fn) {
    if (!el) return;
    el.addEventListener("click", fn);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fn();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const fileInput = document.getElementById("settingsImportFile");
    bind(document.getElementById("settingsExport"), exportData);
    bind(document.getElementById("settingsImport"), () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (f) importData(f);
    });
  });
})();
