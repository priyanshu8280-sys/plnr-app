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
    const copies = new Set(dupes().map((d) => d.b.id));   // a message sent twice: count it once until you say both are real
    const out = [];
    for (const acc of list) {
      const raw = [];
      const mine = al.filter((x) => A.accountFor(x, list)?.id === acc.id && !copies.has(x.id)).sort((x, y) => x.time - y.time);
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
        raw.push({ key, acc, from: a.at, to: b.at, diff, twin, typed: !!b.typed || !!a.typed, n: between.length, startBal: a.amount, endBal: b.amount, expected, between });
      }
      // Messages sent within minutes of each other can carry their balances out of order: a gap and a
      // tiny gap right after it are one gap; two gaps that cancel out (within 2 days) are no gap at all.
      const merged = [];
      for (const g of raw.sort((x, y) => x.from - y.from)) {
        const last = merged[merged.length - 1];
        if (last && last.to === g.from && (g.to - g.from <= 10 * 60000 || last.to - last.from <= 10 * 60000)) {
          last.to = g.to; last.endBal = g.endBal; last.diff = Math.round((last.diff + g.diff) * 100) / 100;
          last.between = [...last.between, ...g.between]; last.n = last.between.length; last.typed = last.typed || g.typed;
          last.expected = last.endBal - last.diff; last.key = `${acc.id}|${last.from}|${last.to}|${last.diff}`; last.twin = null;
          continue;
        }
        if (last && last.to === g.from && Math.abs(last.diff + g.diff) < 1 && g.to - last.from <= 2 * 86400000) { merged.pop(); continue; }
        merged.push(g);
      }
      for (const g of merged) if (Math.abs(g.diff) >= 1 && !dis.has(g.key)) out.push(g);
    }
    return out.sort((x, y) => x.from - y.from);   // oldest first, like a bank statement
  }

  /* ── Same payment twice: identical messages (banks sometimes send one twice); same amount, same bank and
     the same balance after it can only be one payment. ── */
  function dupes() {
    const A = window.plnrAccounts; if (!A) return [];
    const list = A.load(), al = json("plnr-alerts-v1", []), dis = new Set(state().dismissed), out = [];
    const since = Date.now() - WINDOW_DAYS * 86400000;
    const accId = (x) => A.accountFor(x, list)?.id || x.bank;
    const s = al.filter((x) => x.time >= since).sort((a, b) => a.time - b.time);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const a = s[i], b = s[j];
      if (b.time - a.time > 3 * 86400000) break;
      if (a.kind !== b.kind || Math.abs(a.amount - b.amount) > 0.005 || accId(a) !== accId(b)) continue;
      const sameBal = a.bal != null && b.bal != null && a.bal !== "" && Math.abs(+a.bal - +b.bal) < 0.01;
      const sameRef = a.ref && b.ref && String(a.ref) === String(b.ref);
      // one bank, two SMS for one payment: one with the UPI ref, one (up to 15 min later) with only the balance (Utkarsh does this)
      const hasBal = (x) => x.bal != null && x.bal !== "";
      const twoForms = Math.abs(b.time - a.time) <= 15 * 60000 && ((a.ref && !hasBal(a) && !b.ref && hasBal(b)) || (b.ref && !hasBal(b) && !a.ref && hasBal(a)));
      if (!sameBal && !sameRef && !twoForms) continue;
      if (a.ref && b.ref && String(a.ref) !== String(b.ref)) continue;          // different bank refs = two payments
      // Same balance only: a real copy has nothing in between. Two deposits that
      // happen to leave the same balance (with payments in between) are both real.
      if (!sameRef && !twoForms && s.slice(i + 1, j).some((x) => accId(x) === accId(a))) continue;
      const key = `d|${a.id}|${b.id}`;
      if (!dis.has(key)) out.push({ key, a, b, acc: A.accountFor(b, list) });
    }
    return out;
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
  /* A payment that named no bank (Google Pay, a shop's SMS) and a bank whose own SMS balance is short by exactly
     that amount around that time: it's that bank's payment. Put it there, no question needed. */
  function autoPlace(gs) {
    const A = window.plnrAccounts, al = json("plnr-alerts-v1", []);
    const loose = al.filter((x) => !x.bank && !x.acct && !x.self && !A.accountFor(x));
    if (!loose.length || !gs.length) return 0;
    const near = (x, g) => x.time >= g.from - 10 * 60000 && x.time <= g.to + 10 * 60000;
    const fits = (x, g) => x.kind === (g.diff < 0 ? "expense" : "income") && Math.abs(x.amount - Math.abs(g.diff)) < 0.01 && near(x, g);
    let n = 0;
    for (const g of gs) {
      const c = loose.filter((x) => fits(x, g));
      if (c.length !== 1 || gs.some((h) => h !== g && fits(c[0], h))) continue;   // only when it can be nothing else
      window.plnrAlerts?.assignBank?.(c[0].id, g.acc.id);
      loose.splice(loose.indexOf(c[0]), 1);
      n++;
    }
    return n;
  }
  function summary() {
    const g = gaps(), u = unreadList(), d = dupes();
    return { g, u, d, n: g.length + u.length + d.length };
  }
  function renderBar() {
    const td = document.getElementById("todayCard");
    const A = window.plnrAccounts;
    if (!td || !A || !A.load().length) { document.getElementById("checksBar")?.remove(); return; }
    const { g, u, d, n } = summary();
    if (autoPlace(g)) return;   // saving it runs the checks again
    // Only shown when there's something to check; when every payment matches, it gets out of the way.
    if (!n) { document.getElementById("checksBar")?.remove(); lastCount = 0; return; }
    let bar = document.getElementById("checksBar");
    if (!bar) { bar = document.createElement("button"); bar.type = "button"; bar.id = "checksBar"; bar.addEventListener("click", () => openSheet()); }
    if (bar.parentNode !== td) td.appendChild(bar);
    const banks = A.load().filter((a) => a.status !== "frozen").length;
    bar.className = "checks-bar " + (n ? "warn" : "ok");
    bar.innerHTML = n
      ? `<span class="ck-ico">!</span><span class="ck-txt"><b>${n} thing${n === 1 ? "" : "s"} to check</b><small>${[g.length ? `${g.length} balance gap${g.length === 1 ? "" : "s"}` : "", d.length ? `${d.length} counted twice` : "", u.length ? `${u.length} message${u.length === 1 ? "" : "s"} plnr couldn't read` : ""].filter(Boolean).join(" · ")}</small></span><span class="ck-go">›</span>`
      : `<span class="ck-ico">✓</span><span class="ck-txt"><b>Every payment matches your bank balances</b><small>${banks} bank${banks === 1 ? "" : "s"} checked against their balance messages</small></span><span class="ck-go">›</span>`;
    if (lastCount >= 0 && n > lastCount) card({ title: "plnr may have missed a payment", body: "A bank balance doesn't match the payments plnr saw. Tap the check in Today to see it.", tone: "warn" });
    lastCount = n;
  }

  /* ── The checks sheet: pick a bank, see its gaps in date order like a bank statement ── */
  function openSheet(preBank) {
    document.getElementById("ckOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "ckOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet ck-sheet" role="dialog" aria-modal="true" aria-labelledby="ckTitle"></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    const box = o.querySelector(".ck-sheet");
    let sel = typeof preBank === "string" ? preBank : "all";
    let cur = { g: [], u: [], d: [] };
    const logo = (b, sz) => window.plnrBanks?.logo?.(b, sz) || "";
    const row = (y) => `<div class="ck-tx ${y.kind === "income" ? "in" : "out"}" data-tx="${esc(y.id)}" role="button" tabindex="0" aria-label="Payment details"><span class="ck-t">${esc(when(y.time))}</span><span class="ck-p">${esc(y.self ? "Self transfer" : y.party || (y.kind === "income" ? "Money in" : "Money out"))}${y.app && y.app !== "Bank SMS" ? ` <small>${esc(y.app)}</small>` : ""}</span><b>${y.kind === "income" ? "+" : "−"}${rupees(y.amount)}</b><span class="ck-chev" aria-hidden="true">›</span></div>`;
    const draw = () => {
      const all = summary();
      const accOf = (x) => x.acc?.id || "";
      const banks = window.plnrAccounts.load().filter((a) => all.g.some((x) => accOf(x) === a.id) || all.d.some((x) => x.acc?.id === a.id) || all.u.some((x) => window.plnrAccounts.bankKey(x.bank) === window.plnrAccounts.bankKey(a.bank)));
      const pick = (x, id) => sel === "all" || id === sel;
      const g = all.g.filter((x) => pick(x, accOf(x)));
      const d = all.d.filter((x) => pick(x, x.acc?.id));
      const u = all.u.filter((x) => sel === "all" || window.plnrAccounts.bankKey(x.bank) === window.plnrAccounts.bankKey((banks.find((a) => a.id === sel) || {}).bank));
      cur = { g, u, d };
      const count = (id) => all.g.filter((x) => accOf(x) === id).length + all.d.filter((x) => x.acc?.id === id).length;
      const chips = `<div class="ck-chips"><button type="button" class="al-chip ${sel === "all" ? "on" : ""}" data-sel="all">All <small>${all.n}</small></button>${banks.map((a) => `<button type="button" class="al-chip ck-chip ${sel === a.id ? "on" : ""}" data-sel="${esc(a.id)}">${logo(a.bank, "xs")}${esc(a.bank.replace(/\s*(bank|first bank)$/i, ""))}${a.acct ? ` ••${esc(String(a.acct).slice(-4))}` : ""} <small>${count(a.id) || ""}</small></button>`).join("")}</div>`;
      const gapHtml = g.map((x, i) => {
        const out = x.diff < 0, amt = rupees(Math.abs(x.diff));
        const list = x.between.length > 6 ? `<details class="ck-seen"><summary>${x.between.length} payments plnr saw in between</summary>${x.between.map(row).join("")}</details>` : x.between.map(row).join("");
        return `<div class="ck-item stmt ${out ? "out" : "in"}">
          <div class="ck-head">${logo(x.acc.bank, "sm")}<b>${esc(lbl(x.acc))}</b><span class="ck-diff ${out ? "out" : "in"}">${out ? "−" : "+"}${amt} ${out ? "missing" : "unseen"}</span></div>
          <div class="ck-bal"><span>${esc(when(x.from))}</span><span>Balance</span><b>${rupees(x.startBal)}</b></div>
          ${list || `<div class="ck-none">No payments seen in between</div>`}
          <div class="ck-bal"><span>${esc(when(x.to))}</span><span>Balance</span><b>${rupees(x.endBal)}</b></div>
          <div class="ck-sum"><span>plnr expected</span><b>${rupees(x.expected)}</b></div>
          <div class="ck-what">${out ? `${amt} went out of ${esc(lbl(x.acc))} between ${esc(when(x.from))} and ${esc(when(x.to))} without a message plnr saw.` : `${amt} came in between ${esc(when(x.from))} and ${esc(when(x.to))} without a message plnr saw.`} Check this window in your bank app.</div>
          ${x.twin ? `<div class="ck-hint">Or the ${rupees(x.twin.amount)} ${x.twin.kind === "income" ? "from" : "to"} ${esc(x.twin.party || "someone")} (${esc(when(x.twin.time))}) was counted twice.</div>` : ""}
          ${x.typed ? `<div class="ck-hint">One of these balances is the one you typed; if it was off, ignore this.</div>` : ""}
          <div class="ck-acts"><button type="button" class="nm-save ck-add" data-gap="${i}">Add ${out ? "missing" : "unseen"} ${amt}</button><button type="button" class="acc-link" data-ignore="${i}">Ignore</button></div></div>`;
      }).join("");
      const dupHtml = d.map((x, i) => `<div class="ck-item dup"><div class="ck-head">${logo(x.acc?.bank || x.b.bank, "sm")}<b>${esc(x.acc ? lbl(x.acc) : x.b.bank)}</b><span class="ck-diff">${rupees(x.b.amount)} twice</span></div>
          ${row(x.a)}${row(x.b)}
          <div class="ck-what">Same amount and the same balance after both${x.a.ref && x.a.ref === x.b.ref ? " (same reference)" : ""}: your bank sent this message twice. It's one payment.</div>
          <div class="ck-acts"><button type="button" class="nm-save ck-add" data-dup="${i}">Remove the copy</button><button type="button" class="acc-link" data-dupok="${i}">Both are real</button></div></div>`).join("");
      const unHtml = u.map((x, i) => {
        const a = amountIn(x.text);
        return `<div class="ck-item msg"><div class="ck-head">${logo(x.bank || x.from, "sm")}<b>${esc(x.bank || x.from)}</b><small>${esc(when(x.time))}</small></div><div class="ck-sms">${esc(x.text)}</div>
          <div class="ck-acts">${a ? `<button type="button" class="nm-save ck-add" data-msg="${i}" data-kind="expense">Money out ${rupees(a)}</button><button type="button" class="nm-save ck-add in" data-msg="${i}" data-kind="income">Money in ${rupees(a)}</button>` : ""}<button type="button" class="acc-link" data-nomsg="${i}">Not a payment</button></div></div>`;
      }).join("");
      box.innerHTML = `<div class="al-head"><h2 id="ckTitle" class="nm-title">Payment checks</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
        ${all.n ? chips : ""}
        <div class="acc-picks ck-list">
          ${d.length ? `<div class="ck-sec">Counted twice</div>${dupHtml}` : ""}
          ${g.length ? `<div class="ck-sec">Balance gaps <small>oldest first · compare with your bank app</small></div>${gapHtml}` : ""}
          ${u.length ? `<div class="ck-sec">Bank messages plnr couldn't read</div>${unHtml}` : ""}
          ${!g.length && !u.length && !d.length ? `<div class="ck-ok"><span>✓</span><b>All clear</b><p>${sel === "all" ? "For every bank, the payments plnr saw add up exactly to the balances in your bank messages over the last month." : "This bank's payments add up exactly to its balances."}</p></div>` : ""}
          <p class="acc-help ck-how">How this works: most bank messages end with the balance left. Between two balances, every payment must add up to the difference. A gap means a payment your bank sent no message for (or one plnr couldn't read). plnr also re-reads the last few days of bank messages each time you open it.</p>
        </div>
        <div class="acc-actions"><button class="nm-skip" type="button" data-close>Close</button></div>`;
    };
    o.addEventListener("click", (e) => {
      if (e.target === o || e.target.closest(".al-x,[data-close]")) return close();
      const sb = e.target.closest("[data-sel]"); if (sb) { sel = sb.dataset.sel; draw(); return; }
      const tx = e.target.closest("[data-tx]"); if (tx) { window.plnrBanks?.openTx?.(tx.dataset.tx); return; }   // the payment's details card
      const s = state();
      const ga = e.target.closest("[data-gap]"), gi = e.target.closest("[data-ignore]");
      const ma = e.target.closest("[data-msg]"), mi = e.target.closest("[data-nomsg]");
      const da = e.target.closest("[data-dup]"), dk = e.target.closest("[data-dupok]");
      if (ga) { const x = cur.g[+ga.dataset.gap]; addFound({ kind: x.diff < 0 ? "expense" : "income", amount: Math.abs(x.diff), bank: x.acc.bank, acct: x.acc.acct, at: x.to - 1000, note: "Found by balance check" }); card({ title: `${rupees(Math.abs(x.diff))} added to ${lbl(x.acc)}`, body: "You can rename it or set its category like any payment.", tone: "good" }); }
      else if (gi) { s.dismissed.push(cur.g[+gi.dataset.ignore].key); saveState(s); }
      else if (ma) { const x = cur.u[+ma.dataset.msg]; addFound({ kind: ma.dataset.kind, amount: amountIn(x.text), bank: x.bank, acct: "", at: x.time, note: "From a bank message" }); s.dismissed.push("u|" + x.id); saveState(s); }
      else if (mi) { s.dismissed.push("u|" + cur.u[+mi.dataset.nomsg].id); saveState(s); }
      else if (da) { removeCopy(cur.d[+da.dataset.dup]); }
      else if (dk) { s.dismissed.push(cur.d[+dk.dataset.dupok].key); saveState(s); }
      else return;
      draw(); renderBar();
    });
    draw();
  }

  /** "Remove the copy": the later alert goes, and one budget entry of that amount on that day (one is kept). */
  function removeCopy(x) {
    if (!x) return;
    // keep the one with the balance (it anchors the bank's balance); give it the other's ref
    const hasBal = (y) => y.bal != null && y.bal !== "";
    const gone = hasBal(x.b) && !hasBal(x.a) ? x.a : x.b, kept = gone === x.a ? x.b : x.a;
    const al = json("plnr-alerts-v1", []).filter((a) => a.id !== gone.id);
    const k = al.find((a) => a.id === kept.id);
    if (k && !k.ref && gone.ref) k.ref = gone.ref;
    if (k && !k.party && gone.party) k.party = gone.party;
    localStorage.setItem("plnr-alerts-v1", JSON.stringify(al));
    const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const days = new Set([day(x.a.time), day(x.b.time)]);
    const matches = (window.plnrTxList?.() || []).filter((t) => t.kind === x.b.kind && Math.abs(t.amount - x.b.amount) < 0.005 && days.has(t.date) && /^UPI~/.test(t.desc || ""));
    if (matches.length >= 2) {
      const drop = matches.find((t) => t.date === day(x.b.time)) || matches[matches.length - 1];
      let done = false;
      window.plnrRemoveTx?.((t, kind) => { if (done || t.id !== drop.id || kind !== x.b.kind) return false; done = true; return true; });
    }
    card({ title: `Copy removed · ${rupees(x.b.amount)}`, body: matches.length >= 2 ? "Taken out of Payment alerts and your budget; one stays." : "Taken out of Payment alerts.", tone: "good" });
  }

  /* ── Keep it up to date ── */
  let t = 0;
  function run() { clearTimeout(t); t = setTimeout(renderBar, 250); }
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { origSet.call(this, k, v); if (this === localStorage && (k === "plnr-alerts-v1" || k === "plnr-accounts-v1")) run(); };
  // the Today card was redrawn and took the bar with it: put it back (only when there is a bar to show;
  // with nothing to check, don't re-run every check on every change on screen)
  new MutationObserver(() => { if (lastCount === 0) return; const td = document.getElementById("todayCard"); if (td && !document.getElementById("checksBar")?.isConnected) run(); })
    .observe(document.body, { childList: true, subtree: true });
  setTimeout(run, 1500);

  window.plnrChecks = { run, gaps, dupes, addUnread, open: openSheet };
})();
