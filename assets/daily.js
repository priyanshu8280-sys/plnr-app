/* plnr. Daily driver: a "Today" card at the top of Budget, a day streak, a gentle evening reminder,
   EMI / bill reminders, and a weekly recap. Everything is worked out on the device from your own data. */
(() => {
  const PREFS = "plnr-daily-v1";        // {nudge: "21:00" | "off"}  (this device)
  const STREAK = "plnr-streak-v1";      // {last, count, best}         (this device)
  const RECAP = "plnr-recap-v1";        // last week shown
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ymOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const rupees = (n) => "₹" + Math.round(Math.abs(Number(n) || 0)).toLocaleString("en-IN");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const json = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } };
  const prefs = () => ({ nudge: "21:00", ...json(PREFS, {}) });
  const sum = (a) => (a || []).reduce((s, t) => s + (+t.amount || 0), 0);
  const card = (o) => window.plnrNotify?.show(o);

  /* ── Numbers ── */
  function month(ym) {
    const v = json("plnr-v5", {}), m = v.months?.[ym] || {};
    const active = (f) => (!f.startMonth || f.startMonth <= ym) && (!f.endMonth || f.endMonth >= ym);
    const fixedIn = (v.fixedIncomes || []).filter(active), fixedOut = (v.fixedExpenses || []).filter(active);
    return { income: sum(m.incomes) + sum(fixedIn), spent: sum(m.expenses) + sum(fixedOut), expenses: m.expenses || [], fixedOut };
  }
  function tasksToday(today) {
    const t = json("plnr-tasks-v1", []);
    return (Array.isArray(t) ? t : []).filter((x) => x && x.date === today && !x.done && !x.completed);
  }
  /** Fixed expenses (EMI, rent, bills) due in the next `days` days: [{f, date}] */
  function dueSoon(days = 7, from = new Date()) {
    const out = [], v = json("plnr-v5", {});
    for (let i = 0; i <= days; i++) {
      const d = new Date(from); d.setDate(d.getDate() + i);
      const ym = ymOf(d), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      for (const f of v.fixedExpenses || []) {
        if ((f.startMonth && f.startMonth > ym) || (f.endMonth && f.endMonth < ym)) continue;
        if (Math.min(+f.day || 1, last) === d.getDate()) out.push({ f, date: iso(d), inDays: i });
      }
    }
    return out;
  }
  const labelOf = (f) => (f.desc || "").replace(/^UPI~.*?---\s*/, "").trim() || f.category || "Payment";

  function week(offset = 0) {   // Monday..Sunday, offset 0 = this week, -1 = last week
    const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + offset * 7);
    const end = new Date(start); end.setDate(start.getDate() + 6);
    const a = iso(start), b = iso(end);
    const list = (window.plnrTxList?.() || []).filter((t) => t.kind === "expense" && t.date >= a && t.date <= b);
    const byCat = {};
    for (const t of list) byCat[t.category || "Other"] = (byCat[t.category || "Other"] || 0) + (+t.amount || 0);
    const top = Object.entries(byCat).sort((x, y) => y[1] - x[1])[0];
    return { a, b, total: sum(list), count: list.length, top };
  }

  /* ── Streak: one day counted for every day you open plnr. ── */
  function touchStreak() {
    const today = iso(new Date()), y = new Date(); y.setDate(y.getDate() - 1);
    const s = json(STREAK, { last: "", count: 0, best: 0 });
    if (s.last === today) return s;
    s.count = s.last === iso(y) ? s.count + 1 : 1;
    s.best = Math.max(s.best || 0, s.count); s.last = today;
    localStorage.setItem(STREAK, JSON.stringify(s));
    if ([3, 7, 14, 30, 50, 100].includes(s.count)) setTimeout(() => card({ title: `🔥 ${s.count}-day streak!`, body: "You've opened plnr. every day. Keep it going.", tone: "good" }), 2500);
    return s;
  }

  const SHIELD_OK = `<svg class="ic-shield ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3z"/><path d="M8.6 12.2l2.3 2.3 4.6-4.8"/></svg>`;
  const SHIELD_RISK = `<svg class="ic-shield risk" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3z"/><path d="M12 8v5"/><path d="M12 16.2v.1"/></svg>`;
  window.plnrIcons = { SHIELD_OK, SHIELD_RISK };

  /** The one figure everything uses: your calculator check (kept up to date with your banks) if you did
      one, else all banks + money lent out + cash on hold, else the budget (income − spending). */
  function moneyNow(m) {
    const calc = window.plnrCalc?.remaining?.();
    if (calc != null) return { total: calc, from: "calc" };
    const k = window.plnrCalc?.known?.();
    const accs = window.plnrAccounts?.load?.() || [];
    if (k && accs.length) return { total: k.total, from: "banks" };
    if (accs.length) {   // calculator part not loaded (yet): still your banks, never the budget
      const t = accs.reduce((s, a) => { const b = window.plnrAccounts.balanceOf(a); return s + (b.known && a.status !== "frozen" ? b.amount : 0); }, 0);
      return { total: Math.round(t * 100) / 100, from: "banks" };
    }
    return { total: m.income - m.spent, from: "budget" };
  }
  window.plnrDaily = { render: () => render(), showSafe: () => showSafe() };
  window.plnrMoneyNow = () => { const now = new Date(); return moneyNow(month(ymOf(now))); };
  window.plnrBudgetNow = () => { const m = month(ymOf(new Date())); return { income: m.income, spent: m.spent }; };

  /* ── Today card ── */
  function render() {
    const anchor = document.getElementById("accCard") || document.getElementById("incomeCard");
    if (!anchor) return;
    let el = document.getElementById("todayCard");
    if (!el) {
      el = document.createElement("section");
      el.id = "todayCard"; el.className = "card today-card"; el.setAttribute("aria-label", "Today");
      anchor.parentNode.insertBefore(el, anchor);
      el.addEventListener("click", onClick);
    } else if (anchor.id === "accCard" && el.nextElementSibling !== anchor) {
      anchor.parentNode.insertBefore(el, anchor);   // keep Today above Bank accounts
    }
    const now = new Date(), today = iso(now), m = month(ymOf(now));
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    const billsDue = dueSoon(daysLeft - 1, now).filter((d) => d.date.slice(0, 7) === ymOf(now)).reduce((a, d) => a + (+d.f.amount || 0), 0);
    const left = moneyNow(m).total - billsDue, perDay = left > 0 ? left / daysLeft : 0;
    const spentToday = sum(m.expenses.filter((t) => t.date === today));
    const nToday = m.expenses.filter((t) => t.date === today).length;
    const tasks = tasksToday(today);
    const due = dueSoon(7, now);
    const s = json(STREAK, { count: 0 });
    const w = week(0), lw = week(-1);
    const showWeek = now.getDay() === 0 || now.getDay() === 1;   // Sunday / Monday
    // Every piece is the same kind of tile: label, value, note. So they line up in a row or a grid.
    const tile = (cls, label, value, note, go) => `<${go ? `button type="button" data-go="${go}"` : "div"} class="td-tile ${cls}"><span class="td-l">${label}</span><span class="td-v">${value}</span><span class="td-s">${note}</span></${go ? "button" : "div"}>`;
    const tiles = [tile("td-key m-only", "Safe to spend today", rupees(perDay), `${daysLeft} day${daysLeft === 1 ? "" : "s"} left · why? ›`, "safe")];
    // PC: where your money is (from Bank accounts); frozen money is left out.
    const acc = window.plnrAccounts?.load().length ? window.plnrAccounts.totals() : null;
    if (acc) {
      tiles.push(tile("pc-only bal", "Personal balance", rupees(acc.personal), "usable", "m-personal"));
      tiles.push(tile("pc-only bal biz", "Business balance", rupees(acc.business), acc.frozen ? `${rupees(acc.frozen)} frozen, not counted` : "usable", "m-business"));
      tiles.push(tile("pc-only bal safe", `${SHIELD_OK}Safe money`, rupees(acc.safe), "in safe accounts", "m-safe"));
      tiles.push(tile("pc-only bal risk", `${SHIELD_RISK}Unsafe money`, rupees(acc.risk), "may get blocked", "m-risk"));
    }
    tiles.push(tile("", "Spent today", rupees(spentToday), nToday ? `${nToday} payment${nToday > 1 ? "s" : ""}` : "nothing yet"));
    if (tasks.length) tiles.push(tile("tasks", `Tasks today`, String(tasks.length), esc(tasks.slice(0, 2).map((t) => t.text).join(" · ")), "tasks"));
    for (const d of due.slice(0, 2)) tiles.push(tile("due", esc(labelOf(d.f)), rupees(d.f.amount), d.inDays === 0 ? "Due today" : d.inDays === 1 ? "Due tomorrow" : `Due in ${d.inDays} days`));
    if (showWeek && (w.total || lw.total)) {
      const base = now.getDay() === 1 ? lw : w, prev = now.getDay() === 1 ? week(-2) : lw;
      const diff = prev.total ? Math.round(((base.total - prev.total) / prev.total) * 100) : 0;
      tiles.push(tile("week", now.getDay() === 1 ? "Last week" : "This week", rupees(base.total), prev.total ? (diff > 0 ? `↑ ${diff}% vs week before` : diff < 0 ? `↓ ${-diff}% vs week before` : "same as week before") : `${base.count} payments`, "recap"));
    }
    el.innerHTML = `<div class="td-head"><span class="td-h">Today</span><span class="td-date">${now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</span>${s.count >= 2 ? `<span class="td-streak" title="Days in a row">🔥 ${s.count}</span>` : ""}</div>
      <div class="td-tiles">${tiles.join("")}</div>
      <button type="button" class="td-add m-only" data-go="add"><span>+</span> Add what you spent</button>`;
  }

  function onClick(e) {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    const go = b.dataset.go;
    if (go === "tasks") document.querySelector('.tab-item[data-view="tasks"]')?.click();
    else if (go === "add") document.getElementById("addExpenseBtn")?.click();
    else if (go === "recap") showRecap();
    else if (go === "safe") showSafe();
    else if (go.startsWith("m-")) showMoney(go.slice(2));
  }

  /* ── Safe / Unsafe / Personal / Business: each its own window, worked out only from that group's banks ── */
  const GROUPS = {
    safe: { title: "Safe money", icon: SHIELD_OK, in: (a) => a.risk !== "risk", note: "Only your safe banks are counted here.", none: "None of your banks are marked safe." },
    risk: { title: "Unsafe money", icon: SHIELD_RISK, in: (a) => a.risk === "risk", note: "Only your unsafe banks are counted here. This money may get blocked, so it's better not to rely on it.", none: "None of your banks are marked unsafe." },
    personal: { title: "Personal balance", icon: "", in: (a) => a.use !== "business", note: "Only your personal banks are counted here.", none: "None of your banks are marked personal." },
    business: { title: "Business balance", icon: "", in: (a) => a.use === "business", note: "Only your business banks are counted here.", none: "None of your banks are marked business." },
  };
  function showMoney(kind) {
    const G = GROUPS[kind], A = window.plnrAccounts;
    if (!G || !A) return;
    const list = A.load(), all = list.filter(G.in);
    const rows = all.map((a) => ({ a, b: A.balanceOf(a) })).sort((x, y) => (x.a.status === "frozen") - (y.a.status === "frozen") || (y.b.amount || 0) - (x.b.amount || 0));
    const total = A.totals()[kind], frozen = rows.reduce((s, r) => s + (r.a.status === "frozen" && r.b.known ? r.b.amount : 0), 0);
    const noBal = rows.filter((r) => !r.b.known).length;
    const now = new Date(), ym = ymOf(now), ids = new Set(all.map((a) => a.id));
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    // This month's payments of these banks only
    const pays = json("plnr-alerts-v1", []).filter((x) => ymOf(new Date(x.time)) === ym && ids.has(A.accountFor(x, list)?.id)).sort((x, y) => y.time - x.time);
    const add = (f) => pays.filter(f).reduce((s, x) => s + (+x.amount || 0), 0);
    const inn = add((x) => !x.self && x.kind === "income"), out = add((x) => !x.self && x.kind !== "income");
    const moved = add((x) => x.self && x.kind === "income") - add((x) => x.self && x.kind !== "income");   // to / from your banks outside this group
    const signed = (n) => (n < 0 ? "−" : "") + rupees(n);
    const payRow = (x) => {
      const inc = x.kind === "income", acc = A.accountFor(x, list);
      const who = x.self ? (inc ? "From your other bank" : "To your other bank") : x.party || (inc ? "Money in" : "Money out");
      return `<button type="button" class="br-pay" data-tx="${esc(x.id)}"><span class="br-payico ${x.self ? "self" : inc ? "in" : ""}">${x.self ? "⇄" : inc ? "↙" : "↗"}</span><span class="br-paywho">${esc(who)}<small>${esc(new Date(x.time).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))} · ${esc(acc?.bank || "")}</small></span><b class="${inc && !x.self ? "in" : ""}">${inc ? "+" : "−"}${rupees(x.amount)}</b></button>`;
    };
    const FIRST = 20;
    document.getElementById("sfOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "sfOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet sf-sheet sf-${kind}" role="dialog" aria-modal="true" aria-labelledby="sfTitle">
      <div class="al-head"><h2 id="sfTitle" class="nm-title">${G.icon}${G.title}</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <div class="acc-picks sf-body">
        <div class="sf-hero"><span class="sf-big">${signed(total)}</span><span class="sf-unit">${total > 0 ? `${rupees(total / daysLeft)} a day for ${daysLeft} day${daysLeft === 1 ? "" : "s"}` : "right now"}</span></div>
        <p class="sf-only">${G.note}</p>
        ${all.length ? `<div class="sf-sec">Banks <small>${all.length}</small></div>
        <div class="sf-banks">${rows.map(({ a, b }) => `<button type="button" class="sf-bank" data-bank="${esc(a.id)}">${window.plnrBanks?.logo?.(a.bank) || "<span></span>"}<span class="sf-bn">${esc(a.bank)}${a.acct ? ` <small>••${esc(String(a.acct).slice(-4))}</small>` : ""}<span class="sf-bt">${a.use === "business" ? "Business" : "Personal"}${a.status === "frozen" ? ` · <span class="sf-tag frozen">Frozen, not counted</span>` : ""}</span></span><b class="${a.status === "frozen" ? "dim" : ""}">${b.known ? signed(b.amount) : "not set"}</b></button>`).join("")}</div>
        ${noBal ? `<p class="sf-only">${noBal} bank${noBal > 1 ? "s have" : " has"} no balance set, so ${noBal > 1 ? "they count" : "it counts"} as ₹0.</p>` : ""}
        <div class="sf-sec">This month <small>these banks only</small></div>
        <div class="sf-math">
          <div><span>Money in</span><b class="in">+${rupees(inn)}</b></div>
          <div><span>Money out</span><b>−${rupees(out)}</b></div>
          ${Math.abs(moved) >= 1 ? `<div><span>Moved ${moved > 0 ? "in from" : "out to"} your other banks</span><b>${moved > 0 ? "+" : "−"}${rupees(moved)}</b></div>` : ""}
          ${frozen ? `<div><span>Frozen (not counted)</span><b class="dim">${rupees(frozen)}</b></div>` : ""}
        </div>
        <div class="sf-sec">Payments <small>${pays.length} this month</small></div>
        <div class="sf-pays">${pays.slice(0, FIRST).map(payRow).join("") || `<p class="sf-only">No payments from these banks this month.</p>`}</div>
        ${pays.length > FIRST ? `<button type="button" class="nm-skip" data-allpays>Show all ${pays.length}</button>` : ""}` : `<p class="sf-only">${G.none} You can change this in each bank's settings.</p>`}
      </div>
      <div class="acc-actions"><button class="nm-save" type="button" id="sfDone">Done</button></div></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => {
      const tx = e.target.closest("[data-tx]"), bank = e.target.closest("[data-bank]"), more = e.target.closest("[data-allpays]");
      if (tx) window.plnrBanks?.openTx(tx.dataset.tx);
      else if (bank) { close(); window.plnrBanks?.open(bank.dataset.bank); }
      else if (more) { o.querySelector(".sf-pays").innerHTML = pays.map(payRow).join(""); more.remove(); }
      else if (e.target === o || e.target.closest(".al-x,#sfDone")) close();
    });
  }
  // The Safe / Unsafe boxes on the name card open the same windows
  document.addEventListener("click", (e) => { const c = e.target.closest?.("[data-money]"); if (c) showMoney(c.dataset.money); });
  document.addEventListener("keydown", (e) => { const c = (e.key === "Enter" || e.key === " ") && e.target.closest?.("[data-money]"); if (c) { e.preventDefault(); showMoney(c.dataset.money); } });

  /* ── "Safe to spend": how it's worked out, where the money is, why it isn't your bank total ── */
  function showSafe() {
    const A = window.plnrAccounts;
    const now = new Date(), ym = ymOf(now), m = month(ym);
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
    const recorded = sum(m.expenses), fixed = sum(m.fixedOut);
    const bills = dueSoon(daysLeft - 1, now).filter((d) => d.date.slice(0, 7) === ym);
    const billSum = bills.reduce((a, d) => a + (+d.f.amount || 0), 0);
    const mn = moneyNow(m), budgetLeft = m.income - m.spent;
    const left = mn.total - billSum, perDay = left > 0 ? left / daysLeft : 0;
    const k = window.plnrCalc?.known?.() || { banks: 0, lent: 0, cash: 0, total: 0 };
    const cs = window.plnrCalc?.state?.();
    const list = A?.load() || [];
    const t = list.length ? A.totals() : null;
    let al = []; try { al = JSON.parse(localStorage.getItem("plnr-alerts-v1") || "[]"); } catch {}
    const mine = al.filter((a) => ymOf(new Date(a.time)) === ym);
    const atm = mine.filter((a) => a.kind === "expense" && /^atm cash$/i.test(a.party || "")).reduce((x, a) => x + a.amount, 0);
    const dep = mine.filter((a) => a.kind === "income" && /^cash deposit$/i.test(a.party || "")).reduce((x, a) => x + a.amount, 0);
    const selfN = mine.filter((a) => a.self).length;
    const rows = list.map((a) => ({ a, b: A.balanceOf(a) }));
    const noBal = rows.filter((r) => !r.b.known);
    const usable = t ? t.usable : 0;
    const diff = mn.total - budgetLeft;   // your real money vs what the budget thinks is left
    const icon = (a) => window.plnrBanks?.logo?.(a.bank) || "";
    const tag = (a) => a.status === "frozen" ? `<span class="sf-tag frozen">Frozen</span>` : a.risk === "risk" ? `<span class="sf-tag risk">${SHIELD_RISK}Unsafe</span>` : `<span class="sf-tag safe">${SHIELD_OK}Safe</span>`;
    const why = [];
    if (t) {
      why.push(diff < 0
        ? `You have <b>${rupees(-diff)} less</b> than your budget says is left (${rupees(budgetLeft)}).`
        : diff > 0 ? `You have <b>${rupees(diff)} more</b> than your budget says is left (${rupees(budgetLeft)}).` : `Your money matches what your budget says is left.`);
      if (diff > 0) why.push("Money from before this month (your opening balances) is in the banks but isn't part of this month's budget.");
      if (atm) why.push(`You took out <b>${rupees(atm)}</b> cash at ATMs this month. It left the banks; if it was spent and not recorded, the budget doesn't know.`);
      if (dep) why.push(`<b>${rupees(dep)}</b> was deposited in cash this month. It counts as money in, though it may have been cash you already had.`);
      if (t.frozen) why.push(`<b>${rupees(t.frozen)}</b> is in frozen accounts. It's left out of your bank total.`);
      if (noBal.length) why.push(`${noBal.length} bank${noBal.length > 1 ? "s have" : " has"} no balance set (${noBal.map((r) => esc(r.a.bank)).join(", ")}), so ${noBal.length > 1 ? "they count" : "it counts"} as ₹0.`);
      if (selfN) why.push(`${selfN} self transfer${selfN > 1 ? "s" : ""} between your banks ${selfN > 1 ? "are" : "is"} left out of both income and spending.`);
      why.push("Payments made in cash, or from an account plnr doesn't track, change one side but not the other.");
    }
    document.getElementById("sfOverlay")?.remove();
    const o = document.createElement("div");
    o.id = "sfOverlay"; o.className = "nm-overlay";
    o.innerHTML = `<div class="nm-card al-card acc-sheet sf-sheet" role="dialog" aria-modal="true" aria-labelledby="sfTitle">
      <div class="al-head"><h2 id="sfTitle" class="nm-title">Safe to spend today</h2><button type="button" class="al-x" aria-label="Close">✕</button></div>
      <div class="acc-picks sf-body">
        <div class="sf-hero"><span class="sf-big">${rupees(perDay)}</span><span class="sf-unit">a day for ${daysLeft} day${daysLeft === 1 ? "" : "s"}</span></div>
        <div class="sf-sec">How it's worked out <small>${mn.from === "calc" ? "from your calculator check" : mn.from === "banks" ? "from your banks" : "from your budget"}</small></div>
        <div class="sf-math">
          ${mn.from === "budget" ? `<div><span>Money in this month</span><b class="in">${rupees(m.income)}</b></div>
          <div><span>Spent (recorded)</span><b>−${rupees(recorded)}</b></div>
          ${fixed ? `<div><span>Fixed bills &amp; EMIs this month</span><b>−${rupees(fixed)}</b></div>` : ""}`
          : `<div><span>All banks${t ? ` (${list.length})` : ""}</span><b>${rupees(k.banks)}</b></div>
          ${k.lent ? `<div><span>Lent out</span><b>${rupees(k.lent)}</b></div>` : ""}
          ${k.cash ? `<div><span>Cash / on hold</span><b>${rupees(k.cash)}</b></div>` : ""}
          ${mn.from === "calc" && Math.abs(mn.total - k.total) >= 0.01 ? `<div><span>Calculator check difference</span><b>${mn.total - k.total < 0 ? "−" : "+"}${rupees(Math.abs(mn.total - k.total))}</b></div>` : ""}
          <div class="sf-eq"><span>Your money${mn.from === "calc" ? ` <small>(calculator${cs?.at ? ", " + new Date(cs.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : ""})</small>` : ""}</span><b>${rupees(mn.total)}</b></div>`}
          ${billSum ? `<div><span>Bills still due this month</span><b>−${rupees(billSum)}</b></div>` : ""}
          <div class="sf-eq"><span>Left to spend</span><b>${rupees(left)}</b></div>
          <div class="sf-note">${rupees(Math.max(left, 0))} ÷ ${daysLeft} day${daysLeft === 1 ? "" : "s"} left = <b>${rupees(perDay)}</b> a day${left <= 0 ? " (nothing left, so ₹0)" : ""}. Same figure as Remaining.</div>
        </div>
        ${t ? `<div class="sf-sec">Where your money is <small>right now, in your banks</small></div>
        <div class="sf-banks">${rows.sort((x, y) => (y.b.amount || 0) - (x.b.amount || 0)).map(({ a, b }) => `<div class="sf-bank">${icon(a)}<span class="sf-bn">${esc(a.bank)}${a.acct ? ` <small>••${esc(String(a.acct).slice(-4))}</small>` : ""}<span class="sf-bt">${a.use === "business" ? "Business" : "Personal"} ${tag(a)}</span></span><b class="${a.status === "frozen" ? "dim" : ""}">${b.known ? rupees(b.amount) : "not set"}</b></div>`).join("")}</div>
        <div class="sf-math">
          <div><span>${SHIELD_OK}Safe</span><b>${rupees(t.safe)}</b></div>
          <div><span>${SHIELD_RISK}Unsafe</span><b>${rupees(t.risk)}</b></div>
          ${t.frozen ? `<div><span>Frozen (not counted)</span><b class="dim">${rupees(t.frozen)}</b></div>` : ""}
          <div class="sf-eq"><span>Usable in your banks</span><b>${rupees(usable)}</b></div>
        </div>
        <div class="sf-sec">Why your budget says ${rupees(budgetLeft)}</div>
        <ul class="sf-why">${why.map((w) => `<li>${w}</li>`).join("")}</ul>` : `<p class="acc-help">Add your banks to see where your money is and how it compares.</p>`}
      </div>
      <div class="acc-actions"><button class="nm-save" type="button" id="sfDone">Got it</button></div></div>`;
    document.body.appendChild(o);
    requestAnimationFrame(() => o.classList.add("open"));
    const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 320); };
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest(".al-x,#sfDone")) close(); });
  }

  function showRecap(auto = false) {
    const now = new Date(), w = now.getDay() === 1 ? week(-1) : week(0), prev = now.getDay() === 1 ? week(-2) : week(-1);
    if (!w.total && auto) return;
    const diff = prev.total ? Math.round(((w.total - prev.total) / prev.total) * 100) : null;
    card({
      title: `Your week: ${rupees(w.total)} spent`,
      body: [w.top ? `Most on ${w.top[0]} (${rupees(w.top[1])})` : "", diff == null ? "" : diff > 0 ? `${diff}% more than the week before` : diff < 0 ? `${-diff}% less than the week before 👏` : "Same as the week before", `${w.count} payments`].filter(Boolean).join(" · "),
      tone: diff != null && diff < 0 ? "good" : "info",
    });
  }
  function autoRecap() {
    const now = new Date();
    if (!(now.getDay() === 0 && now.getHours() >= 18) && now.getDay() !== 1) return;
    const id = now.getDay() === 1 ? week(-1).a : week(0).a;
    if (localStorage.getItem(RECAP) === id) return;
    localStorage.setItem(RECAP, id);
    setTimeout(() => showRecap(true), 3500);
  }

  /* ── Phone reminders (added to the list notify.js hands to Android) ── */
  function reminders(now = new Date()) {
    const out = [], p = prefs(), s = json(STREAK, { count: 0 });
    const at = (dateStr, hhmm) => { const [y, mo, d] = dateStr.split("-").map(Number); const [h, mi] = hhmm.split(":").map(Number); return new Date(y, mo - 1, d, h, mi).getTime(); };
    // EMI / bills: the evening before and the morning of.
    for (const d of dueSoon(14, now)) {
      const amt = rupees(d.f.amount), name = labelOf(d.f);
      const prev = new Date(at(d.date, "19:00")); prev.setDate(prev.getDate() - 1);
      if (prev.getTime() > Date.now()) out.push({ id: `due1:${d.f.id}:${d.date}`, at: prev.getTime(), title: `Tomorrow: ${name} ${amt}`, body: "Keep the money ready in the right account.", view: "budget" });
      const day = at(d.date, "09:00");
      if (day > Date.now()) out.push({ id: `due0:${d.f.id}:${d.date}`, at: day, title: `Due today: ${name} ${amt}`, body: "Tap to open plnr.", view: "budget" });
    }
    // Evening check-in.
    if (p.nudge !== "off") {
      for (let i = 0; i < 14; i++) {
        const d = new Date(now); d.setDate(d.getDate() + i);
        const when = at(iso(d), p.nudge);
        if (when <= Date.now()) continue;
        out.push({ id: `daily:${iso(d)}`, at: when, view: "budget", title: "Anything to add today?", body: `Add what you spent so plnr. stays right${s.count >= 2 ? ` · 🔥 ${s.count}-day streak` : ""}` });
      }
    }
    // Weekly recap, Sunday 7 pm.
    const sun = new Date(now); sun.setDate(now.getDate() + ((7 - now.getDay()) % 7));
    const sAt = at(iso(sun), "19:00");
    if (sAt > Date.now()) out.push({ id: `recap:${iso(sun)}`, at: sAt, title: "Your week in plnr.", body: "Tap to see what you spent this week.", view: "budget" });
    return out;
  }
  window.plnrExtraReminders = reminders;

  /* ── Settings row: Daily reminder ── */
  function nudgeLabel() { const n = prefs().nudge; if (n === "off") return "Off"; const [h, m] = n.split(":").map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? "am" : "pm"}`; }
  function addRow() {
    if (document.getElementById("settingsDaily")) return true;
    const anchor = document.getElementById("settingsClear");
    if (!anchor) return false;
    const row = document.createElement("div");
    row.className = "settings-item"; row.id = "settingsDaily"; row.tabIndex = 0; row.setAttribute("role", "button");
    row.innerHTML = `<span class="si-label">Daily reminder</span><span class="si-arrow"><span id="settingsDailyVal" class="si-sub">${nudgeLabel()}</span> ›</span>`;
    anchor.parentNode.insertBefore(row, anchor);
    const openIt = () => {
      document.getElementById("dlOverlay")?.remove();
      const o = document.createElement("div");
      o.id = "dlOverlay"; o.className = "nm-overlay";
      const cur = prefs().nudge;
      o.innerHTML = `<div class="nm-card" role="dialog" aria-modal="true" aria-label="Daily reminder">
        <div class="nm-badge" aria-hidden="true" style="animation:none">🔔</div>
        <h2 class="nm-title">Daily reminder</h2>
        <p class="nm-sub">A gentle note each evening to add what you spent. On the phone app, with notifications on.</p>
        <div class="ask-cats" style="justify-content:center">${[["20:00", "8 pm"], ["21:00", "9 pm"], ["22:00", "10 pm"], ["off", "Off"]].map(([v, t]) => `<button type="button" class="al-chip ${cur === v ? "on" : ""}" data-v="${v}">${t}</button>`).join("")}</div>
        <button class="nm-skip" type="button" id="dlClose">Close</button></div>`;
      document.body.appendChild(o);
      requestAnimationFrame(() => o.classList.add("open"));
      const close = () => { o.classList.remove("open"); o.classList.add("closing"); setTimeout(() => o.remove(), 300); };
      o.querySelectorAll(".al-chip").forEach((c) => c.onclick = () => {
        localStorage.setItem(PREFS, JSON.stringify({ ...prefs(), nudge: c.dataset.v }));
        document.getElementById("settingsDailyVal").textContent = nudgeLabel();
        window.plnrNotify?.check?.();
        close();
      });
      o.querySelector("#dlClose").onclick = close;
      o.addEventListener("click", (e) => { if (e.target === o) close(); });
    };
    row.addEventListener("click", openIt);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openIt(); } });
    return true;
  }

  window.plnrToday = { render, showRecap, week, dueSoon };

  function init() {
    touchStreak();
    let tries = 0;
    const t = setInterval(() => { render(); const ok = addRow(); if ((document.getElementById("todayCard") && ok) || ++tries > 40) clearInterval(t); }, 250);
    autoRecap();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { touchStreak(); render(); autoRecap(); } });
  // Re-draw when your data changes (a save, a synced change).
  let pending = 0;
  const origSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    origSet.call(this, k, v);
    if (this === localStorage && (k === "plnr-v5" || k === "plnr-tasks-v1" || k === "plnr-alerts-v1" || k === "plnr-accounts-v1" || k === "plnr-debts-v1" || k === "plnr-calc-v1") && !pending) pending = setTimeout(() => { pending = 0; render(); }, 60);
  };
  setInterval(() => { if (document.visibilityState === "visible") render(); }, 60000);   // new day, due dates
})();
