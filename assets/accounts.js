/* plnr. Accounts: how much is in each of your bank accounts, which are personal or business,
   safe or unsafe, and which are frozen. Plain bookkeeping: plnr. only records and labels, it moves nothing.
   - Balance = the balance you typed (or the latest "Avl Bal" from a bank SMS, if newer)
     + money in − money out seen by Auto-track since then. Self transfers move money between accounts.
   - "What was this for?": payments plnr. couldn't put in a category are queued and asked about. */
(() => {
  const KEY = "plnr-accounts-v1";          // synced: [{id, bank, acct, use, risk, status, frozenAt, note, base:{amount, at}}]
  const ASK = "plnr-ask-v1";               // this device: payments waiting for "what was this for?"
  const MY_BANKS = ["Kotak Bank", "HDFC Bank", "IDFC FIRST Bank", "Canara Bank", "PNB", "Axis Bank", "Ujjivan Bank", "YES Bank", "Utkarsh Bank"];
  const OTHER_BANKS = ["SBI", "ICICI Bank", "Bank of Baroda", "Union Bank", "IndusInd Bank", "AU Bank", "Federal Bank", "Bank of India", "Paytm Payments Bank", "Airtel Payments Bank"];
  const rupees = (n) => (n < 0 ? "−" : "") + "₹" + Math.abs(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const card = (o) => window.plnrNotify?.show(o);
  const uid = () => "acc-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ── Data ── */
  const load = () => { try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  const save = (a) => { localStorage.setItem(KEY, JSON.stringify(a)); setTimeout(() => window.plnrAccounts?.relabelAlerts?.(), 0); redraw(); };
  const alerts = () => { try { const a = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };

  /** "IDFC FIRST Bank" → "idfc", "Punjab National Bank" → "pnb", "YES Bank" → "yes". */
  function bankKey(name) {
    const n = String(name || "").toLowerCase().replace(/punjab national/, "pnb").replace(/state bank( of india)?/, "sbi");
    return n.replace(/\b(bank|first|ltd|limited|small finance|payments?)\b/g, "").replace(/[^a-z]/g, "") || "";
  }
  const last = (s) => String(s || "").replace(/\D/g, "").slice(-4);
  const label = (a) => `${a.bank}${a.acct ? " ••" + last(a.acct) : ""}`;

  /** The account a payment belongs to (same bank; same last digits when both are known). */
  /** "sidhharth8512-4@oksbi" and the hidden form "••••12-4@oksbi" are the same UPI ID. */
  function sameVpa(a, b) {
    const [x, h] = String(a).toLowerCase().split("@"), [y, g] = String(b).toLowerCase().split("@");
    return !!h && h === g && Math.min(x.length, y.length) >= 3 && (x.endsWith(y) || y.endsWith(x));
  }
  // The end of a UPI ID says who made it: a bank's own app, or a payment app you use with one of your banks
  const BANK_HANDLE = { cnrb: "Canara Bank", pnb: "PNB", kotak: "Kotak Bank", hdfcbank: "HDFC Bank", axisbank: "Axis Bank", idfcbank: "IDFC FIRST Bank", idfcfirst: "IDFC FIRST Bank", sbi: "SBI", icici: "ICICI Bank", yesbank: "YES Bank", yes: "YES Bank" };
  const APP_HANDLE = [[/^ok(sbi|icici|axis|hdfcbank)$/, "Google Pay"], [/^(ybl|ibl|axl)$/, "PhonePe"], [/^(paytm|pt(yes|axis|hdfc|sbi))$/, "Paytm"], [/^naviaxis$/, "Navi"], [/^wa(axis|hdfcbank|icici|sbi)$/, "WhatsApp Pay"], [/^(apl|yapl|rapl)$/, "Amazon Pay"]];
  function byHandle(vpa, list) {
    const h = String(vpa).toLowerCase().split("@")[1] || "", one = (l) => (l.length === 1 ? l[0] : null);
    if (BANK_HANDLE[h]) return one(list.filter((a) => bankKey(a.bank) === bankKey(BANK_HANDLE[h])));
    const app = (APP_HANDLE.find(([re]) => re.test(h)) || [])[1];
    if (!app) return null;
    const via = list.filter((a) => [].concat(a.via || []).includes(app));   // what you chose in "Payment apps"
    return via.length ? one(via) : one(list.filter((a) => (a.apps || []).includes(app)));
  }
  /** weak: seen while paying; it never replaces a bank already known for that UPI ID. */
  function learnVpa(vpa, id, weak) {
    const list = load(), t = list.find((a) => a.id === id);
    if (!t || !vpa || (t.vpas || []).includes(vpa)) return;
    if (weak && list.some((a) => (a.vpas || []).some((v) => sameVpa(v, vpa)))) return;
    for (const a of list) if (a !== t && a.vpas) a.vpas = a.vpas.filter((v) => !sameVpa(v, vpa));
    t.vpas = [...(t.vpas || []), vpa].slice(-12);
    save(list);
  }
  function accountFor(p, list = load()) {
    const k = bankKey(p.bank);
    // The last digits of the account win over the bank name in the message: banks and UPI apps sometimes
    // name the wrong bank (a Canara ••7219 payment labelled "SBI ••7219").
    const dd = last(p.acct);
    if (dd.length >= 3) {
      const byDigits = list.filter((a) => a.acct && last(a.acct).length >= 3 && (last(a.acct).endsWith(dd) || dd.endsWith(last(a.acct))));
      if (byDigits.length === 1) return byDigits[0];
      if (byDigits.length > 1) { const sb = byDigits.find((a) => bankKey(a.bank) === k); if (sb) return sb; }
    }
    // Paid to your UPI ID and no bank shown: the bank that ID pays into (learnt from an earlier payment)
    if (!k && !dd && p.myVpa) { const hit = list.find((a) => (a.vpas || []).some((v) => sameVpa(v, p.myVpa))) || byHandle(p.myVpa, list); if (hit) return hit; }
    // No bank in the message (a Google Pay notification): the bank this app was last seen paying from
    if (!k && !dd && p.app && p.app !== "Bank SMS") {
      const byApp = list.filter((a) => (a.apps || []).includes(p.app));
      if (byApp.length === 1) return byApp[0];
    }
    if (!k) return null;
    const same = list.filter((a) => bankKey(a.bank) === k);
    if (!same.length) return null;
    const d = last(p.acct);
    if (d) {
      const hit = same.find((a) => a.acct && (last(a.acct).endsWith(d) || d.endsWith(last(a.acct))));
      if (hit) return hit;
      const open = same.filter((a) => !a.acct);
      return open.length === 1 ? open[0] : (same.length === 1 && !same[0].acct ? same[0] : null);
    }
    return same.length === 1 ? same[0] : null;
  }

  /** Balance now: {amount, known, since, fromSms}. */
  /* Which payments belong to which account, worked out once and reused (it was redone for every account,
     on every redraw: slow with hundreds of payments). Keyed by the stored text, or by the arrays passed in. */
  const groupCache = new WeakMap();
  let storedGroup = { ar: null, lr: null, by: null };
  function groupBy(al, list) {
    const by = new Map(list.map((a) => [a.id, []]));
    for (const x of al) { const acc = accountFor(x, list); if (acc) by.get(acc.id)?.push(x); }
    for (const v of by.values()) v.sort((x, y) => x.time - y.time);
    return by;
  }
  function mineOf(a, al, list) {
    if (!al && !list) {
      const ar = localStorage.getItem("plnr-alerts-v1") || "[]", lr = localStorage.getItem(KEY) || "[]";
      if (storedGroup.ar !== ar || storedGroup.lr !== lr) storedGroup = { ar, lr, by: groupBy(alerts(), load()) };
      const hit = storedGroup.by.get(a.id);
      if (hit) return hit;
    }
    al = al || alerts(); list = list || load();
    let byList = groupCache.get(al);
    if (!byList || byList.list !== list) { byList = { list, by: groupBy(al, list) }; groupCache.set(al, byList); }
    return byList.by.get(a.id) || al.filter((x) => accountFor(x, list)?.id === a.id).sort((x, y) => x.time - y.time);
  }

  function balanceOf(a, al, list) {
    const mine = mineOf(a, al, list);
    let start = a.base && a.base.amount != null ? { amount: +a.base.amount, at: +a.base.at || 0 } : null, fromSms = false;
    for (const x of mine) if (x.bal != null && x.bal !== "" && (!start || x.time >= start.at)) { start = { amount: +x.bal, at: x.time }; fromSms = true; }
    if (!start) return { amount: 0, known: false };
    let amt = start.amount;
    for (const x of mine) if (x.time > start.at) amt += x.kind === "income" ? +x.amount : -x.amount;
    return { amount: Math.round(amt * 100) / 100, known: true, since: start.at, fromSms };
  }

  function monthFlow(a, al, list) {
    const now = new Date();
    let inn = 0, out = 0;
    for (const x of mineOf(a, al, list)) {
      const d = new Date(x.time);
      if (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) continue;
      if (x.kind === "income") inn += +x.amount; else out += +x.amount;
    }
    return { inn, out };
  }

  function totals(list = load(), al = alerts()) {
    const t = { usable: 0, personal: 0, business: 0, safe: 0, risk: 0, frozen: 0, unknown: 0 };
    for (const a of list) {
      const b = balanceOf(a, al, list);
      if (!b.known) { t.unknown++; continue; }
      if (a.status === "frozen") { t.frozen += b.amount; continue; }
      t.usable += b.amount;
      t[a.use === "business" ? "business" : "personal"] += b.amount;
      t[a.risk === "risk" ? "risk" : "safe"] += b.amount;
    }
    return t;
  }

  /** Banks seen in Auto-track that have no account yet. */
  function detected(list = load()) {
    const out = [];
    for (const x of alerts()) {
      if (!x.bank || accountFor(x, list)) continue;
      const key = bankKey(x.bank) + "|" + last(x.acct);
      if (out.some((o) => o.key === key)) continue;
      if (!last(x.acct) && out.some((o) => o.key.startsWith(bankKey(x.bank) + "|"))) continue;
      out.push({ key, bank: x.bank, acct: last(x.acct) });
    }
    return out;
  }

  /** Alerts saved with the wrong bank name get your account's bank (matched by account digits). */
  function relabelAlerts() {
    const list = load();
    if (!list.some((a) => a.acct)) return;
    let al; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch { return; }
    let n = 0;
    for (const x of al) { const a = last(x.acct).length >= 3 ? accountFor(x, list) : null; if (a && x.bank !== a.bank) { x.bank = a.bank; n++; } }
    if (n) localStorage.setItem("plnr-alerts-v1", JSON.stringify(al));
  }

  /** Remember which bank a UPI app uses (learnt when the bank's SMS matches the app's notification). */
  function learnApp(app, id) {
    if (!app || app === "Bank SMS" || !id) return;
    const list = load();
    const t = list.find((a) => a.id === id);
    if (!t || (t.apps || []).includes(app)) return;
    for (const a of list) if (a.apps) a.apps = a.apps.filter((x) => x !== app);
    t.apps = [...(t.apps || []), app];
    save(list);
  }

  /** Remove a bank (its payments and budget entries stay). */
  function removeAccount(id, { ask = true } = {}) {
    const a = load().find((x) => x.id === id);
    if (!a) return false;
    if (ask && !confirm(`Remove ${label(a)} from plnr.? Its payments and your budget entries stay; only this bank goes.`)) return false;
    save(load().filter((x) => x.id !== id));
    card({ title: "Bank removed", body: `${label(a)} is no longer in your banks.`, tone: "info" });
    return true;
  }

  /* ── Summary card on the Budget page ── */
  function redraw() {
    const anchor = document.getElementById("incomeCard");
    if (!anchor) return;
    let el = document.getElementById("accCard");
    if (!el) {
      el = document.createElement("button");
      el.type = "button"; el.id = "accCard"; el.className = "card acc-card";
      el.addEventListener("click", () => open());
      anchor.parentNode.insertBefore(el, anchor);
    }
    const list = load();
    if (!list.length) {
      el.innerHTML = `<div class="acc-top"><span class="acc-h">Bank accounts</span><span class="acc-go">Set up ›</span></div>
        <div class="acc-sub">See how much is in each account, personal or business, safe or unsafe.</div>`;
      return;
    }
    const t = totals(list);
    const bits = [`Personal ${rupees(t.personal)}`, `Business ${rupees(t.business)}`];
    const warn = [t.risk ? `Unsafe ${rupees(t.risk)}` : "", t.frozen ? `Frozen ${rupees(t.frozen)}` : ""].filter(Boolean);
    el.innerHTML = `<div class="acc-top"><span class="acc-h">Bank accounts · ${list.length}</span><span class="acc-go">›</span></div>
      <div class="acc-total">${rupees(t.usable)}</div>
      <div class="acc-sub">${bits.join(" · ")}${t.unknown ? ` · ${t.unknown} without a balance` : ""}</div>
      ${warn.length ? `<div class="acc-warn">${warn.join(" · ")}</div>` : ""}`;
  }

  /* ── Accounts sheet ── */
  let view = "list", openId = "", filter = "all", draft = null, onDone = null;
  function open(v = "list", id = "", opts = {}) {
    view = v; openId = id;
    if (opts.onDone) onDone = opts.onDone;
    let o = document.getElementById("accOverlay");
    if (!o) {
      o = document.createElement("div");
      o.id = "accOverlay"; o.className = "nm-overlay";
      o.innerHTML = `<div class="nm-card al-card acc-sheet" role="dialog" aria-modal="true" aria-labelledby="accTitle"></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      o.addEventListener("click", (e) => { if (e.target === o) close(); });
    }
    if (!load().length && v === "list") view = "pick";
    render();
  }
  function close() {
    const o = document.getElementById("accOverlay");
    if (!o) return;
    draft = null;
    const f = onDone; onDone = null; if (f) setTimeout(f, 340);
    o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320);
  }
  const seg = (name, val, opts) => `<div class="acc-seg" data-name="${name}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" class="${val === v ? "on" : ""}">${t}</button>`).join("")}</div>`;

  function render() {
    const box = document.querySelector("#accOverlay .acc-sheet");
    if (!box) return;
    if (view === "pick") return renderPick(box);
    if (view === "setup") return renderSetup(box);
    if (view === "detail") return renderDetail(box);
    if (view === "add") return renderAdd(box);
    const list = load(), al = alerts(), t = totals(list, al);
    const sum = [["Total", t.usable, ""], ["Personal", t.personal, ""], ["Business", t.business, ""], ["Safe", t.safe, "safe"], ["Unsafe", t.risk, "risk"], ["Frozen", t.frozen, "frozen"]]
      .filter(([n, v], i) => i < 3 || v).map(([n, v, c]) => `<div class="al-sum-box ${c}"><span>${n}</span><b>${rupees(v)}</b></div>`).join("");
    const shown = list.filter((a) => filter === "all" || (filter === "frozen" ? a.status === "frozen" : a.use === filter));
    const rows = shown.map((a) => {
      const b = balanceOf(a, al, list), f = monthFlow(a, al, list);
      const tags = [a.use === "business" ? "Business" : "Personal", a.risk === "risk" ? "Unsafe" : "Safe", a.status === "frozen" ? "Frozen" : ""].filter(Boolean).join(" · ");
      return `<li class="acc-row ${a.status === "frozen" ? "frozen" : ""} ${a.risk === "risk" ? "risk" : ""}" data-id="${esc(a.id)}" tabindex="0" role="button">
        ${window.plnrBanks?.logo?.(a.bank) || `<span class="acc-ico" aria-hidden="true">${esc(a.bank.slice(0, 1))}</span>`}
        <div class="al-main"><div class="al-title">${esc(label(a))}</div><div class="al-meta">${esc(tags)}${f.inn || f.out ? ` · in ${rupees(f.inn)} · out ${rupees(f.out)}` : ""}</div></div>
        <div class="acc-bal">${b.known ? rupees(b.amount) : `<span class="acc-set">Set balance</span>`}</div></li>`;
    }).join("") || `<li class="al-empty">No accounts here.</li>`;

    box.innerHTML = `<div class="al-head"><h2 id="accTitle" class="nm-title">Bank accounts</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <div class="al-sum acc-sum">${sum}</div>
      <div class="al-chips">${[["all", "All"], ["personal", "Personal"], ["business", "Business"], ["frozen", "Frozen"]].map(([f, n]) => `<button type="button" class="al-chip ${filter === f ? "on" : ""}" data-f="${f}">${n}</button>`).join("")}</div>
      <ul class="al-list">${rows}</ul>
      <div class="acc-foot"><button type="button" class="acc-link" id="accPick">Choose banks</button><button type="button" class="acc-link" id="accAdd">+ Add account</button><button type="button" class="acc-link" id="accSetup">Edit all</button></div>`;
    box.querySelector(".al-x").onclick = close;
    box.querySelectorAll(".al-chip").forEach((c) => c.onclick = () => { filter = c.dataset.f; render(); });
    box.querySelectorAll(".acc-row").forEach((r) => { r.onclick = () => open("detail", r.dataset.id); r.onkeydown = (e) => { if (e.key === "Enter") open("detail", r.dataset.id); }; });
    box.querySelector("#accAdd").onclick = () => open("add");
    box.querySelector("#accSetup").onclick = () => open("setup");
    box.querySelector("#accPick").onclick = () => open("pick");
  }

  /* Step 1: which banks do you have? Nothing is ticked for you; banks seen in your payments are only hinted. */
  function renderPick(box) {
    const have = load();
    const seen = detected([]);
    const names = [];
    const addName = (b) => { if (b && !names.some((n) => bankKey(n) === bankKey(b))) names.push(b); };
    have.forEach((a) => addName(a.bank)); MY_BANKS.forEach(addName); seen.forEach((d) => addName(d.bank)); OTHER_BANKS.forEach(addName);
    const chosen = new Set(have.map((a) => bankKey(a.bank)));
    const chips = names.map((b) => `<button type="button" class="al-chip acc-pickchip ${chosen.has(bankKey(b)) ? "on" : ""}" data-b="${esc(b)}">${esc(b)}${seen.some((d) => bankKey(d.bank) === bankKey(b)) ? ' <small>· in payments</small>' : ""}</button>`).join("");
    box.innerHTML = `<div class="al-head"><h2 id="accTitle" class="nm-title">Which banks do you have?</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">Tap a bank to add it; tap it again to remove it. "In payments" means plnr. has seen it in a payment alert; pick it only if it's yours.</p>
      <div class="ask-cats acc-picks">${chips}</div>
      <label class="acc-in">Another bank <input id="accOther" maxlength="40" placeholder="type its name"></label>
      <div class="acc-actions"><button class="nm-save" type="button" id="accNext">Next</button>
      <button class="nm-skip" type="button" id="accSkip">${have.length ? "Back" : "Skip for now"}</button></div>`;
    box.querySelector(".al-x").onclick = close;
    box.querySelectorAll(".acc-pickchip").forEach((c) => c.onclick = () => c.classList.toggle("on"));
    box.querySelector("#accSkip").onclick = () => (have.length ? open("list") : close());
    box.querySelector("#accNext").onclick = () => {
      const picked = [...box.querySelectorAll(".acc-pickchip.on")].map((c) => c.dataset.b);
      const other = box.querySelector("#accOther").value.trim();
      if (other) picked.push(other);
      if (!picked.length) { close(); return; }
      const out = [];
      for (const b of picked) {
        const mine = have.filter((a) => bankKey(a.bank) === bankKey(b));
        if (mine.length) out.push(...mine);
        else { const d = seen.find((x) => bankKey(x.bank) === bankKey(b)); out.push(newAccount(b, d?.acct || "")); }
      }
      draft = out;
      view = "setup"; render();
    };
  }
  const newAccount = (bank, acct = "") => ({ id: uid(), bank, acct: last(acct), use: "personal", risk: "safe", status: "active", note: "", createdAt: Date.now() });

  /* First time (and "Edit all"): every account on one screen, with labels and balance. */
  function renderSetup(box) {
    const list = draft || load();
    if (!list.length) { view = "pick"; return render(); }
    const al = alerts();
    const rows = list.map((a, i) => {
      const b = balanceOf(a, al, list);
      return `<li class="acc-edit" data-i="${i}">
        <div class="acc-edit-top"><b>${esc(label(a))}</b><button type="button" class="acc-rmrow" data-rmrow aria-label="Remove ${esc(label(a))}">✕ Remove</button></div>
        ${seg("use", a.use, [["personal", "Personal"], ["business", "Business"]])}
        ${seg("risk", a.risk, [["safe", "Safe"], ["risk", "Unsafe"]])}
        <label class="acc-in">Balance now ₹<input type="number" inputmode="decimal" step="0.01" placeholder="${b.known ? b.amount : "not set"}" data-k="bal"></label></li>`;
    }).join("");
    box.innerHTML = `<div class="al-head"><h2 id="accTitle" class="nm-title">Your bank accounts</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <p class="acc-help">Mark each account as personal or business, and safe or unsafe. Type what's in it now; plnr. keeps it up to date from your payments. Leave a balance empty to keep the current one.</p>
      <ul class="al-list acc-edits">${rows}</ul>
      <div class="acc-actions"><button class="nm-save" type="button" id="accSave">Save</button><button class="nm-skip" type="button" id="accAddMore">+ Add another bank</button></div>`;
    box.querySelector(".al-x").onclick = close;
    box.querySelectorAll(".acc-seg button").forEach((b) => b.onclick = () => { b.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); });
    box.querySelectorAll("[data-rmrow]").forEach((b) => b.onclick = () => { const li = b.closest(".acc-edit"); li.style.opacity = "0"; setTimeout(() => li.remove(), 180); });   // removed when you Save
    box.querySelector("#accAddMore").onclick = () => open("pick");
    box.querySelector("#accSave").onclick = () => {
      const now = Date.now(), out = [];
      box.querySelectorAll(".acc-edit").forEach((li) => {
        const a = { ...list[+li.dataset.i] }; delete a._new;
        a.use = li.querySelector('[data-name="use"] .on')?.dataset.v || "personal";
        a.risk = li.querySelector('[data-name="risk"] .on')?.dataset.v || "safe";
        const v = li.querySelector('[data-k="bal"]').value.trim();
        if (v !== "" && isFinite(+v)) a.base = { amount: Math.round(+v * 100) / 100, at: now };
        a.updatedAt = now;
        out.push(a);
      });
      draft = null;
      save(out);
      card({ title: "Accounts saved", body: `${out.length} account${out.length === 1 ? "" : "s"}. Balances update by themselves from your payments.`, tone: "good" });
      if (onDone) close(); else open("list");
    };
  }

  function renderAdd(box) {
    const opts = [...MY_BANKS, ...OTHER_BANKS].map((b) => `<option>${esc(b)}</option>`).join("");
    box.innerHTML = `<div class="al-head"><h2 id="accTitle" class="nm-title">Add account</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <label class="acc-in">Bank <select id="accBank">${opts}<option value="__other">Other…</option></select></label>
      <label class="acc-in" id="accOtherRow" hidden>Bank name <input id="accOther" maxlength="40"></label>
      <label class="acc-in">Last 4 digits (optional) <input id="accAcct" inputmode="numeric" maxlength="6"></label>
      ${seg("use", "personal", [["personal", "Personal"], ["business", "Business"]])}
      ${seg("risk", "safe", [["safe", "Safe"], ["risk", "Unsafe"]])}
      <label class="acc-in">Balance now ₹<input id="accBal" type="number" inputmode="decimal" step="0.01" placeholder="optional"></label>
      <button class="nm-save" type="button" id="accSave">Add</button>
      <button class="nm-skip" type="button" id="accBack">Back</button>`;
    box.querySelector(".al-x").onclick = close;
    box.querySelector("#accBack").onclick = () => open("list");
    box.querySelector("#accBank").onchange = (e) => { box.querySelector("#accOtherRow").hidden = e.target.value !== "__other"; };
    box.querySelectorAll(".acc-seg button").forEach((b) => b.onclick = () => { b.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); });
    box.querySelector("#accSave").onclick = () => {
      let bank = box.querySelector("#accBank").value;
      if (bank === "__other") bank = box.querySelector("#accOther").value.trim();
      if (!bank) return;
      const a = newAccount(bank, box.querySelector("#accAcct").value);
      a.use = box.querySelector('[data-name="use"] .on').dataset.v;
      a.risk = box.querySelector('[data-name="risk"] .on').dataset.v;
      const v = box.querySelector("#accBal").value.trim();
      if (v !== "" && isFinite(+v)) a.base = { amount: Math.round(+v * 100) / 100, at: Date.now() };
      save([...load(), a]);
      open("list");
    };
  }

  function renderDetail(box) {
    const list = load(), a = list.find((x) => x.id === openId);
    if (!a) return open("list");
    const al = alerts(), b = balanceOf(a, al, list), f = monthFlow(a, al, list);
    const recent = al.filter((x) => accountFor(x, list)?.id === a.id).sort((x, y) => y.time - x.time).slice(0, 30).map((x) => {
      const inc = x.kind === "income", d = new Date(x.time);
      const when = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " · " + d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      return `<li class="al-item ${x.self ? "self" : inc ? "in" : "out"}"><span class="al-ico" aria-hidden="true">${x.self ? "⇄" : inc ? "↓" : "↑"}</span>
        <div class="al-main"><div class="al-title">${x.self ? "Self transfer" : inc ? "Received" : "Paid"}${x.party ? (inc ? " from " : " to ") + esc(x.party) : ""}</div><div class="al-meta">${esc(when)}${x.bal != null && x.bal !== "" ? " · bank says " + rupees(x.bal) : ""}</div></div>
        <div class="al-amt">${x.self ? "" : inc ? "+" : "−"}${rupees(x.amount)}</div></li>`;
    }).join("") || `<li class="al-empty">No payments seen for this account yet.</li>`;
    const since = b.known ? (b.fromSms ? "from your bank's SMS" : "you set it") + " " + new Date(b.since).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
    box.innerHTML = `<div class="al-head"><h2 id="accTitle" class="nm-title">${esc(label(a))}</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <div class="acc-big ${a.status === "frozen" ? "frozen" : ""}">${b.known ? rupees(b.amount) : "Balance not set"}</div>
      <div class="acc-help">${since ? "Starting point: " + esc(since) + " · " : ""}This month in ${rupees(f.inn)} · out ${rupees(f.out)}</div>
      ${seg("use", a.use, [["personal", "Personal"], ["business", "Business"]])}
      ${seg("risk", a.risk, [["safe", "Safe"], ["risk", "Unsafe"]])}
      ${seg("status", a.status || "active", [["active", "Active"], ["frozen", "Frozen"]])}
      ${a.status === "frozen" && a.frozenAt ? `<div class="acc-help">Frozen since ${new Date(a.frozenAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div>` : ""}
      <label class="acc-in">Balance now ₹<input id="accBal" type="number" inputmode="decimal" step="0.01" placeholder="${b.known ? b.amount : "not set"}"></label>
      <label class="acc-in">Last 4 digits <input id="accAcct" inputmode="numeric" maxlength="6" value="${esc(a.acct || "")}"></label>
      <label class="acc-in">Note <input id="accNote" maxlength="120" value="${esc(a.note || "")}" placeholder="e.g. used for ID sales"></label>
      <button class="nm-save" type="button" id="accSave">Save</button>
      <h3 class="pay-log-h">Payments</h3>
      <ul class="al-list acc-recent">${recent}</ul>
      <div class="acc-foot"><button type="button" class="acc-link" id="accBack">‹ All accounts</button><button type="button" class="acc-link danger" id="accDel">Remove account</button></div>`;
    box.querySelector(".al-x").onclick = close;
    box.querySelector("#accBack").onclick = () => open("list");
    box.querySelectorAll(".acc-seg button").forEach((x) => x.onclick = () => { x.parentNode.querySelectorAll("button").forEach((y) => y.classList.toggle("on", y === x)); });
    box.querySelector("#accSave").onclick = () => {
      const all = load(), i = all.findIndex((x) => x.id === a.id);
      if (i < 0) return;
      const n = { ...all[i] };
      n.use = box.querySelector('[data-name="use"] .on').dataset.v;
      n.risk = box.querySelector('[data-name="risk"] .on').dataset.v;
      const st = box.querySelector('[data-name="status"] .on').dataset.v;
      if (st === "frozen" && n.status !== "frozen") n.frozenAt = Date.now();
      if (st !== "frozen") delete n.frozenAt;
      n.status = st;
      n.acct = last(box.querySelector("#accAcct").value);
      n.note = box.querySelector("#accNote").value.trim();
      const v = box.querySelector("#accBal").value.trim();
      if (v !== "" && isFinite(+v)) n.base = { amount: Math.round(+v * 100) / 100, at: Date.now() };
      n.updatedAt = Date.now();
      all[i] = n; save(all);
      card({ title: "Saved", body: label(n) + (n.status === "frozen" ? " · frozen (left out of your usable total)" : ""), tone: "good" });
      render();
    };
    box.querySelector("#accDel").onclick = () => {
      if (!confirm(`Remove ${label(a)} from plnr.? Your payments and budget stay; only this account card goes.`)) return;
      save(load().filter((x) => x.id !== a.id)); relabelAlerts(); open("list");
    };
  }

  /* ── After a payment: which account, and what's left in it ── */
  function afterPayment(p) {
    const list = load(), a = accountFor(p, list);
    if (!a) return "";
    const b = balanceOf(a, alerts(), list);
    if (!b.known) return "";
    return `${label(a)}: ${rupees(b.amount)} left${a.status === "frozen" ? " · frozen account" : ""}`;
  }

  /* ── "What was this for?" ── */
  const askList = () => { try { const a = JSON.parse(localStorage.getItem(ASK) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  const askSave = (a) => localStorage.setItem(ASK, JSON.stringify(a.slice(-50)));
  const GENERIC = new Set(["", "Other", "One-time", "Other income"]);

  /** Queue payments that went in as Other / One-time, and ask. */
  function queueAsk(entries) {
    const q = askList(), fresh = (entries || []).filter((e) => GENERIC.has(e.category || "")).map((e) => ({ kind: e.kind, amount: e.amount, date: e.date, desc: e.desc, at: Date.now() }));
    if (!fresh.length) return;
    askSave(q.concat(fresh));
    const e = fresh[0], who = (/---\s*(.+)$/.exec(e.desc || "") || [])[1] || "";
    setTimeout(() => card({ title: `What was ${rupees(e.amount)}${who ? (e.kind === "income" ? " from " : " to ") + who : ""} for?`, body: fresh.length > 1 ? `Tap to sort ${fresh.length} payments.` : "Tap to pick a category; plnr. remembers it next time.", tone: "info", onTap: () => openAsk() }), 4500);
  }

  function findEntry(q) {
    return (window.plnrTxList?.() || []).find((t) => t.kind === q.kind && Math.abs(t.amount - q.amount) < 0.005 && t.date === q.date && t.desc === q.desc && GENERIC.has(t.category || ""));
  }

  function openAsk() {
    let q = askList().filter(findEntry);   // already sorted elsewhere (or deleted) → drop
    askSave(q);
    if (!q.length) { card({ title: "All sorted", body: "No payments are waiting for a category.", tone: "good" }); return; }
    document.getElementById("askOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "askOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet" role="dialog" aria-modal="true" aria-label="What was this for?"></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => { if (e.target === o) close(); });
    const show = () => {
      q = askList().filter(findEntry);
      if (!q.length) { close(); card({ title: "All sorted ✓", body: "plnr. will remember these next time.", tone: "good" }); return; }
      const e = q[0], who = (/---\s*(.+)$/.exec(e.desc || "") || [])[1] || "someone";
      const cats = (window.plnrCategories?.(e.kind) || []).filter((c) => !GENERIC.has(c) && c !== "Self transfer");
      const box = o.querySelector(".acc-sheet");
      box.innerHTML = `<div class="al-head"><h2 class="nm-title">What was this for?</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <div class="acc-big">${rupees(e.amount)}</div>
        <div class="acc-help">${e.kind === "income" ? "Received from" : "Paid to"} <b>${esc(who)}</b> · ${esc(new Date(e.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))}${q.length > 1 ? ` · ${q.length} waiting` : ""}</div>
        <div class="ask-cats">${cats.map((c) => `<button type="button" class="al-chip" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>
        <label class="acc-in">Or a new category <input id="askNew" maxlength="30" placeholder="e.g. ID sale"></label>
        <label class="acc-in">Note (optional) <input id="askNote" maxlength="80" placeholder="e.g. for dinner"></label>
        <button class="nm-save" type="button" id="askSave" disabled>Save</button>
        <button class="nm-skip" type="button" id="askSkip">Skip</button>`;
      let pick = "";
      box.querySelector(".al-x").onclick = close;
      box.querySelectorAll(".ask-cats .al-chip").forEach((c) => c.onclick = () => { pick = c.dataset.c; box.querySelector("#askNew").value = ""; box.querySelectorAll(".ask-cats .al-chip").forEach((x) => x.classList.toggle("on", x === c)); box.querySelector("#askSave").disabled = false; });
      box.querySelector("#askNew").oninput = (ev) => { if (ev.target.value.trim()) { pick = ""; box.querySelectorAll(".ask-cats .al-chip").forEach((x) => x.classList.remove("on")); } box.querySelector("#askSave").disabled = !(pick || ev.target.value.trim()); };
      box.querySelector("#askSkip").onclick = () => { askSave(askList().filter((x) => x !== q[0] && !(x.desc === e.desc && x.amount === e.amount && x.date === e.date))); show(); };
      box.querySelector("#askSave").onclick = () => {
        const cat = pick || box.querySelector("#askNew").value.trim();
        const note = box.querySelector("#askNote").value.trim();
        if (!cat) return;
        window.plnrEnsureCategory?.(e.kind, cat);
        let done = false;
        window.plnrEachTx?.((t, kind) => {
          if (done || kind !== e.kind || Math.abs(t.amount - e.amount) > 0.005 || t.date !== e.date || t.desc !== e.desc || !GENERIC.has(t.category || "")) return false;
          t.category = cat; if (note) t.note = note; done = true; return true;
        });
        askSave(askList().filter((x) => !(x.desc === e.desc && x.amount === e.amount && x.date === e.date)));
        show();
      };
    };
    show();
  }

  window.plnrAccounts = { load, open, close, removeAccount, relabelAlerts, learnApp, learnVpa, balanceOf, accountFor, totals, afterPayment, bankKey, redraw };
  window.plnrAsk = { queue: queueAsk, open: openAsk, list: askList };

  function init() {
    setTimeout(relabelAlerts, 1500);
    let tries = 0;
    const t = setInterval(() => { redraw(); if (document.getElementById("accCard") || ++tries > 40) clearInterval(t); }, 250);
    if (/view=ask/.test(location.hash)) setTimeout(() => (askList().length ? openAsk() : window.plnrOpenAlerts?.()), 1800);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  // Keep the card current: new payments, synced data from another device.
  window.addEventListener("storage", (e) => { if (e.key === KEY || e.key === "plnr-alerts-v1") redraw(); });
  const origSet = Storage.prototype.setItem;
  let pending = 0;
  Storage.prototype.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === localStorage && (k === "plnr-alerts-v1") && !pending) pending = setTimeout(() => { pending = 0; redraw(); if (document.getElementById("accOverlay") && view === "list") render(); }, 50);
  };
})();
