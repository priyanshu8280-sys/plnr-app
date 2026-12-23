/* plnr. Income / expense lists grouped by platform: the app the payment went through (Google Pay, PhonePe,
   Paytm…) when plnr knows it, from the app's notification or a screenshot. Bank SMS don't say which app was
   used, so those show the bank (or ATM cash / Cash deposit). Entries you typed yourself keep their category. */
(() => {
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const isApp = (x) => !!x && !/^(bank sms|sms|upi|bank)$/i.test(String(x).trim());
  const NICE = { "google pay": "Google Pay", gpay: "Google Pay", phonepe: "PhonePe", paytm: "Paytm", "amazon pay": "Amazon Pay", cred: "CRED", bhim: "BHIM", navi: "Navi", "whatsapp pay": "WhatsApp Pay", mobikwik: "MobiKwik" };
  const nice = (x) => NICE[String(x).trim().toLowerCase()] || String(x).trim();

  // payment alerts by day + amount, rebuilt at most every couple of seconds (the list redraws often)
  let idx = null, at = 0;
  function index() {
    if (idx && Date.now() - at < 2000) return idx;
    idx = new Map(); at = Date.now();
    let al = []; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    for (const a of al) {
      const k = ymd(a.time) + "|" + (+a.amount || 0).toFixed(2);
      if (!idx.has(k)) idx.set(k, []);
      idx.get(k).push(a);
    }
    return idx;
  }

  /* ── The app each bank is used through: set by you in "Payment apps", or learnt from payments plnr has
     seen come through an app (notifications, screenshots) for that bank. Bank SMS name no app. ── */
  const APPS = ["Google Pay", "PhonePe", "Paytm", "Navi", "BHIM", "CRED"];
  const MORE_APPS = ["Amazon Pay", "WhatsApp Pay", "MobiKwik"];   // rarely used: behind "More apps"
  let learnt = null, learntAt = 0;
  function learntApps() {
    if (learnt && Date.now() - learntAt < 5000) return learnt;
    learnt = new Map(); learntAt = Date.now();
    const A = window.plnrAccounts; if (!A) return learnt;
    const list = A.load(), counts = new Map();
    let al = []; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    for (const a of al) {
      if (!isApp(a.app) || !a.bank) continue;
      const acc = A.accountFor(a, list); if (!acc) continue;
      const c = counts.get(acc.id) || {}; c[nice(a.app)] = (c[nice(a.app)] || 0) + 1; counts.set(acc.id, c);
    }
    for (const [id, c] of counts) learnt.set(id, Object.entries(c).sort((x, y) => y[1] - x[1])[0][0]);
    return learnt;
  }
  const viaList = (acc) => (Array.isArray(acc?.via) ? acc.via : acc?.via ? [acc.via] : []).filter(Boolean);
  /** The app(s) for payments of this bank account ({bank, acct}): "Navi", "Google Pay / PhonePe", or "". */
  function viaFor(p) {
    const A = window.plnrAccounts; if (!A || !p) return "";
    const acc = A.accountFor({ bank: p.bank, acct: p.acct || "" }) || (p.acct ? A.accountFor({ bank: p.bank, acct: "" }) : null);
    if (!acc) return "";
    const v = viaList(acc);
    return v.length ? v.join(" / ") : (learntApps().get(acc.id) || "");
  }

  /** The platform name for one budget entry, or "" to keep its category. */
  const platforms = new Set();   // names this file gave out (categories keep their dot)
  const give = (n) => { if (n) platforms.add(n); return n; };
  window.plnrGroupName = (t) => {
    if (!t) return "";
    if (isApp(t.info?.app)) return give(nice(t.info.app));
    const m = /^UPI~([^-]*)---\s*(.*)$/.exec(t.desc || "");
    if (!m) return "";                                   // typed by you: keep the category
    const party = (m[2] || "").trim().toLowerCase();
    if (party === "atm cash") return give("ATM cash");
    if (party === "cash deposit") return give("Cash deposit");
    const list = index().get(t.date + "|" + (+t.amount || 0).toFixed(2)) || [];
    const ref = t.info?.ref;
    const a = (ref && list.find((x) => x.ref && String(x.ref) === String(ref))) || list.find((x) => isApp(x.app)) || null;
    if (a && isApp(a.app)) return give(nice(a.app));
    const bank = (m[1] || "").trim();
    const via = viaFor({ bank, acct: (list.find((x) => x.bank) || {}).acct || "" });
    return give(via || bank);
  };

  /** Inside a group: small logo + platform name in place of "One-time" (typed entries keep "One-time"). */
  window.plnrEntryTag = (t) => {
    const name = window.plnrGroupName(t);
    if (!name || !platforms.has(name)) return "";
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    return `<span class="ent-plat">${stack(name, "xs")}${esc(name)}</span>`;
  };

  function openPayApps() {
    const A = window.plnrAccounts; if (!A) return;
    const esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const logo = (n, sz) => window.plnrBanks?.logo?.(n, sz) || "";
    document.getElementById("paOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "paOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet pa-sheet" role="dialog" aria-modal="true" aria-labelledby="paTitle"></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    const box = o.querySelector(".pa-sheet");
    const showMore = new Set();
    const nowText = (cur, seen) => cur.length ? "Shows " + cur.join(" / ") : seen ? "Shows " + seen + " (seen)" : "Shows the bank";
    const rowHtml = (acc, L) => {
      const cur = viaList(acc), seen = L.get(acc.id) || "";
      return `<div class="pa-row" data-row="${esc(acc.id)}"><div class="pa-bank">${logo(acc.bank)}<span>${esc(acc.bank)}${acc.acct ? ` <small>••${esc(String(acc.acct).slice(-4))}</small>` : ""}<small class="pa-now">${esc(nowText(cur, seen))}</small></span></div>
        <div class="pa-apps">${[...APPS, ...MORE_APPS.filter((ap) => showMore.has(acc.id) || cur.includes(ap))].map((ap) => `<button type="button" class="pa-app ${cur.includes(ap) ? "on" : ""} ${!cur.length && seen === ap ? "seen" : ""}" data-acc="${esc(acc.id)}" data-app="${esc(ap)}" aria-pressed="${cur.includes(ap)}">${logo(ap, "xs")}${esc(ap)}<span class="pa-tick">✓</span></button>`).join("")}${!showMore.has(acc.id) && MORE_APPS.some((ap) => !cur.includes(ap)) ? `<button type="button" class="pa-more" data-more="${esc(acc.id)}">More apps ›</button>` : ""}</div></div>`;
    };
    const draw = () => {
      const list = A.load(), L = learntApps();
      box.innerHTML = `<div class="al-head"><h2 id="paTitle" class="nm-title">Payment apps</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <p class="acc-help pa-help">Pick the apps you use with each bank.</p>
        <div class="acc-picks pa-list">${list.map((acc) => rowHtml(acc, L)).join("") || `<p class="acc-help">Add your banks first.</p>`}</div>
        <div class="acc-actions"><button class="nm-save" type="button" data-done>Done</button></div>`;
    };
    o.addEventListener("click", (e) => {
      if (e.target === o || e.target.closest(".al-x,[data-done]")) { close(); window.plnrRedraw?.(); return; }
      // "More apps": only that bank's row changes; the list stays where it is
      const more = e.target.closest("[data-more]");
      if (more) { showMore.add(more.dataset.more); const r = box.querySelector(`[data-row="${CSS.escape(more.dataset.more)}"]`), acc = A.load().find((x) => x.id === more.dataset.more); if (r && acc) r.outerHTML = rowHtml(acc, learntApps()); return; }
      const b = e.target.closest("[data-app]"); if (!b) return;
      const list = A.load(), acc = list.find((x) => x.id === b.dataset.acc); if (!acc) return;
      const v = viaList(acc), ap = b.dataset.app;   // tap to add, tap again to remove
      const next = v.includes(ap) ? v.filter((x) => x !== ap) : [...v, ap];
      if (next.length) acc.via = next; else delete acc.via;
      localStorage.setItem("plnr-accounts-v1", JSON.stringify(list));
      // update just this button and the "Shows …" line: no redraw, no jump, no flicker
      const r = b.closest(".pa-row"), on = next.includes(ap);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
      r.querySelectorAll(".pa-app.seen").forEach((x) => x.classList.toggle("seen", !next.length && x.dataset.app === learntApps().get(acc.id)));
      r.querySelector(".pa-now").textContent = nowText(next, learntApps().get(acc.id) || "");
    });
    draw();
  }
  window.plnrPayApps = { open: openPayApps, viaFor };

  /* Settings → "Payment apps" */
  function addRow() {
    if (document.getElementById("settingsPayApps")) return true;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsPayApps"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Payment apps</span><span class="si-arrow"><span class="si-sub">App for each bank</span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    row.addEventListener("click", openPayApps);
    return true;
  }
  if (!addRow()) { const mo = new MutationObserver(() => { if (addRow()) mo.disconnect(); }); mo.observe(document.body, { childList: true, subtree: true }); }

  const stack = (name, size) => {
    const parts = String(name).split(" / ");
    if (parts.length < 2) return window.plnrBanks?.logo?.(name, size) || "";
    return `<span class="logo-stack ${size || ""}">${parts.slice(0, 3).map((p) => window.plnrBanks?.logo?.(p, size) || "").join("")}</span>`;
  };
  window.plnrLogoStack = stack;
  window.plnrGroupIcon = (name) => {
    if (!platforms.has(name)) return "";
    const l = stack(name);
    return l ? `<span class="grp-logo">${l}</span>` : "";
  };
})();
