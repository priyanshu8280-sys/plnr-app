/* plnr. Self transfers: money moved between your own accounts is not income and not spending.
   - Spots them by your own name on the other side (or a VPA that starts with it).
   - Keeps them out of Monthly Income / Expenses (unless "Count self transfers" is on).
   - One time: moves past auto-tracked self transfers out of the totals, saved so they can be restored. */
(() => {
  const COUNT = "plnr-count-self";          // "1" = count them like before
  const REMOVED = "plnr-selftx-removed";    // entries taken out, so they can be restored
  const DONE = "plnr-selftx-v1";
  const TITLES = new Set(["mr", "mrs", "ms", "miss", "shri", "sri", "smt", "dr", "kumari", "master"]);
  const card = (o) => window.plnrNotify?.show(o);
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });

  function myFirstNames() {
    const out = new Set(["priyanshu"]);
    try {
      const n = JSON.parse(localStorage.getItem("plnr-profile-v1") || "{}").name || "";
      const first = n.toLowerCase().split(/[^a-z]+/).filter((w) => w && !TITLES.has(w))[0];
      if (first && first.length >= 3) out.add(first);
    } catch {}
    return out;
  }

  /** Is this party me? "PRIYANSHU KUMAR", "Mr Priyanshu", "priyanshu8280@ybl" → yes. */
  function isOwn(party) {
    const p = String(party || "").trim().toLowerCase();
    if (!p) return false;
    const names = myFirstNames();
    if (p.includes("@")) {
      const local = p.split("@")[0].replace(/[^a-z]/g, "");
      for (const n of names) if (local.startsWith(n)) return true;
    }
    const first = p.split(/[^a-z]+/).filter((w) => w && !TITLES.has(w))[0] || "";
    return names.has(first);
  }

  const counted = () => localStorage.getItem(COUNT) === "1";
  const partyOf = (desc) => { const m = /^UPI~.*?---\s*(.+)$/.exec(desc || ""); return m ? m[1].trim() : ""; };
  const isAuto = (t) => /^UPI~/.test(t?.desc || "");
  const isSelfEntry = (t) => isAuto(t) && (t.category === "Self transfer" || isOwn(partyOf(t.desc)));

  const loadRemoved = () => { try { const a = JSON.parse(localStorage.getItem(REMOVED) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  function keepRemoved(list) {
    if (!list.length) return;
    const all = loadRemoved().concat(list.map((t) => ({ ...t, removedAt: Date.now() })));
    localStorage.setItem(REMOVED, JSON.stringify(all.slice(-500)));
  }

  /** Take entries out of the totals (saved first). Returns how many. */
  function remove(pred) {
    if (typeof window.plnrRemoveTx !== "function") return 0;
    const out = [];
    // collect first so they are saved before anything is deleted
    for (const t of window.plnrTxList?.() || []) if (pred(t, t.kind)) out.push(t);
    if (!out.length) return 0;
    keepRemoved(out);
    const ids = new Set(out.map((t) => t.id));
    return window.plnrRemoveTx((t) => ids.has(t.id)).length;
  }

  function markAlerts() {
    try {
      const a = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]");
      let n = 0;
      for (const x of a) if (!x.self && isOwn(x.party)) { x.self = true; n++; }
      if (n) { localStorage.setItem("plnr-alerts-v1", JSON.stringify(a)); window.plnrAlerts?.refresh(); }
    } catch {}
  }

  function restore() {
    const list = loadRemoved();
    if (!list.length) { card({ title: "Nothing to restore", body: "No self transfers were taken out on this device.", tone: "info" }); return; }
    const n = window.plnrAddTx?.(list.map((t) => ({ kind: t.kind, amount: t.amount, date: t.date, desc: t.desc, category: "Self transfer", addCategory: true }))) || 0;
    localStorage.setItem(REMOVED, "[]");
    localStorage.setItem(COUNT, "1");
    renderRow();
    card({ title: `Restored ${n} self transfer${n === 1 ? "" : "s"}`, body: "They count in your totals again. Turn \"Count self transfers\" off to stop adding new ones.", tone: "good" });
  }

  /* One time per device: move past auto-tracked self transfers out of the totals. */
  function migrate() {
    if (localStorage.getItem(DONE) || typeof window.plnrRemoveTx !== "function") return !!localStorage.getItem(DONE);
    localStorage.setItem(DONE, String(Date.now()));
    markAlerts();
    if (counted()) return true;
    const list = (window.plnrTxList?.() || []).filter(isSelfEntry);
    const n = remove(isSelfEntry);
    if (n) {
      const sum = list.reduce((s, t) => s + (+t.amount || 0), 0);
      card({ title: `Moved ${n} self transfer${n === 1 ? "" : "s"} out of your totals`, body: `${rupees(sum)} moved between your own accounts isn't income or spending. Settings → Self transfers to restore.`, tone: "good" });
    }
    return true;
  }

  /* ── Settings row ── */
  function renderRow() {
    const v = document.getElementById("settingsSelfVal");
    if (v) v.textContent = counted() ? "Counted" : "Not counted";
  }
  function openSheet() {
    document.getElementById("stOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "stOverlay"; o.className = "nm-overlay";
    const n = loadRemoved().length;
    o.innerHTML = `<div class="nm-card" role="dialog" aria-modal="true" aria-label="Self transfers">
      <div class="nm-badge" aria-hidden="true" style="animation:none">⇄</div>
      <h2 class="nm-title">Self transfers</h2>
      <p class="nm-sub">Money moved between your own accounts (to or from your own name) isn't income or spending, so it's left out of your totals. It still shows in Alerts.</p>
      <button class="nm-save" type="button" id="stToggle">${counted() ? "Stop counting them" : "Count them in totals"}</button>
      ${n ? `<button class="nm-skip" type="button" id="stRestore">Restore ${n} taken out</button>` : ""}
      <button class="nm-skip" type="button" id="stClose">Close</button></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
    o.querySelector("#stToggle").onclick = () => {
      const on = !counted();
      localStorage.setItem(COUNT, on ? "1" : "0");
      if (!on) {
        const k = remove(isSelfEntry);
        card({ title: "Self transfers not counted", body: k ? `Took ${k} out of your totals.` : "New ones won't be added to your totals.", tone: "good" });
      } else card({ title: "Self transfers counted", body: "New ones are added as \"Self transfer\".", tone: "info" });
      renderRow(); close();
    };
    o.querySelector("#stRestore")?.addEventListener("click", () => { close(); restore(); });
    o.querySelector("#stClose").onclick = close;
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
  }
  function addRow() {
    if (document.getElementById("settingsSelf")) return true;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsSelf"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Self transfers</span><span class="si-arrow"><span id="settingsSelfVal" class="si-sub"></span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    row.addEventListener("click", openSheet);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSheet(); } });
    renderRow();
    return true;
  }

  window.plnrSelf = { isOwn, counted, isSelfEntry, remove, restore };

  /* Tell the phone app your name, so its own payment notifications stay quiet for self transfers. */
  function tellApp() { try { window.PlnrAndroid?.setOwnNames?.(JSON.stringify([...myFirstNames()])); } catch {} }
  document.addEventListener("visibilitychange", tellApp);

  function init() {
    tellApp();
    let tries = 0;
    const t = setInterval(() => { const a = addRow(), b = migrate(); if ((a && b) || ++tries > 40) clearInterval(t); }, 250);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
