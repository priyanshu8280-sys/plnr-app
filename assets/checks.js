/* plnr. Checks: is every payment accounted for?
   1. Balance check: most bank messages end with "Avl Bal ₹…". Between two known balances of a bank, the
      payments plnr saw must add up to the change. If they don't, a payment was missed (or counted twice):
      "Kotak: ₹1,200 went out between 2:05 pm and 5:40 pm that plnr didn't see".
   2. Bank messages plnr couldn't read (found by the catch-up scan): kept for you to check.
   A line in the Today card says "Every payment matches your bank balances" or "3 things to check". */
(() => {
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const card = (o) => window.plnrNotify?.show(o);
  const STATE = "plnr-checks-v1";     // this phone: dismissed checks
  const UNREAD = "plnr-unread-v1";    // this phone only: bank messages plnr couldn't read (never synced)
  const WINDOW_DAYS = 31;              // look at the last month
  const json = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const state = () => ({ dismissed: [], ...json(STATE, {}) });
  const saveState = (s) => localStorage.setItem(STATE, JSON.stringify(s));
  const when = (t) => new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const time = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const lbl = (acc) => acc.bank + (acc.acct ? " ••" + String(acc.acct).slice(-4) : "");

  /* ── 1. Balance check ── */
  function gaps() {
    const A = window.plnrAccounts; if (!A) return [];
    const list = A.load();
    const al = json("plnr-alerts-v1", []);
    const since = Date.now() - WINDOW_DAYS * 86400000;
    const dis = new Set(state().dismissed);
    const out = [];
    for (const acc of list) {
      const mine = al.filter((x) => A.accountFor(x, list)?.id === acc.id).sort((x, y) => x.time - y.time);
      // known balances in time order: each message with "Avl Bal", and the balance you typed
      const points = mine.filter((x) => x.bal != null && x.bal !== "").map((x) => ({ at: x.time, amount: +x.bal, from: x }));
      if (acc.base && acc.base.amount != null && acc.base.at) points.push({ at: +acc.base.at, amount: +acc.base.amount, typed: true });
      points.sort((a, b) => a.at - b.at);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (b.at < since) continue;
        // payments after the earlier balance, up to and including the one that carries the later balance
        const between = mine.filter((y) => y.time > a.at && (b.from ? (y.time < b.at || y === b.from) : y.time <= b.at));
        const expected = a.amount + between.reduce((s, y) => s + (y.kind === "income" ? +y.amount : -y.amount), 0);
        const diff = Math.round((b.amount - expected) * 100) / 100;
        if (Math.abs(diff) < 1) continue;
        const key = `${acc.id}|${a.at}|${b.at}|${diff}`;
        if (dis.has(key)) continue;
        // a payment of exactly that size in the window, on the other side: probably counted twice
        const twin = between.find((y) => Math.abs(y.amount - Math.abs(diff)) < 0.01 && (diff > 0 ? y.kind !== "income" : y.kind === "income"));
        out.push({ key, acc, from: a.at, to: b.at, diff, twin, typed: !!b.typed || !!a.typed, n: between.length });
      }
    }
    return out.sort((x, y) => y.to - x.to);
  }

  /* ── 2. Bank messages plnr couldn't read ── */
  const unreadList = () => json(UNREAD, []).filter((u) => !state().dismissed.includes("u|" + u.id));
  function addUnread(items) {
    const have = json(UNREAD, []);
    const ids = new Set(have.map((u) => u.id));
    for (const u of items || []) {
      const id = `${u.from}|${u.time}`;
      if (ids.has(id)) continue;
      have.push({ id, from: u.from, time: u.time, text: u.text, bank: u.bank || "" });
      ids.add(id);
    }
    have.sort((a, b) => b.time - a.time);
    localStorage.setItem(UNREAD, JSON.stringify(have.slice(0, 100)));
    run();
  }
  const amountIn = (text) => { const m = /(?:₹|\brs\.?|\binr\.?)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i.exec(text || ""); return m ? parseFloat(m[1].replace(/,/g, "")) : 0; };

  /* ── Adding what a check found ── */
  function addFound({ kind, amount, bank, acct, at, note }) {
    const p = { kind, amount, party: note, bank, acct: acct ? String(acct).slice(-4) : "", time: at, app: "Bank SMS", ref: "" };
    window.plnrAlerts?.add([p], { sound: false, read: true });
    const d = new Date(at);
    const entry = window.plnrPayments?.toEntry ? window.plnrPayments.toEntry(p, { source: "check", time: `${pad(d.getHours())}:${pad(d.getMinutes())}` })
      : { kind, amount, date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, desc: `UPI~${bank || "Bank"}--- ${note}`, category: kind === "income" ? "One-time" : "Other", addCategory: true };
    window.plnrAddTx?.([entry]);
  }

  /* ── The line in the Today card ── */
  let lastCount = -1;
  function summary() {
    const g = gaps(), u = unreadList();
    return { g, u, n: g.length + u.length };
  }
  function renderBar() {
    const td = document.getElementById("todayCard");
    const A = window.plnrAccounts;
    if (!td || !A || !A.load().length) { document.getElementById("checksBar")?.remove(); return; }
    const { g, u, n } = summary();
    let bar = document.getElementById("checksBar");
    if (!bar) { bar = document.createElement("button"); bar.type = "button"; bar.id = "checksBar"; bar.addEventListener("click", openSheet); }
    if (bar.parentNode !== td) td.appendChild(bar);
    const banks = A.load().filter((a) => a.status !== "frozen").length;
    bar.className = "checks-bar " + (n ? "warn" : "ok");
    bar.innerHTML = n
      ? `<span class="ck-ico">!</span><span class="ck-txt"><b>${n} thing${n === 1 ? "" : "s"} to check</b><small>${[g.length ? `${g.length} balance gap${g.length === 1 ? "" : "s"}` : "", u.length ? `${u.length} message${u.length === 1 ? "" : "s"} plnr couldn't read` : ""].filter(Boolean).join(" · ")}</small></span><span class="ck-go">›</span>`
      : `<span class="ck-ico">✓</span><span class="ck-txt"><b>Every payment matches your bank balances</b><small>${banks} bank${banks === 1 ? "" : "s"} checked against their balance messages</small></span><span class="ck-go">›</span>`;
    if (lastCount >= 0 && n > lastCount) card({ title: "plnr may have missed a payment", body: "A bank balance doesn't match the payments plnr saw. Tap the check in Today to see it.", tone: "warn" });
    lastCount = n;
  }

  /* ── The checks sheet ── */
  function openSheet() {
    document.getElementById("ckOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "ckOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet ck-sheet" role="dialog" aria-modal="true" aria-labelledby="ckTitle"></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    const box = o.querySelector(".ck-sheet");
    let cur = { g: [], u: [] };
    const draw = () => {
      const { g, u } = summary(); cur = { g, u };
      const gapHtml = g.map((x, i) => {
        const out = x.diff < 0, amt = rupees(Math.abs(x.diff));
        const span = sameDay(x.from, x.to) ? `${when(x.from)} and ${time(x.to)}` : `${when(x.from)} and ${when(x.to)}`;
        const what = out ? `${amt} went out between ${span} that plnr didn't see.` : `${amt} came in between ${span} that plnr didn't see.`;
        const twin = x.twin ? `<div class="ck-hint">Or the ${rupees(x.twin.amount)} ${x.twin.kind === "income" ? "from" : "to"} ${esc(x.twin.party || "someone")} (${time(x.twin.time)}) was counted twice.</div>` : "";
        const typed = x.typed ? `<div class="ck-hint">One of the two balances is the one you typed; if it was off, ignore this.</div>` : "";
        return `<div class="ck-item ${out ? "out" : "in"}">${window.plnrBanks?.logo?.(x.acc.bank) || ""}<div class="ck-main"><b>${esc(lbl(x.acc))}</b><div>${esc(what)}</div>${twin}${typed}
          <div class="ck-acts"><button type="button" class="nm-save ck-add" data-gap="${i}">Add it</button><button type="button" class="acc-link" data-ignore="${i}">Ignore</button></div></div></div>`;
      }).join("");
      const unHtml = u.map((x, i) => {
        const a = amountIn(x.text);
        return `<div class="ck-item msg">${window.plnrBanks?.logo?.(x.bank || x.from) || ""}<div class="ck-main"><b>${esc(x.bank || x.from)}</b><small>${esc(when(x.time))}</small><div class="ck-sms">${esc(x.text)}</div>
          <div class="ck-acts">${a ? `<button type="button" class="nm-save ck-add" data-msg="${i}" data-kind="expense">Money out ${rupees(a)}</button><button type="button" class="nm-save ck-add in" data-msg="${i}" data-kind="income">Money in ${rupees(a)}</button>` : ""}<button type="button" class="acc-link" data-nomsg="${i}">Not a payment</button></div></div></div>`;
      }).join("");
      box.innerHTML = `<div class="al-head"><h2 id="ckTitle" class="nm-title">Payment checks</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        <div class="acc-picks ck-list">
          ${g.length ? `<div class="ck-sec">Balance gaps <small>the payments plnr saw don't add up to your bank's balance</small></div>${gapHtml}` : ""}
          ${u.length ? `<div class="ck-sec">Bank messages plnr couldn't read</div>${unHtml}` : ""}
          ${!g.length && !u.length ? `<div class="ck-ok"><span>✓</span><b>All clear</b><p>For every bank, the payments plnr saw add up exactly to the balances in your bank messages over the last month. Nothing was missed.</p></div>` : ""}
          <p class="acc-help ck-how">How this works: most bank messages end with the balance left. Between two balances, every payment must add up to the difference. plnr also re-reads the last few days of bank messages each time you open it, so a message missed while plnr was closed is still caught.</p>
        </div>
        <div class="acc-actions"><button class="nm-skip" type="button" data-close>Close</button></div>`;
    };
    o.addEventListener("click", (e) => {
      if (e.target === o || e.target.closest(".al-x,[data-close]")) return close();
      const s = state();
      const ga = e.target.closest("[data-gap]"), gi = e.target.closest("[data-ignore]");
      const ma = e.target.closest("[data-msg]"), mi = e.target.closest("[data-nomsg]");
      if (ga) { const x = cur.g[+ga.dataset.gap]; addFound({ kind: x.diff < 0 ? "expense" : "income", amount: Math.abs(x.diff), bank: x.acc.bank, acct: x.acc.acct, at: x.to - 1000, note: "Found by balance check" }); card({ title: `${rupees(Math.abs(x.diff))} added to ${lbl(x.acc)}`, body: "You can rename it or set its category like any payment.", tone: "good" }); }
      else if (gi) { s.dismissed.push(cur.g[+gi.dataset.ignore].key); saveState(s); }
      else if (ma) { const x = cur.u[+ma.dataset.msg]; addFound({ kind: ma.dataset.kind, amount: amountIn(x.text), bank: x.bank, acct: "", at: x.time, note: "From a bank message" }); s.dismissed.push("u|" + x.id); saveState(s); }
      else if (mi) { s.dismissed.push("u|" + cur.u[+mi.dataset.nomsg].id); saveState(s); }
      else return;
      draw(); renderBar();
    });
    draw();
  }

  /* ── Keep it up to date ── */
  let t = 0;
  function run() { clearTimeout(t); t = setTimeout(renderBar, 250); }
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { origSet.call(this, k, v); if (this === localStorage && (k === "plnr-alerts-v1" || k === "plnr-accounts-v1")) run(); };
  new MutationObserver(() => { const td = document.getElementById("todayCard"); if (td && !document.getElementById("checksBar")?.isConnected) run(); })
    .observe(document.body, { childList: true, subtree: true });
  setTimeout(run, 1500);

  window.plnrChecks = { run, gaps, addUnread, open: openSheet };
})();
